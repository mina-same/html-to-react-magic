import { describe, expect, it } from "vitest";
import { DEFAULT_FEATURE_FLAGS } from "@engine/shared";
import {
  PERMISSIVE_ANIMATION_REGISTRY,
  PERMISSIVE_ASSET_REGISTRY,
  repairTimeline,
} from "@engine/timeline-schema";
import { captionEvent, emojiEvent, imageEvent, makeTimeline } from "../fixtures/timelines.js";

const options = {
  assetRegistry: PERMISSIVE_ASSET_REGISTRY,
  animationRegistry: PERMISSIVE_ANIMATION_REGISTRY,
  featureFlags: {
    ...DEFAULT_FEATURE_FLAGS,
    motion_graphics: true,
    images: true,
  },
  allowedUrlPrefixes: ["storage://"],
};

function actionCodes(result: { actions: Array<{ code: string }> }) {
  return result.actions.map((a) => a.code);
}

describe("repairTimeline", () => {
  it("clamps an event that runs past the timeline duration", () => {
    const result = repairTimeline(
      makeTimeline([captionEvent("event_0", 55, 90)], { metadata: { duration: 60 } as never }),
      options,
    );

    const event = result.timeline.events.find((e) => e.id === "event_0");
    expect(event?.end).toBe(60);
    expect(actionCodes(result)).toContain("CLAMPED_TO_DURATION");
  });

  it("drops an event whose range is empty", () => {
    const broken = { ...captionEvent("event_0", 5, 6), start: 5, end: 5 };
    const result = repairTimeline(makeTimeline([broken]), options);

    expect(result.timeline.events.find((e) => e.id === "event_0")).toBeUndefined();
    expect(actionCodes(result)).toContain("DROPPED_EMPTY_EVENT");
  });

  it("renames a duplicate ID rather than discarding the event", () => {
    const result = repairTimeline(
      makeTimeline([captionEvent("dupe", 0, 2), captionEvent("dupe", 3, 5)]),
      options,
    );

    const ids = result.timeline.events.map((e) => e.id);
    expect(new Set(ids).size).toBe(ids.length);
    expect(ids).toContain("dupe_2");
  });

  it("fills a missing priority from the event type", () => {
    const event = { ...emojiEvent("event_0", 5, 8), priority: undefined };
    const result = repairTimeline(makeTimeline([event]), options);

    expect(result.timeline.events.find((e) => e.id === "event_0")?.priority).toBe(50);
    expect(actionCodes(result)).toContain("FILLED_DEFAULT_PRIORITY");
  });

  it("removes events belonging to a disabled phase", () => {
    const result = repairTimeline(makeTimeline([emojiEvent("event_0", 5, 8)]), {
      ...options,
      featureFlags: { ...DEFAULT_FEATURE_FLAGS, motion_graphics: false },
    });

    expect(result.timeline.events.find((e) => e.id === "event_0")).toBeUndefined();
    expect(actionCodes(result)).toContain("DROPPED_DISABLED_FEATURE");
  });

  it("extends an overlay too brief to read", () => {
    const result = repairTimeline(makeTimeline([emojiEvent("blink", 5, 5.2)]), options);

    const event = result.timeline.events.find((e) => e.id === "blink");
    expect(event!.end - event!.start).toBeGreaterThanOrEqual(0.5);
    expect(actionCodes(result)).toContain("EXTENDED_SHORT_EVENT");
  });

  it("shortens an overlay that overstays the ceiling", () => {
    const result = repairTimeline(makeTimeline([emojiEvent("forever", 5, 45)]), options);

    const event = result.timeline.events.find((e) => e.id === "forever");
    expect(event!.end - event!.start).toBe(12);
    expect(actionCodes(result)).toContain("SHORTENED_LONG_EVENT");
  });

  it("resolves a density conflict by dropping the weaker event", () => {
    const result = repairTimeline(
      makeTimeline([imageEvent("strong", 5, 10, 90), imageEvent("weak", 7, 12, 20)]),
      options,
    );

    const ids = result.timeline.events.map((e) => e.id);
    expect(ids).toContain("strong");
    expect(ids).not.toContain("weak");
    expect(actionCodes(result)).toContain("RESOLVED_DENSITY_CONFLICT");
  });

  it("leaves no errors behind for a repairable timeline", () => {
    const result = repairTimeline(
      makeTimeline([
        captionEvent("c1", 55, 90), // past the end
        imageEvent("strong", 5, 10, 90),
        imageEvent("weak", 7, 12, 20), // conflicts
      ]),
      options,
    );

    expect(result.remainingIssues.filter((i) => i.severity === "error")).toEqual([]);
  });

  it("orders events deterministically", () => {
    const events = [
      captionEvent("c3", 20, 22),
      captionEvent("c1", 0, 2),
      captionEvent("c2", 10, 12),
    ];

    const forward = repairTimeline(makeTimeline(events), options);
    const reversed = repairTimeline(makeTimeline([...events].reverse()), options);

    expect(forward.timeline.events.map((e) => e.id)).toEqual(
      reversed.timeline.events.map((e) => e.id),
    );
  });

  it("never mutates the input document", () => {
    const timeline = makeTimeline([captionEvent("event_0", 55, 90)]);
    const before = JSON.stringify(timeline);

    repairTimeline(timeline, options);
    expect(JSON.stringify(timeline)).toBe(before);
  });

  it("is idempotent", () => {
    const once = repairTimeline(makeTimeline([captionEvent("event_0", 55, 90)]), options);
    const twice = repairTimeline(once.timeline, options);

    expect(twice.timeline).toEqual(once.timeline);
    expect(twice.actions).toEqual([]);
  });
});
