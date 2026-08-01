import { describe, expect, it } from "vitest";
import { sanitizeSemanticResponse, SemanticAnalysisResponseSchema } from "@engine/ai-engine";

/**
 * Regression cases taken directly from a real GPT-4o-mini response that
 * failed schema validation (see packages/ai-engine/src/sanitize.ts) — not
 * synthesized edge cases.
 */

describe("sanitizeSemanticResponse", () => {
  it("normalizes a space-separated category to underscore form", () => {
    const sanitized = sanitizeSemanticResponse({
      sentences: [{ sentenceId: "s", categories: ["call to action"] }],
    }) as { sentences: Array<{ categories: string[] }> };

    expect(sanitized.sentences[0].categories).toEqual(["call_to_action"]);
  });

  it("drops a category the enum does not recognize, keeping valid ones", () => {
    const sanitized = sanitizeSemanticResponse({
      sentences: [{ sentenceId: "s", categories: ["problem", "analysis", "warning"] }],
    }) as { sentences: Array<{ categories: string[] }> };

    expect(sanitized.sentences[0].categories).toEqual(["problem", "warning"]);
  });

  it("defaults sentiment.label to neutral when the model used an emotion word instead", () => {
    const sanitized = sanitizeSemanticResponse({
      sentences: [{ sentenceId: "s", sentiment: { label: "urgent", intensity: 0.9 } }],
    }) as { sentences: Array<{ sentiment: { label: string; intensity: number } }> };

    expect(sanitized.sentences[0].sentiment.label).toBe("neutral");
    // Untouched fields survive.
    expect(sanitized.sentences[0].sentiment.intensity).toBe(0.9);
  });

  it("leaves a valid sentiment label untouched", () => {
    const sanitized = sanitizeSemanticResponse({
      sentences: [{ sentenceId: "s", sentiment: { label: "negative", intensity: 0.7 } }],
    }) as { sentences: Array<{ sentiment: { label: string } }> };

    expect(sanitized.sentences[0].sentiment.label).toBe("negative");
  });

  it("defaults an unrecognized emotion to neutral", () => {
    const sanitized = sanitizeSemanticResponse({
      sentences: [{ sentenceId: "s", emotion: { primary: "confused", intensity: 0.5 } }],
    }) as { sentences: Array<{ emotion: { primary: string } }> };

    expect(sanitized.sentences[0].emotion.primary).toBe("neutral");
  });

  it("leaves a valid emotion untouched, including one that overlaps a sentiment-label mistake elsewhere", () => {
    const sanitized = sanitizeSemanticResponse({
      sentences: [{ sentenceId: "s", emotion: { primary: "urgent", intensity: 0.8 } }],
    }) as { sentences: Array<{ emotion: { primary: string } }> };

    expect(sanitized.sentences[0].emotion.primary).toBe("urgent");
  });

  it("passes through a non-response object unchanged", () => {
    expect(sanitizeSemanticResponse("not an object")).toBe("not an object");
    expect(sanitizeSemanticResponse({ noSentencesField: true })).toEqual({ noSentencesField: true });
  });

  it("makes the real failing response from GPT-4o-mini schema-valid", () => {
    // The exact three-sentence response that motivated this fix: sentence 2
    // used "analysis" (not a real category) and sentence 3 used "urgent" as a
    // sentiment label and "call to action" instead of "call_to_action".
    const raw = {
      sentences: [
        {
          sentenceId: "sentence_0000",
          categories: ["problem", "warning"],
          sentiment: { label: "negative", intensity: 0.7 },
          emotion: { primary: "urgent", intensity: 0.6 },
          importance: 0.4,
          energy: 0.6,
          keywords: [],
          visualConcepts: ["people scrolling their phones in bed"],
          numbers: [],
          emphasisWords: [],
          recommendedTreatment: "none",
          confidence: 0.9,
        },
        {
          sentenceId: "sentence_0001",
          categories: ["problem", "analysis"],
          sentiment: { label: "negative", intensity: 0.8 },
          emotion: { primary: "concerned", intensity: 0.7 },
          importance: 0.6,
          energy: 0.5,
          keywords: [{ text: "falling", weight: 0.8 }],
          visualConcepts: ["business owner stares at a laptop"],
          numbers: [],
          emphasisWords: ["falling", "sales"],
          recommendedTreatment: "broll",
          confidence: 0.9,
        },
        {
          sentenceId: "sentence_0002",
          categories: ["call to action"],
          sentiment: { label: "urgent", intensity: 0.9 },
          emotion: { primary: "determined", intensity: 0.8 },
          importance: 0.9,
          energy: 0.8,
          keywords: [],
          visualConcepts: ["a person taking decisive action"],
          numbers: [],
          emphasisWords: ["stop", "today"],
          recommendedTreatment: "full_screen_text",
          confidence: 0.9,
        },
      ],
    };

    expect(SemanticAnalysisResponseSchema.safeParse(raw).success).toBe(false); // confirms the real failure

    const sanitized = sanitizeSemanticResponse(raw);
    const result = SemanticAnalysisResponseSchema.safeParse(sanitized);
    expect(result.success).toBe(true);
    if (result.success) {
      // The one recommendation that mattered — "broll" — survives.
      expect(result.data.sentences[1].recommendedTreatment).toBe("broll");
      expect(result.data.sentences[2].categories).toEqual(["call_to_action"]);
    }
  });
});
