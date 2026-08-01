import { describe, expect, it } from "vitest";
import { neutralAnalysis, type SentenceAnalysis } from "@engine/ai-engine";
import {
  MediaUsageTracker,
  generateImageQueries,
  rankImages,
  rankVideos,
  selectClipSegment,
  selectVideoFile,
  type ImageSearchResult,
  type VideoSearchResult,
} from "@engine/media-search";

function analysisWith(overrides: Partial<SentenceAnalysis>): SentenceAnalysis {
  return { ...neutralAnalysis("s"), ...overrides };
}

describe("generateImageQueries", () => {
  it("uses visualConcepts verbatim — they are already concrete per the Step-A prompt", () => {
    const queries = generateImageQueries(
      analysisWith({ visualConcepts: ["business owner looking at falling sales chart"] }),
    );
    expect(queries).toEqual(["business owner looking at falling sales chart"]);
  });

  it("drops a single-word concept the model produced anyway", () => {
    const queries = generateImageQueries(analysisWith({ visualConcepts: ["phone"] }));
    expect(queries).toEqual([]);
  });

  it("drops a concept made entirely of content-free filler", () => {
    const queries = generateImageQueries(analysisWith({ visualConcepts: ["the thing"] }));
    expect(queries).toEqual([]);
  });

  it("falls back to a keyword plus category when there are no visual concepts", () => {
    const queries = generateImageQueries(
      analysisWith({
        visualConcepts: [],
        keywords: [{ text: "mistake", weight: 0.9 }],
        categories: ["warning"],
      }),
    );
    expect(queries).toEqual(["mistake warning"]);
  });

  it("returns nothing when there is no usable signal at all", () => {
    expect(generateImageQueries(analysisWith({ visualConcepts: [], keywords: [] }))).toEqual([]);
  });

  it("de-duplicates and caps at 3", () => {
    const queries = generateImageQueries(
      analysisWith({
        visualConcepts: [
          "person scrolling phone",
          "person scrolling phone",
          "late night phone use",
          "distracted worker at desk",
          "empty coffee cup on table",
        ],
      }),
    );
    expect(queries.length).toBeLessThanOrEqual(3);
    expect(new Set(queries).size).toBe(queries.length);
  });

  it("is deterministic", () => {
    const analysis = analysisWith({ visualConcepts: ["a rocket launching at sunset"] });
    expect(generateImageQueries(analysis)).toEqual(generateImageQueries(analysis));
  });
});

const PORTRAIT_IMAGE: ImageSearchResult = {
  provider: "pexels",
  providerAssetId: "1",
  previewUrl: "https://images.pexels.com/1-preview.jpg",
  downloadUrl: "https://images.pexels.com/1.jpg",
  width: 800,
  height: 1200,
  orientation: "portrait",
  license: "pexels-license",
  description: "business owner analyzing a falling sales chart on a laptop",
};

describe("rankImages", () => {
  it("scores relevance from word overlap with the description", () => {
    const [ranked] = rankImages([PORTRAIT_IMAGE], {
      query: "business owner falling sales chart",
      targetOrientation: "portrait",
    });
    expect(ranked.breakdown.relevance).toBeGreaterThan(0);
  });

  it("scores zero relevance for a description with no shared words", () => {
    const unrelated: ImageSearchResult = { ...PORTRAIT_IMAGE, description: "a cat sleeping on a sofa" };
    const [ranked] = rankImages([unrelated], {
      query: "business owner falling sales chart",
      targetOrientation: "portrait",
    });
    expect(ranked.breakdown.relevance).toBe(0);
  });

  it("rewards a matching orientation over a mismatched one", () => {
    const landscape: ImageSearchResult = { ...PORTRAIT_IMAGE, providerAssetId: "2", orientation: "landscape" };
    const ranked = rankImages([PORTRAIT_IMAGE, landscape], {
      query: "business owner falling sales chart",
      targetOrientation: "portrait",
    });
    const portraitScore = ranked.find((r) => r.result.providerAssetId === "1")!.score;
    const landscapeScore = ranked.find((r) => r.result.providerAssetId === "2")!.score;
    expect(portraitScore).toBeGreaterThan(landscapeScore);
  });

  it("penalises an already-used asset via the novelty term", () => {
    const fresh = rankImages([PORTRAIT_IMAGE], {
      query: "business owner falling sales chart",
      targetOrientation: "portrait",
    })[0];
    const reused = rankImages([PORTRAIT_IMAGE], {
      query: "business owner falling sales chart",
      targetOrientation: "portrait",
      usedProviderAssetIds: new Set(["1"]),
    })[0];
    expect(reused.score).toBeLessThan(fresh.score);
  });

  it("sorts strongest first", () => {
    const weak: ImageSearchResult = { ...PORTRAIT_IMAGE, providerAssetId: "3", description: "unrelated content" };
    const ranked = rankImages([weak, PORTRAIT_IMAGE], {
      query: "business owner falling sales chart",
      targetOrientation: "portrait",
    });
    expect(ranked[0].result.providerAssetId).toBe("1");
  });

  it("returns an empty list for an empty input", () => {
    expect(rankImages([], { query: "x", targetOrientation: "portrait" })).toEqual([]);
  });
});

const PORTRAIT_VIDEO: VideoSearchResult = {
  provider: "pexels",
  providerAssetId: "10",
  previewUrl: "https://images.pexels.com/videos/10.jpg",
  downloadOptions: [
    { quality: "hd", width: 1080, height: 1920, url: "https://videos.pexels.com/10-hd.mp4", fileType: "video/mp4" },
    { quality: "sd", width: 360, height: 640, url: "https://videos.pexels.com/10-sd.mp4", fileType: "video/mp4" },
  ],
  width: 1080,
  height: 1920,
  duration: 12,
  orientation: "portrait",
  license: "pexels-license",
  sourcePageUrl: "https://www.pexels.com/video/a-woman-texting-in-bed-10/",
};

describe("rankVideos", () => {
  it("derives relevance from the URL slug, since Pexels leaves `tags` empty", () => {
    const [ranked] = rankVideos([PORTRAIT_VIDEO], {
      query: "woman texting in bed",
      targetOrientation: "portrait",
      minDuration: 3,
    });
    expect(ranked.breakdown.relevance).toBeGreaterThan(0);
  });

  it("penalises a clip shorter than the required duration", () => {
    const short: VideoSearchResult = { ...PORTRAIT_VIDEO, duration: 1 };
    const [ranked] = rankVideos([short], {
      query: "woman texting in bed",
      targetOrientation: "portrait",
      minDuration: 5,
    });
    expect(ranked.breakdown.duration).toBeLessThan(
      rankVideos([PORTRAIT_VIDEO], {
        query: "woman texting in bed",
        targetOrientation: "portrait",
        minDuration: 5,
      })[0].breakdown.duration,
    );
  });
});

describe("selectVideoFile", () => {
  it("picks the smallest option that still covers the target resolution", () => {
    const options = [
      { quality: "uhd" as const, width: 2160, height: 3840, url: "u", fileType: "video/mp4" },
      { quality: "hd" as const, width: 1080, height: 1920, url: "h", fileType: "video/mp4" },
      { quality: "sd" as const, width: 360, height: 640, url: "s", fileType: "video/mp4" },
    ];
    expect(selectVideoFile(options, 1080, 1920)?.url).toBe("h");
  });

  it("falls back to the largest option when nothing is big enough", () => {
    const options = [
      { quality: "sd" as const, width: 360, height: 640, url: "s", fileType: "video/mp4" },
    ];
    expect(selectVideoFile(options, 1080, 1920)?.url).toBe("s");
  });

  it("returns undefined for an empty list", () => {
    expect(selectVideoFile([], 1080, 1920)).toBeUndefined();
  });
});

describe("selectClipSegment", () => {
  it("avoids both ends of a clip long enough to spare them", () => {
    const clip = selectClipSegment(20, 5);
    expect(clip.start).toBeGreaterThan(0);
    expect(clip.end).toBeLessThan(20);
    expect(clip.end - clip.start).toBeCloseTo(5, 5);
  });

  it("centres the needed duration within the usable range", () => {
    const clip = selectClipSegment(20, 5);
    const usableStart = 0.6;
    const usableEnd = 20 - 0.6;
    const usableMid = (usableStart + usableEnd) / 2;
    expect((clip.start + clip.end) / 2).toBeCloseTo(usableMid, 1);
  });

  it("uses the whole clip when it's too short to trim", () => {
    const clip = selectClipSegment(2, 3);
    expect(clip).toEqual({ start: 0, end: 2 });
  });

  it("never returns an inverted range", () => {
    for (const total of [0.5, 1, 2, 5, 30]) {
      const clip = selectClipSegment(total, 4);
      expect(clip.end).toBeGreaterThanOrEqual(clip.start);
    }
  });
});

describe("MediaUsageTracker", () => {
  it("tracks used asset IDs", () => {
    const tracker = new MediaUsageTracker();
    expect(tracker.hasUsedAsset("1")).toBe(false);
    tracker.recordAsset("1");
    expect(tracker.hasUsedAsset("1")).toBe(true);
  });

  it("tracks used queries case- and whitespace-insensitively", () => {
    const tracker = new MediaUsageTracker();
    tracker.recordQuery("Business Owner  Chart");
    expect(tracker.hasUsedQuery("business owner chart")).toBe(true);
    expect(tracker.hasUsedQuery("something else")).toBe(false);
  });

  it("exposes the used-asset set for ranking to consume", () => {
    const tracker = new MediaUsageTracker();
    tracker.recordAsset("42");
    expect(tracker.usedAssetIdSet.has("42")).toBe(true);
  });
});
