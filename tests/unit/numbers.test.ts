import { describe, expect, it } from "vitest";
import { detectNumbers, formatNumber } from "@engine/ai-engine";
import { normalizeWords } from "@engine/transcript";
import { wordsFromText } from "../fixtures/transcripts.js";

function detect(text: string) {
  const { words } = normalizeWords(wordsFromText(text), { duration: 120 });
  return detectNumbers(words);
}

describe("detectNumbers — classification", () => {
  it("classifies a percentage", () => {
    const [n] = detect("ninety percent of them");
    expect(n.type).toBe("percentage");
    expect(n.value).toBe(90);
  });

  it("classifies a digit percentage", () => {
    const [n] = detect("we lost 90% of it");
    expect(n.type).toBe("percentage");
    expect(n.value).toBe(90);
  });

  it("classifies currency written with a symbol", () => {
    const [n] = detect("it costs $500 today");
    expect(n.type).toBe("currency");
    expect(n.currency).toBe("USD");
    expect(n.value).toBe(500);
  });

  it("classifies currency written as a word", () => {
    const [n] = detect("about 200 dollars each");
    expect(n.type).toBe("currency");
    expect(n.currency).toBe("USD");
  });

  it("classifies a duration", () => {
    const [n] = detect("within 24 hours guaranteed");
    expect(n.type).toBe("duration");
    expect(n.unit).toBe("hours");
    expect(n.value).toBe(24);
  });

  it("classifies a countable quantity", () => {
    const [n] = detect("follow these 5 steps carefully");
    expect(n.type).toBe("quantity");
    expect(n.unit).toBe("steps");
  });

  it("classifies a ranking", () => {
    const [n] = detect("we came first overall");
    expect(n.type).toBe("ranking");
    expect(n.value).toBe(1);
  });

  it("classifies a year as a date", () => {
    const [n] = detect("back in 2027 everything changes");
    expect(n.type).toBe("date");
    expect(n.value).toBe(2027);
  });

  it("parses a spelled-out compound number", () => {
    const [n] = detect("two hundred fifty people showed up");
    expect(n.value).toBe(250);
  });

  it("parses a digit and multiplier pair", () => {
    const [n] = detect("we reached 5 million users");
    expect(n.value).toBe(5_000_000);
  });

  it("parses Arabic number words", () => {
    const [n] = detect("أكثر من ألف أسرة محتاجة");
    expect(n.value).toBe(1000);
  });
});

describe("detectNumbers — importance", () => {
  it("rates a percentage highly", () => {
    const [n] = detect("ninety percent of businesses fail");
    expect(n.importance).toBeGreaterThanOrEqual(0.6);
  });

  it("rates money highly", () => {
    const [n] = detect("you could save $5000 a year");
    expect(n.importance).toBeGreaterThanOrEqual(0.6);
  });

  it("rejects small incidental integers", () => {
    const [n] = detect("I have two things to say");
    expect(n.importance).toBeLessThan(0.6);
  });

  it("rejects a phone number", () => {
    const numbers = detect("call 5551234567 right now");
    expect(numbers[0]?.importance).toBe(0);
    expect(numbers[0]?.rejectedReason).toMatch(/phone/);
  });

  it("rejects a number inside a URL", () => {
    const numbers = detect("go to example.com slash 50 today");
    expect(numbers[0]?.importance).toBe(0);
    expect(numbers[0]?.rejectedReason).toMatch(/URL/);
  });

  it("penalises the same figure repeated", () => {
    const numbers = detect("ninety percent and again ninety percent and ninety percent");
    expect(numbers).toHaveLength(3);
    expect(numbers[1].importance).toBeLessThan(numbers[0].importance);
    expect(numbers[2].importance).toBeLessThan(numbers[1].importance);
  });
});

describe("detectNumbers — structure", () => {
  it("returns nothing when there are no numbers", () => {
    expect(detect("there is nothing numeric here at all")).toEqual([]);
  });

  it("anchors each figure to its transcript words and timing", () => {
    const [n] = detect("about 24 hours later");
    expect(n.startWordId).toMatch(/^word_/);
    expect(n.endWordId).toMatch(/^word_/);
    expect(n.end).toBeGreaterThan(n.start);
  });

  it("is deterministic", () => {
    const text = "ninety percent of 500 businesses in 24 hours";
    expect(detect(text)).toEqual(detect(text));
  });
});

describe("formatNumber", () => {
  it("suffixes a percentage", () => {
    expect(formatNumber({ value: 90, type: "percentage" })).toMatchObject({
      displayFormat: "percentage",
      suffix: "%",
    });
  });

  it("prefixes a currency symbol", () => {
    expect(formatNumber({ value: 500, type: "currency", currency: "USD" })).toMatchObject({
      prefix: "$",
    });
  });

  it("suffixes a duration unit", () => {
    expect(formatNumber({ value: 24, type: "duration", unit: "hours" }).suffix).toBe(" hours");
  });

  it("marks a ranking with a hash", () => {
    expect(formatNumber({ value: 1, type: "ranking" }).prefix).toBe("#");
  });

  it("keeps a decimal place for non-integers", () => {
    expect(formatNumber({ value: 2.5, type: "decimal" }).decimals).toBeGreaterThanOrEqual(1);
  });
});
