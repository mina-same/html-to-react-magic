import { EditingError, logger, looseEquals, newId } from "@engine/shared";
import type { TranscriptDocument } from "@engine/transcript";
import {
  extractJson,
  type LLMProvider,
} from "./llm-provider.js";
import {
  buildSemanticAnalysisPrompt,
  SEMANTIC_ANALYSIS_PROMPT_VERSION,
  SEMANTIC_ANALYSIS_SYSTEM,
} from "./prompts/semantic-analysis.v1.js";
import { sanitizeSemanticResponse } from "./sanitize.js";
import {
  neutralAnalysis,
  SemanticAnalysisResponseSchema,
  SentenceAnalysisSchema,
  type SemanticAnalysisDocument,
  type SentenceAnalysis,
} from "./semantic-schema.js";

/**
 * Semantic analysis runner — Step A of the two-step AI design (§18.1).
 *
 * The model's output is never trusted. Every response is parsed, validated per
 * sentence, and reconciled against the real transcript. Anything invalid
 * degrades to a neutral analysis for that sentence rather than failing the
 * project: a sentence we failed to understand simply gets no treatment, which
 * is an acceptable edit.
 */

export interface AnalyzeTranscriptOptions {
  provider: LLMProvider;
  transcript: TranscriptDocument;
  /**
   * Sentences per request. Long transcripts are split so one malformed
   * response cannot cost the whole analysis, and so requests stay well inside
   * output-token limits.
   */
  batchSize?: number;
  /** Attempts per batch before falling back to neutral (§18.3). */
  maxRepairAttempts?: number;
  runId?: string;
}

export interface AnalyzeTranscriptResult {
  analysis: SemanticAnalysisDocument;
  stats: {
    sentences: number;
    analysed: number;
    /** Sentences that fell back to neutral after failed repair. */
    degraded: number;
    repairAttempts: number;
    invalidEmphasisWords: number;
    inputTokens: number;
    outputTokens: number;
  };
}

const DEFAULT_BATCH_SIZE = 25;
const DEFAULT_MAX_REPAIRS = 1;

export async function analyzeTranscript(
  options: AnalyzeTranscriptOptions,
): Promise<AnalyzeTranscriptResult> {
  const { provider, transcript } = options;
  const batchSize = options.batchSize ?? DEFAULT_BATCH_SIZE;
  const maxRepairs = options.maxRepairAttempts ?? DEFAULT_MAX_REPAIRS;
  const runId = options.runId ?? newId("run");

  const log = logger.child({
    projectId: transcript.projectId,
    runId,
    stage: "semantic_analysis",
    promptVersion: SEMANTIC_ANALYSIS_PROMPT_VERSION,
  });

  if (transcript.sentences.length === 0) {
    return {
      analysis: emptyDocument(transcript, provider.name, runId),
      stats: blankStats(),
    };
  }

  const stats = blankStats();
  stats.sentences = transcript.sentences.length;

  const byId = new Map<string, SentenceAnalysis>();
  let model = provider.name;

  for (let i = 0; i < transcript.sentences.length; i += batchSize) {
    const batch = transcript.sentences.slice(i, i + batchSize);
    const { analyses, attempts, usedModel, usage } = await analyzeBatch({
      provider,
      language: transcript.language,
      batch,
      maxRepairs,
      log,
    });

    model = usedModel;
    // `attempts` counts every request including the first, so a clean batch
    // reports 1. Only the retries are repairs.
    stats.repairAttempts += Math.max(0, attempts - 1);
    stats.inputTokens += usage.inputTokens ?? 0;
    stats.outputTokens += usage.outputTokens ?? 0;

    for (const analysis of analyses) byId.set(analysis.sentenceId, analysis);
  }

  // Reconcile against the transcript: every sentence gets exactly one entry, in
  // transcript order, and emphasis words the model invented are dropped.
  const wordsById = new Map(transcript.words.map((word) => [word.id, word]));

  const sentences = transcript.sentences.map((sentence) => {
    const analysis = byId.get(sentence.id);
    if (!analysis) {
      stats.degraded++;
      return neutralAnalysis(sentence.id);
    }
    stats.analysed++;

    const sentenceWords = sentence.wordIds
      .map((id) => wordsById.get(id))
      .filter((word): word is NonNullable<typeof word> => word !== undefined);

    const { emphasisWords, dropped } = reconcileEmphasisWords(
      analysis.emphasisWords,
      sentenceWords,
    );
    stats.invalidEmphasisWords += dropped;

    return { ...analysis, emphasisWords };
  });

  log.info("semantic_analysis.completed", {
    analysed: stats.analysed,
    degraded: stats.degraded,
    repairAttempts: stats.repairAttempts,
    invalidEmphasisWords: stats.invalidEmphasisWords,
    inputTokens: stats.inputTokens,
    outputTokens: stats.outputTokens,
  });

  return {
    analysis: {
      transcriptId: transcript.id,
      promptVersion: SEMANTIC_ANALYSIS_PROMPT_VERSION,
      model,
      runId,
      createdAt: new Date().toISOString(),
      sentences,
    },
    stats,
  };
}

// ─── Batch handling ──────────────────────────────────────────────────────────

interface BatchInput {
  provider: LLMProvider;
  language: string;
  batch: TranscriptDocument["sentences"];
  maxRepairs: number;
  log: ReturnType<typeof logger.child>;
}

async function analyzeBatch(input: BatchInput): Promise<{
  analyses: SentenceAnalysis[];
  attempts: number;
  usedModel: string;
  usage: { inputTokens?: number; outputTokens?: number };
}> {
  const { provider, language, batch, maxRepairs, log } = input;

  let attempts = 0;
  let lastError = "";
  let usedModel = provider.name;
  const usage = { inputTokens: 0, outputTokens: 0 };

  for (let attempt = 0; attempt <= maxRepairs; attempt++) {
    attempts++;
    try {
      const user =
        attempt === 0
          ? buildSemanticAnalysisPrompt({
              language,
              sentences: batch.map((s) => ({
                id: s.id,
                text: s.text,
                start: s.start,
                end: s.end,
              })),
            })
          : // Repair turn: send back only what failed, with the reason (§18.3).
            `Your previous response was rejected: ${lastError}

Return corrected JSON only, for exactly these sentences:
${batch.map((s) => `${s.id} ${s.text}`).join("\n")}`;

      const response = await provider.complete({
        system: SEMANTIC_ANALYSIS_SYSTEM,
        user,
        promptVersion: SEMANTIC_ANALYSIS_PROMPT_VERSION,
        json: true,
        temperature: 0.2,
      });

      usedModel = response.model;
      usage.inputTokens += response.usage?.inputTokens ?? 0;
      usage.outputTokens += response.usage?.outputTokens ?? 0;

      // Normalizes near-miss enum spelling (formatting slips, sentiment/emotion
      // mixups — see sanitize.ts) before either validation attempt, so a
      // cosmetic mismatch doesn't discard an otherwise-correct reading.
      const sanitized = sanitizeSemanticResponse(extractJson(response.text));
      const parsed = SemanticAnalysisResponseSchema.safeParse(sanitized);
      if (!parsed.success) {
        // Salvage whatever individual sentences did validate rather than
        // discarding a response because one entry was malformed.
        const salvaged = salvageSentences(sanitized);
        if (salvaged.length > 0) {
          log.warn("semantic_analysis.partial", {
            salvaged: salvaged.length,
            expected: batch.length,
          });
          return { analyses: salvaged, attempts, usedModel, usage };
        }
        lastError = parsed.error.issues
          .slice(0, 5)
          .map((i) => `${i.path.join(".")}: ${i.message}`)
          .join("; ");
        continue;
      }

      return { analyses: parsed.data.sentences, attempts, usedModel, usage };
    } catch (error) {
      lastError = error instanceof Error ? error.message : String(error);
      log.warn("semantic_analysis.attempt_failed", { attempt, error: lastError });
    }
  }

  // Give up on this batch only — the rest of the video still gets analysed.
  log.error("semantic_analysis.batch_failed", {
    sentences: batch.length,
    error: lastError,
  });
  return { analyses: [], attempts, usedModel, usage };
}

/** Pulls out any individually valid sentence entries from a malformed response. */
function salvageSentences(raw: unknown): SentenceAnalysis[] {
  const container = raw as { sentences?: unknown };
  const list = Array.isArray(container?.sentences) ? container.sentences : [];
  const out: SentenceAnalysis[] = [];
  for (const entry of list) {
    const parsed = SentenceAnalysisSchema.safeParse(entry);
    if (parsed.success) out.push(parsed.data);
  }
  return out;
}

// ─── Reconciliation ──────────────────────────────────────────────────────────

/**
 * Reconciles the model's emphasis words against the transcript's actual words.
 *
 * Two jobs, both essential:
 *
 *  - **Drop inventions.** Models paraphrase and translate despite instructions.
 *    A highlight referencing a word the transcript lacks can never be rendered.
 *  - **Return the transcript's spelling.** The planner matches emphasis words
 *    against `word.normalizedText`, so returning the model's spelling would
 *    silently fail to match even when the word is genuinely present.
 *
 * Matching is loose enough to survive Arabic clitics and orthographic variants
 * (`خداعوك` against `وبيخدعوك`), which exact comparison discarded.
 */
export function reconcileEmphasisWords(
  candidates: string[],
  sentenceWords: Array<{ normalizedText: string }>,
): { emphasisWords: string[]; dropped: number } {
  const kept: string[] = [];
  let dropped = 0;

  for (const candidate of candidates) {
    const match = sentenceWords.find((word) => looseEquals(candidate, word.normalizedText));
    if (match) kept.push(match.normalizedText);
    else dropped++;
  }

  return { emphasisWords: [...new Set(kept)], dropped };
}

// ─── Helpers ─────────────────────────────────────────────────────────────────

function emptyDocument(
  transcript: TranscriptDocument,
  model: string,
  runId: string,
): SemanticAnalysisDocument {
  return {
    transcriptId: transcript.id,
    promptVersion: SEMANTIC_ANALYSIS_PROMPT_VERSION,
    model,
    runId,
    createdAt: new Date().toISOString(),
    sentences: [],
  };
}

function blankStats(): AnalyzeTranscriptResult["stats"] {
  return {
    sentences: 0,
    analysed: 0,
    degraded: 0,
    repairAttempts: 0,
    invalidEmphasisWords: 0,
    inputTokens: 0,
    outputTokens: 0,
  };
}

/** Cache key for an analysis (§20): transcript identity + prompt version. */
export function analysisCacheKey(transcript: TranscriptDocument): string {
  const shape = `${transcript.id}:${transcript.words.length}:${transcript.sentences.length}`;
  return `${SEMANTIC_ANALYSIS_PROMPT_VERSION}:${shape}`;
}

export function assertAnalysisMatches(
  analysis: SemanticAnalysisDocument,
  transcript: TranscriptDocument,
): void {
  if (analysis.transcriptId !== transcript.id) {
    throw new EditingError("AI_RESPONSE_INVALID", {
      userMessage: "The saved analysis does not match this transcript.",
      technicalMessage: `analysis.transcriptId=${analysis.transcriptId} transcript.id=${transcript.id}`,
      projectId: transcript.projectId,
      stage: "semantic_analysis",
    });
  }
}
