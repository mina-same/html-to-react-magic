import { z } from "zod";
import { TIME_PRECISION } from "@engine/shared";

/**
 * Primitives shared by every timeline event.
 *
 * Anything the AI is allowed to choose is modelled as a closed enum here.
 * That is what makes §2.4 enforceable: a model cannot invent an anchor, a
 * layout or a blend mode, because parsing rejects the value outright.
 */

// ─── Geometry ────────────────────────────────────────────────────────────────

export const AspectRatioSchema = z.enum(["9:16", "1:1", "16:9"]);
export type AspectRatio = z.infer<typeof AspectRatioSchema>;

export const AnchorSchema = z.enum([
  "top-left",
  "top-center",
  "top-right",
  "center-left",
  "center",
  "center-right",
  "bottom-left",
  "bottom-center",
  "bottom-right",
]);
export type Anchor = z.infer<typeof AnchorSchema>;

/**
 * Offsets are in composition pixels calibrated for a 1080px-wide render and
 * scaled linearly by the renderer, matching the existing caption style model.
 */
export const PositionSchema = z.object({
  anchor: AnchorSchema,
  offsetX: z.number().default(0),
  offsetY: z.number().default(0),
});
export type Position = z.infer<typeof PositionSchema>;

export const SizeSchema = z.object({
  width: z.number().positive(),
  height: z.number().positive(),
});
export type Size = z.infer<typeof SizeSchema>;

// ─── Animation references ────────────────────────────────────────────────────

/**
 * The AI references an animation by ID and supplies timing/intensity only
 * (§10.6). It never supplies animation code. Whether the referenced preset
 * actually exists is a registry check performed by the validator, not by the
 * schema — the schema cannot know the registry.
 */
export const AnimationSpecSchema = z.object({
  preset: z.string().min(1),
  duration: z.number().positive().max(5).optional(),
  intensity: z.number().min(0).max(1).optional(),
  /** Start value for value-driven presets such as `count_up`. */
  from: z.number().optional(),
});
export type AnimationSpec = z.infer<typeof AnimationSpecSchema>;

/** Enter/idle/exit triple used by media events (§7.6). */
export const MediaAnimationSchema = z.object({
  enter: z.string().min(1).optional(),
  exit: z.string().min(1).optional(),
  idle: z.string().min(1).optional(),
});
export type MediaAnimation = z.infer<typeof MediaAnimationSchema>;

// ─── Safe zones ──────────────────────────────────────────────────────────────

/**
 * Insets as a percentage of the composition, reserved for platform UI (§8.2).
 * Part of the style profile, not hardcoded in the renderer.
 */
export const SafeZonesSchema = z.object({
  top: z.number().min(0).max(50).default(8),
  bottom: z.number().min(0).max(50).default(14),
  left: z.number().min(0).max(50).default(5),
  right: z.number().min(0).max(50).default(5),
});
export type SafeZones = z.infer<typeof SafeZonesSchema>;

// ─── Licensed asset reference ────────────────────────────────────────────────

/**
 * A downloaded, locally stored third-party asset. `localUrl` is mandatory
 * because §21 forbids the renderer from fetching arbitrary remote URLs — the
 * original `url` is retained only for attribution and debugging.
 */
export const ExternalAssetSchema = z.object({
  provider: z.string().min(1),
  providerAssetId: z.string().min(1),
  url: z.string().url().optional(),
  localUrl: z.string().min(1),
  license: z.string().min(1),
  attribution: z.string().optional(),
  sourcePageUrl: z.string().url().optional(),
});
export type ExternalAsset = z.infer<typeof ExternalAssetSchema>;

// ─── Tracks ──────────────────────────────────────────────────────────────────

/**
 * Tracks are ordering and grouping only; they carry no behaviour. Density
 * limits and conflict resolution operate on events, not tracks.
 */
export const TrackKindSchema = z.enum([
  "source", // the speaker video and audio
  "captions",
  "visual_media", // images and B-roll
  "overlays", // icons, emojis, shapes, numbers
  "camera",
  "audio", // music and sound effects
  "brand",
]);
export type TrackKind = z.infer<typeof TrackKindSchema>;

export const TimelineTrackSchema = z.object({
  id: z.string().min(1),
  kind: TrackKindSchema,
  label: z.string().optional(),
  /** Base stacking order; individual events may override with `zIndex`. */
  baseZIndex: z.number().int(),
  enabled: z.boolean().default(true),
  locked: z.boolean().default(false),
});
export type TimelineTrack = z.infer<typeof TimelineTrackSchema>;

/** Track IDs the builder and renderer agree on for Phase 0. */
export const STANDARD_TRACKS = {
  source: "source",
  captions: "captions",
  visualMedia: "visual_media",
  overlays: "overlays",
  camera: "camera",
  audio: "audio",
  brand: "brand",
} as const;

// ─── Shared validators ───────────────────────────────────────────────────────

/**
 * A timeline timestamp: non-negative, finite, at millisecond precision.
 * Rejecting extra precision here rather than silently rounding keeps the
 * stored document byte-stable, which the render cache depends on (§20).
 */
export const TimeSchema = z
  .number()
  .finite()
  .min(0)
  .refine(
    (n) => Number(n.toFixed(TIME_PRECISION)) === n,
    `Timestamps must be rounded to ${TIME_PRECISION} decimal places`,
  );

export const OpacitySchema = z.number().min(0).max(1);
export const ZIndexSchema = z.number().int().min(0).max(1000);
export const ConfidenceSchema = z.number().min(0).max(1);
export const PrioritySchema = z.number().int().min(0).max(100);
