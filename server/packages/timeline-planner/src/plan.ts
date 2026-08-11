import { roundTime, sequentialId } from "@engine/shared";
import type { SemanticAnalysisDocument, SentenceAnalysis } from "@engine/ai-engine";
import { detectNumbers, formatNumber } from "@engine/ai-engine";
import {
  clampAnimationDuration,
  firstSupportedPreset,
  selectIcon,
  type SemanticCategory,
} from "@engine/asset-library";
import {
  STANDARD_TRACKS,
  type Anchor,
  type TimelineDocument,
  type TimelineEvent,
} from "@engine/timeline-schema";
import type { TranscriptDocument, TranscriptWord } from "@engine/transcript";
import {
  DEFAULT_SCORE_THRESHOLD,
  rankOpportunities,
  scoreOpportunity,
  type Opportunity,
  type OpportunityKind,
} from "./scoring.js";

/**
 * Timeline planner — Step B of the two-step design (§18.1).
 *
 * Converts semantic analysis into timeline events. Deliberately deterministic:
 * given the same analysis it produces the same events, every time.
 *
 * DEVIATION FROM SPEC, STATED EXPLICITLY: §18.1 describes Step B as a second
 * LLM call driven by a planner prompt. This implementation does the planning in
 * code instead, for three reasons.
 *
 *   1. §18.2 already requires deterministic code for every constraint the
 *      planner touches — timing, asset existence, density, conflicts, safe
 *      zones. Once those are code, the model's remaining job is arithmetic.
 *   2. It is testable. `tests/unit/planner.test.ts` asserts the density and
 *      selection rules directly; a prompt could only be sampled.
 *   3. It halves cost and latency per video, and removes a failure mode.
 *
 * The semantic *judgement* — what a sentence means, what matters, what is
 * picturable — remains the model's. That is the part that genuinely needs it.
 * `docs/ai-prompts.md` keeps the planner-prompt contract for anyone who wants
 * to reinstate the LLM planner later; this module's output shape is identical.
 */

export interface PlanOptions {
  timeline: TimelineDocument;
  transcript: TranscriptDocument;
  analysis: SemanticAnalysisDocument;
  /** Minimum opportunity score to become an event. */
  scoreThreshold?: number;
  /** Cap on generated events, as a rate per minute of video. */
  maxEventsPerMinute?: number;
}

export interface PlanResult {
  events: TimelineEvent[];
  /** Every opportunity considered, kept or not — the review UI explains from this. */
  opportunities: Array<Opportunity & { accepted: boolean; rejectedReason?: string }>;
}

export function planMotionGraphics(options: PlanOptions): PlanResult {
  const { timeline, transcript, analysis } = options;
  const threshold = options.scoreThreshold ?? DEFAULT_SCORE_THRESHOLD;
  const limits = timeline.style.limits;

  const wordsById = new Map(transcript.words.map((w) => [w.id, w]));
  const sentenceById = new Map(transcript.sentences.map((s) => [s.id, s]));
  const analysisById = new Map(analysis.sentences.map((a) => [a.sentenceId, a]));

  const maxEvents = Math.max(
    1,
    Math.round(
      ((options.maxEventsPerMinute ?? limits.maxMinorEventsPerMinute) *
        timeline.metadata.duration) /
        60,
    ),
  );

  // ─── Collect candidate opportunities ───────────────────────────────────────

  const usedConcepts: string[] = [];
  const usageByKind: Record<OpportunityKind, number> = {
    caption_emphasis: 0,
    icon: 0,
    number: 0,
    full_screen_text: 0,
    // Produced by the separate `planMediaEvents` pass, never by this one —
    // present only because the type covers every opportunity kind.
    image: 0,
    broll: 0,
  };
  let lastMajorEnd = -Infinity;

  const candidates: Opportunity[] = [];

  for (const sentence of transcript.sentences) {
    const sentenceAnalysis = analysisById.get(sentence.id);
    if (!sentenceAnalysis) continue;

    const context = {
      secondsSinceLastMajor: Number.isFinite(lastMajorEnd)
        ? sentence.start - lastMajorEnd
        : 30,
      timesUsed: 0,
      repeatedConcept: false,
    };

    for (const kind of ["caption_emphasis", "icon", "number"] as OpportunityKind[]) {
      if (!isViable(kind, sentenceAnalysis, sentence, wordsById)) continue;

      const { score, rationale } = scoreOpportunity(kind, sentenceAnalysis, {
        ...context,
        timesUsed: usageByKind[kind],
      });

      candidates.push({
        kind,
        sentenceId: sentence.id,
        start: sentence.start,
        end: sentence.end,
        score,
        rationale,
        analysis: sentenceAnalysis,
      });
    }
  }

  // ─── Take the strongest, subject to spacing and caps ───────────────────────

  const ranked = rankOpportunities(candidates);
  const decisions: PlanResult["opportunities"] = [];
  const takenSentences = new Set<string>();
  const events: TimelineEvent[] = [];
  const anchors = alternatingAnchors();
  let counter = 0;

  for (const opportunity of ranked) {
    const reject = (reason: string) => {
      decisions.push({ ...opportunity, accepted: false, rejectedReason: reason });
    };

    if (opportunity.score < threshold) {
      reject(`score ${opportunity.score} below threshold ${threshold}`);
      continue;
    }
    if (events.length >= maxEvents) {
      reject("event budget for this video is full");
      continue;
    }
    // One treatment per sentence: stacking an icon and a highlight on the same
    // line reads as clutter, and both compete for the same moment.
    if (takenSentences.has(opportunity.sentenceId)) {
      reject("sentence already has a treatment");
      continue;
    }

    const sentence = sentenceById.get(opportunity.sentenceId);
    if (!sentence) {
      reject("sentence not found in transcript");
      continue;
    }
    const sentenceWords = sentence.wordIds
      .map((id) => wordsById.get(id))
      .filter((w): w is TranscriptWord => w !== undefined);

    // The event is built before the rest check, because rest must be measured
    // between the events that actually appear on screen. A sentence can run for
    // eight seconds while the overlay it produces lasts two — comparing
    // sentence ranges rejected overlays that were seconds apart.
    const built = buildEvent({
      opportunity,
      sentenceWords,
      index: counter,
      anchor: anchors(),
      usedConcepts,
      previousPresets: events.map(latestPreset).filter((p): p is string => p !== undefined),
      duration: timeline.metadata.duration,
    });

    if (!built) {
      reject("could not construct a valid event");
      continue;
    }

    // Caption highlights live inside the caption block and do not compete for
    // screen space, so they are exempt from the rest rule.
    if (built.type !== "caption_highlight") {
      const tooClose = events.some(
        (existing) =>
          existing.type !== "caption_highlight" &&
          built.start < existing.end + limits.minimumRestDuration &&
          built.end > existing.start - limits.minimumRestDuration,
      );
      if (tooClose) {
        reject("too close to another overlay");
        continue;
      }
      lastMajorEnd = Math.max(lastMajorEnd, built.end);
    }

    events.push(built);
    counter++;
    takenSentences.add(opportunity.sentenceId);
    usageByKind[opportunity.kind]++;
    decisions.push({ ...opportunity, accepted: true });
  }

  events.sort((a, b) => a.start - b.start || a.id.localeCompare(b.id));
  return { events, opportunities: decisions };
}

// ─── Viability ───────────────────────────────────────────────────────────────

function isViable(
  kind: OpportunityKind,
  analysis: SentenceAnalysis,
  sentence: { wordIds: string[] },
  wordsById: Map<string, TranscriptWord>,
): boolean {
  switch (kind) {
    case "caption_emphasis":
      return analysis.emphasisWords.length > 0;
    case "icon":
      return (
        selectIcon({
          categories: analysis.categories as SemanticCategory[],
          keywords: [
            ...analysis.keywords.map((k) => k.text),
            ...analysis.visualConcepts,
          ],
        }) !== undefined
      );
    case "number": {
      const words = sentence.wordIds
        .map((id) => wordsById.get(id))
        .filter((w): w is TranscriptWord => w !== undefined);
      return detectNumbers(words).some((n) => n.importance >= 0.6);
    }
    default:
      return false;
  }
}

// ─── Event construction ──────────────────────────────────────────────────────

interface BuildEventInput {
  opportunity: Opportunity;
  sentenceWords: TranscriptWord[];
  index: number;
  anchor: Anchor;
  usedConcepts: string[];
  previousPresets: string[];
  duration: number;
}

function buildEvent(input: BuildEventInput): TimelineEvent | undefined {
  switch (input.opportunity.kind) {
    case "caption_emphasis":
      return buildHighlight(input);
    case "icon":
      return buildIcon(input);
    case "number":
      return buildNumber(input);
    default:
      return undefined;
  }
}

function buildHighlight(input: BuildEventInput): TimelineEvent | undefined {
  const { opportunity, sentenceWords, index } = input;
  const targets = opportunity.analysis.emphasisWords;

  const matched = sentenceWords.filter((word) => targets.includes(word.normalizedText));
  if (matched.length === 0) return undefined;

  const start = roundTime(Math.min(...matched.map((w) => w.start)));
  const end = roundTime(Math.min(Math.max(...matched.map((w) => w.end)) + 0.25, input.duration));
  if (end <= start) return undefined;

  return {
    id: `${sequentialId("event", index)}_highlight`,
    type: "caption_highlight",
    start,
    end,
    trackId: STANDARD_TRACKS.captions,
    zIndex: 45,
    enabled: true,
    wordIds: matched.map((w) => w.id),
    style: highlightStyleFor(opportunity.analysis),
    animation: {
      preset: pickPreset(["highlight", "underline_draw", "glow"], "caption_highlight", input.previousPresets),
      duration: clampAnimationDuration("highlight", 0.35),
      intensity: clamp01(opportunity.analysis.energy),
    },
    sourceSentenceId: opportunity.sentenceId,
    sourceWordIds: matched.map((w) => w.id),
    confidence: opportunity.analysis.confidence,
    priority: 70,
    generatedBy: "ai",
    metadata: { score: opportunity.score, rationale: opportunity.rationale },
  };
}

function buildIcon(input: BuildEventInput): TimelineEvent | undefined {
  const { opportunity, index, anchor, usedConcepts } = input;
  const analysis = opportunity.analysis;

  const selection = selectIcon({
    categories: analysis.categories as SemanticCategory[],
    keywords: [...analysis.keywords.map((k) => k.text), ...analysis.visualConcepts],
    usedConceptIds: usedConcepts,
  });
  if (!selection) return undefined;
  usedConcepts.push(selection.conceptId);

  // Hold the icon for the sentence, within the readability window.
  const start = roundTime(opportunity.start + 0.1);
  const end = roundTime(Math.min(Math.max(start + 1.6, opportunity.end), input.duration));
  if (end <= start) return undefined;

  return {
    id: `${sequentialId("event", index)}_icon`,
    type: "icon",
    start,
    end,
    trackId: STANDARD_TRACKS.overlays,
    zIndex: 30,
    enabled: true,
    assetId: selection.conceptId,
    animation: {
      preset: pickPreset(["pop", "spring_in", "slide_up", "scale"], "icon", input.previousPresets),
      duration: 0.4,
      intensity: clamp01(analysis.energy),
    },
    position: { anchor, offsetX: anchorOffsetX(anchor), offsetY: anchorOffsetY(anchor) },
    size: { width: 150, height: 150 },
    colorRole: colorRoleFor(analysis),
    sourceSentenceId: opportunity.sentenceId,
    confidence: analysis.confidence,
    priority: 50,
    generatedBy: "ai",
    metadata: {
      score: opportunity.score,
      rationale: opportunity.rationale,
      iconReason: selection.reason,
    },
  };
}

function buildNumber(input: BuildEventInput): TimelineEvent | undefined {
  const { opportunity, sentenceWords, index } = input;

  const detected = detectNumbers(sentenceWords)
    .filter((n) => n.importance >= 0.6)
    .sort((a, b) => b.importance - a.importance)[0];
  if (!detected) return undefined;

  const format = formatNumber(detected);
  const start = roundTime(detected.start);
  const end = roundTime(Math.min(start + 2.2, input.duration));
  if (end <= start) return undefined;

  return {
    id: `${sequentialId("event", index)}_number`,
    type: "number",
    start,
    end,
    trackId: STANDARD_TRACKS.overlays,
    zIndex: 35,
    enabled: true,
    value: detected.value,
    displayFormat: format.displayFormat,
    prefix: format.prefix,
    suffix: format.suffix,
    decimals: format.decimals,
    currency: detected.currency,
    animation: {
      preset: detected.type === "percentage" ? "count_up" : "count_up",
      duration: clampAnimationDuration("count_up", 0.9),
      from: 0,
      intensity: clamp01(opportunity.analysis.energy),
    },
    position: { anchor: "center", offsetX: 0, offsetY: -260 },
    colorRole: "accent",
    sourceSentenceId: opportunity.sentenceId,
    sourceWordIds: [detected.startWordId, detected.endWordId],
    confidence: opportunity.analysis.confidence,
    priority: 80,
    generatedBy: "ai",
    metadata: {
      score: opportunity.score,
      rationale: opportunity.rationale,
      numberType: detected.type,
      rawText: detected.rawText,
    },
  };
}

// ─── Selection helpers ───────────────────────────────────────────────────────

function highlightStyleFor(
  analysis: SentenceAnalysis,
): "emphasis" | "warning" | "success" | "money" | "accent" {
  if (analysis.categories.includes("money")) return "money";
  if (analysis.categories.includes("warning") || analysis.categories.includes("problem")) {
    return "warning";
  }
  if (analysis.categories.includes("success") || analysis.categories.includes("benefit")) {
    return "success";
  }
  return "emphasis";
}

function colorRoleFor(
  analysis: SentenceAnalysis,
): "primary" | "secondary" | "accent" | "neutral" {
  if (analysis.categories.includes("warning") || analysis.categories.includes("failure")) {
    return "secondary";
  }
  if (analysis.categories.includes("success")) return "primary";
  return "accent";
}

/**
 * Picks the first candidate preset not used by the previous two events, so the
 * same gesture does not repeat (§10.7).
 */
function pickPreset(
  candidates: string[],
  eventType: "icon" | "caption_highlight" | "number",
  previous: string[],
): string {
  const recent = new Set(previous.slice(-2));
  for (const candidate of candidates) {
    if (!recent.has(candidate)) {
      return firstSupportedPreset([candidate], eventType) ?? candidate;
    }
  }
  return firstSupportedPreset(candidates, eventType) ?? candidates[0];
}

function latestPreset(event: TimelineEvent): string | undefined {
  return "animation" in event && event.animation && "preset" in event.animation
    ? event.animation.preset
    : undefined;
}

/**
 * Cycles overlay placement between the upper corners so consecutive icons do
 * not stack in the same spot. Both sit above the caption band.
 */
function alternatingAnchors(): () => Anchor {
  const order: Anchor[] = ["top-right", "top-left"];
  let index = 0;
  return () => order[index++ % order.length];
}

function anchorOffsetX(anchor: Anchor): number {
  if (anchor.endsWith("right")) return -70;
  if (anchor.endsWith("left")) return 70;
  return 0;
}

function anchorOffsetY(anchor: Anchor): number {
  return anchor.startsWith("top") ? 260 : 0;
}

function clamp01(value: number): number {
  return Math.min(1, Math.max(0, value));
}
