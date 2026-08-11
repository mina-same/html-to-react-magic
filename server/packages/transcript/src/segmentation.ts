import { roundTime, sequentialId } from "@engine/shared";
import type { TranscriptSentence, TranscriptWord } from "./types.js";

/**
 * Sentence and semantic-unit segmentation (§6.3).
 *
 * Segmentation uses punctuation *and* speaking pauses. Punctuation alone is
 * unreliable — speech-to-text output is often unpunctuated, and a single
 * spoken sentence can run for fifteen seconds, which is far too long to be a
 * useful editing unit. Pauses alone are equally unreliable, because people
 * pause mid-thought. Combining the two, plus a hard length ceiling, produces
 * units small enough to attach an editing decision to.
 */

export interface SegmentationOptions {
  language: string;
  /** Silence long enough to end a sentence, in seconds. */
  sentenceGapSeconds?: number;
  /** Silence that may split an over-long sentence, in seconds. */
  softGapSeconds?: number;
  /** Length beyond which a sentence is split at its best internal pause. */
  maxSentenceDuration?: number;
  maxWordsPerSentence?: number;
  /** A speaker change always starts a new sentence. */
  splitOnSpeakerChange?: boolean;
}

const DEFAULTS = {
  sentenceGapSeconds: 0.6,
  softGapSeconds: 0.25,
  maxSentenceDuration: 8,
  maxWordsPerSentence: 40,
  splitOnSpeakerChange: true,
};

/** Sentence-final punctuation across Latin and Arabic scripts. */
const TERMINAL_PUNCTUATION = /[.!?。！？؟۔]["'»)\]]*\s*$/;
/** Punctuation that marks a clause boundary — a good place to split if forced. */
const CLAUSE_PUNCTUATION = /[,;:،؛]["'»)\]]*\s*$/;

export function segmentSentences(
  words: TranscriptWord[],
  options: SegmentationOptions,
): TranscriptSentence[] {
  const config = { ...DEFAULTS, ...options };
  if (words.length === 0) return [];

  // Pass 1 — split on punctuation, long pauses and speaker changes.
  const groups: TranscriptWord[][] = [];
  let current: TranscriptWord[] = [];

  for (let i = 0; i < words.length; i++) {
    const word = words[i];
    const previous = words[i - 1];

    const speakerChanged =
      config.splitOnSpeakerChange &&
      previous !== undefined &&
      previous.speakerId !== word.speakerId;
    const longPause = previous !== undefined && word.start - previous.end >= config.sentenceGapSeconds;

    if (current.length > 0 && (speakerChanged || longPause)) {
      groups.push(current);
      current = [];
    }

    current.push(word);

    if (TERMINAL_PUNCTUATION.test(word.text)) {
      groups.push(current);
      current = [];
    }
  }
  if (current.length > 0) groups.push(current);

  // Pass 2 — break up units too long to attach a single editing decision to.
  const units = groups.flatMap((group) => splitLongGroup(group, config));

  return units.map((group, index) => toSentence(group, index, config.language));
}

/**
 * Recursively splits an over-long group at its most natural internal break:
 * clause punctuation first, then the longest pause, then the midpoint.
 */
function splitLongGroup(
  group: TranscriptWord[],
  config: Required<Omit<SegmentationOptions, "language">> & { language?: string },
): TranscriptWord[][] {
  if (group.length <= 1) return [group];

  const duration = group[group.length - 1].end - group[0].start;
  if (duration <= config.maxSentenceDuration && group.length <= config.maxWordsPerSentence) {
    return [group];
  }

  const splitIndex = findSplitPoint(group, config.softGapSeconds);
  if (splitIndex <= 0 || splitIndex >= group.length) return [group];

  return [
    ...splitLongGroup(group.slice(0, splitIndex), config),
    ...splitLongGroup(group.slice(splitIndex), config),
  ];
}

/** Index at which to split; the returned index starts the second half. */
function findSplitPoint(group: TranscriptWord[], softGapSeconds: number): number {
  // Only consider breaks in the middle 60% — splitting one word off the end
  // produces a fragment, not a semantic unit.
  const lower = Math.max(1, Math.floor(group.length * 0.2));
  const upper = Math.min(group.length - 1, Math.ceil(group.length * 0.8));

  let clauseIndex = -1;
  let bestGap = softGapSeconds;
  let gapIndex = -1;

  for (let i = lower; i < upper; i++) {
    if (CLAUSE_PUNCTUATION.test(group[i - 1].text) && clauseIndex === -1) {
      clauseIndex = i;
    }
    const gap = group[i].start - group[i - 1].end;
    if (gap >= bestGap) {
      bestGap = gap;
      gapIndex = i;
    }
  }

  if (clauseIndex !== -1) return clauseIndex;
  if (gapIndex !== -1) return gapIndex;
  return Math.floor(group.length / 2);
}

function toSentence(
  words: TranscriptWord[],
  index: number,
  language: string,
): TranscriptSentence {
  // A sentence adopts the speaker of the majority of its words; mixed speakers
  // only survive here when speaker splitting is disabled.
  const speakerCounts = new Map<string, number>();
  for (const word of words) {
    if (!word.speakerId) continue;
    speakerCounts.set(word.speakerId, (speakerCounts.get(word.speakerId) ?? 0) + 1);
  }
  const speakerId = [...speakerCounts.entries()].sort((a, b) => b[1] - a[1])[0]?.[0];

  return {
    id: sequentialId("sentence", index),
    text: words.map((w) => w.text).join(" ").replace(/\s+/g, " ").trim(),
    start: roundTime(words[0].start),
    end: roundTime(words[words.length - 1].end),
    wordIds: words.map((w) => w.id),
    speakerId,
    language,
  };
}
