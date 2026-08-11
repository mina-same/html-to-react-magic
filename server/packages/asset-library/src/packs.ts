import type { IconPack, IconPackId, IconRendering } from "./types.js";

/**
 * Icon packs.
 *
 * Every pack covers the same concept IDs from `ICON_CATALOG`, so switching pack
 * restyles a whole video without editing a single event. A pack may omit a
 * concept; `resolveIcon` falls back to `outline`, which is complete by contract.
 *
 * | Pack      | Look                                    | Colourable |
 * |-----------|-----------------------------------------|------------|
 * | `outline` | Hand-tuned stroke icons (built in)      | yes        |
 * | `lucide`  | ~1500 icons from `lucide-react`         | yes        |
 * | `emoji`   | Unicode glyphs, no loading, full colour | no         |
 *
 * A fourth `solid` pack was built and removed: filled silhouettes drawn from
 * simple paths collapsed several distinct concepts (money, time, correct,
 * wrong, goal, question) into the same featureless disc. A pack whose icons do
 * not distinguish meaning is worse than not offering it. Reinstating it needs
 * real artwork with evenodd cut-outs, not path approximations.
 */

const VB = "0 0 24 24";

/** Stroke icons. The reference pack — must cover every concept. */
const OUTLINE: Record<string, IconRendering> = {
  warning: { kind: "svg", viewBox: VB, paths: ["M12 3 L22 20 H2 Z", "M12 9 V14", "M12 17 h.01"] },
  money: { kind: "svg", viewBox: VB, paths: ["M12 2 V22", "M17 6 H9.5 a3.5 3.5 0 0 0 0 7 h5 a3.5 3.5 0 0 1 0 7 H6"] },
  growth: {
    kind: "svg",
    viewBox: VB,
    paths: ["M5 15 C5 9 9 3 15 3 c3 0 6 1 6 1 s-1 9-7 13 l-4-2 z", "M9 19 l-3 3", "M14 10 h.01"],
  },
  hot: {
    kind: "svg",
    viewBox: VB,
    paths: ["M12 2 c4 5 6 7 6 11 a6 6 0 0 1-12 0 c0-3 2-4 3-6 c1 2 2 2 3 1 c0-2 0-4 0-6 z"],
  },
  think: {
    kind: "svg",
    viewBox: VB,
    paths: [
      "M9 4 a4 4 0 0 0-4 4 a3 3 0 0 0 0 6 a4 4 0 0 0 4 4 V4 z",
      "M15 4 a4 4 0 0 1 4 4 a3 3 0 0 1 0 6 a4 4 0 0 1-4 4 V4 z",
      "M12 4 V18",
    ],
  },
  time: { kind: "svg", viewBox: VB, paths: ["M12 3 a9 9 0 1 0 .01 0 z", "M12 7 V12 L16 14"] },
  date: { kind: "svg", viewBox: VB, paths: ["M4 6 h16 v15 H4 z", "M4 11 h16", "M9 3 V6", "M15 3 V6"] },
  increase: { kind: "svg", viewBox: VB, paths: ["M3 18 L9 12 L13 15 L21 6", "M15 6 H21 V12"] },
  decrease: { kind: "svg", viewBox: VB, paths: ["M3 6 L9 12 L13 9 L21 18", "M15 18 H21 V12"] },
  correct: { kind: "svg", viewBox: VB, paths: ["M4 13 L9 18 L20 6"] },
  wrong: { kind: "svg", viewBox: VB, paths: ["M6 6 L18 18", "M18 6 L6 18"] },
  goal: {
    kind: "svg",
    viewBox: VB,
    paths: ["M12 3 a9 9 0 1 0 .01 0 z", "M12 8 a4 4 0 1 0 .01 0 z", "M12 11 h.01"],
  },
  idea: { kind: "svg", viewBox: VB, paths: ["M12 3 a6 6 0 0 0-3 11 v3 h6 v-3 a6 6 0 0 0-3-11 z", "M10 21 h4"] },
  people: {
    kind: "svg",
    viewBox: VB,
    paths: [
      "M9 11 a3 3 0 1 0 .01 0 z",
      "M3 20 c0-3 3-5 6-5 s6 2 6 5",
      "M16 8 a3 3 0 1 0 .01 0 z",
      "M17 15 c2 1 4 2 4 5",
    ],
  },
  phone: { kind: "svg", viewBox: VB, paths: ["M7 2 h10 v20 H7 z", "M10 19 h4"] },
  quality: { kind: "svg", viewBox: VB, paths: ["M12 3 l3 6 6 1 -4.5 4.5 1 6 -5.5-3 -5.5 3 1-6 L3 10 l6-1 z"] },
  care: {
    kind: "svg",
    viewBox: VB,
    paths: ["M12 20 s-8-5-8-10 a4.5 4.5 0 0 1 8-2.5 A4.5 4.5 0 0 1 20 10 c0 5-8 10-8 10 z"],
  },
  question: {
    kind: "svg",
    viewBox: VB,
    paths: ["M12 3 a9 9 0 1 0 .01 0 z", "M9.5 9 a2.5 2.5 0 1 1 3.5 2.3 c-.8.4-1 1-1 1.7", "M12 17 h.01"],
  },
  steps: {
    kind: "svg",
    viewBox: VB,
    paths: ["M8 6 H21", "M8 12 H21", "M8 18 H21", "M4 6 h.01", "M4 12 h.01", "M4 18 h.01"],
  },
  secure: { kind: "svg", viewBox: VB, paths: ["M5 11 h14 v10 H5 z", "M8 11 V7 a4 4 0 0 1 8 0 v4"] },
  attention: {
    kind: "svg",
    viewBox: VB,
    paths: ["M2 12 s4-7 10-7 s10 7 10 7 s-4 7-10 7 S2 12 2 12 z", "M12 9 a3 3 0 1 0 .01 0 z"],
  },
  follow: { kind: "svg", viewBox: VB, paths: ["M12 4 V19", "M6 13 L12 19 L18 13"] },
};

/** Named icons from `lucide-react`, resolved to components by the renderer. */
const LUCIDE: Record<string, IconRendering> = {
  warning: { kind: "lucide", name: "TriangleAlert" },
  money: { kind: "lucide", name: "DollarSign" },
  growth: { kind: "lucide", name: "Rocket" },
  hot: { kind: "lucide", name: "Flame" },
  think: { kind: "lucide", name: "Brain" },
  time: { kind: "lucide", name: "Clock" },
  date: { kind: "lucide", name: "Calendar" },
  increase: { kind: "lucide", name: "TrendingUp" },
  decrease: { kind: "lucide", name: "TrendingDown" },
  correct: { kind: "lucide", name: "CircleCheck" },
  wrong: { kind: "lucide", name: "CircleX" },
  goal: { kind: "lucide", name: "Target" },
  idea: { kind: "lucide", name: "Lightbulb" },
  people: { kind: "lucide", name: "Users" },
  phone: { kind: "lucide", name: "Smartphone" },
  quality: { kind: "lucide", name: "Star" },
  care: { kind: "lucide", name: "Heart" },
  question: { kind: "lucide", name: "CircleHelp" },
  steps: { kind: "lucide", name: "ListOrdered" },
  secure: { kind: "lucide", name: "ShieldCheck" },
  attention: { kind: "lucide", name: "Eye" },
  follow: { kind: "lucide", name: "ArrowDown" },
};

/** Unicode glyphs. Not colourable — emoji carry their own palette. */
const EMOJI: Record<string, IconRendering> = {
  warning: { kind: "glyph", glyph: "⚠️" },
  money: { kind: "glyph", glyph: "💰" },
  growth: { kind: "glyph", glyph: "🚀" },
  hot: { kind: "glyph", glyph: "🔥" },
  think: { kind: "glyph", glyph: "🧠" },
  time: { kind: "glyph", glyph: "⏰" },
  date: { kind: "glyph", glyph: "📅" },
  increase: { kind: "glyph", glyph: "📈" },
  decrease: { kind: "glyph", glyph: "📉" },
  correct: { kind: "glyph", glyph: "✅" },
  wrong: { kind: "glyph", glyph: "❌" },
  goal: { kind: "glyph", glyph: "🎯" },
  idea: { kind: "glyph", glyph: "💡" },
  people: { kind: "glyph", glyph: "👥" },
  phone: { kind: "glyph", glyph: "📱" },
  quality: { kind: "glyph", glyph: "⭐" },
  care: { kind: "glyph", glyph: "❤️" },
  question: { kind: "glyph", glyph: "🤔" },
  steps: { kind: "glyph", glyph: "📝" },
  secure: { kind: "glyph", glyph: "🔒" },
  attention: { kind: "glyph", glyph: "👀" },
  follow: { kind: "glyph", glyph: "👇" },
};

export const ICON_PACKS: Record<IconPackId, IconPack> = {
  outline: { id: "outline", label: "Outline", colorable: true, entries: OUTLINE },
  lucide: { id: "lucide", label: "Lucide", colorable: true, entries: LUCIDE },
  emoji: { id: "emoji", label: "Emoji", colorable: false, entries: EMOJI },
};

export const ICON_PACK_IDS = Object.keys(ICON_PACKS) as IconPackId[];

export const DEFAULT_ICON_PACK: IconPackId = "outline";

/**
 * Resolves a concept to artwork, falling back to `outline` when the requested
 * pack does not cover it. Returns `undefined` only for an unknown concept.
 */
export function resolveIcon(
  conceptId: string,
  packId: IconPackId = DEFAULT_ICON_PACK,
): { rendering: IconRendering; packId: IconPackId; colorable: boolean } | undefined {
  const pack = ICON_PACKS[packId];
  const direct = pack?.entries[conceptId];
  if (direct) return { rendering: direct, packId, colorable: pack.colorable };

  const fallback = ICON_PACKS.outline.entries[conceptId];
  if (fallback) return { rendering: fallback, packId: "outline", colorable: true };

  return undefined;
}

/** Every concept the given pack covers — used by the review UI's icon picker. */
export function conceptsInPack(packId: IconPackId): string[] {
  return Object.keys(ICON_PACKS[packId]?.entries ?? {});
}
