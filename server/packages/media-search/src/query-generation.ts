import type { SentenceAnalysis } from "@engine/ai-engine";

/**
 * Search query generation (§11.2).
 *
 * DEVIATION FROM SPEC, STATED EXPLICITLY: §11.2 describes the AI generating
 * image queries as its own step. This reuses `visualConcepts` from the
 * semantic analysis instead of issuing a second model call for it.
 *
 * `visualConcepts` is already "a concrete, picturable phrase" by the Step-A
 * prompt's own instruction (§18.1's system prompt, rule 8) — a sentence
 * recommended for `image`/`broll` treatment necessarily has one. Asking the
 * model twice for the same information would cost a second round trip for no
 * new signal. If this ever needs true multi-angle query generation (subject +
 * mood + visual style, per §11.2), add it as a planner-side LLM call — this
 * function's output shape (an ordered list of query strings) does not change.
 */

/** Filler that carries no visual content on its own — "the thing", "a phone". */
const CONTENT_FREE_WORDS = new Set([
  "the",
  "a",
  "an",
  "this",
  "that",
  "phone",
  "person",
  "internet",
  "thing",
  "people",
  "something",
  "stuff",
  "life",
]);

/**
 * Up to 3 candidate queries, strongest first. Never returns a query with
 * fewer than two words, or one where every word is content-free filler (§11.2).
 */
export function generateImageQueries(analysis: SentenceAnalysis): string[] {
  const queries: string[] = [];

  for (const concept of analysis.visualConcepts) {
    const cleaned = concept.trim();
    if (isUsableQuery(cleaned)) queries.push(cleaned);
  }

  // Fall back to the strongest keyword, but only paired with context — a bare
  // keyword is exactly the vague-query failure mode §11.2 warns against.
  if (queries.length === 0 && analysis.keywords.length > 0) {
    const top = [...analysis.keywords].sort((a, b) => b.weight - a.weight)[0];
    const category = analysis.categories[0];
    if (category) queries.push(`${top.text} ${category.replace(/_/g, " ")}`);
  }

  return [...new Set(queries)].slice(0, 3);
}

function isUsableQuery(query: string): boolean {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  if (words.length < 2) return false;
  return words.some((w) => !CONTENT_FREE_WORDS.has(w));
}
