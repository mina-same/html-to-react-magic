import { describe, expect, it } from "vitest";
import {
  detectTextDirection,
  mergeChunkedWords,
  normalizeText,
  normalizeWords,
} from "@engine/transcript";
import { ARABIC_CHARITY, ENGLISH_MARKETING, MALFORMED_WORDS } from "../fixtures/transcripts.js";

describe("normalizeWords", () => {
  it("drops empty tokens and words starting past the media end", () => {
    const { words, repairs } = normalizeWords(MALFORMED_WORDS, { duration: 5 });

    expect(words.map((w) => w.text)).toEqual(["hello", "world", "again", "ok"]);
    expect(repairs.empty_text).toBe(1);
    expect(repairs.starts_past_media_end).toBe(1);
  });

  it("removes overlaps by pushing each word behind its predecessor", () => {
    const { words } = normalizeWords(MALFORMED_WORDS, { duration: 5 });

    for (let i = 1; i < words.length; i++) {
      expect(words[i].start).toBeGreaterThanOrEqual(words[i - 1].end);
    }
  });

  it("gives every word a positive duration", () => {
    const { words } = normalizeWords(MALFORMED_WORDS, { duration: 5 });

    for (const word of words) {
      expect(word.end).toBeGreaterThan(word.start);
    }
  });

  it("clamps the final word to the media duration", () => {
    const { words } = normalizeWords([{ text: "end", start: 9.5, end: 12 }], { duration: 10 });

    expect(words[0].end).toBe(10);
  });

  it("assigns sequential, reproducible IDs", () => {
    const first = normalizeWords(ENGLISH_MARKETING, { duration: 30 }).words;
    const second = normalizeWords(ENGLISH_MARKETING, { duration: 30 }).words;

    expect(first.map((w) => w.id)).toEqual(second.map((w) => w.id));
    expect(first[0].id).toBe("word_0000");
  });

  it("flags low-confidence words without discarding them", () => {
    const { words } = normalizeWords(
      [
        { text: "clear", start: 0, end: 0.5, confidence: 0.98 },
        { text: "mumbled", start: 0.6, end: 1, confidence: 0.2 },
      ],
      { duration: 5 },
    );

    expect(words[0].lowConfidence).toBe(false);
    expect(words[1].lowConfidence).toBe(true);
    expect(words).toHaveLength(2);
  });

  it("rounds timestamps to millisecond precision", () => {
    const { words } = normalizeWords([{ text: "x", start: 0.123456789, end: 0.98765 }], {
      duration: 5,
    });

    expect(words[0].start).toBe(0.123);
    expect(words[0].end).toBe(0.988);
  });
});

describe("normalizeText", () => {
  it("strips punctuation and case for matching", () => {
    expect(normalizeText("Mistake!")).toBe("mistake");
    expect(normalizeText("$500,")).toBe("$500");
  });

  it("strips Arabic punctuation", () => {
    expect(normalizeText("الحياة؟")).toBe("الحياة");
  });
});

describe("mergeChunkedWords", () => {
  it("removes words duplicated across a chunk boundary", () => {
    const merged = mergeChunkedWords([
      [
        { text: "the", start: 9.4, end: 9.7 },
        { text: "end", start: 9.8, end: 10 },
      ],
      [
        { text: "end", start: 9.85, end: 10.05 }, // repeat of the boundary word
        { text: "continues", start: 10.2, end: 10.8 },
      ],
    ]);

    expect(merged.map((w) => w.text)).toEqual(["the", "end", "continues"]);
  });

  it("keeps a genuine repetition that falls outside the tolerance", () => {
    const merged = mergeChunkedWords([
      [
        { text: "no", start: 1, end: 1.3 },
        { text: "no", start: 2, end: 2.3 },
      ],
    ]);

    expect(merged).toHaveLength(2);
  });
});

describe("detectTextDirection", () => {
  it("detects RTL from Arabic text", () => {
    expect(detectTextDirection(ARABIC_CHARITY)).toBe("rtl");
  });

  it("detects LTR from English text", () => {
    expect(detectTextDirection(ENGLISH_MARKETING)).toBe("ltr");
  });

  it("treats digit-only input as LTR", () => {
    expect(detectTextDirection([{ text: "123" }, { text: "456" }])).toBe("ltr");
  });
});
