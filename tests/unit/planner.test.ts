import { describe, expect, it } from "vitest";
import { DEFAULT_FEATURE_FLAGS } from "@engine/shared";
import type { SemanticAnalysisDocument, SentenceAnalysis } from "@engine/ai-engine";
import { neutralAnalysis } from "@engine/ai-engine";
import { assetLibraryRegistries } from "@engine/asset-library";
import { planMotionGraphics, scoreOpportunity } from "@engine/timeline-planner";
import { buildTimeline } from "@engine/timeline-builder";
import { validateTimeline } from "@engine/timeline-schema";
import { makeTranscript, wordsFromText } from "../fixtures/transcripts.js";

/**
 * Planner behaviour. These are the rules that decide whether a video looks
 * intentionally edited or randomly decorated, so they are asserted directly
 * rather than sampled from a model.
 */

const VIDEO_URL = "storage://projects/project_test/source/video.mp4";

function timelineFor(text: string, duration = 60) {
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

/** A strong, unambiguous sentence — the kind that should earn a treatment. */
const STRONG: Partial<SentenceAnalysis> = {
  categories: ["warning", "problem"],
  importance: 0.9,
  energy: 0.8,
  confidence: 0.95,
  emotion: { primary: "urgent", intensity: 0.8 },
  recommendedTreatment: "caption_emphasis",
};

describe("scoring", () => {
  it("scores an important, confident sentence above the threshold", () => {
    const { score } = scoreOpportunity(
      "caption_emphasis",
      { ...neutralAnalysis("s"), ...STRONG } as SentenceAnalysis,
      { secondsSinceLastMajor: 30, timesUsed: 0, repeatedConcept: false },
    );
    expect(score).toBeGreaterThan(55);
  });

  it("scores an ordinary sentence below the threshold", () => {
    const { score } = scoreOpportunity("icon", neutralAnalysis("s"), {
      secondsSinceLastMajor: 30,
      timesUsed: 0,
      repeatedConcept: false,
    });
    expect(score).toBeLessThan(55);
  });

  it("penalises low confidence", () => {
    const base = { ...neutralAnalysis("s"), ...STRONG } as SentenceAnalysis;
    const confident = scoreOpportunity("caption_emphasis", base, {
      secondsSinceLastMajor: 30,
      timesUsed: 0,
      repeatedConcept: false,
    });
    const unsure = scoreOpportunity(
      "caption_emphasis",
      { ...base, confidence: 0.2 },
      { secondsSinceLastMajor: 30, timesUsed: 0, repeatedConcept: false },
    );
    expect(unsure.score).toBeLessThan(confident.score);
  });

  it("rewards visual rest and penalises crowding", () => {
    const base = { ...neutralAnalysis("s"), ...STRONG } as SentenceAnalysis;
    const rested = scoreOpportunity("caption_emphasis", base, {
      secondsSinceLastMajor: 20,
      timesUsed: 0,
      repeatedConcept: false,
    });
    const crowded = scoreOpportunity("caption_emphasis", base, {
      secondsSinceLastMajor: 0.5,
      timesUsed: 6,
      repeatedConcept: true,
    });
    expect(crowded.score).toBeLessThan(rested.score);
  });

  it("explains its reasoning", () => {
    const { rationale } = scoreOpportunity(
      "caption_emphasis",
      { ...neutralAnalysis("s"), ...STRONG } as SentenceAnalysis,
      { secondsSinceLastMajor: 30, timesUsed: 0, repeatedConcept: false },
    );
    expect(rationale).toContain("high importance");
  });
});

describe("planMotionGraphics", () => {
  it("produces nothing when every sentence is ordinary", () => {
    const { timeline, transcript } = timelineFor("This is a perfectly ordinary sentence. And another one.");
    const analysis = analysisFor(transcript.sentences.map((s) => s.id));

    const plan = planMotionGraphics({ timeline, transcript, analysis });
    expect(plan.events).toEqual([]);
  });

  it("emits a highlight for emphasised words", () => {
    const { timeline, transcript } = timelineFor("This is the biggest mistake most businesses make.");
    const analysis = analysisFor(transcript.sentences.map((s) => s.id), {
      ...STRONG,
      emphasisWords: ["biggest", "mistake"],
    });

    const plan = planMotionGraphics({ timeline, transcript, analysis });
    const highlight = plan.events.find((e) => e.type === "caption_highlight");

    expect(highlight).toBeDefined();
    if (highlight?.type !== "caption_highlight") throw new Error("wrong type");
    expect(highlight.wordIds).toHaveLength(2);
  });

  it("ignores emphasis words that are not in the transcript", () => {
    const { timeline, transcript } = timelineFor("This is the biggest mistake most businesses make.");
    const analysis = analysisFor(transcript.sentences.map((s) => s.id), {
      ...STRONG,
      emphasisWords: ["catastrophe"], // never spoken
    });

    const plan = planMotionGraphics({ timeline, transcript, analysis });
    expect(plan.events.find((e) => e.type === "caption_highlight")).toBeUndefined();
  });

  it("emits a number event for a significant figure", () => {
    const { timeline, transcript } = timelineFor("Ninety percent of businesses lose money here.");
    const analysis = analysisFor(transcript.sentences.map((s) => s.id), {
      ...STRONG,
      recommendedTreatment: "motion_graphic",
      categories: ["statistic", "money"],
    });

    const plan = planMotionGraphics({ timeline, transcript, analysis });
    const number = plan.events.find((e) => e.type === "number");

    expect(number).toBeDefined();
    if (number?.type !== "number") throw new Error("wrong type");
    expect(number.value).toBe(90);
    expect(number.displayFormat).toBe("percentage");
  });

  it("only ever references registered assets and animations", () => {
    const { timeline, transcript } = timelineFor(
      "This is the biggest mistake. Ninety percent lose money. Stop doing this today.",
    );
    const analysis = analysisFor(transcript.sentences.map((s) => s.id), {
      ...STRONG,
      recommendedTreatment: "motion_graphic",
      keywords: [{ text: "mistake", weight: 0.9 }],
      emphasisWords: ["biggest"],
    });

    const plan = planMotionGraphics({ timeline, transcript, analysis });
    const combined = { ...timeline, events: [...timeline.events, ...plan.events] };

    const result = validateTimeline(combined, {
      ...assetLibraryRegistries,
      featureFlags: DEFAULT_FEATURE_FLAGS,
      allowedUrlPrefixes: ["storage://"],
    });

    expect(result.errors).toEqual([]);
  });

  it("gives a sentence at most one treatment", () => {
    const { timeline, transcript } = timelineFor("Ninety percent of businesses make this mistake.");
    const analysis = analysisFor(transcript.sentences.map((s) => s.id), {
      ...STRONG,
      recommendedTreatment: "motion_graphic",
      emphasisWords: ["mistake"],
      keywords: [{ text: "mistake", weight: 1 }],
    });

    const plan = planMotionGraphics({ timeline, transcript, analysis });
    const perSentence = new Map<string, number>();
    for (const event of plan.events) {
      const id = event.sourceSentenceId ?? "";
      perSentence.set(id, (perSentence.get(id) ?? 0) + 1);
    }
    for (const count of perSentence.values()) expect(count).toBe(1);
  });

  it("respects the per-video event budget", () => {
    const many = Array.from({ length: 30 }, (_, i) => `Sentence number ${i} is a real mistake.`).join(" ");
    const { timeline, transcript } = timelineFor(many, 120);
    const analysis = analysisFor(transcript.sentences.map((s) => s.id), {
      ...STRONG,
      emphasisWords: ["mistake"],
    });

    const plan = planMotionGraphics({ timeline, transcript, analysis });
    const perMinute = (plan.events.length / timeline.metadata.duration) * 60;

    expect(perMinute).toBeLessThanOrEqual(timeline.style.limits.maxMinorEventsPerMinute);
  });

  it("records why each opportunity was accepted or rejected", () => {
    const { timeline, transcript } = timelineFor("An ordinary line here. Another ordinary line.");
    const analysis = analysisFor(transcript.sentences.map((s) => s.id), {
      emphasisWords: ["ordinary"],
    });

    const plan = planMotionGraphics({ timeline, transcript, analysis });
    expect(plan.opportunities.length).toBeGreaterThan(0);
    for (const opportunity of plan.opportunities) {
      if (!opportunity.accepted) expect(opportunity.rejectedReason).toBeTruthy();
      expect(opportunity.rationale).toBeTruthy();
    }
  });

  it("marks generated events as AI-generated with provenance", () => {
    const { timeline, transcript } = timelineFor("This is the biggest mistake anyone makes.");
    const analysis = analysisFor(transcript.sentences.map((s) => s.id), {
      ...STRONG,
      emphasisWords: ["biggest"],
    });

    const plan = planMotionGraphics({ timeline, transcript, analysis });
    for (const event of plan.events) {
      expect(event.generatedBy).toBe("ai");
      expect(event.sourceSentenceId).toBeTruthy();
      expect(event.metadata?.rationale).toBeTruthy();
    }
  });

  it("is deterministic", () => {
    const { timeline, transcript } = timelineFor("This is the biggest mistake most businesses make.");
    const analysis = analysisFor(transcript.sentences.map((s) => s.id), {
      ...STRONG,
      emphasisWords: ["biggest", "mistake"],
    });

    const first = planMotionGraphics({ timeline, transcript, analysis });
    const second = planMotionGraphics({ timeline, transcript, analysis });
    expect(second.events).toEqual(first.events);
  });

  it("produces no events when the analysis is empty", () => {
    const { timeline, transcript } = timelineFor("Some words here.");
    const plan = planMotionGraphics({
      timeline,
      transcript,
      analysis: analysisFor([]),
    });
    expect(plan.events).toEqual([]);
  });
});
