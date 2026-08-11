import { roundTime } from "@engine/shared";
import {
  DEFAULT_PRIORITY,
  EVENT_PHASE,
  isMajorEvent,
  isMinorEvent,
  isVisualEvent,
  type TimelineEvent,
} from "./events.js";
import type { TimelineDocument } from "./timeline.js";
import {
  rankByPriority,
  validateRules,
  type TimelineValidationIssue,
  type ValidationOptions,
} from "./validators.js";

/**
 * Deterministic repair (§18.2, §18.3).
 *
 * Constraint enforcement is application logic, not a job for the model. Most
 * validation failures — a timestamp a few milliseconds past the end, a missing
 * priority, one overlay too many — have exactly one sensible fix, and applying
 * it here avoids a model round-trip. Only what survives this pass is worth
 * sending back for AI repair.
 *
 * Repair never invents content: it clamps, reorders, drops and fills defaults.
 * It will not add an event, change an asset, or move an event to a different
 * moment in the transcript.
 */

export interface RepairAction {
  code: string;
  eventId?: string;
  message: string;
}

export interface RepairResult {
  timeline: TimelineDocument;
  actions: RepairAction[];
  /** Issues still present after repair — these need AI repair or rejection. */
  remainingIssues: TimelineValidationIssue[];
}

export function repairTimeline(
  input: TimelineDocument,
  options: ValidationOptions = {},
): RepairResult {
  const actions: RepairAction[] = [];
  const duration = input.metadata.duration;
  const limits = input.style.limits;

  let events: TimelineEvent[] = input.events.map((event) => ({ ...event }));

  // 1. Round timestamps to the stored precision.
  events = events.map((event) => {
    const start = roundTime(event.start);
    const end = roundTime(event.end);
    if (start !== event.start || end !== event.end) {
      actions.push({
        code: "ROUNDED_TIMESTAMPS",
        eventId: event.id,
        message: `Rounded timing to ${start}–${end}.`,
      });
    }
    return { ...event, start, end };
  });

  // 2. Clamp events that run past the end of the video.
  events = events.map((event) => {
    if (event.end <= duration) return event;
    actions.push({
      code: "CLAMPED_TO_DURATION",
      eventId: event.id,
      message: `Clamped end from ${event.end}s to ${duration}s.`,
    });
    return { ...event, end: duration };
  });

  // 3. Drop events left with no positive length, and any that start past the end.
  events = events.filter((event) => {
    if (event.end > event.start && event.start < duration) return true;
    actions.push({
      code: "DROPPED_EMPTY_EVENT",
      eventId: event.id,
      message: `Removed event with an empty or out-of-range time range (${event.start}–${event.end}).`,
    });
    return false;
  });

  // 4. Keep caption tokens inside their event. Clamping an event's end in the
  //    previous step can leave tokens hanging past it, which is a validation
  //    error in its own right.
  events = events
    .map((event) => {
      if (event.type !== "caption") return event;

      const tokens = event.tokens
        .filter((token) => token.start < event.end && token.end > event.start)
        .map((token) => ({
          ...token,
          start: roundTime(Math.max(token.start, event.start)),
          end: roundTime(Math.min(token.end, event.end)),
        }))
        .filter((token) => token.end > token.start);

      if (tokens.length === event.tokens.length && tokens.every((t, i) =>
        t.start === event.tokens[i].start && t.end === event.tokens[i].end
      )) {
        return event;
      }

      if (tokens.length === 0) {
        actions.push({
          code: "DROPPED_EMPTY_CAPTION",
          eventId: event.id,
          message: "Removed caption page whose words all fell outside its range.",
        });
        return undefined;
      }

      actions.push({
        code: "TRIMMED_CAPTION_TOKENS",
        eventId: event.id,
        message: `Trimmed caption tokens to the event range (${event.tokens.length} → ${tokens.length}).`,
      });
      return { ...event, tokens, text: tokens.map((t) => t.text).join(" ") };
    })
    .filter((event): event is TimelineEvent => event !== undefined);

  // 5. De-duplicate IDs. The first occurrence keeps the ID.
  const seen = new Set<string>();
  events = events.map((event) => {
    if (!seen.has(event.id)) {
      seen.add(event.id);
      return event;
    }
    let suffix = 2;
    let candidate = `${event.id}_${suffix}`;
    while (seen.has(candidate)) candidate = `${event.id}_${++suffix}`;
    seen.add(candidate);
    actions.push({
      code: "RENAMED_DUPLICATE_ID",
      eventId: event.id,
      message: `Duplicate ID renamed to "${candidate}".`,
    });
    return { ...event, id: candidate };
  });

  // 6. Fill in priorities so conflict resolution has something to rank by.
  events = events.map((event) => {
    if (event.priority !== undefined) return event;
    const priority = DEFAULT_PRIORITY[event.type];
    actions.push({
      code: "FILLED_DEFAULT_PRIORITY",
      eventId: event.id,
      message: `Applied default priority ${priority} for type "${event.type}".`,
    });
    return { ...event, priority };
  });

  // 7. Drop events belonging to disabled phases, rather than failing the render.
  const flags = options.featureFlags;
  if (flags) {
    events = events.filter((event) => {
      if (flags[EVENT_PHASE[event.type]]) return true;
      actions.push({
        code: "DROPPED_DISABLED_FEATURE",
        eventId: event.id,
        message: `Removed "${event.type}" event; phase "${EVENT_PHASE[event.type]}" is disabled.`,
      });
      return false;
    });
  }

  // 8. Bring overlay durations inside the readability window. Too-short events
  //    are extended where there is room; only unfixable ones are dropped.
  events = events.map((event) => {
    if (event.type === "video_source" || event.type === "audio_source" || event.type === "music") {
      return event;
    }
    const length = event.end - event.start;
    if (length > limits.maxEventDuration) {
      const end = roundTime(event.start + limits.maxEventDuration);
      actions.push({
        code: "SHORTENED_LONG_EVENT",
        eventId: event.id,
        message: `Shortened from ${length.toFixed(2)}s to ${limits.maxEventDuration}s.`,
      });
      return { ...event, end };
    }
    if (length < limits.minEventDuration && event.type !== "sound_effect") {
      const end = roundTime(Math.min(event.start + limits.minEventDuration, duration));
      if (end > event.start) {
        actions.push({
          code: "EXTENDED_SHORT_EVENT",
          eventId: event.id,
          message: `Extended from ${length.toFixed(2)}s to ${(end - event.start).toFixed(2)}s.`,
        });
        return { ...event, end };
      }
    }
    return event;
  });

  // 9. Resolve density conflicts by dropping the lowest-priority participants
  //    (§8.4). Captions and the source video are never candidates.
  events = resolveDensityConflicts(events, limits.maxConcurrentMajor, isMajorEvent, actions, "major");
  events = resolveDensityConflicts(events, limits.maxConcurrentMinor, isMinorEvent, actions, "minor");

  // 10. Order events by start time, then z-index, so the document is stable
  //    byte-for-byte and the render cache key stays meaningful.
  events.sort((a, b) => a.start - b.start || a.zIndex - b.zIndex || a.id.localeCompare(b.id));

  const timeline: TimelineDocument = { ...input, events };
  return { timeline, actions, remainingIssues: validateRules(timeline, options) };
}

/**
 * Sweeps event boundaries and removes the weakest events wherever more than
 * `limit` are simultaneously visible.
 */
function resolveDensityConflicts(
  events: TimelineEvent[],
  limit: number,
  matches: (event: TimelineEvent) => boolean,
  actions: RepairAction[],
  label: string,
): TimelineEvent[] {
  const removed = new Set<string>();

  const candidates = () =>
    events.filter(
      (e) =>
        !removed.has(e.id) &&
        e.enabled &&
        isVisualEvent(e) &&
        e.type !== "video_source" &&
        e.type !== "caption" &&
        matches(e),
    );

  const boundaries = [...new Set(candidates().map((e) => e.start))].sort((a, b) => a - b);

  for (const t of boundaries) {
    const active = candidates().filter((e) => e.start <= t && e.end > t);
    if (active.length <= limit) continue;

    for (const event of rankByPriority(active).slice(limit)) {
      removed.add(event.id);
      actions.push({
        code: "RESOLVED_DENSITY_CONFLICT",
        eventId: event.id,
        message: `Removed lower-priority ${label} event overlapping at ${t}s.`,
      });
    }
  }

  return events.filter((e) => !removed.has(e.id));
}
