import { describe, expect, it } from "vitest";
import { DEFAULT_FEATURE_FLAGS } from "@engine/shared";
import { timelineHash, validateTimeline } from "@engine/timeline-schema";
import { buildTimeline, exportSRT, exportVTT } from "@engine/timeline-builder";
import { ARABIC_CHARITY, ENGLISH_MARKETING, makeTranscript } from "../fixtures/transcripts.js";

/**
 * Golden timeline tests (§23).
 *
 * These assert characteristics rather than byte-for-byte output: that a
 * timeline is valid, that captions cover the speech, that no invalid asset
 * survives. Exact-match assertions would break on every harmless tuning change
 * and teach the team to regenerate goldens without reading them.
 */

const VIDEO_URL = "storage://projects/project_test/source/video.mp4";

function buildFrom(words: Parameters<typeof makeTranscript>[0], overrides = {}) {
  const transcript = makeTranscript(words);
  return buildTimeline({
    projectId: "project_test",
    transcript,
    videoUrl: VIDEO_URL,
    duration: transcript.duration,
    fps: 30,
    width: 1080,
    height: 1920,
    createdAt: "2024-01-01T00:00:00.000Z",
    runId: "run_test",
    featureFlags: DEFAULT_FEATURE_FLAGS,
    ...overrides,
  });
}

const validationOptions = {
  featureFlags: DEFAULT_FEATURE_FLAGS,
  allowedUrlPrefixes: ["storage://"],
};

describe("English marketing video", () => {
  it("produces a timeline that passes validation", () => {
    const { timeline } = buildFrom(ENGLISH_MARKETING);
    const result = validateTimeline(timeline, validationOptions);

    expect(result.errors).toEqual([]);
    expect(result.valid).toBe(true);
  });

  it("reports no build issues", () => {
    const { issues } = buildFrom(ENGLISH_MARKETING);
    expect(issues.filter((i) => i.severity === "error")).toEqual([]);
  });

  it("contains exactly one video source spanning the whole video", () => {
    const { timeline } = buildFrom(ENGLISH_MARKETING);
    const sources = timeline.events.filter((e) => e.type === "video_source");

    expect(sources).toHaveLength(1);
    expect(sources[0].start).toBe(0);
    expect(sources[0].end).toBe(timeline.metadata.duration);
  });

  it("contains only Phase 0 event types", () => {
    const { timeline } = buildFrom(ENGLISH_MARKETING);
    const types = new Set(timeline.events.map((e) => e.type));

    expect([...types].sort()).toEqual(["caption", "video_source"]);
  });

  it("emits no AI-generated events", () => {
    const { timeline } = buildFrom(ENGLISH_MARKETING);
    expect(timeline.events.every((e) => e.generatedBy === "system")).toBe(true);
  });

  it("keeps every caption inside the timeline duration", () => {
    const { timeline } = buildFrom(ENGLISH_MARKETING);

    for (const event of timeline.events) {
      expect(event.start).toBeGreaterThanOrEqual(0);
      expect(event.end).toBeLessThanOrEqual(timeline.metadata.duration);
      expect(event.end).toBeGreaterThan(event.start);
    }
  });

  it("detects a vertical aspect ratio", () => {
    const { timeline } = buildFrom(ENGLISH_MARKETING);
    expect(timeline.metadata.aspectRatio).toBe("9:16");
  });

  it("stays within the visual density limits", () => {
    const { timeline } = buildFrom(ENGLISH_MARKETING);
    const result = validateTimeline(timeline, validationOptions);

    const density = result.issues.filter((i) => i.code.includes("CONCURRENT"));
    expect(density).toEqual([]);
  });
});

describe("Arabic RTL video", () => {
  it("resolves caption direction to RTL at build time, not render time", () => {
    const { timeline } = buildFrom(ARABIC_CHARITY);

    expect(timeline.metadata.textDirection).toBe("rtl");
    // `auto` must never survive into the document: the renderer may not decide.
    expect(timeline.style.caption.direction).toBe("rtl");
  });

  it("passes validation", () => {
    const { timeline } = buildFrom(ARABIC_CHARITY);
    expect(validateTimeline(timeline, validationOptions).errors).toEqual([]);
  });

  it("preserves Arabic text in caption events", () => {
    const { timeline } = buildFrom(ARABIC_CHARITY);
    const text = timeline.events
      .filter((e) => e.type === "caption")
      .map((e) => (e.type === "caption" ? e.text : ""))
      .join(" ");

    expect(text).toContain("العطاء");
  });
});

describe("determinism (§2.1)", () => {
  it("produces an identical timeline for identical input", () => {
    const first = buildFrom(ENGLISH_MARKETING).timeline;
    const second = buildFrom(ENGLISH_MARKETING).timeline;

    expect(second).toEqual(first);
    expect(timelineHash(second)).toBe(timelineHash(first));
  });

  it("changes the hash when the edit changes", () => {
    const base = buildFrom(ENGLISH_MARKETING).timeline;
    const regrouped = buildFrom(ENGLISH_MARKETING, {
      grouping: { maxWordsPerPage: 2 },
    }).timeline;

    expect(timelineHash(regrouped)).not.toBe(timelineHash(base));
  });
});

describe("subtitle export", () => {
  it("emits one SRT cue per caption event", () => {
    const { timeline } = buildFrom(ENGLISH_MARKETING);
    const captions = timeline.events.filter((e) => e.type === "caption");
    const srt = exportSRT(timeline);

    expect(srt.split("\n\n").filter(Boolean)).toHaveLength(captions.length);
  });

  it("uses SRT comma timecodes and VTT dot timecodes", () => {
    const { timeline } = buildFrom(ENGLISH_MARKETING);

    expect(exportSRT(timeline)).toMatch(/\d{2}:\d{2}:\d{2},\d{3} --> /);
    expect(exportVTT(timeline)).toMatch(/^WEBVTT/);
    expect(exportVTT(timeline)).toMatch(/\d{2}:\d{2}:\d{2}\.\d{3} --> /);
  });

  it("matches the burned-in captions exactly", () => {
    const { timeline } = buildFrom(ENGLISH_MARKETING);
    const fromEvents = timeline.events
      .filter((e) => e.type === "caption")
      .map((e) => (e.type === "caption" ? e.text : ""));

    for (const text of fromEvents) {
      expect(exportSRT(timeline)).toContain(text);
    }
  });

  it("returns an empty string when there are no captions", () => {
    const { timeline } = buildFrom([]);
    expect(exportSRT(timeline)).toBe("");
  });
});

describe("edge cases", () => {
  it("builds a valid timeline from a silent video", () => {
    const { timeline } = buildFrom([]);
    const result = validateTimeline(timeline, validationOptions);

    expect(result.errors).toEqual([]);
    expect(timeline.events).toHaveLength(1); // the video source alone
  });

  it("handles speech running to the last frame", () => {
    const transcript = makeTranscript(ENGLISH_MARKETING, { duration: 6.5 });
    const { timeline, issues } = buildTimeline({
      projectId: "project_test",
      transcript,
      videoUrl: VIDEO_URL,
      duration: 6.5,
      fps: 30,
      width: 1080,
      height: 1920,
      createdAt: "2024-01-01T00:00:00.000Z",
      runId: "run_test",
      featureFlags: DEFAULT_FEATURE_FLAGS,
    });

    expect(issues.filter((i) => i.severity === "error")).toEqual([]);
    for (const event of timeline.events) {
      expect(event.end).toBeLessThanOrEqual(6.5);
    }
  });
});
