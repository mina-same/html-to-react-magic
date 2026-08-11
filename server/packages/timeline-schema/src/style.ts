import { z } from "zod";
import { SafeZonesSchema } from "./common.js";

/**
 * Resolved visual style embedded in the timeline document.
 *
 * This is a *snapshot*, not a reference. A timeline must render identically
 * tomorrow even if the style profile it came from is edited today (§2.1), so
 * every value the renderer needs is copied in. `profileId` is retained for
 * provenance only.
 */

// ─── Caption style ───────────────────────────────────────────────────────────

/**
 * Mirrors the caption style the existing renderer already understands. Size
 * values are calibrated for a 1080px-wide composition and scaled linearly.
 */
export const CaptionStyleSchema = z.object({
  fontFamily: z.string(),
  fontSize: z.number().positive(),
  fontWeight: z.number().int(),
  textColor: z.string(),
  activeWordColor: z.string(),
  backgroundColor: z.string(),
  backgroundOpacity: z.number().min(0).max(1),
  strokeColor: z.string(),
  strokeWidth: z.number().min(0),
  shadowEnabled: z.boolean(),
  textTransform: z.enum(["none", "uppercase"]),
  textAlign: z.enum(["left", "center", "right"]),
  letterSpacing: z.number(),
  wordSpacing: z.number(),
  /** 0–100, percent from the top; the caption block grows upward from here. */
  verticalPosition: z.number().min(0).max(100),
  horizontalPadding: z.number().min(0),
  maxWidth: z.number().min(10).max(100),
  animation: z.enum(["none", "pop", "fade", "slide"]),
  direction: z.enum(["ltr", "rtl", "auto"]),
  /**
   * How highlighted ("special") words are drawn. `auto` keeps the planner's
   * own per-word variety (§10.6); any other value forces every highlight in
   * this project to the same treatment, which is what a user picking one
   * theme in the style panel expects.
   */
  highlightTheme: z.enum(["auto", "marker", "underline", "glow", "outline"]).default("auto"),
});
export type CaptionStyle = z.infer<typeof CaptionStyleSchema>;

export const DEFAULT_CAPTION_STYLE: CaptionStyle = {
  fontFamily: "Arial, sans-serif",
  fontSize: 72,
  fontWeight: 800,
  textColor: "#FFFFFF",
  activeWordColor: "#FFD700",
  backgroundColor: "#000000",
  backgroundOpacity: 0.6,
  strokeColor: "#000000",
  strokeWidth: 0,
  shadowEnabled: true,
  textTransform: "none",
  textAlign: "center",
  letterSpacing: 0,
  wordSpacing: 0,
  verticalPosition: 75,
  horizontalPadding: 24,
  maxWidth: 85,
  animation: "pop",
  direction: "auto",
  highlightTheme: "auto",
};

// ─── Density limits ──────────────────────────────────────────────────────────

/**
 * Over-editing guards (§8.3). Enforced by the validator, never by the
 * renderer, and configurable per style profile.
 */
export const DensityLimitsSchema = z.object({
  maxConcurrentMajor: z.number().int().min(0).default(1),
  maxConcurrentMinor: z.number().int().min(0).default(2),
  maxMajorEventsPerMinute: z.number().int().min(0).default(8),
  maxMinorEventsPerMinute: z.number().int().min(0).default(12),
  maxFullScreenEventsPerMinute: z.number().int().min(0).default(4),
  /** Shortest an overlay may appear and still be readable, in seconds. */
  minEventDuration: z.number().min(0).default(0.5),
  maxEventDuration: z.number().min(0).default(12),
  /** Required quiet gap between consecutive major events, in seconds. */
  minimumRestDuration: z.number().min(0).default(1.5),
  /** Times an identical animation preset may repeat before it reads as lazy. */
  maxConsecutiveSameAnimation: z.number().int().min(1).default(2),
});
export type DensityLimits = z.infer<typeof DensityLimitsSchema>;

export const DEFAULT_DENSITY_LIMITS: DensityLimits = DensityLimitsSchema.parse({});

// ─── Timeline style ──────────────────────────────────────────────────────────

/**
 * Colour palette. Overlay events reference a *role*, not a hex value, so
 * recolouring a whole video is a single palette edit. An event may still
 * override with an explicit colour when a user wants one-off control.
 */
export const PaletteSchema = z.object({
  primary: z.string(),
  secondary: z.string(),
  accent: z.string(),
  neutral: z.string(),
  background: z.string(),
  /**
   * Semantic colors for highlighted ("special") caption words (§7.6). Kept in
   * the palette — not hardcoded in the renderer — so a user can recolor them
   * the same way they recolor everything else: one palette edit.
   */
  warning: z.string().default("#FF4D4D"),
  success: z.string().default("#3ED598"),
  money: z.string().default("#FFC94A"),
});
export type Palette = z.infer<typeof PaletteSchema>;

export const ColorRoleSchema = z.enum(["primary", "secondary", "accent", "neutral"]);
export type ColorRole = z.infer<typeof ColorRoleSchema>;

/**
 * Which icon pack draws the timeline's icons. Icon events store a *semantic*
 * concept ID, so switching this restyles every icon in the video without
 * touching a single event. Individual events may override it.
 */
export const IconPackSchema = z.enum(["outline", "lucide", "emoji"]);
export type IconPackRef = z.infer<typeof IconPackSchema>;

export const TimelineStyleSchema = z.object({
  profileId: z.string().min(1),
  caption: CaptionStyleSchema,
  safeZones: SafeZonesSchema,
  limits: DensityLimitsSchema,
  /** Indexed by the `colorRole` on overlay events. */
  palette: PaletteSchema,
  iconPack: IconPackSchema.default("outline"),
  fontFamily: z.string(),
  /** How the source video is fitted into the composition. */
  videoFit: z.enum(["cover", "contain"]).default("contain"),
});
export type TimelineStyle = z.infer<typeof TimelineStyleSchema>;

export const DEFAULT_TIMELINE_STYLE: TimelineStyle = {
  profileId: "clean_professional",
  caption: DEFAULT_CAPTION_STYLE,
  safeZones: SafeZonesSchema.parse({}),
  limits: DEFAULT_DENSITY_LIMITS,
  palette: {
    primary: "#1a5c3a",
    secondary: "#c9a84c",
    accent: "#FFD700",
    neutral: "#FFFFFF",
    background: "#000000",
    warning: "#FF4D4D",
    success: "#3ED598",
    money: "#FFC94A",
  },
  iconPack: "outline",
  fontFamily: "Arial, sans-serif",
  videoFit: "contain",
};
