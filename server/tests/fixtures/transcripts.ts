import { buildTranscript, type RawTranscriptWord } from "@engine/transcript";

/**
 * Golden transcript fixtures (§23).
 *
 * Fixed `createdAt` and transcript IDs keep derived timelines byte-stable, so
 * a diff in a golden test means a real behavioural change rather than a clock
 * tick.
 */

const FIXED_TIME = "2024-01-01T00:00:00.000Z";

/** Turns a sentence into evenly spaced words — enough for timing assertions. */
export function wordsFromText(
  text: string,
  options: { startAt?: number; wordDuration?: number; gap?: number } = {},
): RawTranscriptWord[] {
  const { startAt = 0, wordDuration = 0.3, gap = 0.05 } = options;
  return text
    .split(/\s+/)
    .filter(Boolean)
    .map((word, index) => {
      const start = startAt + index * (wordDuration + gap);
      return { text: word, start, end: start + wordDuration, confidence: 0.95 };
    });
}

export function makeTranscript(
  words: RawTranscriptWord[],
  options: { duration?: number; language?: string; projectId?: string } = {},
) {
  const duration =
    options.duration ?? Math.max(1, Math.ceil(words[words.length - 1]?.end ?? 1) + 1);
  return buildTranscript({
    projectId: options.projectId ?? "project_test",
    words,
    duration,
    language: options.language ?? "en",
    provider: "fixture",
    createdAt: FIXED_TIME,
    transcriptId: "transcript_test",
  }).transcript;
}

/** English marketing script: numbers, a warning, a call to action. */
export const ENGLISH_MARKETING = wordsFromText(
  "This is the biggest mistake most businesses make. Ninety percent of them lose money. Stop doing this today.",
);

/** Arabic script, for RTL handling. */
export const ARABIC_CHARITY = wordsFromText(
  "نحن نؤمن بأن العطاء يغير الحياة. وصلنا إلى أكثر من ألف أسرة محتاجة.",
);

/** Deliberately malformed provider output, for normalization tests. */
export const MALFORMED_WORDS: RawTranscriptWord[] = [
  { text: "hello", start: 0, end: 0.5 },
  { text: "   ", start: 0.5, end: 0.8 }, // empty
  { text: "world", start: 0.4, end: 0.9 }, // overlaps the previous word
  { text: "again", start: 1.2, end: 1.1 }, // end before start
  { text: "past", start: 99, end: 100 }, // past the media end
  { text: "ok", start: 2, end: 2.4 },
];
