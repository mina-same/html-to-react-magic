import { z } from "zod";
import {
  DEFAULT_FEATURE_FLAGS,
  rangesOverlap,
  roundTime,
  TIME_PRECISION,
  type FeatureFlags,
} from "@engine/shared";
import type { Position, Size } from "./common.js";
import {
  EVENT_PHASE,
  isMajorEvent,
  isMinorEvent,
  isVisualEvent,
  TimelineEventSchema,
  type TimelineEvent,
} from "./events.js";
import { resolveBox, safeArea, safeZoneBreach } from "./geometry.js";
import {
  EMPTY_ANIMATION_REGISTRY,
  EMPTY_ASSET_REGISTRY,
  type AnimationRegistry,
  type AssetRegistry,
} from "./registries.js";
import { TimelineDocumentSchema, type TimelineDocument } from "./timeline.js";

/**
 * The central timeline validator (§9).
 *
 * Nothing reaches Remotion without passing through here. Validation is pure
 * and deterministic: it reads a document and returns issues, never mutating
 * its input. Automatic fixes live in `repair.ts`.
 */

export type IssueSeverity = "warning" | "error";

export interface TimelineValidationIssue {
  code: string;
  severity: IssueSeverity;
  eventId?: string;
  message: string;
  suggestedFix?: string;
}

export interface TimelineValidationResult {
  valid: boolean;
  issues: TimelineValidationIssue[];
  errors: TimelineValidationIssue[];
  warnings: TimelineValidationIssue[];
}

export interface ValidationOptions {
  assetRegistry?: AssetRegistry;
  animationRegistry?: AnimationRegistry;
  featureFlags?: FeatureFlags;
  /**
   * URL prefixes the renderer is permitted to load (§21). Anything else is an
   * error — this is what stops a compromised AI response from making the
   * render process fetch an arbitrary host.
   */
  allowedUrlPrefixes?: string[];
}

const DEFAULT_ALLOWED_URL_PREFIXES = ["storage://", "/", "./", "http://localhost", "http://127.0.0.1"];

// ─── Entry point ─────────────────────────────────────────────────────────────

/** Parses an unknown value as a timeline, then applies every business rule. */
export function validateTimeline(
  input: unknown,
  options: ValidationOptions = {},
): TimelineValidationResult & { timeline?: TimelineDocument } {
  const parsed = TimelineDocumentSchema.safeParse(input);
  if (!parsed.success) {
    return finalize(schemaIssues(parsed.error));
  }
  const timeline = parsed.data;
  const issues = validateRules(timeline, options);
  return { ...finalize(issues), timeline };
}

/** Business rules only; assumes the document already parsed. */
export function validateRules(
  timeline: TimelineDocument,
  options: ValidationOptions = {},
): TimelineValidationIssue[] {
  return [
    ...checkStructure(timeline),
    ...checkTiming(timeline),
    ...checkReferences(timeline, options),
    ...checkSourceUrls(timeline, options),
    ...checkFeatureFlags(timeline, options),
    ...checkDurations(timeline),
    ...checkConcurrency(timeline),
    ...checkRates(timeline),
    ...checkRest(timeline),
    ...checkRepetition(timeline),
    ...checkSafeZones(timeline),
  ];
}

function finalize(issues: TimelineValidationIssue[]): TimelineValidationResult {
  const errors = issues.filter((i) => i.severity === "error");
  const warnings = issues.filter((i) => i.severity === "warning");
  return { valid: errors.length === 0, issues, errors, warnings };
}

function schemaIssues(error: z.ZodError): TimelineValidationIssue[] {
  return error.issues.map((issue) => ({
    code: "SCHEMA_INVALID",
    severity: "error" as const,
    message: `${issue.path.join(".") || "<root>"}: ${issue.message}`,
    eventId: eventIdFromPath(issue.path),
  }));
}

/** Recovers the offending event's index so the review UI can point at it. */
function eventIdFromPath(path: readonly (string | number)[]): string | undefined {
  const index = path.indexOf("events");
  if (index === -1) return undefined;
  const position = path[index + 1];
  return typeof position === "number" ? `events[${position}]` : undefined;
}

// ─── Structure ───────────────────────────────────────────────────────────────

function checkStructure(timeline: TimelineDocument): TimelineValidationIssue[] {
  const issues: TimelineValidationIssue[] = [];

  const seen = new Set<string>();
  for (const event of timeline.events) {
    if (seen.has(event.id)) {
      issues.push({
        code: "DUPLICATE_EVENT_ID",
        severity: "error",
        eventId: event.id,
        message: `Event ID "${event.id}" is used more than once.`,
        suggestedFix: "Regenerate the ID for the later event.",
      });
    }
    seen.add(event.id);
  }

  const trackIds = new Set(timeline.tracks.map((t) => t.id));
  for (const event of timeline.events) {
    if (!trackIds.has(event.trackId)) {
      issues.push({
        code: "UNKNOWN_TRACK",
        severity: "error",
        eventId: event.id,
        message: `Event references track "${event.trackId}", which is not declared.`,
        suggestedFix: `Use one of: ${[...trackIds].join(", ")}`,
      });
    }
  }

  const sources = timeline.events.filter((e) => e.type === "video_source");
  if (sources.length === 0) {
    issues.push({
      code: "MISSING_VIDEO_SOURCE",
      severity: "error",
      message: "Timeline contains no video_source event.",
      suggestedFix: "Add a video_source event spanning the full duration.",
    });
  } else if (sources.length > 1) {
    issues.push({
      code: "MULTIPLE_VIDEO_SOURCES",
      severity: "error",
      message: `Expected one video_source event, found ${sources.length}.`,
    });
  }

  const { width, height, aspectRatio } = timeline.metadata;
  const expected = width / height;
  const declared = aspectRatio === "9:16" ? 9 / 16 : aspectRatio === "1:1" ? 1 : 16 / 9;
  if (Math.abs(expected - declared) > 0.02) {
    issues.push({
      code: "ASPECT_RATIO_MISMATCH",
      severity: "warning",
      message: `Resolution ${width}x${height} does not match declared aspect ratio ${aspectRatio}.`,
      suggestedFix: "Correct the resolution or the aspectRatio field.",
    });
  }

  return issues;
}

// ─── Timing (§8.1) ───────────────────────────────────────────────────────────

function checkTiming(timeline: TimelineDocument): TimelineValidationIssue[] {
  const issues: TimelineValidationIssue[] = [];
  const { duration } = timeline.metadata;

  for (const event of timeline.events) {
    if (event.end <= event.start) {
      issues.push({
        code: "INVALID_TIME_RANGE",
        severity: "error",
        eventId: event.id,
        message: `end (${event.end}) must be greater than start (${event.start}).`,
        suggestedFix: "Drop the event or extend its end time.",
      });
    }
    if (event.end > duration + 1 / 1000) {
      issues.push({
        code: "EVENT_EXCEEDS_DURATION",
        severity: "error",
        eventId: event.id,
        message: `Event ends at ${event.end}s, past the timeline duration of ${duration}s.`,
        suggestedFix: `Clamp end to ${duration}.`,
      });
    }
    for (const field of ["start", "end"] as const) {
      const value = event[field];
      if (roundTime(value) !== value) {
        issues.push({
          code: "TIME_PRECISION",
          severity: "warning",
          eventId: event.id,
          message: `${field} (${value}) exceeds ${TIME_PRECISION} decimal places.`,
          suggestedFix: `Round to ${roundTime(value)}.`,
        });
      }
    }

    if (event.type === "caption") {
      for (const token of event.tokens) {
        if (token.start < event.start - 1e-6 || token.end > event.end + 1e-6) {
          issues.push({
            code: "TOKEN_OUTSIDE_EVENT",
            severity: "error",
            eventId: event.id,
            message: `Caption token "${token.text}" (${token.start}–${token.end}) falls outside its event range.`,
            suggestedFix: "Rebuild the caption page from the transcript.",
          });
          break;
        }
      }
    }

    if (event.type === "video") {
      if (event.clipEnd <= event.clipStart) {
        issues.push({
          code: "INVALID_CLIP_RANGE",
          severity: "error",
          eventId: event.id,
          message: `clipEnd (${event.clipEnd}) must be greater than clipStart (${event.clipStart}).`,
        });
      }
      const clipLength = event.clipEnd - event.clipStart;
      const eventLength = event.end - event.start;
      if (clipLength + 0.05 < eventLength) {
        issues.push({
          code: "CLIP_TOO_SHORT",
          severity: "error",
          eventId: event.id,
          message: `Selected clip segment (${clipLength.toFixed(2)}s) is shorter than the event (${eventLength.toFixed(2)}s).`,
          suggestedFix: "Extend the clip segment or shorten the event.",
        });
      }
    }
  }

  return issues;
}

// ─── Asset, animation and cross-event references ─────────────────────────────

/** Reads the asset ID off any event type that carries one. */
function assetIdOf(event: TimelineEvent): string | undefined {
  switch (event.type) {
    case "emoji":
    case "icon":
    case "shape":
    case "sound_effect":
    case "music":
      return event.assetId;
    case "brand_overlay":
      return event.assetId;
    default:
      return undefined;
  }
}

/** Reads every animation preset an event references. */
function animationPresetsOf(event: TimelineEvent): string[] {
  switch (event.type) {
    case "caption_highlight":
    case "emoji":
    case "icon":
    case "label":
    case "callout":
    case "arrow":
    case "shape":
    case "number":
    case "full_screen_text":
      return [event.animation.preset];
    case "image":
    case "video":
      return [event.animation.enter, event.animation.exit, event.animation.idle].filter(
        (p): p is string => typeof p === "string",
      );
    default:
      return [];
  }
}

function checkReferences(
  timeline: TimelineDocument,
  options: ValidationOptions,
): TimelineValidationIssue[] {
  const issues: TimelineValidationIssue[] = [];
  const assets = options.assetRegistry ?? EMPTY_ASSET_REGISTRY;
  const animations = options.animationRegistry ?? EMPTY_ANIMATION_REGISTRY;
  const eventIds = new Set(timeline.events.map((e) => e.id));

  for (const event of timeline.events) {
    const assetId = assetIdOf(event);
    if (assetId !== undefined && !assets.has(assetId)) {
      issues.push({
        code: "ASSET_NOT_FOUND",
        severity: "error",
        eventId: event.id,
        message: `Asset "${assetId}" is not in the asset registry.`,
        suggestedFix: "Replace with a registered asset ID, or remove the event.",
      });
    }

    for (const preset of animationPresetsOf(event)) {
      if (!animations.has(preset)) {
        issues.push({
          code: "ANIMATION_NOT_FOUND",
          severity: "error",
          eventId: event.id,
          message: `Animation preset "${preset}" is not in the animation registry.`,
          suggestedFix: "Replace with a registered preset ID.",
        });
        continue;
      }
      if (!animations.supports(preset, event.type)) {
        issues.push({
          code: "ANIMATION_NOT_SUPPORTED",
          severity: "error",
          eventId: event.id,
          message: `Animation "${preset}" is not compatible with event type "${event.type}".`,
        });
      }
      const range = animations.durationRange(preset);
      const declared =
        "animation" in event && event.animation && "duration" in event.animation
          ? event.animation.duration
          : undefined;
      if (range && declared !== undefined && (declared < range[0] || declared > range[1])) {
        issues.push({
          code: "ANIMATION_DURATION_OUT_OF_RANGE",
          severity: "warning",
          eventId: event.id,
          message: `Animation "${preset}" duration ${declared}s is outside its supported range ${range[0]}–${range[1]}s.`,
          suggestedFix: `Clamp to ${Math.min(Math.max(declared, range[0]), range[1])}.`,
        });
      }
    }

    // Cross-event references must point at events that actually exist.
    if (event.type === "sound_effect" && event.linkedEventId && !eventIds.has(event.linkedEventId)) {
      issues.push({
        code: "DANGLING_EVENT_REFERENCE",
        severity: "warning",
        eventId: event.id,
        message: `linkedEventId "${event.linkedEventId}" does not exist.`,
        suggestedFix: "Clear the link or remove the sound effect.",
      });
    }
    if (event.type === "transition" && event.betweenEventIds) {
      for (const ref of event.betweenEventIds) {
        if (!eventIds.has(ref)) {
          issues.push({
            code: "DANGLING_EVENT_REFERENCE",
            severity: "warning",
            eventId: event.id,
            message: `Transition references event "${ref}", which does not exist.`,
          });
        }
      }
    }
  }

  return issues;
}

// ─── Renderer URL allowlist (§21) ────────────────────────────────────────────

function checkSourceUrls(
  timeline: TimelineDocument,
  options: ValidationOptions,
): TimelineValidationIssue[] {
  const issues: TimelineValidationIssue[] = [];
  const allowed = options.allowedUrlPrefixes ?? DEFAULT_ALLOWED_URL_PREFIXES;
  const permitted = (url: string) => allowed.some((prefix) => url.startsWith(prefix));

  const check = (url: string, eventId: string | undefined, field: string) => {
    if (permitted(url)) return;
    issues.push({
      code: "UNAPPROVED_MEDIA_URL",
      severity: "error",
      eventId,
      message: `${field} "${url}" is not an approved media location.`,
      suggestedFix: "Download through the media service and reference project storage.",
    });
  };

  check(timeline.source.videoUrl, undefined, "source.videoUrl");
  if (timeline.source.audioUrl) check(timeline.source.audioUrl, undefined, "source.audioUrl");

  for (const event of timeline.events) {
    if (event.type === "video_source" || event.type === "audio_source") {
      check(event.src, event.id, "src");
    }
    if (event.type === "image" || event.type === "video") {
      check(event.asset.localUrl, event.id, "asset.localUrl");
      if (!event.asset.license) {
        issues.push({
          code: "MEDIA_LICENSE_MISSING",
          severity: "error",
          eventId: event.id,
          message: "Stock media event is missing license metadata.",
        });
      }
    }
  }

  return issues;
}

// ─── Feature flags ───────────────────────────────────────────────────────────

function checkFeatureFlags(
  timeline: TimelineDocument,
  options: ValidationOptions,
): TimelineValidationIssue[] {
  const flags = options.featureFlags ?? DEFAULT_FEATURE_FLAGS;
  const issues: TimelineValidationIssue[] = [];

  for (const event of timeline.events) {
    const phase = EVENT_PHASE[event.type];
    if (!flags[phase]) {
      issues.push({
        code: "FEATURE_DISABLED",
        severity: "error",
        eventId: event.id,
        message: `Event type "${event.type}" belongs to phase "${phase}", which is disabled.`,
        suggestedFix: `Remove the event, or enable the "${phase}" feature flag.`,
      });
    }
  }

  return issues;
}

// ─── Duration limits (§8.3) ──────────────────────────────────────────────────

function checkDurations(timeline: TimelineDocument): TimelineValidationIssue[] {
  const { minEventDuration, maxEventDuration } = timeline.style.limits;
  const issues: TimelineValidationIssue[] = [];

  for (const event of timeline.events) {
    // Source and audio events span the whole video by design.
    if (event.type === "video_source" || event.type === "audio_source") continue;
    if (event.type === "music") continue;

    const length = event.end - event.start;
    if (length < minEventDuration && event.type !== "sound_effect") {
      issues.push({
        code: "EVENT_TOO_SHORT",
        severity: "warning",
        eventId: event.id,
        message: `Event lasts ${length.toFixed(2)}s, below the ${minEventDuration}s readability floor.`,
        suggestedFix: `Extend to ${minEventDuration}s or remove it.`,
      });
    }
    if (length > maxEventDuration) {
      issues.push({
        code: "EVENT_TOO_LONG",
        severity: "warning",
        eventId: event.id,
        message: `Event lasts ${length.toFixed(2)}s, above the ${maxEventDuration}s ceiling.`,
        suggestedFix: `Shorten to ${maxEventDuration}s.`,
      });
    }
  }

  return issues;
}

// ─── Concurrency (§8.3) ──────────────────────────────────────────────────────

/**
 * Counts simultaneously visible events by sweeping every event boundary.
 * Checking boundaries rather than sampling at a fixed interval means a brief
 * pile-up between two samples cannot slip through.
 */
function checkConcurrency(timeline: TimelineDocument): TimelineValidationIssue[] {
  const { maxConcurrentMajor, maxConcurrentMinor } = timeline.style.limits;
  const issues: TimelineValidationIssue[] = [];

  const visible = timeline.events.filter(
    (e) =>
      e.enabled &&
      isVisualEvent(e) &&
      e.type !== "video_source" &&
      e.type !== "caption" &&
      e.end > e.start,
  );

  const boundaries = [...new Set(visible.map((e) => e.start))].sort((a, b) => a - b);
  const reportedMajor = new Set<string>();
  const reportedMinor = new Set<string>();

  for (const t of boundaries) {
    const active = visible.filter((e) => e.start <= t && e.end > t);
    const major = active.filter(isMajorEvent);
    const minor = active.filter(isMinorEvent);

    if (major.length > maxConcurrentMajor) {
      // Blame the lowest-priority participants — those are the ones conflict
      // resolution will drop (§8.4).
      for (const event of rankByPriority(major).slice(maxConcurrentMajor)) {
        if (reportedMajor.has(event.id)) continue;
        reportedMajor.add(event.id);
        issues.push({
          code: "TOO_MANY_CONCURRENT_MAJOR",
          severity: "error",
          eventId: event.id,
          message: `${major.length} major visual events overlap at ${t}s; the limit is ${maxConcurrentMajor}.`,
          suggestedFix: "Move, shorten or remove the lower-priority event.",
        });
      }
    }

    if (minor.length > maxConcurrentMinor) {
      for (const event of rankByPriority(minor).slice(maxConcurrentMinor)) {
        if (reportedMinor.has(event.id)) continue;
        reportedMinor.add(event.id);
        issues.push({
          code: "TOO_MANY_CONCURRENT_MINOR",
          severity: "warning",
          eventId: event.id,
          message: `${minor.length} minor overlays overlap at ${t}s; the limit is ${maxConcurrentMinor}.`,
          suggestedFix: "Remove the lowest-priority overlay.",
        });
      }
    }
  }

  return issues;
}

/** Highest priority first; ties broken by start time so ordering is stable. */
export function rankByPriority(events: TimelineEvent[]): TimelineEvent[] {
  return [...events].sort((a, b) => {
    const byPriority = (b.priority ?? 0) - (a.priority ?? 0);
    if (byPriority !== 0) return byPriority;
    const byStart = a.start - b.start;
    if (byStart !== 0) return byStart;
    return a.id.localeCompare(b.id);
  });
}

// ─── Per-minute rates (§8.3) ─────────────────────────────────────────────────

function checkRates(timeline: TimelineDocument): TimelineValidationIssue[] {
  const { maxMajorEventsPerMinute, maxMinorEventsPerMinute, maxFullScreenEventsPerMinute } =
    timeline.style.limits;
  const issues: TimelineValidationIssue[] = [];
  const duration = timeline.metadata.duration;

  // Sliding 60s windows anchored on each event start, so a burst inside one
  // minute is caught even when the whole-video average looks fine.
  const windows = timeline.events
    .filter((e) => e.enabled && isVisualEvent(e))
    .map((e) => e.start);

  for (const windowStart of [...new Set(windows)].sort((a, b) => a - b)) {
    const windowEnd = Math.min(windowStart + 60, duration);
    const inWindow = timeline.events.filter(
      (e) => e.enabled && e.start >= windowStart && e.start < windowEnd,
    );

    const majorCount = inWindow.filter(isMajorEvent).length;
    const minorCount = inWindow.filter(isMinorEvent).length;
    const fullScreenCount = inWindow.filter((e) => e.type === "full_screen_text").length;

    if (majorCount > maxMajorEventsPerMinute) {
      issues.push({
        code: "MAJOR_EVENT_RATE_EXCEEDED",
        severity: "warning",
        message: `${majorCount} major events start between ${windowStart}s and ${windowEnd}s; the limit is ${maxMajorEventsPerMinute} per minute.`,
        suggestedFix: "Drop the lowest-scoring opportunities in this window.",
      });
      break;
    }
    if (minorCount > maxMinorEventsPerMinute) {
      issues.push({
        code: "MINOR_EVENT_RATE_EXCEEDED",
        severity: "warning",
        message: `${minorCount} minor overlays start between ${windowStart}s and ${windowEnd}s; the limit is ${maxMinorEventsPerMinute} per minute.`,
      });
      break;
    }
    if (fullScreenCount > maxFullScreenEventsPerMinute) {
      issues.push({
        code: "FULLSCREEN_RATE_EXCEEDED",
        severity: "warning",
        message: `${fullScreenCount} full-screen interruptions between ${windowStart}s and ${windowEnd}s; the limit is ${maxFullScreenEventsPerMinute} per minute.`,
      });
      break;
    }
  }

  return issues;
}

// ─── Visual rest (§8.3) ──────────────────────────────────────────────────────

function checkRest(timeline: TimelineDocument): TimelineValidationIssue[] {
  const { minimumRestDuration } = timeline.style.limits;
  if (minimumRestDuration <= 0) return [];

  const majors = timeline.events
    .filter((e) => e.enabled && isMajorEvent(e))
    .sort((a, b) => a.start - b.start);

  const issues: TimelineValidationIssue[] = [];
  for (let i = 1; i < majors.length; i++) {
    const gap = majors[i].start - majors[i - 1].end;
    if (gap >= 0 && gap < minimumRestDuration) {
      issues.push({
        code: "INSUFFICIENT_VISUAL_REST",
        severity: "warning",
        eventId: majors[i].id,
        message: `Only ${gap.toFixed(2)}s of visual rest after "${majors[i - 1].id}"; ${minimumRestDuration}s required.`,
        suggestedFix: "Delay this event or remove the weaker of the two.",
      });
    }
  }
  return issues;
}

// ─── Animation repetition (§10.7) ────────────────────────────────────────────

function checkRepetition(timeline: TimelineDocument): TimelineValidationIssue[] {
  const { maxConsecutiveSameAnimation } = timeline.style.limits;
  const issues: TimelineValidationIssue[] = [];

  const animated = timeline.events
    .filter((e) => e.enabled && animationPresetsOf(e).length > 0)
    .sort((a, b) => a.start - b.start);

  let run = 0;
  let previous: string | undefined;
  for (const event of animated) {
    const preset = animationPresetsOf(event)[0];
    run = preset === previous ? run + 1 : 1;
    previous = preset;
    if (run > maxConsecutiveSameAnimation) {
      issues.push({
        code: "REPETITIVE_ANIMATION",
        severity: "warning",
        eventId: event.id,
        message: `Animation "${preset}" used ${run} times in a row; the limit is ${maxConsecutiveSameAnimation}.`,
        suggestedFix: "Vary the preset for this event.",
      });
    }
  }

  return issues;
}

// ─── Safe zones (§8.2) ───────────────────────────────────────────────────────

/** Reads position and size off event types that are placed explicitly. */
function placementOf(event: TimelineEvent): { position: Position; size: Size } | undefined {
  switch (event.type) {
    case "emoji":
    case "icon":
    case "shape":
      return { position: event.position, size: event.size };
    // Text-bearing overlays have no declared size; estimate a conservative box
    // so an obviously off-screen placement is still caught.
    case "label":
    case "callout":
      return { position: event.position, size: { width: 420, height: 120 } };
    case "number":
      return { position: event.position, size: { width: 360, height: 180 } };
    case "brand_overlay":
      return { position: event.position, size: { width: 200, height: 200 } };
    default:
      return undefined;
  }
}

function checkSafeZones(timeline: TimelineDocument): TimelineValidationIssue[] {
  const issues: TimelineValidationIssue[] = [];
  const { width, height } = timeline.metadata;
  const area = safeArea(timeline.style.safeZones, width, height);

  for (const event of timeline.events) {
    if (!event.enabled) continue;
    const placement = placementOf(event);
    if (!placement) continue;

    const box = resolveBox(placement.position, placement.size, width, height);
    const breach = safeZoneBreach(box, area);
    if (breach > 1) {
      issues.push({
        code: "SAFE_ZONE_BREACH",
        severity: breach > 40 ? "error" : "warning",
        eventId: event.id,
        message: `Overlay extends ${Math.round(breach)}px beyond the safe area, where platform UI may cover it.`,
        suggestedFix: "Move the overlay toward the centre or shrink it.",
      });
    }
  }

  return issues;
}

// ─── Convenience ─────────────────────────────────────────────────────────────

/** Parses an unknown event, e.g. one element of an AI response. */
export function parseEvent(input: unknown): TimelineEvent | undefined {
  const parsed = TimelineEventSchema.safeParse(input);
  return parsed.success ? parsed.data : undefined;
}

export function formatIssues(issues: TimelineValidationIssue[]): string {
  return issues
    .map((i) => `[${i.severity}] ${i.code}${i.eventId ? ` (${i.eventId})` : ""}: ${i.message}`)
    .join("\n");
}

/** True when two events occupy overlapping time on the same track. */
export function eventsCollide(a: TimelineEvent, b: TimelineEvent): boolean {
  return a.trackId === b.trackId && rangesOverlap(a, b);
}
