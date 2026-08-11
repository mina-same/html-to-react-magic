import { describe, expect, it } from "vitest";
import { normalizeWords, segmentSentences } from "@engine/transcript";
import { wordsFromText } from "../fixtures/transcripts.js";

function segment(raw: Parameters<typeof normalizeWords>[0], duration = 60) {
  const { words } = normalizeWords(raw, { duration });
  return segmentSentences(words, { language: "en" });
}

describe("segmentSentences", () => {
  it("splits on terminal punctuation", () => {
    const sentences = segment(wordsFromText("First one here. Second one here."));

    expect(sentences).toHaveLength(2);
    expect(sentences[0].text).toBe("First one here.");
    expect(sentences[1].text).toBe("Second one here.");
  });

  it("splits on a long speaking pause even without punctuation", () => {
    const sentences = segment([
      ...wordsFromText("no punctuation here", { startAt: 0 }),
      ...wordsFromText("but a clear pause", { startAt: 4 }),
    ]);

    expect(sentences).toHaveLength(2);
  });

  it("does not split on a short pause", () => {
    const sentences = segment([
      ...wordsFromText("one continuous", { startAt: 0 }),
      ...wordsFromText("thought", { startAt: 0.9 }),
    ]);

    expect(sentences).toHaveLength(1);
  });

  it("breaks up a sentence too long to attach one editing decision to", () => {
    // 40 words at ~0.35s each runs well past the 8s ceiling.
    const long = wordsFromText(Array.from({ length: 40 }, (_, i) => `word${i}`).join(" "));
    const sentences = segment(long);

    expect(sentences.length).toBeGreaterThan(1);
    for (const sentence of sentences) {
      expect(sentence.end - sentence.start).toBeLessThanOrEqual(8.5);
    }
  });

  it("splits a long run at clause punctuation when one is available", () => {
    // Long enough to exceed the 8s ceiling, with a comma inside the middle 60%
    // of the run — splitting nearer either edge would leave a fragment, so the
    // splitter deliberately ignores clause marks outside that window.
    const words = wordsFromText(
      "we tried a great many different things over the years, and then everything changed completely for us in a way that nobody had expected",
    );
    const sentences = segment(words);

    expect(sentences.length).toBeGreaterThan(1);
    expect(sentences[0].text.endsWith("years,")).toBe(true);
  });

  it("starts a new sentence when the speaker changes", () => {
    const sentences = segment([
      { text: "hello", start: 0, end: 0.4, speakerId: "speaker_1" },
      { text: "there", start: 0.5, end: 0.9, speakerId: "speaker_1" },
      { text: "hi", start: 1, end: 1.4, speakerId: "speaker_2" },
    ]);

    expect(sentences).toHaveLength(2);
    expect(sentences[0].speakerId).toBe("speaker_1");
    expect(sentences[1].speakerId).toBe("speaker_2");
  });

  it("covers every word exactly once", () => {
    const { words } = normalizeWords(
      wordsFromText("First one here. Second one here. And a third."),
      { duration: 60 },
    );
    const sentences = segmentSentences(words, { language: "en" });
    const covered = sentences.flatMap((s) => s.wordIds);

    expect(covered).toHaveLength(words.length);
    expect(new Set(covered).size).toBe(words.length);
  });

  it("derives sentence bounds from its first and last word", () => {
    const sentences = segment(wordsFromText("First one here. Second one here."));

    for (const sentence of sentences) {
      expect(sentence.end).toBeGreaterThan(sentence.start);
    }
    expect(sentences[1].start).toBeGreaterThanOrEqual(sentences[0].end);
  });

  it("returns nothing for an empty transcript", () => {
    expect(segmentSentences([], { language: "en" })).toEqual([]);
  });

  it("is reproducible", () => {
    const words = wordsFromText("First one here. Second one here.");
    expect(segment(words)).toEqual(segment(words));
  });
});
