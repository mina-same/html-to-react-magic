import { z } from "zod";

/**
 * Semantic analysis contract (§6.4).
 *
 * This is Step A of the two-step design: the model *explains* the transcript
 * and nothing more. It does not choose assets, animations, positions or timing
 * — that is Step B, and keeping them apart is what makes a bad result
 * diagnosable. When a wrong icon appears you can tell whether the model
 * misread the sentence or the planner misapplied a correct reading.
 */

export const SemanticCategorySchema = z.enum([
  "question",
  "warning",
  "comparison",
  "number",
  "money",
  "time",
  "success",
  "failure",
  "emotion",
  "action",
  "instruction",
  "problem",
  "solution",
  "benefit",
  "objection",
  "example",
  "story",
  "quote",
  "list",
  "call_to_action",
  "transition",
  "statistic",
  "definition",
]);
export type SemanticCategory = z.infer<typeof SemanticCategorySchema>;

export const SemanticKeywordSchema = z.object({
  text: z.string().min(1),
  /** How much the sentence's meaning depends on this word. */
  weight: z.number().min(0).max(1),
});

export const DetectedNumberRefSchema = z.object({
  /** Exactly as spoken, e.g. "ninety percent". */
  rawText: z.string().min(1),
  /** Whether the figure is worth putting on screen at all. */
  importance: z.number().min(0).max(1),
});

export const SentenceAnalysisSchema = z.object({
  sentenceId: z.string().min(1),
  categories: z.array(SemanticCategorySchema).max(4).default([]),

  sentiment: z.object({
    label: z.enum(["positive", "negative", "neutral", "mixed"]),
    intensity: z.number().min(0).max(1),
  }),

  emotion: z.object({
    primary: z.enum([
      "happy",
      "sad",
      "excited",
      "fear",
      "urgent",
      "angry",
      "calm",
      "surprised",
      "neutral",
    ]),
    intensity: z.number().min(0).max(1),
  }),

  /** How much this sentence matters to the video's message. */
  importance: z.number().min(0).max(1),
  /** Delivery energy, which drives animation intensity. */
  energy: z.number().min(0).max(1),

  keywords: z.array(SemanticKeywordSchema).max(6).default([]),
  /** Concrete things that could be pictured, in plain words. */
  visualConcepts: z.array(z.string()).max(4).default([]),
  numbers: z.array(DetectedNumberRefSchema).max(4).default([]),

  /**
   * The words that carry the meaning, exactly as they appear in the transcript.
   * The planner matches these against real transcript words and discards any
   * the model invented.
   */
  emphasisWords: z.array(z.string()).max(3).default([]),

  recommendedTreatment: z
    .enum(["none", "caption_emphasis", "motion_graphic", "image", "broll", "full_screen_text"])
    .default("none"),

  confidence: z.number().min(0).max(1),
});
export type SentenceAnalysis = z.infer<typeof SentenceAnalysisSchema>;

/** What the model returns: one entry per sentence. */
export const SemanticAnalysisResponseSchema = z.object({
  sentences: z.array(SentenceAnalysisSchema),
});

export const SemanticAnalysisDocumentSchema = z.object({
  transcriptId: z.string().min(1),
  promptVersion: z.string().min(1),
  model: z.string().min(1),
  runId: z.string().min(1),
  createdAt: z.string().datetime(),
  sentences: z.array(SentenceAnalysisSchema),
});
export type SemanticAnalysisDocument = z.infer<typeof SemanticAnalysisDocumentSchema>;

/** Neutral analysis for a sentence the model skipped or returned invalid. */
export function neutralAnalysis(sentenceId: string): SentenceAnalysis {
  return {
    sentenceId,
    categories: [],
    sentiment: { label: "neutral", intensity: 0 },
    emotion: { primary: "neutral", intensity: 0 },
    importance: 0,
    energy: 0,
    keywords: [],
    visualConcepts: [],
    numbers: [],
    emphasisWords: [],
    recommendedTreatment: "none",
    confidence: 0,
  };
}
