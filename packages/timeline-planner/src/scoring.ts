import type { SentenceAnalysis } from "@engine/ai-engine";

/**
 * Editing-opportunity scoring (§10.2).
 *
 * Not every sentence deserves an event. This turns the model's understanding
 * into a single comparable number, so the planner can take the strongest few
 * opportunities and drop the rest — which is the difference between a video
 * that looks edited and one that looks decorated.
 */

export type OpportunityKind =
  | "caption_emphasis"
  | "icon"
  | "number"
  | "full_screen_text"
  | "image"
  | "broll";

export interface Opportunity {
  kind: OpportunityKind;
  sentenceId: string;
  start: number;
  end: number;
  score: number;
  /** Human-readable justification, shown in the review UI. */
  rationale: string;
  analysis: SentenceAnalysis;
}

export interface ScoringContext {
  /** Seconds since the last major event ended; large means the viewer is rested. */
  secondsSinceLastMajor: number;
  /** Times this treatment has already been used in the video. */
  timesUsed: number;
  /** Concepts already used, to penalise saying the same thing twice. */
  repeatedConcept: boolean;
}

/**
 * Baseline worth of each treatment, mirroring the §8.4 priority ladder.
 *
 * Without this, two treatments competing for the same sentence tie on the
 * sentence's own signal and the winner is decided by evaluation order — which
 * let a decorative icon beat a headline statistic.
 */
export const KIND_BASE_SCORE: Record<OpportunityKind, number> = {
  full_screen_text: 18,
  number: 14,
  image: 10,
  broll: 10,
  caption_emphasis: 8,
  icon: 0,
};

export const SCORING_WEIGHTS = {
  importance: 40,
  emotionalIntensity: 15,
  energy: 10,
  confidence: 15,
  /** Bonus when the model explicitly recommended this treatment. */
  treatmentMatch: 20,
  /** Rest earns back attention; a crowded stretch spends it. */
  restBonusPerSecond: 2,
  maxRestBonus: 14,
  densityPenaltyPerUse: 1.5,
  repetitionPenalty: 12,
  ambiguityPenalty: 25,
};

/** Minimum score an opportunity must reach to become an event. */
export const DEFAULT_SCORE_THRESHOLD = 55;

export function scoreOpportunity(
  kind: OpportunityKind,
  analysis: SentenceAnalysis,
  context: ScoringContext,
): { score: number; rationale: string } {
  const reasons: string[] = [];
  let score = KIND_BASE_SCORE[kind];

  score += analysis.importance * SCORING_WEIGHTS.importance;
  if (analysis.importance >= 0.7) reasons.push("high importance");

  score += analysis.emotion.intensity * SCORING_WEIGHTS.emotionalIntensity;
  if (analysis.emotion.intensity >= 0.6) reasons.push(`${analysis.emotion.primary} tone`);

  score += analysis.energy * SCORING_WEIGHTS.energy;
  score += analysis.confidence * SCORING_WEIGHTS.confidence;

  if (matchesTreatment(kind, analysis.recommendedTreatment)) {
    score += SCORING_WEIGHTS.treatmentMatch;
    reasons.push(`recommended ${analysis.recommendedTreatment}`);
  }

  // Visual rest: a viewer who has not seen an overlay recently has attention to
  // spend, so an opportunity is worth more.
  const restBonus = Math.min(
    context.secondsSinceLastMajor * SCORING_WEIGHTS.restBonusPerSecond,
    SCORING_WEIGHTS.maxRestBonus,
  );
  score += restBonus;
  if (restBonus >= SCORING_WEIGHTS.maxRestBonus) reasons.push("well rested");

  // Density: every prior use of this treatment makes the next one weaker.
  const densityPenalty = context.timesUsed * SCORING_WEIGHTS.densityPenaltyPerUse;
  score -= densityPenalty;

  if (context.repeatedConcept) {
    score -= SCORING_WEIGHTS.repetitionPenalty;
    reasons.push("concept already shown");
  }

  // A low-confidence reading is a bad basis for a visible decision.
  if (analysis.confidence < 0.5) {
    score -= SCORING_WEIGHTS.ambiguityPenalty;
    reasons.push("low confidence");
  }

  return {
    score: Math.round(score),
    rationale: reasons.length > 0 ? reasons.join(", ") : "moderate signal",
  };
}

function matchesTreatment(kind: OpportunityKind, treatment: string): boolean {
  switch (kind) {
    case "caption_emphasis":
      return treatment === "caption_emphasis";
    case "icon":
      return treatment === "motion_graphic";
    case "number":
      return treatment === "motion_graphic" || treatment === "full_screen_text";
    case "full_screen_text":
      return treatment === "full_screen_text";
    case "image":
      return treatment === "image";
    case "broll":
      return treatment === "broll";
  }
}

/** Highest score first; ties broken by time so ordering is reproducible. */
export function rankOpportunities(opportunities: Opportunity[]): Opportunity[] {
  return [...opportunities].sort(
    (a, b) => b.score - a.score || a.start - b.start || a.sentenceId.localeCompare(b.sentenceId),
  );
}
