import { matchTier } from "@engine/shared";
import { ICON_CATALOG } from "./icons.js";
import type { IconConcept, SemanticCategory } from "./types.js";

/**
 * Deterministic icon selection.
 *
 * The AI supplies meaning — categories, keywords, visual concepts. Choosing
 * which catalogue entry expresses that meaning is scoring, not judgement, so it
 * happens here in testable code rather than in a prompt. It also guarantees the
 * chosen ID exists.
 */

export interface IconSelectionInput {
  /** Semantic categories from the analysis, strongest first. */
  categories: SemanticCategory[];
  /** Keywords and visual concepts, already lowercased. */
  keywords: string[];
  /** Concepts already used in this video, to discourage repeats. */
  usedConceptIds?: string[];
}

export interface IconSelection {
  conceptId: string;
  score: number;
  /** Why this concept won — surfaced in the review UI. */
  reason: string;
}

const WEIGHTS = {
  /** An exact keyword→tag hit is the strongest signal available. */
  tagExact: 5,
  /**
   * Same word once a clitic is removed — "والتبرع" against the tag "تبرع" is
   * still "donation", not a guess, so it scores close to an exact hit rather
   * than as a weak partial match.
   */
  tagStem: 4,
  /** Substring containment: catches inflections ("businesses" vs "business"), also the weakest tier. */
  tagPartial: 2,
  /** The primary category matters more than later ones. */
  categoryPrimary: 4,
  categorySecondary: 2,
  /** Reusing a concept already seen is dull but not wrong. */
  repeatPenalty: 3,
};

/**
 * Best-matching concept, or `undefined` when nothing clears the bar.
 *
 * Returning nothing is a valid, common answer: an icon that does not match the
 * sentence is worse than no icon at all (§11.8).
 */
export function selectIcon(
  input: IconSelectionInput,
  minimumScore = 4,
): IconSelection | undefined {
  const used = new Set(input.usedConceptIds ?? []);
  const keywords = input.keywords.map((k) => k.trim()).filter(Boolean);

  let best: IconSelection | undefined;

  for (const concept of ICON_CATALOG) {
    const { score, reason } = scoreConcept(concept, input.categories, keywords);
    if (score <= 0) continue;

    const adjusted = used.has(concept.id) ? score - WEIGHTS.repeatPenalty : score;
    if (adjusted < minimumScore) continue;

    // Ties break on catalogue order, which keeps selection reproducible.
    if (!best || adjusted > best.score) {
      best = { conceptId: concept.id, score: adjusted, reason };
    }
  }

  return best;
}

function scoreConcept(
  concept: IconConcept,
  categories: SemanticCategory[],
  keywords: string[],
): { score: number; reason: string } {
  let score = 0;
  const reasons: string[] = [];

  for (const keyword of keywords) {
    for (const tag of concept.tags) {
      const tier = matchTier(keyword, tag);
      if (tier === "exact") {
        score += WEIGHTS.tagExact;
        reasons.push(`keyword "${keyword}"`);
        break;
      }
      if (tier === "stem") {
        score += WEIGHTS.tagStem;
        reasons.push(`keyword "${keyword}"`);
        break;
      }
      if (tier === "loose") {
        score += WEIGHTS.tagPartial;
        reasons.push(`keyword ~"${keyword}"`);
        break;
      }
    }
  }

  categories.forEach((category, index) => {
    if (!concept.categories.includes(category)) return;
    score += index === 0 ? WEIGHTS.categoryPrimary : WEIGHTS.categorySecondary;
    reasons.push(`category "${category}"`);
  });

  return {
    score,
    reason: reasons.length > 0 ? [...new Set(reasons)].slice(0, 3).join(", ") : "no match",
  };
}

export function conceptById(id: string): IconConcept | undefined {
  return ICON_CATALOG.find((c) => c.id === id);
}

/** Full catalogue for the review UI's icon picker. */
export function iconPickerOptions(): Array<{ id: string; label: string }> {
  return ICON_CATALOG.map((c) => ({ id: c.id, label: c.label }));
}
