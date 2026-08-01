import { describe, expect, it } from "vitest";
import { DEFAULT_FEATURE_FLAGS } from "@engine/shared";
import { neutralAnalysis, type SemanticAnalysisDocument, type SentenceAnalysis } from "@engine/ai-engine";
import type {
  ImageSearchProvider,
  ImageSearchResult,
  MediaDownloader,
  VideoSearchProvider,
  VideoSearchResult,
} from "@engine/media-search";
import { planMediaEvents } from "@engine/timeline-planner";
import { buildTimeline } from "@engine/timeline-builder";
import { validateTimeline } from "@engine/timeline-schema";
import { assetLibraryRegistries } from "@engine/asset-library";
import { makeTranscript, wordsFromText } from "../fixtures/transcripts.js";

/**
 * Planner tests for stock media (§11, §12). Providers and the downloader are
 * stubs — no network call happens in this file. `providers/pexels-provider.ts`
 * is exercised separately, against the live API, in the manual verification
 * described in docs/testing.md.
 */

const VIDEO_URL = "storage://projects/project_test/source/video.mp4";

function timelineFor(text: string, duration = 30) {
  const transcript = makeTranscript(wordsFromText(text), { duration });
  const { timeline } = buildTimeline({
    projectId: "project_test",
    transcript,
    videoUrl: VIDEO_URL,
    duration,
    fps: 30,
    width: 1080,
    height: 1920,
    createdAt: "2024-01-01T00:00:00.000Z",
    runId: "run_test",
    featureFlags: DEFAULT_FEATURE_FLAGS,
  });
  return { timeline, transcript };
}

function analysisFor(
  sentenceIds: string[],
  overrides: Partial<SentenceAnalysis> = {},
): SemanticAnalysisDocument {
  return {
    transcriptId: "transcript_test",
    promptVersion: "semantic-analysis@1",
    model: "test",
    runId: "run_test",
    createdAt: "2024-01-01T00:00:00.000Z",
    sentences: sentenceIds.map((id) => ({ ...neutralAnalysis(id), ...overrides, sentenceId: id })),
  };
}

const STRONG_IMAGE: Partial<SentenceAnalysis> = {
  categories: ["statistic", "money"],
  importance: 0.9,
  energy: 0.7,
  confidence: 0.95,
  emotion: { primary: "surprised", intensity: 0.6 },
  visualConcepts: ["business owner analyzing a falling sales chart on a laptop"],
  recommendedTreatment: "image",
};

const STRONG_BROLL: Partial<SentenceAnalysis> = {
  categories: ["example", "story"],
  importance: 0.88,
  energy: 0.7,
  confidence: 0.9,
  emotion: { primary: "calm", intensity: 0.5 },
  visualConcepts: ["person scrolling a smartphone late at night in bed"],
  recommendedTreatment: "broll",
};

// ─── Stubs ───────────────────────────────────────────────────────────────────

function stubImageProvider(results: ImageSearchResult[]): ImageSearchProvider {
  return {
    name: "stub",
    async search() {
      return results;
    },
  };
}

function stubVideoProvider(results: VideoSearchResult[]): VideoSearchProvider {
  return {
    name: "stub",
    async search() {
      return results;
    },
  };
}

function throwingProvider(): ImageSearchProvider & VideoSearchProvider {
  return {
    name: "stub-failing",
    async search() {
      throw new Error("search failed");
    },
  };
}

function stubDownloader(): MediaDownloader {
  let counter = 0;
  return {
    async downloadImage() {
      counter++;
      return { localUrl: `storage://projects/project_test/media/images/${counter}.jpg` };
    },
    async downloadVideo() {
      counter++;
      return { localUrl: `storage://projects/project_test/media/videos/${counter}.mp4` };
    },
  };
}

const SAMPLE_IMAGE: ImageSearchResult = {
  provider: "stub",
  providerAssetId: "img-1",
  previewUrl: "https://example.test/preview.jpg",
  downloadUrl: "https://example.test/full.jpg",
  width: 1080,
  height: 1620,
  orientation: "portrait",
  license: "stub-license",
  photographer: "Test Photographer",
  sourcePageUrl: "https://example.test/photo",
  description: "business owner analyzing a falling sales chart on a laptop",
};

const SAMPLE_VIDEO: VideoSearchResult = {
  provider: "stub",
  providerAssetId: "vid-1",
  previewUrl: "https://example.test/preview.mp4.jpg",
  downloadOptions: [
    { quality: "hd", width: 1080, height: 1920, url: "https://example.test/vid-hd.mp4", fileType: "video/mp4" },
  ],
  width: 1080,
  height: 1920,
  duration: 14,
  orientation: "portrait",
  license: "stub-license",
  creator: "Test Creator",
  sourcePageUrl: "https://example.test/video",
};

describe("planMediaEvents — images", () => {
  it("builds an image event from a real search result", async () => {
    const { timeline, transcript } = timelineFor("Ninety percent of businesses lose money every month.");
    const analysis = analysisFor(transcript.sentences.map((s) => s.id), STRONG_IMAGE);

    const plan = await planMediaEvents({
      timeline,
      transcript,
      analysis,
      imageProvider: stubImageProvider([SAMPLE_IMAGE]),
      downloader: stubDownloader(),
    });

    expect(plan.events).toHaveLength(1);
    const event = plan.events[0];
    if (event.type !== "image") throw new Error("expected an image event");
    expect(event.asset.localUrl).toMatch(/^storage:\/\//);
    expect(event.asset.license).toBe("stub-license");
    expect(event.asset.attribution).toBe("Test Photographer");
    expect(event.layout).toBe("picture_in_picture");
    expect(event.generatedBy).toBe("ai");
    expect(event.sourceSentenceId).toBe(transcript.sentences[0].id);
  });

  it("produces a valid event under real timeline validation", async () => {
    const { timeline, transcript } = timelineFor("Ninety percent of businesses lose money every month.");
    const analysis = analysisFor(transcript.sentences.map((s) => s.id), STRONG_IMAGE);

    const plan = await planMediaEvents({
      timeline,
      transcript,
      analysis,
      imageProvider: stubImageProvider([SAMPLE_IMAGE]),
      downloader: stubDownloader(),
    });

    const combined = { ...timeline, events: [...timeline.events, ...plan.events] };
    const result = validateTimeline(combined, {
      ...assetLibraryRegistries,
      featureFlags: { ...DEFAULT_FEATURE_FLAGS, images: true },
      allowedUrlPrefixes: ["storage://"],
    });
    expect(result.errors).toEqual([]);
  });

  it("skips a sentence already claimed by another pass", async () => {
    const { timeline, transcript } = timelineFor("Ninety percent of businesses lose money every month.");
    const analysis = analysisFor(transcript.sentences.map((s) => s.id), STRONG_IMAGE);

    const plan = await planMediaEvents({
      timeline,
      transcript,
      analysis,
      imageProvider: stubImageProvider([SAMPLE_IMAGE]),
      downloader: stubDownloader(),
      claimedSentenceIds: new Set(transcript.sentences.map((s) => s.id)),
    });

    expect(plan.events).toEqual([]);
  });

  it("does not search when no image provider is given", async () => {
    const { timeline, transcript } = timelineFor("Ninety percent of businesses lose money every month.");
    const analysis = analysisFor(transcript.sentences.map((s) => s.id), STRONG_IMAGE);

    const plan = await planMediaEvents({ timeline, transcript, analysis, downloader: stubDownloader() });
    expect(plan.events).toEqual([]);
    expect(plan.opportunities).toEqual([]);
  });

  it("drops the opportunity when search returns nothing — no image beats a misleading one (§11.8)", async () => {
    const { timeline, transcript } = timelineFor("Ninety percent of businesses lose money every month.");
    const analysis = analysisFor(transcript.sentences.map((s) => s.id), STRONG_IMAGE);

    const plan = await planMediaEvents({
      timeline,
      transcript,
      analysis,
      imageProvider: stubImageProvider([]),
      downloader: stubDownloader(),
    });

    expect(plan.events).toEqual([]);
    expect(plan.opportunities[0].accepted).toBe(false);
    expect(plan.opportunities[0].rejectedReason).toBe("no suitable media found");
  });

  it("survives a provider throwing rather than failing the whole plan", async () => {
    const { timeline, transcript } = timelineFor("Ninety percent of businesses lose money every month.");
    const analysis = analysisFor(transcript.sentences.map((s) => s.id), STRONG_IMAGE);

    const plan = await planMediaEvents({
      timeline,
      transcript,
      analysis,
      imageProvider: throwingProvider(),
      downloader: stubDownloader(),
    });

    expect(plan.events).toEqual([]);
  });

  it("does not build an event for an ordinary sentence", async () => {
    const { timeline, transcript } = timelineFor("This is a perfectly ordinary sentence.");
    const analysis = analysisFor(transcript.sentences.map((s) => s.id));

    const plan = await planMediaEvents({
      timeline,
      transcript,
      analysis,
      imageProvider: stubImageProvider([SAMPLE_IMAGE]),
      downloader: stubDownloader(),
    });

    expect(plan.events).toEqual([]);
  });

  it("respects the per-video event budget", async () => {
    const many = Array.from({ length: 20 }, (_, i) => `This is real business sentence number ${i}.`).join(" ");
    const { timeline, transcript } = timelineFor(many, 120);
    const analysis = analysisFor(transcript.sentences.map((s) => s.id), STRONG_IMAGE);

    const plan = await planMediaEvents({
      timeline,
      transcript,
      analysis,
      imageProvider: stubImageProvider([SAMPLE_IMAGE]),
      downloader: stubDownloader(),
      maxEventsPerMinute: 4,
    });

    const perMinute = (plan.events.length / timeline.metadata.duration) * 60;
    expect(perMinute).toBeLessThanOrEqual(4 + 0.001);
  });

  it("keeps events within 2.5–5 seconds, or the sentence length if shorter (§11.6)", async () => {
    const { timeline, transcript } = timelineFor("Ninety percent of businesses lose money every month.");
    const analysis = analysisFor(transcript.sentences.map((s) => s.id), STRONG_IMAGE);

    const plan = await planMediaEvents({
      timeline,
      transcript,
      analysis,
      imageProvider: stubImageProvider([SAMPLE_IMAGE]),
      downloader: stubDownloader(),
    });

    const event = plan.events[0];
    const duration = event.end - event.start;
    const sentenceDuration = transcript.sentences[0].end - transcript.sentences[0].start;
    expect(duration).toBeLessThanOrEqual(Math.min(5, sentenceDuration) + 0.01);
  });
});

describe("planMediaEvents — B-roll", () => {
  it("builds a video event with a clip segment and muted stock audio", async () => {
    const { timeline, transcript } = timelineFor("Someone is scrolling their phone late at night in bed.");
    const analysis = analysisFor(transcript.sentences.map((s) => s.id), STRONG_BROLL);

    const plan = await planMediaEvents({
      timeline,
      transcript,
      analysis,
      videoProvider: stubVideoProvider([SAMPLE_VIDEO]),
      downloader: stubDownloader(),
    });

    expect(plan.events).toHaveLength(1);
    const event = plan.events[0];
    if (event.type !== "video") throw new Error("expected a video event");
    expect(event.stockAudioVolume).toBe(0);
    expect(event.clipEnd).toBeGreaterThan(event.clipStart);
    expect(event.asset.attribution).toBe("Test Creator");
    expect(event.layout).toBe("full_screen");
  });

  it("does not select a clip from the very start of a long source (§12.4)", async () => {
    const { timeline, transcript } = timelineFor("Someone is scrolling their phone late at night in bed.");
    const analysis = analysisFor(transcript.sentences.map((s) => s.id), STRONG_BROLL);

    const plan = await planMediaEvents({
      timeline,
      transcript,
      analysis,
      videoProvider: stubVideoProvider([{ ...SAMPLE_VIDEO, duration: 14 }]),
      downloader: stubDownloader(),
    });

    const event = plan.events[0];
    if (event.type !== "video") throw new Error("expected a video event");
    expect(event.clipStart).toBeGreaterThan(0);
  });

  it("rejects a clip too short to fill the event and tries no further (single candidate)", async () => {
    const { timeline, transcript } = timelineFor("Someone is scrolling their phone late at night in bed.");
    const analysis = analysisFor(transcript.sentences.map((s) => s.id), STRONG_BROLL);

    const plan = await planMediaEvents({
      timeline,
      transcript,
      analysis,
      videoProvider: stubVideoProvider([{ ...SAMPLE_VIDEO, duration: 0.2 }]),
      downloader: stubDownloader(),
    });

    expect(plan.events).toEqual([]);
  });

  it("produces a valid event under real timeline validation", async () => {
    const { timeline, transcript } = timelineFor("Someone is scrolling their phone late at night in bed.");
    const analysis = analysisFor(transcript.sentences.map((s) => s.id), STRONG_BROLL);

    const plan = await planMediaEvents({
      timeline,
      transcript,
      analysis,
      videoProvider: stubVideoProvider([SAMPLE_VIDEO]),
      downloader: stubDownloader(),
    });

    const combined = { ...timeline, events: [...timeline.events, ...plan.events] };
    const result = validateTimeline(combined, {
      ...assetLibraryRegistries,
      featureFlags: { ...DEFAULT_FEATURE_FLAGS, broll: true },
      allowedUrlPrefixes: ["storage://"],
    });
    expect(result.errors).toEqual([]);
  });
});

describe("planMediaEvents — determinism", () => {
  it("is deterministic given the same stub responses", async () => {
    const { timeline, transcript } = timelineFor("Ninety percent of businesses lose money every month.");
    const analysis = analysisFor(transcript.sentences.map((s) => s.id), STRONG_IMAGE);

    const run = () =>
      planMediaEvents({
        timeline,
        transcript,
        analysis,
        imageProvider: stubImageProvider([SAMPLE_IMAGE]),
        downloader: stubDownloader(),
      });

    const [first, second] = await Promise.all([run(), run()]);
    expect(second.events.map((e) => ({ ...e, id: undefined }))).toEqual(
      first.events.map((e) => ({ ...e, id: undefined })),
    );
  });
});
