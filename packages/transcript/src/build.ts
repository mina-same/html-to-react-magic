import { newId } from "@engine/shared";
import { detectTextDirection, normalizeWords, type NormalizationOptions } from "./normalization.js";
import { segmentSentences, type SegmentationOptions } from "./segmentation.js";
import type { RawTranscriptWord, TranscriptDocument } from "./types.js";

/**
 * Assembles a `TranscriptDocument` from raw provider words.
 *
 * Provider adapters call this rather than constructing documents themselves,
 * so every provider produces identically normalized and segmented output.
 */

export interface BuildTranscriptInput {
  projectId: string;
  words: RawTranscriptWord[];
  duration: number;
  language: string;
  provider: string;
  model?: string;
  /** Fixed timestamp; supply one to keep golden fixtures reproducible. */
  createdAt?: string;
  transcriptId?: string;
  normalization?: Omit<NormalizationOptions, "duration">;
  segmentation?: Omit<SegmentationOptions, "language">;
}

export interface BuildTranscriptResult {
  transcript: TranscriptDocument;
  repairs: Record<string, number>;
}

export function buildTranscript(input: BuildTranscriptInput): BuildTranscriptResult {
  const { words, repairs } = normalizeWords(input.words, {
    ...input.normalization,
    duration: input.duration,
  });

  const sentences = segmentSentences(words, {
    ...input.segmentation,
    language: input.language,
  });

  const transcript: TranscriptDocument = {
    id: input.transcriptId ?? newId("transcript"),
    projectId: input.projectId,
    language: input.language,
    textDirection: detectTextDirection(words),
    duration: input.duration,
    words,
    sentences,
    provider: input.provider,
    model: input.model,
    createdAt: input.createdAt ?? new Date().toISOString(),
  };

  return { transcript, repairs };
}
