import type { ImageSearchResult, Orientation, VideoSearchResult } from "./types.js";

/**
 * Candidate ranking (§11.3, §12.3).
 *
 * Scored only from signals the provider actually returns. The full spec
 * weighting includes composition simplicity, face suitability, brand
 * compatibility and text-safe space — all of which need a vision model to
 * evaluate the pixels themselves. Nothing here does that yet, so those
 * weights are simply absent rather than filled with a constant or a guess;
 * a fake score would be worse than an honestly incomplete one. Add them here
 * if/when Milestone 4 gains an image-analysis step.
 */

export interface RankedResult<T> {
  result: T;
  score: number;
  breakdown: Record<string, number>;
}

const IMAGE_WEIGHTS = {
  relevance: 0.5,
  orientation: 0.3,
  resolution: 0.1,
  novelty: 0.1,
};

const VIDEO_WEIGHTS = {
  relevance: 0.4,
  orientation: 0.25,
  resolution: 0.15,
  duration: 0.1,
  novelty: 0.1,
};

/** Fraction of query words that appear in the description, 0–1. */
function relevance(query: string, description: string | undefined): number {
  if (!description) return 0;
  const queryWords = new Set(query.toLowerCase().split(/\s+/).filter((w) => w.length > 2));
  if (queryWords.size === 0) return 0;
  const descWords = new Set(description.toLowerCase().split(/[\s_-]+/).filter(Boolean));
  let hits = 0;
  for (const w of queryWords) if (descWords.has(w)) hits++;
  return hits / queryWords.size;
}

function orientationScore(actual: Orientation, target: Orientation): number {
  return actual === target ? 1 : 0;
}

/** 0–1, saturating at a resolution that is already more than enough for 1080p delivery. */
function resolutionScore(width: number, height: number): number {
  const megapixels = (width * height) / 1_000_000;
  return Math.min(1, megapixels / 3);
}

export interface ImageRankingContext {
  query: string;
  targetOrientation: Orientation;
  usedProviderAssetIds?: ReadonlySet<string>;
}

export function rankImages(
  results: ImageSearchResult[],
  context: ImageRankingContext,
): RankedResult<ImageSearchResult>[] {
  const used = context.usedProviderAssetIds ?? new Set();

  const ranked = results.map((result) => {
    const breakdown = {
      relevance: relevance(context.query, result.description) * IMAGE_WEIGHTS.relevance,
      orientation:
        orientationScore(result.orientation, context.targetOrientation) * IMAGE_WEIGHTS.orientation,
      resolution: resolutionScore(result.width, result.height) * IMAGE_WEIGHTS.resolution,
      novelty: (used.has(result.providerAssetId) ? 0 : 1) * IMAGE_WEIGHTS.novelty,
    };
    return { result, score: sum(breakdown), breakdown };
  });

  return ranked.sort((a, b) => b.score - a.score);
}

export interface VideoRankingContext {
  query: string;
  targetOrientation: Orientation;
  /** Event duration the clip must fill, in seconds. */
  minDuration: number;
  usedProviderAssetIds?: ReadonlySet<string>;
}

/** Pexels doesn't populate video `tags`; the URL slug is a real, human-written description. */
function slugDescription(sourcePageUrl: string | undefined): string | undefined {
  if (!sourcePageUrl) return undefined;
  const slug = sourcePageUrl.split("/").filter(Boolean).pop();
  return slug?.replace(/-\d+$/, "").replace(/-/g, " ");
}

export function rankVideos(
  results: VideoSearchResult[],
  context: VideoRankingContext,
): RankedResult<VideoSearchResult>[] {
  const used = context.usedProviderAssetIds ?? new Set();

  const ranked = results.map((result) => {
    const durationFit = result.duration >= context.minDuration ? 1 : result.duration / context.minDuration;
    const breakdown = {
      relevance:
        relevance(context.query, slugDescription(result.sourcePageUrl)) * VIDEO_WEIGHTS.relevance,
      orientation:
        orientationScore(result.orientation, context.targetOrientation) * VIDEO_WEIGHTS.orientation,
      resolution: resolutionScore(result.width, result.height) * VIDEO_WEIGHTS.resolution,
      duration: durationFit * VIDEO_WEIGHTS.duration,
      novelty: (used.has(result.providerAssetId) ? 0 : 1) * VIDEO_WEIGHTS.novelty,
    };
    return { result, score: sum(breakdown), breakdown };
  });

  return ranked.sort((a, b) => b.score - a.score);
}

function sum(breakdown: Record<string, number>): number {
  return Object.values(breakdown).reduce((a, b) => a + b, 0);
}
