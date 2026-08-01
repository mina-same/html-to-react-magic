import { describe, expect, it } from "vitest";
import { normalizeWords } from "@engine/transcript";
import { buildCaptionEvents, CAPTION_GROUPING_PRESETS } from "@engine/timeline-builder";
import { wordsFromText } from "../fixtures/transcripts.js";

function build(text: string, options: Parameters<typeof buildCaptionEvents>[1]) {
  const { words } = normalizeWords(wordsFromText(text), { duration: options.duration });
  return buildCaptionEvents(words, options);
}

describe("buildCaptionEvents", () => {
  it("returns nothing for an empty transcript", () => {
    expect(buildCaptionEvents([], { duration: 10 })).toEqual([]);
  });

  it("respects the words-per-page limit", () => {
    const events = build("one two three four five six seven eight nine ten", {
      duration: 30,
      grouping: { maxWordsPerPage: 3 },
    });

    for (const event of events) {
      expect(event.tokens.length).toBeLessThanOrEqual(3);
    }
  });

  it("respects the character budget", () => {
    const events = build("extraordinarily complicated vocabulary selections abound", {
      duration: 30,
      grouping: { maxCharactersPerLine: 20, maxLines: 1, maxWordsPerPage: 10 },
    });

    for (const event of events) {
      expect(event.text.length).toBeLessThanOrEqual(21);
    }
  });

  it("starts a new page after a silence", () => {
    const { words } = normalizeWords(
      [...wordsFromText("before the gap"), ...wordsFromText("after the gap", { startAt: 6 })],
      { duration: 20 },
    );
    const events = buildCaptionEvents(words, {
      duration: 20,
      grouping: { maxWordsPerPage: 10 },
    });

    expect(events.length).toBeGreaterThanOrEqual(2);
    expect(events[0].text).toBe("before the gap");
  });

  it("holds each page until the next one begins, leaving no gap", () => {
    const events = build("one two three four five six seven eight", {
      duration: 30,
      grouping: { maxWordsPerPage: 2 },
    });

    for (let i = 1; i < events.length; i++) {
      expect(events[i - 1].end).toBe(events[i].start);
    }
  });

  it("caps the hold so a page does not linger through a long silence", () => {
    const { words } = normalizeWords(
      [...wordsFromText("short line"), ...wordsFromText("much later", { startAt: 25 })],
      { duration: 40 },
    );
    const events = buildCaptionEvents(words, { duration: 40 });

    expect(events[0].end - events[0].tokens[events[0].tokens.length - 1].end).toBeLessThanOrEqual(
      1.5,
    );
  });

  it("never extends the last page past the timeline duration", () => {
    const events = build("right at the very end of it", { duration: 2.5 });

    for (const event of events) {
      expect(event.end).toBeLessThanOrEqual(2.5);
    }
  });

  it("keeps every token inside its own event", () => {
    const events = build("one two three four five six seven eight", { duration: 30 });

    for (const event of events) {
      for (const token of event.tokens) {
        expect(token.start).toBeGreaterThanOrEqual(event.start);
        expect(token.end).toBeLessThanOrEqual(event.end);
      }
    }
  });

  it("links every token back to its transcript word", () => {
    const { words } = normalizeWords(wordsFromText("one two three"), { duration: 10 });
    const events = buildCaptionEvents(words, { duration: 10 });
    const linked = events.flatMap((e) => e.tokens.map((t) => t.wordId));

    expect(linked).toEqual(words.map((w) => w.id));
  });

  it("loses no words", () => {
    const text = "one two three four five six seven eight nine ten eleven twelve";
    const events = build(text, { duration: 30 });

    expect(events.flatMap((e) => e.tokens).map((t) => t.text)).toEqual(text.split(" "));
  });

  it("is deterministic", () => {
    const text = "the same input always produces the same pages";
    expect(build(text, { duration: 30 })).toEqual(build(text, { duration: 30 }));
  });

  it("produces shorter pages under the fast preset than the readable one", () => {
    const text = "one two three four five six seven eight nine ten eleven twelve";
    const fast = build(text, { duration: 30, grouping: CAPTION_GROUPING_PRESETS.fast });
    const readable = build(text, { duration: 30, grouping: CAPTION_GROUPING_PRESETS.readable });

    expect(fast.length).toBeGreaterThan(readable.length);
  });

  it("marks pages as system-generated, not AI-generated", () => {
    const events = build("phase zero has no ai", { duration: 10 });

    for (const event of events) {
      expect(event.generatedBy).toBe("system");
    }
  });
});
