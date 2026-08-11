import { describe, expect, it } from "vitest";
import {
  compareVersions,
  CURRENT_SCHEMA_VERSION,
  loadTimeline,
  migrateTimeline,
  MIGRATIONS,
} from "@engine/timeline-schema";
import { captionEvent, makeTimeline } from "../fixtures/timelines.js";

describe("compareVersions", () => {
  it("orders versions numerically, not lexically", () => {
    expect(compareVersions("1.10.0", "1.9.0")).toBe(1);
    expect(compareVersions("1.0.0", "1.0.0")).toBe(0);
    expect(compareVersions("1.0.0", "2.0.0")).toBe(-1);
  });

  it("treats missing components as zero", () => {
    expect(compareVersions("1", "1.0.0")).toBe(0);
  });
});

describe("migrateTimeline", () => {
  it("leaves a current-version document untouched", () => {
    const timeline = makeTimeline([captionEvent("event_0", 0, 2)]);
    const result = migrateTimeline(timeline);

    expect(result.applied).toEqual([]);
    expect(result.fromFuture).toBe(false);
  });

  it("flags a document from a future schema version", () => {
    const timeline = { ...makeTimeline(), schemaVersion: "99.0.0" };
    expect(migrateTimeline(timeline).fromFuture).toBe(true);
  });

  it("rejects a non-object", () => {
    expect(() => migrateTimeline(null)).toThrow();
  });
});

describe("loadTimeline", () => {
  it("parses a valid stored document", () => {
    const stored = JSON.parse(JSON.stringify(makeTimeline([captionEvent("event_0", 0, 2)])));
    const { timeline, applied } = loadTimeline(stored);

    expect(timeline.schemaVersion).toBe(CURRENT_SCHEMA_VERSION);
    expect(applied).toEqual([]);
  });

  it("refuses a document written by a newer build", () => {
    const stored = { ...makeTimeline(), schemaVersion: "99.0.0" };
    expect(() => loadTimeline(stored)).toThrow(/newer than this build/);
  });

  it("refuses a version with no migration path", () => {
    const stored = { ...makeTimeline(), schemaVersion: "0.1.0" };
    expect(() => loadTimeline(stored)).toThrow(/No migration path/);
  });

  it("rejects a document that is malformed after migration", () => {
    const stored = { ...makeTimeline(), metadata: { duration: -5 } };
    expect(() => loadTimeline(stored)).toThrow();
  });
});

describe("migration chain integrity", () => {
  it("forms an unbroken chain ending at the current version", () => {
    if (MIGRATIONS.length === 0) return; // nothing registered at 1.0.0

    for (let i = 1; i < MIGRATIONS.length; i++) {
      expect(MIGRATIONS[i].from).toBe(MIGRATIONS[i - 1].to);
    }
    expect(MIGRATIONS[MIGRATIONS.length - 1].to).toBe(CURRENT_SCHEMA_VERSION);
  });
});
