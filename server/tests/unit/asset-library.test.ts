import { describe, expect, it } from "vitest";
import {
  animationRegistry,
  ANIMATION_PRESETS,
  assetRegistry,
  conceptsInPack,
  ICON_CATALOG,
  ICON_PACK_IDS,
  ICON_PACKS,
  resolveIcon,
  selectIcon,
  SHAPES,
} from "@engine/asset-library";

describe("icon packs", () => {
  it("has an outline pack covering every concept", () => {
    // `outline` is the fallback pack, so it must be complete by contract.
    const covered = new Set(conceptsInPack("outline"));
    for (const concept of ICON_CATALOG) {
      expect(covered.has(concept.id)).toBe(true);
    }
  });

  it("resolves every concept in every pack", () => {
    for (const packId of ICON_PACK_IDS) {
      for (const concept of ICON_CATALOG) {
        expect(resolveIcon(concept.id, packId)).toBeDefined();
      }
    }
  });

  it("falls back to outline when a pack lacks a concept", () => {
    const sparse = ICON_PACKS.emoji;
    const missing = ICON_CATALOG.find((c) => sparse.entries[c.id] === undefined);
    if (!missing) return; // emoji pack is complete; nothing to assert

    const resolved = resolveIcon(missing.id, "emoji");
    expect(resolved?.packId).toBe("outline");
  });

  it("returns nothing for an unknown concept", () => {
    expect(resolveIcon("definitely-not-a-concept")).toBeUndefined();
  });

  it("marks the emoji pack as not colourable", () => {
    expect(ICON_PACKS.emoji.colorable).toBe(false);
    expect(resolveIcon("warning", "emoji")?.colorable).toBe(false);
  });

  it("keeps concept IDs unique", () => {
    const ids = ICON_CATALOG.map((c) => c.id);
    expect(new Set(ids).size).toBe(ids.length);
  });
});

describe("registries", () => {
  it("accepts every catalogued icon and shape", () => {
    for (const concept of ICON_CATALOG) expect(assetRegistry.has(concept.id)).toBe(true);
    for (const shape of SHAPES) expect(assetRegistry.has(shape.id)).toBe(true);
  });

  it("rejects an unregistered asset", () => {
    expect(assetRegistry.has("gamepad")).toBe(false);
  });

  it("reports asset kinds", () => {
    expect(assetRegistry.kindOf("warning")).toBe("icon");
    expect(assetRegistry.kindOf("circle")).toBe("shape");
    expect(assetRegistry.kindOf("nope")).toBeUndefined();
  });

  it("accepts every catalogued animation", () => {
    for (const preset of ANIMATION_PRESETS) {
      expect(animationRegistry.has(preset.id)).toBe(true);
    }
  });

  it("enforces event-type compatibility", () => {
    expect(animationRegistry.supports("count_up", "number")).toBe(true);
    expect(animationRegistry.supports("count_up", "icon")).toBe(false);
  });

  it("reports a duration range for every preset", () => {
    for (const preset of ANIMATION_PRESETS) {
      const range = animationRegistry.durationRange(preset.id);
      expect(range).toBeDefined();
      expect(range![0]).toBeLessThan(range![1]);
    }
  });

  it("keeps preset IDs unique", () => {
    const ids = ANIMATION_PRESETS.map((p) => p.id);
    expect(new Set(ids).size).toBe(ids.length);
  });
});

describe("selectIcon", () => {
  it("matches an exact keyword", () => {
    const selection = selectIcon({ categories: [], keywords: ["mistake"] });
    expect(selection?.conceptId).toBe("warning");
  });

  it("matches on category when keywords are weak", () => {
    const selection = selectIcon({ categories: ["money"], keywords: ["thing"] });
    expect(selection?.conceptId).toBe("money");
  });

  it("matches Arabic keywords", () => {
    const selection = selectIcon({ categories: [], keywords: ["تبرع"] });
    expect(selection?.conceptId).toBe("care");
  });

  it("returns nothing when nothing matches — no icon beats a wrong icon", () => {
    const selection = selectIcon({ categories: [], keywords: ["xylophone", "quixotic"] });
    expect(selection).toBeUndefined();
  });

  it("penalises a concept already used", () => {
    const fresh = selectIcon({ categories: ["money"], keywords: ["profit"] });
    const repeat = selectIcon({
      categories: ["money"],
      keywords: ["profit"],
      usedConceptIds: ["money"],
    });
    expect(repeat!.score).toBeLessThan(fresh!.score);
  });

  it("explains its choice", () => {
    const selection = selectIcon({ categories: ["warning"], keywords: ["risk"] });
    expect(selection?.reason).toContain("keyword");
  });

  it("is deterministic", () => {
    const input = { categories: ["problem" as const], keywords: ["mistake", "avoid"] };
    expect(selectIcon(input)).toEqual(selectIcon(input));
  });

  it("only ever returns a registered concept", () => {
    const selection = selectIcon({ categories: ["statistic"], keywords: ["growth"] });
    expect(assetRegistry.has(selection!.conceptId)).toBe(true);
  });
});
