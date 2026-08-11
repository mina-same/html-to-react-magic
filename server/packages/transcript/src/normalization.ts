import { clamp, roundTime, sequentialId } from "@engine/shared";
import type { RawTranscriptWord, TranscriptWord } from "./types.js";

/**
 * Transcript normalization (§9).
 *
 * Speech-to-text output is routinely malformed: zero-length words, timestamps
 * that run backwards or overlap, tokens split mid-word across chunk
 * boundaries, timestamps past the end of the media. Everything downstream —
 * caption paging, word highlighting, semantic analysis — assumes a clean,
 * strictly ordered word list, so this is where that guarantee is established.
 */

export interface NormalizationOptions {
  /** Media duration in seconds; timestamps are clamped to it. */
  duration: number;
  /** Words below this confidence are flagged rather than dropped. */
  lowConfidenceThreshold?: number;
  /** Shortest permitted word duration, in seconds. */
  minWordDuration?: number;
  /** Confidence assumed when a provider reports none (Whisper does not). */
  defaultConfidence?: number;
}

export interface NormalizationResult {
  words: TranscriptWord[];
  /** Counts per repair kind, surfaced in logs to track provider quality. */
  repairs: Record<string, number>;
}

const DEFAULTS = {
  lowConfidenceThreshold: 0.5,
  minWordDuration: 0.04,
  defaultConfidence: 0.9,
};

/** Strips punctuation and case for matching; keeps Arabic and Latin letters. */
export function normalizeText(text: string): string {
  return text
    .toLowerCase()
    .replace(/[.,!?;:"'`«»…—–\-()[\]{}]/g, "")
    .replace(/[؛؟،۔]/g, "") // Arabic punctuation
    .trim();
}

export function normalizeWords(
  raw: RawTranscriptWord[],
  options: NormalizationOptions,
): NormalizationResult {
  const config = { ...DEFAULTS, ...options };
  const repairs: Record<string, number> = {};
  const count = (key: string) => {
    repairs[key] = (repairs[key] ?? 0) + 1;
  };

  // 1. Drop structurally unusable tokens outright.
  const usable = raw.filter((word) => {
    if (!word.text || word.text.trim().length === 0) {
      count("empty_text");
      return false;
    }
    if (!Number.isFinite(word.start) || !Number.isFinite(word.end)) {
      count("non_finite_timestamp");
      return false;
    }
    if (word.start < 0) {
      count("negative_start");
      return false;
    }
    if (word.start >= config.duration) {
      count("starts_past_media_end");
      return false;
    }
    return true;
  });

  // 2. Sort chronologically. Providers usually emit ordered words, but chunked
  //    transcription merges several responses and order is not guaranteed.
  const sorted = [...usable].sort((a, b) => a.start - b.start || a.end - b.end);

  // 3. Repair timings in a single forward pass. Each word is pushed to start no
  //    earlier than the previous word ended, which removes overlaps without
  //    ever reordering the transcript.
  const words: TranscriptWord[] = [];
  let previousEnd = 0;

  for (const word of sorted) {
    let start = Math.max(word.start, previousEnd);

    if (word.start < previousEnd) count("overlapping_timestamps");
    if (start >= config.duration) {
      count("pushed_past_media_end");
      continue;
    }

    let end = word.end;
    if (end <= start) {
      end = start + config.minWordDuration;
      count("non_positive_duration");
    }
    if (end - start < config.minWordDuration) {
      end = start + config.minWordDuration;
      count("below_min_duration");
    }
    if (end > config.duration) {
      end = config.duration;
      count("clamped_to_media_end");
      // Clamping can invert a word that started within a frame of the end.
      if (end <= start) {
        start = Math.max(0, end - config.minWordDuration);
      }
    }
    if (end <= start) {
      count("unrecoverable_range");
      continue;
    }

    const confidence = clamp(word.confidence ?? config.defaultConfidence, 0, 1);
    const text = word.text.trim();

    words.push({
      id: sequentialId("word", words.length),
      text,
      normalizedText: normalizeText(text),
      start: roundTime(start),
      end: roundTime(end),
      confidence,
      speakerId: word.speakerId,
      lowConfidence: confidence < config.lowConfidenceThreshold,
    });

    previousEnd = end;
  }

  return { words, repairs };
}

/**
 * Merges words from separately transcribed audio chunks.
 *
 * Chunk boundaries commonly duplicate a word, because each request is given
 * the tail of the previous transcript as a prompt. A duplicate is a word with
 * the same normalized text starting within `toleranceSeconds` of its
 * predecessor.
 */
export function mergeChunkedWords(
  chunks: RawTranscriptWord[][],
  toleranceSeconds = 0.25,
): RawTranscriptWord[] {
  const merged = chunks.flat().sort((a, b) => a.start - b.start);
  const out: RawTranscriptWord[] = [];

  for (const word of merged) {
    const previous = out[out.length - 1];
    const isDuplicate =
      previous !== undefined &&
      normalizeText(previous.text) === normalizeText(word.text) &&
      Math.abs(word.start - previous.start) < toleranceSeconds;
    if (!isDuplicate) out.push(word);
  }

  return out;
}

/** Detects script direction from the words themselves (§9 RTL support). */
export function detectTextDirection(words: Array<{ text: string }>): "ltr" | "rtl" {
  const rtl = /[֐-׿؀-ۿ܀-ݏݐ-ݿࢠ-ࣿﭐ-﷿ﹰ-﻿]/;
  let rtlCount = 0;
  let letterCount = 0;
  for (const word of words) {
    for (const char of word.text) {
      if (/\p{L}/u.test(char)) {
        letterCount++;
        if (rtl.test(char)) rtlCount++;
      }
    }
  }
  return letterCount > 0 && rtlCount / letterCount > 0.3 ? "rtl" : "ltr";
}
