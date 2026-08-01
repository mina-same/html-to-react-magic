import { roundTime, sequentialId } from "@engine/shared";
import { STANDARD_TRACKS, type CaptionEvent, type CaptionToken } from "@engine/timeline-schema";
import type { TranscriptWord } from "@engine/transcript";

/**
 * Caption page construction (Phase 0).
 *
 * This is the decision the renderer used to make at draw time. Moving it here
 * is the point of Milestone 1: grouping is an *editing* decision, and §2.1
 * requires the renderer to execute decisions rather than derive them. Once
 * pages are events, a caption can be re-timed, disabled or restyled
 * individually in the review UI, and Phase 1 can attach word highlights to
 * stable token IDs.
 */

export interface CaptionGroupingOptions {
  /** Silence long enough to start a new page, in seconds. */
  gapBreakSeconds: number;
  maxWordsPerPage: number;
  maxCharactersPerLine: number;
  maxLines: number;
  /** Longest a page may linger after its last word, in seconds. */
  maxHoldSeconds: number;
}

export type CaptionGroupingPreset = "fast" | "balanced" | "readable";

export const CAPTION_GROUPING_PRESETS: Record<CaptionGroupingPreset, CaptionGroupingOptions> = {
  fast: {
    gapBreakSeconds: 0.3,
    maxWordsPerPage: 3,
    maxCharactersPerLine: 25,
    maxLines: 1,
    maxHoldSeconds: 1.5,
  },
  balanced: {
    gapBreakSeconds: 0.5,
    maxWordsPerPage: 5,
    maxCharactersPerLine: 40,
    maxLines: 2,
    maxHoldSeconds: 1.5,
  },
  readable: {
    gapBreakSeconds: 0.8,
    maxWordsPerPage: 8,
    maxCharactersPerLine: 55,
    maxLines: 2,
    maxHoldSeconds: 1.5,
  },
};

export const DEFAULT_CAPTION_GROUPING = CAPTION_GROUPING_PRESETS.balanced;

export interface BuildCaptionEventsOptions {
  grouping?: Partial<CaptionGroupingOptions>;
  /** Timeline duration; the final page is never held past it. */
  duration: number;
  trackId?: string;
  zIndex?: number;
  /** Sentence lookup so each page records the sentence it came from. */
  sentenceIdForWord?: (wordId: string) => string | undefined;
}

/**
 * Groups words into caption pages and emits one `caption` event per page.
 *
 * Output is a pure function of its input — no randomness, no clock — so the
 * same transcript always yields byte-identical events (§2.1).
 */
export function buildCaptionEvents(
  words: TranscriptWord[],
  options: BuildCaptionEventsOptions,
): CaptionEvent[] {
  const grouping = { ...DEFAULT_CAPTION_GROUPING, ...options.grouping };
  const trackId = options.trackId ?? STANDARD_TRACKS.captions;
  const zIndex = options.zIndex ?? 40;

  const usable = words
    .filter((w) => w.text.trim().length > 0)
    .sort((a, b) => a.start - b.start);
  if (usable.length === 0) return [];

  const maxCharsPerPage =
    Math.max(10, grouping.maxCharactersPerLine) * Math.max(1, grouping.maxLines);

  // ─── Group into pages ──────────────────────────────────────────────────────

  const pages: TranscriptWord[][] = [];
  let current: TranscriptWord[] = [];
  let charCount = 0;

  for (const word of usable) {
    const text = word.text.trim();
    const previous = current[current.length - 1];
    const shouldBreak =
      current.length >= grouping.maxWordsPerPage ||
      charCount + text.length + 1 > maxCharsPerPage ||
      (previous !== undefined && word.start - previous.end > grouping.gapBreakSeconds);

    if (shouldBreak && current.length > 0) {
      pages.push(current);
      current = [];
      charCount = 0;
    }

    current.push(word);
    charCount += text.length + 1;
  }
  if (current.length > 0) pages.push(current);

  // ─── Emit events ───────────────────────────────────────────────────────────

  return pages.map((pageWords, index) => {
    const tokens: CaptionToken[] = pageWords.map((word) => ({
      text: word.text.trim(),
      start: roundTime(word.start),
      end: roundTime(word.end),
      wordId: word.id,
    }));

    const start = tokens[0].start;
    const lastWordEnd = tokens[tokens.length - 1].end;

    // Hold each page until the next one begins, so continuous speech never
    // flashes an empty screen between pages. The hold is capped so a page does
    // not linger through a long silence.
    const nextPage = pages[index + 1];
    const holdCeiling = lastWordEnd + grouping.maxHoldSeconds;
    const end = roundTime(
      Math.min(
        nextPage ? Math.min(nextPage[0].start, holdCeiling) : holdCeiling,
        options.duration,
      ),
    );

    return {
      id: sequentialId("event", index) + "_caption",
      type: "caption" as const,
      start,
      // Guard against a zero-length page when the transcript ends exactly at
      // the media duration.
      end: end > start ? end : roundTime(Math.min(lastWordEnd, options.duration)),
      trackId,
      zIndex,
      enabled: true,
      text: tokens.map((t) => t.text).join(" "),
      tokens,
      sourceSentenceId: options.sentenceIdForWord?.(pageWords[0].id),
      sourceWordIds: pageWords.map((w) => w.id),
      generatedBy: "system" as const,
      priority: 100,
    };
  });
}
