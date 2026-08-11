import { describe, expect, it } from "vitest";
import { DEFAULT_FEATURE_FLAGS } from "@engine/shared";
import {
  PERMISSIVE_ANIMATION_REGISTRY,
  PERMISSIVE_ASSET_REGISTRY,
  validateTimeline,
  type ValidationOptions,
} from "@engine/timeline-schema";
import {
  captionEvent,
  emojiEvent,
  imageEvent,
  makeTimeline,
  sourceEvent,
  TEST_VIDEO_URL,
  videoEvent,
} from "../fixtures/timelines.js";

/** Phase 1+ event types are gated off by default; enable them where relevant. */
const ALL_PHASES = {
  ...DEFAULT_FEATURE_FLAGS,
  motion_graphics: true,
  images: true,
  broll: true,
};

const permissive: ValidationOptions = {
  assetRegistry: PERMISSIVE_ASSET_REGISTRY,
  animationRegistry: PERMISSIVE_ANIMATION_REGISTRY,
  featureFlags: ALL_PHASES,
  allowedUrlPrefixes: ["storage://"],
};

function codes(result: { issues: Array<{ code: string }> }) {
  return result.issues.map((i) => i.code);
}

describe("schema validation", () => {
  it("accepts a minimal caption timeline", () => {
    const result = validateTimeline(
      makeTimeline([captionEvent("event_0", 0, 2)]),
      { allowedUrlPrefixes: ["storage://"] },
    );

    expect(result.valid).toBe(true);
    expect(result.errors).toEqual([]);
  });

  it("rejects a non-object", () => {
    expect(validateTimeline("not a timeline").valid).toBe(false);
  });

  it("rejects an unknown event type", () => {
    const timeline = makeTimeline();
    const broken = {
      ...timeline,
      events: [...timeline.events, { type: "hologram", id: "x", start: 0, end: 1 }],
    };

    const result = validateTimeline(broken, permissive);
    expect(result.valid).toBe(false);
    expect(codes(result)).toContain("SCHEMA_INVALID");
  });

  it("reports which event failed schema validation", () => {
    const timeline = makeTimeline();
    const broken = { ...timeline, events: [...timeline.events, { type: "emoji" }] };

    const result = validateTimeline(broken, permissive);
    expect(result.errors[0].eventId).toBe("events[1]");
  });
});

describe("structural rules", () => {
  it("requires a video source", () => {
    const timeline = makeTimeline();
    const result = validateTimeline({ ...timeline, events: [] }, permissive);

    expect(codes(result)).toContain("MISSING_VIDEO_SOURCE");
  });

  it("rejects a second video source", () => {
    const timeline = makeTimeline();
    const result = validateTimeline(
      { ...timeline, events: [...timeline.events, { ...sourceEvent(), id: "second" }] },
      permissive,
    );

    expect(codes(result)).toContain("MULTIPLE_VIDEO_SOURCES");
  });

  it("rejects duplicate event IDs", () => {
    const result = validateTimeline(
      makeTimeline([captionEvent("dupe", 0, 2), captionEvent("dupe", 3, 5)]),
      permissive,
    );

    expect(codes(result)).toContain("DUPLICATE_EVENT_ID");
  });

  it("rejects an event on an undeclared track", () => {
    const event = { ...captionEvent("event_0", 0, 2), trackId: "imaginary" };
    const result = validateTimeline(makeTimeline([event]), permissive);

    expect(codes(result)).toContain("UNKNOWN_TRACK");
  });

  it("warns when resolution contradicts the declared aspect ratio", () => {
    const result = validateTimeline(
      makeTimeline([], { metadata: { aspectRatio: "16:9" } as never }),
      permissive,
    );

    expect(codes(result)).toContain("ASPECT_RATIO_MISMATCH");
  });
});

describe("timing rules", () => {
  it("rejects an event ending before it starts", () => {
    const event = { ...captionEvent("event_0", 0, 2), start: 5, end: 3 };
    const result = validateTimeline(makeTimeline([event]), permissive);

    expect(codes(result)).toContain("INVALID_TIME_RANGE");
  });

  it("rejects an event running past the timeline duration", () => {
    const result = validateTimeline(
      makeTimeline([captionEvent("event_0", 55, 90)]),
      permissive,
    );

    expect(codes(result)).toContain("EVENT_EXCEEDS_DURATION");
  });

  it("rejects a caption token outside its own event", () => {
    const event = captionEvent("event_0", 10, 12);
    if (event.type !== "caption") throw new Error("fixture changed");
    const broken = { ...event, tokens: [{ ...event.tokens[0], start: 0, end: 0.5 }] };

    const result = validateTimeline(makeTimeline([broken]), permissive);
    expect(codes(result)).toContain("TOKEN_OUTSIDE_EVENT");
  });

  it("rejects a B-roll segment shorter than the event it fills", () => {
    // 1s of footage cannot fill a 5s event.
    const event = videoEvent("event_0", 0, 5, { start: 0, end: 1 });

    const result = validateTimeline(makeTimeline([event]), permissive);
    expect(codes(result)).toContain("CLIP_TOO_SHORT");
  });

  it("accepts a B-roll segment taken from the middle of a clip", () => {
    const event = videoEvent("event_0", 0, 5, { start: 12, end: 17 });

    const result = validateTimeline(makeTimeline([event]), permissive);
    expect(codes(result)).not.toContain("CLIP_TOO_SHORT");
  });
});

describe("registry rules", () => {
  it("rejects an asset ID that is not registered", () => {
    const result = validateTimeline(makeTimeline([emojiEvent("event_0", 1, 3)]), {
      ...permissive,
      assetRegistry: { has: () => false, kindOf: () => undefined },
    });

    expect(codes(result)).toContain("ASSET_NOT_FOUND");
  });

  it("rejects an animation preset that is not registered", () => {
    const result = validateTimeline(makeTimeline([emojiEvent("event_0", 1, 3)]), {
      ...permissive,
      animationRegistry: {
        has: () => false,
        supports: () => false,
        durationRange: () => undefined,
      },
    });

    expect(codes(result)).toContain("ANIMATION_NOT_FOUND");
  });

  it("rejects an animation not declared compatible with the event type", () => {
    const result = validateTimeline(makeTimeline([emojiEvent("event_0", 1, 3)]), {
      ...permissive,
      animationRegistry: {
        has: () => true,
        supports: () => false,
        durationRange: () => undefined,
      },
    });

    expect(codes(result)).toContain("ANIMATION_NOT_SUPPORTED");
  });

  it("warns when an animation duration is outside the preset's range", () => {
    const result = validateTimeline(makeTimeline([emojiEvent("event_0", 1, 3)]), {
      ...permissive,
      animationRegistry: {
        has: () => true,
        supports: () => true,
        durationRange: () => [1, 2],
      },
    });

    expect(codes(result)).toContain("ANIMATION_DURATION_OUT_OF_RANGE");
  });
});

describe("media safety", () => {
  it("rejects a source URL outside the approved prefixes", () => {
    const timeline = makeTimeline();
    const result = validateTimeline(
      {
        ...timeline,
        source: { ...timeline.source, videoUrl: "https://evil.example.com/x.mp4" },
      },
      permissive,
    );

    expect(codes(result)).toContain("UNAPPROVED_MEDIA_URL");
  });

  it("rejects stock media that has not been downloaded locally", () => {
    const event = imageEvent("event_0", 1, 4);
    if (event.type !== "image") throw new Error("fixture changed");
    const remote = {
      ...event,
      asset: { ...event.asset, localUrl: "https://images.pexels.com/123.jpg" },
    };

    const result = validateTimeline(makeTimeline([remote]), permissive);
    expect(codes(result)).toContain("UNAPPROVED_MEDIA_URL");
  });

  it("accepts the project's own controlled storage URL", () => {
    const result = validateTimeline(makeTimeline([captionEvent("event_0", 0, 2)]), {
      allowedUrlPrefixes: ["storage://"],
    });

    expect(result.errors).toEqual([]);
    expect(TEST_VIDEO_URL.startsWith("storage://")).toBe(true);
  });
});

describe("feature flags", () => {
  it("rejects events from a disabled phase", () => {
    const result = validateTimeline(makeTimeline([emojiEvent("event_0", 1, 3)]), {
      ...permissive,
      featureFlags: { ...DEFAULT_FEATURE_FLAGS, motion_graphics: false },
    });

    expect(codes(result)).toContain("FEATURE_DISABLED");
  });

  it("admits motion-graphic events once the phase is enabled", () => {
    const result = validateTimeline(makeTimeline([emojiEvent("event_0", 1, 3)]), {
      ...permissive,
      featureFlags: { ...DEFAULT_FEATURE_FLAGS, motion_graphics: true },
    });

    expect(codes(result)).not.toContain("FEATURE_DISABLED");
  });

  it("allows caption events under the default flags", () => {
    const result = validateTimeline(makeTimeline([captionEvent("event_0", 0, 2)]), {
      featureFlags: DEFAULT_FEATURE_FLAGS,
      allowedUrlPrefixes: ["storage://"],
    });

    expect(codes(result)).not.toContain("FEATURE_DISABLED");
  });
});

describe("visual density (§8.3)", () => {
  it("rejects two overlapping major visuals", () => {
    const result = validateTimeline(
      makeTimeline([imageEvent("a", 5, 10), imageEvent("b", 7, 12)]),
      permissive,
    );

    expect(codes(result)).toContain("TOO_MANY_CONCURRENT_MAJOR");
  });

  it("blames the lower-priority event in a conflict", () => {
    const result = validateTimeline(
      makeTimeline([imageEvent("strong", 5, 10, 90), imageEvent("weak", 7, 12, 20)]),
      permissive,
    );

    const conflict = result.issues.find((i) => i.code === "TOO_MANY_CONCURRENT_MAJOR");
    expect(conflict?.eventId).toBe("weak");
  });

  it("allows two concurrent minor overlays but not three", () => {
    const two = validateTimeline(
      makeTimeline([emojiEvent("a", 5, 8), emojiEvent("b", 6, 9)]),
      permissive,
    );
    expect(codes(two)).not.toContain("TOO_MANY_CONCURRENT_MINOR");

    const three = validateTimeline(
      makeTimeline([emojiEvent("a", 5, 8), emojiEvent("b", 6, 9), emojiEvent("c", 7, 10)]),
      permissive,
    );
    expect(codes(three)).toContain("TOO_MANY_CONCURRENT_MINOR");
  });

  it("does not count captions toward the density limits", () => {
    const result = validateTimeline(
      makeTimeline([
        captionEvent("c1", 0, 2),
        captionEvent("c2", 2, 4),
        captionEvent("c3", 4, 6),
      ]),
      permissive,
    );

    expect(codes(result)).not.toContain("TOO_MANY_CONCURRENT_MAJOR");
    expect(codes(result)).not.toContain("TOO_MANY_CONCURRENT_MINOR");
  });

  it("warns when major events exceed the per-minute rate", () => {
    const events = Array.from({ length: 10 }, (_, i) =>
      imageEvent(`img_${i}`, i * 5, i * 5 + 2),
    );

    const result = validateTimeline(makeTimeline(events), permissive);
    expect(codes(result)).toContain("MAJOR_EVENT_RATE_EXCEEDED");
  });

  it("warns when two major events leave no visual rest", () => {
    const result = validateTimeline(
      makeTimeline([imageEvent("a", 5, 9), imageEvent("b", 9.2, 13)]),
      permissive,
    );

    expect(codes(result)).toContain("INSUFFICIENT_VISUAL_REST");
  });

  it("warns when an overlay is too brief to read", () => {
    const result = validateTimeline(
      makeTimeline([emojiEvent("blink", 5, 5.2)]),
      permissive,
    );

    expect(codes(result)).toContain("EVENT_TOO_SHORT");
  });

  it("warns when the same animation repeats too often", () => {
    const result = validateTimeline(
      makeTimeline([
        emojiEvent("a", 1, 3),
        emojiEvent("b", 10, 12),
        emojiEvent("c", 20, 22),
        emojiEvent("d", 30, 32),
      ]),
      permissive,
    );

    expect(codes(result)).toContain("REPETITIVE_ANIMATION");
  });
});

describe("safe zones (§8.2)", () => {
  it("flags an overlay pushed outside the safe area", () => {
    const event = emojiEvent("event_0", 5, 8);
    if (event.type !== "emoji") throw new Error("fixture changed");
    const offscreen = {
      ...event,
      position: { anchor: "top-right" as const, offsetX: 200, offsetY: -300 },
    };

    const result = validateTimeline(makeTimeline([offscreen]), permissive);
    expect(codes(result)).toContain("SAFE_ZONE_BREACH");
  });

  it("accepts an overlay inside the safe area", () => {
    const event = emojiEvent("event_0", 5, 8);
    if (event.type !== "emoji") throw new Error("fixture changed");
    const centred = { ...event, position: { anchor: "center" as const, offsetX: 0, offsetY: 0 } };

    const result = validateTimeline(makeTimeline([centred]), permissive);
    expect(codes(result)).not.toContain("SAFE_ZONE_BREACH");
  });
});
