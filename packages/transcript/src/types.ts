import { z } from "zod";
import { TimeSchema } from "@engine/timeline-schema";

/**
 * Transcript contracts (§6.2, §6.3).
 *
 * All timestamps are seconds as floating-point values. The provider-specific
 * shape (Whisper's `{word, start, end}`, Deepgram's alternatives, …) never
 * escapes the provider adapter — everything downstream sees these types.
 */

export const TranscriptWordSchema = z.object({
  id: z.string().min(1),
  /** Original token, punctuation preserved. */
  text: z.string(),
  /** Lowercased, punctuation-stripped form used for matching and keyword lookup. */
  normalizedText: z.string(),
  start: TimeSchema,
  end: TimeSchema,
  confidence: z.number().min(0).max(1),
  speakerId: z.string().optional(),
  /** Set when confidence falls below the trust threshold (§9). */
  lowConfidence: z.boolean().default(false),
});
export type TranscriptWord = z.infer<typeof TranscriptWordSchema>;

export const TranscriptSentenceSchema = z.object({
  id: z.string().min(1),
  text: z.string(),
  start: TimeSchema,
  end: TimeSchema,
  wordIds: z.array(z.string()).min(1),
  speakerId: z.string().optional(),
  language: z.string().min(2),
});
export type TranscriptSentence = z.infer<typeof TranscriptSentenceSchema>;

export const TranscriptDocumentSchema = z.object({
  id: z.string().min(1),
  projectId: z.string().min(1),
  language: z.string().min(2),
  textDirection: z.enum(["ltr", "rtl"]),
  duration: TimeSchema,
  words: z.array(TranscriptWordSchema),
  sentences: z.array(TranscriptSentenceSchema),
  provider: z.string().min(1),
  model: z.string().optional(),
  createdAt: z.string().datetime(),
});
export type TranscriptDocument = z.infer<typeof TranscriptDocumentSchema>;

// ─── Provider interface (§2.3) ───────────────────────────────────────────────

export interface TranscriptionInput {
  projectId: string;
  /** Local path or controlled-storage URL to the extracted audio. */
  audioPath: string;
  /** Total media duration in seconds, used to clamp provider timestamps. */
  duration: number;
  /** ISO language code; omit to let the provider detect it. */
  language?: string;
  /** Domain vocabulary hint (names, jargon) to improve accuracy. */
  prompt?: string;
}

/**
 * Implemented once per vendor — Whisper, Deepgram, AssemblyAI. The rest of the
 * application depends on this interface and never on a vendor SDK.
 */
export interface TranscriptionProvider {
  readonly name: string;
  transcribe(input: TranscriptionInput): Promise<TranscriptDocument>;
}

/** Raw word as returned by a provider, before normalization. */
export interface RawTranscriptWord {
  text: string;
  /** Seconds. */
  start: number;
  end: number;
  confidence?: number;
  speakerId?: string;
}

// ─── Helpers ─────────────────────────────────────────────────────────────────

export function wordById(
  transcript: TranscriptDocument,
): ReadonlyMap<string, TranscriptWord> {
  return new Map(transcript.words.map((w) => [w.id, w]));
}

export function sentenceWords(
  transcript: TranscriptDocument,
  sentence: TranscriptSentence,
): TranscriptWord[] {
  const index = wordById(transcript);
  return sentence.wordIds
    .map((id) => index.get(id))
    .filter((w): w is TranscriptWord => w !== undefined);
}
