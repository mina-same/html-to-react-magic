import { describe, expect, it, vi } from "vitest";
import { createLogger, foldText, looseEquals, matchTier, stemText } from "@engine/shared";
import { reconcileEmphasisWords } from "@engine/ai-engine";
import { selectIcon } from "@engine/asset-library";

/**
 * Arabic matching and log redaction.
 *
 * The Arabic-clitic problem here is real: a production run against an actual
 * Arabic video ("انت بتواسي وبتتعاطف...") had the model return a keyword the
 * transcript did contain, but spelled without the leading "و" ("and") that
 * Arabic attaches directly to the word — and exact string comparison silently
 * dropped it. Every case below is a value verified by running the function,
 * not an assumption about what a model would return.
 */

describe("foldText", () => {
  it("strips punctuation and lowercases", () => {
    expect(foldText("Mistake!")).toBe("mistake");
  });

  it("strips Arabic diacritics", () => {
    expect(foldText("الْخَاطِر")).toBe("الخاطر");
  });

  it("unifies alef variants", () => {
    expect(foldText("أصل")).toBe(foldText("اصل"));
    expect(foldText("إسلام")).toBe(foldText("اسلام"));
  });

  it("unifies taa marbuta and alef maqsura", () => {
    expect(foldText("قلة")).toBe(foldText("قله"));
    expect(foldText("على")).toBe(foldText("علي"));
  });
});

describe("stemText", () => {
  it("strips a leading waw conjunction and the imperfect-verb prefix it exposes", () => {
    // "بتتعاطف" itself starts with the single-letter "ب" clitic, so removing
    // "و" reveals a second clitic that also gets stripped in round two.
    expect(stemText("وبتتعاطف")).toBe("تتعاطف");
  });

  it("strips stacked clitics across two rounds", () => {
    // و ("and") + بي (imperfect-verb prefix) + خدعوك.
    expect(stemText("وبيخدعوك")).toBe("خدعوك");
  });

  it("strips the definite article", () => {
    expect(stemText("الخاطر")).toBe("خاطر");
  });

  it("leaves a short word alone rather than reducing it to noise", () => {
    // Stripping "ال" from a 4-letter word would leave 2 characters, which
    // matches almost anything, so the function declines.
    const stemmed = stemText("الام");
    expect(stemmed).toBe("الام");
    expect(stemmed.length).toBeGreaterThanOrEqual(3);
  });

  it("leaves non-Arabic text unchanged apart from folding", () => {
    expect(stemText("Mistake")).toBe("mistake");
  });
});

describe("matchTier", () => {
  it("reports exact for identical folded text", () => {
    expect(matchTier("Mistake", "mistake!")).toBe("exact");
  });

  it("reports stem when a clitic is the only difference", () => {
    expect(matchTier("بتتعاطف", "وبتتعاطف")).toBe("stem");
    expect(matchTier("خاطر", "الخاطر")).toBe("stem");
    // The verb stripped of "and" + the imperfect prefix, against the full form.
    expect(matchTier("خدعوك", "وبيخدعوك")).toBe("stem");
  });

  it("reports loose for a plain containment match", () => {
    expect(matchTier("business", "businesses")).toBe("loose");
  });

  it("reports none for unrelated words", () => {
    expect(matchTier("بتواسي", "الاصل")).toBe("none");
  });

  it("does not report loose on a short shared substring", () => {
    expect(matchTier("cat", "concatenate")).toBe("none");
  });

  it("does not conflate two different verb forms sharing a root", () => {
    // "خداعوك" (form III) vs "وبيخدعوك" (form I, "and"-prefixed) share a root
    // but are not the same surface word — this heuristic is orthographic, not
    // a full morphological analyser, and should not claim they match.
    expect(matchTier("خداعوك", "وبيخدعوك")).toBe("none");
  });
});

describe("looseEquals", () => {
  it("is matchTier reduced to a boolean", () => {
    expect(looseEquals("خاطر", "الخاطر")).toBe(true);
    expect(looseEquals("بتواسي", "الاصل")).toBe(false);
  });
});

describe("reconcileEmphasisWords", () => {
  const sentence = [
    "انت", "بتواسي", "وبتتعاطف", "من", "باب", "جبر", "الخاطر",
    "هم", "بيخونوك", "وبيخدعوك", "من", "باب", "قله", "الاصل",
  ].map((normalizedText) => ({ normalizedText }));

  it("keeps a word the model spelled without its clitics, in the transcript's own spelling", () => {
    const { emphasisWords, dropped } = reconcileEmphasisWords(["خدعوك"], sentence);

    expect(dropped).toBe(0);
    // The planner matches against transcript words, so the transcript's own
    // spelling must come back — not the model's.
    expect(emphasisWords).toEqual(["وبيخدعوك"]);
  });

  it("keeps an exact match", () => {
    expect(reconcileEmphasisWords(["بتواسي"], sentence).emphasisWords).toEqual(["بتواسي"]);
  });

  it("drops a word the model invented", () => {
    const { emphasisWords, dropped } = reconcileEmphasisWords(["سيارة"], sentence);

    expect(emphasisWords).toEqual([]);
    expect(dropped).toBe(1);
  });

  it("de-duplicates when two candidates resolve to the same transcript word", () => {
    const { emphasisWords } = reconcileEmphasisWords(["خدعوك", "بيخونوك"], sentence);
    expect(new Set(emphasisWords).size).toBe(emphasisWords.length);
  });

  it("returns nothing for an empty candidate list", () => {
    expect(reconcileEmphasisWords([], sentence)).toEqual({ emphasisWords: [], dropped: 0 });
  });
});

describe("selectIcon with Arabic keywords", () => {
  it("matches a keyword carrying a waw+definite-article prefix", () => {
    // "والتبرع" = "and the donation"; the "care" concept's tag list includes
    // the bare noun "تبرع".
    const selection = selectIcon({ categories: [], keywords: ["والتبرع"] });
    expect(selection?.conceptId).toBe("care");
  });

  it("matches a keyword carrying an alef-variant prefix", () => {
    const selection = selectIcon({ categories: [], keywords: ["الأمان"] });
    expect(selection?.conceptId).toBe("secure");
  });

  it("scores a stem match highly enough to clear the selection threshold", () => {
    // This is the regression this fix targets: a stem match used to score the
    // same as a weak substring match (2 points) and fell below the threshold
    // of 4, so a perfectly good keyword produced no icon at all.
    const selection = selectIcon({ categories: [], keywords: ["والتبرع"] });
    expect(selection).toBeDefined();
  });
});

describe("log redaction", () => {
  function capture(fn: (log: ReturnType<typeof createLogger>) => void): string {
    const spy = vi.spyOn(console, "log").mockImplementation(() => {});
    fn(createLogger());
    const line = spy.mock.calls.at(-1)?.[0] as string;
    spy.mockRestore();
    return line;
  }

  it("keeps token usage counts — they are cost metrics, not secrets", () => {
    const line = capture((log) =>
      log.info("usage", { inputTokens: 1200, outputTokens: 340, totalTokens: 1540 }),
    );

    expect(line).toContain('"inputTokens":1200');
    expect(line).toContain('"outputTokens":340');
    expect(line).toContain('"totalTokens":1540');
  });

  it("still redacts real secrets", () => {
    const line = capture((log) =>
      log.info("config", {
        apiKey: "sk-secret",
        accessToken: "abc",
        authorization: "Bearer x",
        password: "hunter2",
        signedUrl: "https://x/y?sig=z",
        token: "bare",
      }),
    );

    expect(line).not.toContain("sk-secret");
    expect(line).not.toContain("hunter2");
    expect(line).not.toContain("Bearer x");
    expect(line).not.toContain("sig=z");
    expect(line).not.toContain('"token":"bare"');
  });

  it("does not redact ordinary fields", () => {
    const line = capture((log) => log.info("build", { events: 11, keyframes: 3, url: "/a/b" }));

    expect(line).toContain('"events":11');
    expect(line).toContain('"keyframes":3');
    expect(line).toContain('"url":"/a/b"');
  });
});
