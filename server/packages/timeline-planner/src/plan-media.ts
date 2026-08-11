import { roundTime, sequentialId } from "@engine/shared";
import type { SemanticAnalysisDocument } from "@engine/ai-engine";
import {
  MediaUsageTracker,
  generateImageQueries,
  rankImages,
  rankVideos,
  selectClipSegment,
  selectVideoFile,
  type ImageSearchProvider,
  type ImageSearchResult,
  type MediaDownloader,
  type Orientation,
  type VideoSearchProvider,
  type VideoSearchResult,
} from "@engine/media-search";
import {
  STANDARD_TRACKS,
  type ImageLayout,
  type TimelineDocument,
  type TimelineEvent,
  type VideoLayout,
} from "@engine/timeline-schema";
import type { TranscriptDocument } from "@engine/transcript";
import {
  DEFAULT_SCORE_THRESHOLD,
  rankOpportunities,
  scoreOpportunity,
  type Opportunity,
  type OpportunityKind,
} from "./scoring.js";

/**
 * Image and B-roll planning (§11, §12) — Step B for stock media.
 *
 * Runs as a separate pass from `planMotionGraphics` because it is the only
 * part of planning that touches the network. Scoring and acceptance are still
 * synchronous and deterministic; only the "does a suitable asset actually
 * exist" question requires a real search.
 *
 * This pass does not coordinate live with `planMotionGraphics`'s picks beyond
 * the `claimedSentenceIds` it is given — any remaining overlap (e.g. an image
 * landing too close to a `number` event from the other pass) is resolved by
 * `repairTimeline`, which already runs on the combined event set in
 * `generateTimeline`. That division of labour — planners propose, repair and
 * validation enforce — is the same one the rest of the engine uses (§18.2).
 */

export interface PlanMediaOptions {
  timeline: TimelineDocument;
  transcript: TranscriptDocument;
  analysis: SemanticAnalysisDocument;
  downloader: MediaDownloader;
  /** Omit to disable image search entirely. */
  imageProvider?: ImageSearchProvider;
  /** Omit to disable B-roll search entirely. */
  videoProvider?: VideoSearchProvider;
  /** Sentences already used by another pass (e.g. `planMotionGraphics`). */
  claimedSentenceIds?: ReadonlySet<string>;
  scoreThreshold?: number;
  maxEventsPerMinute?: number;
}

export interface PlanMediaResult {
  events: TimelineEvent[];
  opportunities: Array<Opportunity & { accepted: boolean; rejectedReason?: string }>;
}

const MIN_EVENT_SECONDS = 2.5;
const MAX_EVENT_SECONDS = 5;
const SEARCH_PER_PAGE = 8;

export async function planMediaEvents(options: PlanMediaOptions): Promise<PlanMediaResult> {
  const { timeline, transcript, analysis, downloader } = options;
  const threshold = options.scoreThreshold ?? DEFAULT_SCORE_THRESHOLD;
  const claimed = options.claimedSentenceIds ?? new Set<string>();
  const limits = timeline.style.limits;

  const maxEvents = Math.max(
    1,
    Math.round(
      ((options.maxEventsPerMinute ?? limits.maxMajorEventsPerMinute) * timeline.metadata.duration) /
        60,
    ),
  );

  const analysisById = new Map(analysis.sentences.map((a) => [a.sentenceId, a]));
  const targetOrientation = orientationFromAspectRatio(timeline.metadata.aspectRatio);

  // ─── Candidates (sync, no network) ────────────────────────────────────────

  const candidates: Opportunity[] = [];
  let lastMajorEnd = -Infinity;
  const usage: Record<"image" | "broll", number> = { image: 0, broll: 0 };
  const mediaKinds = ["image", "broll"] as const;

  for (const sentence of transcript.sentences) {
    if (claimed.has(sentence.id)) continue;
    const sentenceAnalysis = analysisById.get(sentence.id);
    if (!sentenceAnalysis) continue;

    for (const kind of mediaKinds) {
      const provider = kind === "image" ? options.imageProvider : options.videoProvider;
      if (!provider) continue;
      if (sentenceAnalysis.recommendedTreatment !== kind) continue;
      if (generateImageQueries(sentenceAnalysis).length === 0) continue;

      const { score, rationale } = scoreOpportunity(kind, sentenceAnalysis, {
        secondsSinceLastMajor: Number.isFinite(lastMajorEnd) ? sentence.start - lastMajorEnd : 30,
        timesUsed: usage[kind],
        repeatedConcept: false,
      });

      candidates.push({
        kind,
        sentenceId: sentence.id,
        start: sentence.start,
        end: sentence.end,
        score,
        rationale,
        analysis: sentenceAnalysis,
      });
    }
  }

  // ─── Accept in score order, fetching real media only for accepted slots ───

  const ranked = rankOpportunities(candidates);
  const decisions: PlanMediaResult["opportunities"] = [];
  const events: TimelineEvent[] = [];
  const takenSentences = new Set<string>();
  const tracker = new MediaUsageTracker();
  let counter = 0;

  for (const opportunity of ranked) {
    const reject = (reason: string) =>
      decisions.push({ ...opportunity, accepted: false, rejectedReason: reason });

    if (opportunity.score < threshold) {
      reject(`score ${opportunity.score} below threshold ${threshold}`);
      continue;
    }
    if (events.length >= maxEvents) {
      reject("event budget for this video is full");
      continue;
    }
    if (takenSentences.has(opportunity.sentenceId)) {
      reject("sentence already has a treatment");
      continue;
    }
    const tooClose = events.some(
      (e) =>
        opportunity.start < e.end + limits.minimumRestDuration &&
        opportunity.end > e.start - limits.minimumRestDuration,
    );
    if (tooClose) {
      reject("too close to another overlay from this pass");
      continue;
    }

    const eventDuration = clampEventDuration(opportunity.end - opportunity.start);
    const start = roundTime(opportunity.start);
    const end = roundTime(Math.min(start + eventDuration, timeline.metadata.duration));
    if (end <= start) {
      reject("no room left in the timeline for this event");
      continue;
    }

    let built: TimelineEvent | undefined;
    try {
      if (opportunity.kind === "image") {
        built = await tryBuildImageEvent({
          opportunity,
          start,
          end,
          index: counter,
          provider: options.imageProvider!,
          downloader,
          targetOrientation,
          tracker,
        });
      } else {
        built = await tryBuildVideoEvent({
          opportunity,
          start,
          end,
          index: counter,
          provider: options.videoProvider!,
          downloader,
          targetOrientation,
          targetWidth: timeline.metadata.width,
          targetHeight: timeline.metadata.height,
          tracker,
        });
      }
    } catch {
      // A network/download failure loses this opportunity, not the project
      // (§19: optional stages must not fail the pipeline). §11.8: no image
      // beats a misleading one, so this is a drop, not a fallback.
      built = undefined;
    }

    if (!built) {
      reject("no suitable media found");
      continue;
    }

    events.push(built);
    takenSentences.add(opportunity.sentenceId);
    usage[opportunity.kind as "image" | "broll"]++;
    lastMajorEnd = Math.max(lastMajorEnd, built.end);
    counter++;
    decisions.push({ ...opportunity, accepted: true });
  }

  events.sort((a, b) => a.start - b.start || a.id.localeCompare(b.id));
  return { events, opportunities: decisions };
}

// ─── Image ───────────────────────────────────────────────────────────────────

interface BuildImageInput {
  opportunity: Opportunity;
  start: number;
  end: number;
  index: number;
  provider: ImageSearchProvider;
  downloader: MediaDownloader;
  targetOrientation: Orientation;
  tracker: MediaUsageTracker;
}

async function tryBuildImageEvent(input: BuildImageInput): Promise<TimelineEvent | undefined> {
  const { opportunity, provider, targetOrientation, tracker } = input;
  const queries = generateImageQueries(opportunity.analysis);

  for (const query of queries) {
    if (tracker.hasUsedQuery(query)) continue;

    let results: ImageSearchResult[];
    try {
      results = await provider.search(query, {
        orientation: targetOrientation,
        perPage: SEARCH_PER_PAGE,
      });
    } catch {
      continue; // try the next query rather than failing the sentence outright
    }
    if (results.length === 0) continue;

    const ranked = rankImages(results, {
      query,
      targetOrientation,
      usedProviderAssetIds: tracker.usedAssetIdSet,
    });
    const best = ranked.find((r) => r.score > 0.2);
    if (!best) continue;

    const { localUrl } = await input.downloader.downloadImage(best.result);
    tracker.recordAsset(best.result.providerAssetId);
    tracker.recordQuery(query);

    return {
      id: `${sequentialId("event", input.index)}_image`,
      type: "image",
      start: input.start,
      end: input.end,
      trackId: STANDARD_TRACKS.visualMedia,
      zIndex: 20,
      enabled: true,
      asset: {
        provider: best.result.provider,
        providerAssetId: best.result.providerAssetId,
        url: best.result.sourcePageUrl,
        localUrl,
        license: best.result.license,
        attribution: best.result.photographer,
      },
      // Picture-in-picture keeps the speaker visible, which is the safer
      // default absent a real signal for when full-screen suits the shot
      // better (§11.5 lists 9 layouts; choosing among them well needs the
      // same vision analysis the ranking weights above are missing).
      layout: "picture_in_picture" satisfies ImageLayout,
      animation: { enter: "fade", exit: "fade", idle: "slow_zoom" },
      sourceSentenceId: opportunity.sentenceId,
      confidence: opportunity.analysis.confidence,
      priority: 60,
      generatedBy: "ai",
      metadata: { score: opportunity.score, rationale: opportunity.rationale, query },
    };
  }

  return undefined;
}

// ─── Video (B-roll) ──────────────────────────────────────────────────────────

interface BuildVideoInput {
  opportunity: Opportunity;
  start: number;
  end: number;
  index: number;
  provider: VideoSearchProvider;
  downloader: MediaDownloader;
  targetOrientation: Orientation;
  targetWidth: number;
  targetHeight: number;
  tracker: MediaUsageTracker;
}

async function tryBuildVideoEvent(input: BuildVideoInput): Promise<TimelineEvent | undefined> {
  const { opportunity, provider, targetOrientation, tracker } = input;
  const queries = generateImageQueries(opportunity.analysis); // same "concrete, picturable phrase" signal
  const neededDuration = input.end - input.start;

  for (const query of queries) {
    if (tracker.hasUsedQuery(query)) continue;

    let results: VideoSearchResult[];
    try {
      results = await provider.search(query, {
        orientation: targetOrientation,
        perPage: SEARCH_PER_PAGE,
      });
    } catch {
      continue;
    }
    if (results.length === 0) continue;

    const ranked = rankVideos(results, {
      query,
      targetOrientation,
      minDuration: neededDuration,
      usedProviderAssetIds: tracker.usedAssetIdSet,
    });
    const best = ranked.find((r) => r.score > 0.2 && r.result.duration >= Math.min(1, neededDuration));
    if (!best) continue;

    const file = selectVideoFile(best.result.downloadOptions, input.targetWidth, input.targetHeight);
    if (!file) continue;

    const clip = selectClipSegment(best.result.duration, neededDuration);
    const { localUrl } = await input.downloader.downloadVideo(best.result, file);
    tracker.recordAsset(best.result.providerAssetId);
    tracker.recordQuery(query);

    return {
      id: `${sequentialId("event", input.index)}_video`,
      type: "video",
      start: input.start,
      end: input.end,
      trackId: STANDARD_TRACKS.visualMedia,
      zIndex: 20,
      enabled: true,
      asset: {
        provider: best.result.provider,
        providerAssetId: best.result.providerAssetId,
        url: best.result.sourcePageUrl,
        localUrl,
        license: best.result.license,
        attribution: best.result.creator,
      },
      // Full-screen is the spec's default for a clear visual concept (§12.6);
      // preserving the speaker via picture-in-picture needs a signal for
      // "this moment still needs the speaker's face," which is future work.
      layout: "full_screen" satisfies VideoLayout,
      animation: { enter: "fade", exit: "fade" },
      clipStart: roundTime(clip.start),
      clipEnd: roundTime(clip.end),
      // Speaker audio must never be interrupted by stock footage (§12.5).
      stockAudioVolume: 0,
      sourceSentenceId: opportunity.sentenceId,
      confidence: opportunity.analysis.confidence,
      priority: 60,
      generatedBy: "ai",
      metadata: { score: opportunity.score, rationale: opportunity.rationale, query },
    };
  }

  return undefined;
}

// ─── Helpers ─────────────────────────────────────────────────────────────────

function clampEventDuration(sentenceDuration: number): number {
  if (sentenceDuration >= MIN_EVENT_SECONDS) {
    return Math.min(sentenceDuration, MAX_EVENT_SECONDS);
  }
  return sentenceDuration;
}

function orientationFromAspectRatio(aspectRatio: TimelineDocument["metadata"]["aspectRatio"]): Orientation {
  if (aspectRatio === "9:16") return "portrait";
  if (aspectRatio === "16:9") return "landscape";
  return "square";
}
