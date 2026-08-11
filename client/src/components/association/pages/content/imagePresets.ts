// ── Social-media size presets ─────────────────────────────────
// The user picks a *platform* first, then a *use case* on that platform
// (Canva-style), never a raw pixel count. Everything below is expressed in
// final export dimensions — the size the file the user downloads/publishes
// actually is.
//
// The AI generation size is deliberately NOT the same number: gpt-image-1
// only renders three sizes, so we generate at whichever of those matches the
// preset's aspect ratio, then the client-side compositing step (see
// `imageComposite.ts`, which crops with `cover` semantics) resizes to the
// exact export spec. That keeps the composition intact while still shipping
// the precise dimensions each platform expects.

export type PlatformId =
  | "instagram"
  | "facebook"
  | "tiktok"
  | "linkedin"
  | "x"
  | "youtube"
  | "pinterest"
  | "whatsapp"
  | "generic"
  | "custom";

export interface SizePreset {
  /** Stable id, persisted per tab in localStorage. */
  id: string;
  platform: PlatformId;
  /** Arabic use-case label, e.g. "منشور مربع". */
  label: string;
  /** Final export width/height in pixels. */
  width: number;
  height: number;
  /** Display-only ratio badge, e.g. "4:5". */
  ratio: string;
}

export interface Platform {
  id: PlatformId;
  label: string;
  icon: string;
  /** Brand accent used for the selected chip + card border. */
  color: string;
  presets: SizePreset[];
}

const p = (
  platform: PlatformId,
  id: string,
  label: string,
  width: number,
  height: number,
  ratio: string,
): SizePreset => ({ id: `${platform}-${id}`, platform, label, width, height, ratio });

export const PLATFORMS: Platform[] = [
  {
    id: "instagram",
    label: "إنستغرام",
    icon: "📸",
    color: "#d946a0",
    presets: [
      p("instagram", "square", "منشور مربع", 1080, 1080, "1:1"),
      p("instagram", "portrait", "منشور طولي", 1080, 1350, "4:5"),
      p("instagram", "story", "ستوري", 1080, 1920, "9:16"),
      p("instagram", "reel", "غلاف ريلز", 1080, 1920, "9:16"),
    ],
  },
  {
    id: "facebook",
    label: "فيسبوك",
    icon: "👍",
    color: "#1877f2",
    presets: [
      p("facebook", "square", "منشور مربع", 1080, 1080, "1:1"),
      p("facebook", "portrait", "منشور طولي", 1080, 1350, "4:5"),
      p("facebook", "story", "ستوري", 1080, 1920, "9:16"),
      p("facebook", "reel", "ريلز", 1080, 1920, "9:16"),
    ],
  },
  {
    id: "tiktok",
    label: "تيك توك",
    icon: "🎵",
    color: "#111827",
    presets: [p("tiktok", "post", "منشور تيك توك", 1080, 1920, "9:16")],
  },
  {
    id: "linkedin",
    label: "لينكدإن",
    icon: "💼",
    color: "#0a66c2",
    presets: [
      p("linkedin", "post", "منشور عريض", 1200, 627, "1.91:1"),
      p("linkedin", "square", "منشور مربع", 1080, 1080, "1:1"),
    ],
  },
  {
    id: "x",
    label: "إكس / تويتر",
    icon: "✖️",
    color: "#111827",
    presets: [
      p("x", "square", "منشور مربع", 1080, 1080, "1:1"),
      p("x", "landscape", "منشور عرضي", 1920, 1080, "16:9"),
      p("x", "portrait", "منشور طولي", 1440, 1800, "4:5"),
      p("x", "header", "غلاف الحساب", 1500, 500, "3:1"),
    ],
  },
  {
    id: "youtube",
    label: "يوتيوب",
    icon: "▶️",
    color: "#ff0000",
    presets: [
      p("youtube", "thumb", "صورة مصغّرة", 1280, 720, "16:9"),
      p("youtube", "community", "منشور المجتمع", 1080, 1080, "1:1"),
    ],
  },
  {
    id: "pinterest",
    label: "بينتريست",
    icon: "📌",
    color: "#e60023",
    presets: [
      p("pinterest", "standard", "بين قياسي", 1000, 1500, "2:3"),
      p("pinterest", "square", "بين مربع", 1000, 1000, "1:1"),
    ],
  },
  {
    id: "whatsapp",
    label: "واتساب",
    icon: "💬",
    color: "#25d366",
    presets: [p("whatsapp", "status", "حالة واتساب", 1080, 1920, "9:16")],
  },
  {
    id: "generic",
    label: "عام",
    icon: "🎨",
    color: "#16a34a",
    presets: [
      p("generic", "square", "مربع", 1024, 1024, "1:1"),
      p("generic", "portrait", "طولي", 1024, 1536, "2:3"),
      p("generic", "landscape", "عرضي", 1536, 1024, "3:2"),
    ],
  },
];

export const CUSTOM_PLATFORM: Platform = {
  id: "custom",
  label: "مقاس مخصص",
  icon: "📐",
  color: "#64748b",
  presets: [],
};

const ALL_PRESETS: SizePreset[] = PLATFORMS.flatMap((pl) => pl.presets);

export function findPreset(id: string): SizePreset | undefined {
  return ALL_PRESETS.find((preset) => preset.id === id);
}

export function platformById(id: PlatformId): Platform | undefined {
  return id === "custom" ? CUSTOM_PLATFORM : PLATFORMS.find((pl) => pl.id === id);
}

/** Default preset per content tab — the sizes these tabs were hardcoded to before the picker existed. */
export const DEFAULT_PRESET_ID: Record<"post" | "story" | "donation", string> = {
  post: "facebook-portrait", // was hardcoded 1080x1350
  story: "instagram-story",
  donation: "generic-square", // was hardcoded 1024x1024
};

// ── AI generation size ────────────────────────────────────────
/** The only sizes gpt-image-1 accepts. */
export type GenerationSize = "1024x1024" | "1024x1536" | "1536x1024";

/**
 * Pick the generation size whose aspect ratio is closest to the export
 * preset, so the crop the compositing step applies is as small as possible.
 * A 1500x500 header still generates landscape and gets cropped hard — that's
 * unavoidable while the model's widest render is 3:2.
 */
export function generationSizeFor(width: number, height: number): GenerationSize {
  const ratio = width / height;
  if (ratio > 1.15) return "1536x1024";
  if (ratio < 0.87) return "1024x1536";
  return "1024x1024";
}

/** Custom sizes are clamped to something the model + canvas can actually handle. */
export const CUSTOM_MIN = 256;
export const CUSTOM_MAX = 4096;

export function clampCustom(value: number): number {
  if (!Number.isFinite(value)) return CUSTOM_MIN;
  return Math.max(CUSTOM_MIN, Math.min(CUSTOM_MAX, Math.round(value)));
}

/** Reduce w:h to a readable badge like "4:5" (falls back to a decimal for awkward ratios). */
export function ratioLabel(width: number, height: number): string {
  const gcd = (a: number, b: number): number => (b === 0 ? a : gcd(b, a % b));
  const d = gcd(width, height);
  const w = width / d;
  const h = height / d;
  if (w <= 40 && h <= 40) return `${w}:${h}`;
  return `${(width / height).toFixed(2)}:1`;
}

/** The size actually used for export + generation, resolving the custom case. */
export interface ResolvedSize {
  width: number;
  height: number;
  ratio: string;
  /** Arabic one-liner for the button label, e.g. "إنستغرام · ستوري". */
  summary: string;
  generationSize: GenerationSize;
}

export function resolveSize(
  presetId: string,
  custom: { width: number; height: number },
): ResolvedSize {
  if (presetId === "custom") {
    const width = clampCustom(custom.width);
    const height = clampCustom(custom.height);
    return {
      width,
      height,
      ratio: ratioLabel(width, height),
      summary: `مقاس مخصص · ${width}×${height}`,
      generationSize: generationSizeFor(width, height),
    };
  }
  const preset = findPreset(presetId) ?? findPreset(DEFAULT_PRESET_ID.post)!;
  const platform = platformById(preset.platform);
  return {
    width: preset.width,
    height: preset.height,
    ratio: preset.ratio,
    summary: `${platform?.label ?? ""} · ${preset.label}`,
    generationSize: generationSizeFor(preset.width, preset.height),
  };
}

// ── Persistence ───────────────────────────────────────────────
const LS_SIZE_KEY = "saaid_image_size_v1";

export interface StoredSizeChoice {
  presetId: string;
  customWidth: number;
  customHeight: number;
}

export function readSizeChoices(): Partial<Record<string, StoredSizeChoice>> {
  try {
    const raw = localStorage.getItem(LS_SIZE_KEY);
    return raw ? (JSON.parse(raw) as Partial<Record<string, StoredSizeChoice>>) : {};
  } catch {
    return {};
  }
}

export function writeSizeChoice(tab: string, choice: StoredSizeChoice) {
  try {
    localStorage.setItem(LS_SIZE_KEY, JSON.stringify({ ...readSizeChoices(), [tab]: choice }));
  } catch {
    /* storage unavailable — the choice just won't survive a reload */
  }
}
