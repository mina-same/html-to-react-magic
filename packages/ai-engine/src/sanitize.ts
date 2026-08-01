import { SemanticCategorySchema } from "./semantic-schema.js";

/**
 * Tolerant repair of a raw semantic-analysis response, applied before schema
 * validation (§18.3's "deterministic repair" principle, extended upstream to
 * cover known near-miss shapes rather than only post-parse timeline issues).
 *
 * Found via real API testing, not speculation: GPT-4o-mini reliably gets the
 * *content* right but sometimes drifts on exact enum spelling —
 * `"call to action"` instead of `"call_to_action"`, or `"urgent"` (a valid
 * *emotion*) placed in `sentiment.label` (which only accepts
 * positive/negative/neutral/mixed). Under strict validation, one bad enum
 * value fails the entire sentence and silently discards an otherwise-correct
 * reading — including, in the case that motivated this file, the one
 * sentence in a batch that recommended `broll`. This does not invent
 * anything; it only normalizes formatting and substitutes a neutral default
 * for a field the model plainly miscategorized.
 */

const VALID_CATEGORIES = new Set(SemanticCategorySchema.options as readonly string[]);
const VALID_SENTIMENT_LABELS = new Set(["positive", "negative", "neutral", "mixed"]);
const VALID_EMOTIONS = new Set([
  "happy",
  "sad",
  "excited",
  "fear",
  "urgent",
  "angry",
  "calm",
  "surprised",
  "neutral",
]);

function normalizeToken(value: unknown): string | undefined {
  return typeof value === "string" ? value.trim().toLowerCase().replace(/[\s-]+/g, "_") : undefined;
}

function sanitizeSentence(raw: unknown): unknown {
  if (!raw || typeof raw !== "object") return raw;
  const sentence = raw as Record<string, unknown>;
  const out: Record<string, unknown> = { ...sentence };

  if (Array.isArray(sentence.categories)) {
    // Normalize spelling, then drop anything still unrecognized rather than
    // failing the sentence over it — a category the model invents is no
    // worse than one it simply omits.
    out.categories = sentence.categories
      .map(normalizeToken)
      .filter((c): c is string => c !== undefined && VALID_CATEGORIES.has(c));
  }

  if (sentence.sentiment && typeof sentence.sentiment === "object") {
    const label = normalizeToken((sentence.sentiment as Record<string, unknown>).label);
    out.sentiment = {
      ...sentence.sentiment,
      label: label && VALID_SENTIMENT_LABELS.has(label) ? label : "neutral",
    };
  }

  if (sentence.emotion && typeof sentence.emotion === "object") {
    const primary = normalizeToken((sentence.emotion as Record<string, unknown>).primary);
    out.emotion = {
      ...sentence.emotion,
      primary: primary && VALID_EMOTIONS.has(primary) ? primary : "neutral",
    };
  }

  return out;
}

/** Applies `sanitizeSentence` to every entry of a `{ sentences: [...] }` response. */
export function sanitizeSemanticResponse(raw: unknown): unknown {
  if (!raw || typeof raw !== "object") return raw;
  const response = raw as Record<string, unknown>;
  if (!Array.isArray(response.sentences)) return raw;
  return { ...response, sentences: response.sentences.map(sanitizeSentence) };
}
