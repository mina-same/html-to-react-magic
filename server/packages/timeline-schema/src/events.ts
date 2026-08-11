import { z } from "zod";
import type { EnginePhase } from "@engine/shared";
import {
  AnimationSpecSchema,
  ConfidenceSchema,
  ExternalAssetSchema,
  MediaAnimationSchema,
  OpacitySchema,
  PositionSchema,
  PrioritySchema,
  SizeSchema,
  TimeSchema,
  ZIndexSchema,
} from "./common.js";
import { ColorRoleSchema, IconPackSchema } from "./style.js";

/**
 * The unified event union (§7.2).
 *
 * Every editing feature the engine will ever gain is an event type here — no
 * phase is allowed to introduce a parallel timeline format (§2.2). Types
 * belonging to unfinished phases are defined but gated by `EVENT_PHASE`, so
 * the format stays stable while the implementation catches up.
 */

// ─── Base ────────────────────────────────────────────────────────────────────

export const BaseEventSchema = z.object({
  id: z.string().min(1),
  start: TimeSchema,
  end: TimeSchema,
  trackId: z.string().min(1),

  zIndex: ZIndexSchema,
  enabled: z.boolean().default(true),
  opacity: OpacitySchema.optional(),

  /** Provenance back to the transcript, used by the review UI to explain a decision. */
  sourceSentenceId: z.string().optional(),
  sourceWordIds: z.array(z.string()).optional(),

  confidence: ConfidenceSchema.optional(),
  priority: PrioritySchema.optional(),

  generatedBy: z.enum(["system", "ai", "user"]),

  /** Free-form provenance (model, ranking scores, query used). Never read by the renderer. */
  metadata: z.record(z.unknown()).optional(),
});

// ─── Phase 0: source + captions ──────────────────────────────────────────────

/** The speaker's video. Exactly one is required in every timeline. */
export const VideoSourceEventSchema = BaseEventSchema.extend({
  type: z.literal("video_source"),
  src: z.string().min(1),
  /** Offset into the source file, for trimmed projects. */
  trimStart: TimeSchema.default(0),
  fit: z.enum(["cover", "contain"]).default("contain"),
  muted: z.boolean().default(false),
});

/** Separate audio stem, when audio is not taken from the video track. */
export const AudioSourceEventSchema = BaseEventSchema.extend({
  type: z.literal("audio_source"),
  src: z.string().min(1),
  trimStart: TimeSchema.default(0),
  volume: z.number().min(0).max(2).default(1),
});

export const CaptionTokenSchema = z.object({
  text: z.string(),
  start: TimeSchema,
  end: TimeSchema,
  /** Links back to the transcript word, so highlights can target it by ID. */
  wordId: z.string().optional(),
});
export type CaptionToken = z.infer<typeof CaptionTokenSchema>;

/**
 * One caption page. Grouping happens in the builder, never in the renderer —
 * the renderer must not re-derive editing decisions (§2.1).
 */
export const CaptionEventSchema = BaseEventSchema.extend({
  type: z.literal("caption"),
  text: z.string(),
  tokens: z.array(CaptionTokenSchema).min(1),
  /** Overrides `timeline.style.caption` for this page only. */
  styleOverrideId: z.string().optional(),
});

// ─── Phase 1: semantic motion graphics ───────────────────────────────────────

export const CaptionHighlightEventSchema = BaseEventSchema.extend({
  type: z.literal("caption_highlight"),
  wordIds: z.array(z.string()).min(1),
  style: z.enum(["emphasis", "warning", "success", "money", "accent"]),
  animation: AnimationSpecSchema,
  /** Explicit colour override; otherwise derived from `style` and the palette. */
  color: z.string().optional(),
});

/**
 * Emoji overlay. `assetId` is a semantic concept ID from the icon catalogue,
 * drawn through the emoji pack — so the same event can be flipped to a line
 * icon by changing its `iconPack`.
 */
export const EmojiEventSchema = BaseEventSchema.extend({
  type: z.literal("emoji"),
  assetId: z.string().min(1),
  animation: AnimationSpecSchema,
  position: PositionSchema,
  size: SizeSchema,
  iconPack: IconPackSchema.optional(),
});

export const IconEventSchema = BaseEventSchema.extend({
  type: z.literal("icon"),
  /** Semantic concept ID (`warning`, `money`, …), not a filename. */
  assetId: z.string().min(1),
  animation: AnimationSpecSchema,
  position: PositionSchema,
  size: SizeSchema,
  /**
   * Overrides `timeline.style.iconPack` for this event only, so one icon can be
   * swapped to another style without affecting the rest of the video.
   */
  iconPack: IconPackSchema.optional(),
  /** Palette role — keeps brand control by default. */
  colorRole: ColorRoleSchema.default("accent"),
  /** Explicit colour, for one-off user control. Beats `colorRole` when set. */
  color: z.string().optional(),
});

export const LabelEventSchema = BaseEventSchema.extend({
  type: z.literal("label"),
  text: z.string().min(1),
  animation: AnimationSpecSchema,
  position: PositionSchema,
  variant: z.enum(["pill", "tag", "banner", "plain"]).default("pill"),
  colorRole: ColorRoleSchema.default("accent"),
  color: z.string().optional(),
  textColor: z.string().optional(),
});

export const CalloutEventSchema = BaseEventSchema.extend({
  type: z.literal("callout"),
  text: z.string().min(1),
  animation: AnimationSpecSchema,
  position: PositionSchema,
  variant: z.enum(["speech_bubble", "box", "underline_note"]).default("box"),
  colorRole: ColorRoleSchema.default("accent"),
  color: z.string().optional(),
  textColor: z.string().optional(),
});

export const ArrowEventSchema = BaseEventSchema.extend({
  type: z.literal("arrow"),
  animation: AnimationSpecSchema,
  from: PositionSchema,
  to: PositionSchema,
  style: z.enum(["straight", "curved", "elbow"]).default("curved"),
});

export const ShapeEventSchema = BaseEventSchema.extend({
  type: z.literal("shape"),
  assetId: z.string().min(1),
  animation: AnimationSpecSchema,
  position: PositionSchema,
  size: SizeSchema,
  colorRole: ColorRoleSchema.default("accent"),
  color: z.string().optional(),
  filled: z.boolean().optional(),
});

/** Structured number animation (§7.5, §10.4). */
export const NumberEventSchema = BaseEventSchema.extend({
  type: z.literal("number"),
  value: z.number(),
  displayFormat: z.enum([
    "integer",
    "decimal",
    "percentage",
    "currency",
    "duration",
    "ordinal",
    "quantity",
  ]),
  prefix: z.string().default(""),
  suffix: z.string().default(""),
  currency: z.string().length(3).optional(),
  decimals: z.number().int().min(0).max(4).default(0),
  animation: AnimationSpecSchema,
  position: PositionSchema,
  /** Optional caption shown beneath the figure, e.g. "of businesses". */
  caption: z.string().optional(),
  colorRole: ColorRoleSchema.default("accent"),
  color: z.string().optional(),
});

export const FullScreenTextEventSchema = BaseEventSchema.extend({
  type: z.literal("full_screen_text"),
  lines: z.array(z.string().min(1)).min(1).max(4),
  animation: AnimationSpecSchema,
  emphasis: z.enum(["normal", "strong"]).default("strong"),
  colorRole: ColorRoleSchema.default("neutral"),
  color: z.string().optional(),
  /** Dim the video behind the text so it stays readable. 0–1. */
  backdropOpacity: z.number().min(0).max(1).default(0.55),
});

// ─── Phase 2/3: stock media ──────────────────────────────────────────────────

export const ImageLayoutSchema = z.enum([
  "picture_in_picture",
  "full_screen",
  "side_card",
  "rounded_card",
  "background_blur",
  "split_screen",
  "zoom_card",
  "floating_card",
  "masked_cutout",
]);
export type ImageLayout = z.infer<typeof ImageLayoutSchema>;

export const ImageEventSchema = BaseEventSchema.extend({
  type: z.literal("image"),
  asset: ExternalAssetSchema,
  layout: ImageLayoutSchema,
  animation: MediaAnimationSchema,
});

export const VideoLayoutSchema = z.enum([
  "full_screen",
  "picture_in_picture",
  "split_screen",
  "background_layer",
  "masked_overlay",
  "phone_frame",
  "browser_frame",
]);
export type VideoLayout = z.infer<typeof VideoLayoutSchema>;

export const VideoEventSchema = BaseEventSchema.extend({
  type: z.literal("video"),
  asset: ExternalAssetSchema,
  layout: VideoLayoutSchema,
  animation: MediaAnimationSchema,
  /** Chosen segment of the stock clip — rarely its first seconds (§12.4). */
  clipStart: TimeSchema,
  clipEnd: TimeSchema,
  /** Stock audio is muted by default; speaker audio always continues (§12.5). */
  stockAudioVolume: z.number().min(0).max(1).default(0),
});

export const TransitionEventSchema = BaseEventSchema.extend({
  type: z.literal("transition"),
  kind: z.enum(["cut", "fade", "crossfade", "slide", "zoom", "mask_reveal"]),
  /** Events being transitioned between, in order. */
  betweenEventIds: z.tuple([z.string(), z.string()]).optional(),
});

// ─── Phase 4: camera ─────────────────────────────────────────────────────────

export const CameraEffectEventSchema = BaseEventSchema.extend({
  type: z.literal("camera_effect"),
  effect: z.enum(["punch_in", "slow_push", "reframe", "shake", "hold"]),
  scaleFrom: z.number().min(1).max(3).default(1),
  scaleTo: z.number().min(1).max(3).default(1),
  focusTarget: z.string().optional(),
});

// ─── Phase 5: sound ──────────────────────────────────────────────────────────

export const SoundEffectEventSchema = BaseEventSchema.extend({
  type: z.literal("sound_effect"),
  assetId: z.string().min(1),
  volume: z.number().min(0).max(1).default(0.35),
  /** The visual event this sound supports, so both can be removed together. */
  linkedEventId: z.string().optional(),
});

export const MusicEventSchema = BaseEventSchema.extend({
  type: z.literal("music"),
  assetId: z.string().min(1),
  volume: z.number().min(0).max(1).default(0.2),
  /** Automatic level reduction under speech (§14). */
  duckUnderSpeech: z.boolean().default(true),
  duckedVolume: z.number().min(0).max(1).default(0.06),
  fadeInDuration: z.number().min(0).max(10).default(1),
  fadeOutDuration: z.number().min(0).max(10).default(1),
});

// ─── Phase 6: branding ───────────────────────────────────────────────────────

export const BrandOverlayEventSchema = BaseEventSchema.extend({
  type: z.literal("brand_overlay"),
  variant: z.enum(["logo", "watermark", "intro", "outro", "cta", "lower_third"]),
  assetId: z.string().optional(),
  text: z.string().optional(),
  position: PositionSchema,
});

// ─── Union ───────────────────────────────────────────────────────────────────

export const TimelineEventSchema = z.discriminatedUnion("type", [
  VideoSourceEventSchema,
  AudioSourceEventSchema,
  CaptionEventSchema,
  CaptionHighlightEventSchema,
  EmojiEventSchema,
  IconEventSchema,
  LabelEventSchema,
  CalloutEventSchema,
  ArrowEventSchema,
  ShapeEventSchema,
  NumberEventSchema,
  FullScreenTextEventSchema,
  ImageEventSchema,
  VideoEventSchema,
  TransitionEventSchema,
  CameraEffectEventSchema,
  SoundEffectEventSchema,
  MusicEventSchema,
  BrandOverlayEventSchema,
]);

export type TimelineEvent = z.infer<typeof TimelineEventSchema>;
export type TimelineEventType = TimelineEvent["type"];

export type VideoSourceEvent = z.infer<typeof VideoSourceEventSchema>;
export type AudioSourceEvent = z.infer<typeof AudioSourceEventSchema>;
export type CaptionEvent = z.infer<typeof CaptionEventSchema>;
export type CaptionHighlightEvent = z.infer<typeof CaptionHighlightEventSchema>;
export type EmojiEvent = z.infer<typeof EmojiEventSchema>;
export type IconEvent = z.infer<typeof IconEventSchema>;
export type LabelEvent = z.infer<typeof LabelEventSchema>;
export type CalloutEvent = z.infer<typeof CalloutEventSchema>;
export type ArrowEvent = z.infer<typeof ArrowEventSchema>;
export type ShapeEvent = z.infer<typeof ShapeEventSchema>;
export type NumberEvent = z.infer<typeof NumberEventSchema>;
export type FullScreenTextEvent = z.infer<typeof FullScreenTextEventSchema>;
export type ImageEvent = z.infer<typeof ImageEventSchema>;
export type VideoEvent = z.infer<typeof VideoEventSchema>;
export type TransitionEvent = z.infer<typeof TransitionEventSchema>;
export type CameraEffectEvent = z.infer<typeof CameraEffectEventSchema>;
export type SoundEffectEvent = z.infer<typeof SoundEffectEventSchema>;
export type MusicEvent = z.infer<typeof MusicEventSchema>;
export type BrandOverlayEvent = z.infer<typeof BrandOverlayEventSchema>;

// ─── Classification ──────────────────────────────────────────────────────────

/** Which phase owns each event type — drives feature-flag gating. */
export const EVENT_PHASE: Record<TimelineEventType, EnginePhase> = {
  video_source: "captions",
  audio_source: "captions",
  caption: "captions",
  caption_highlight: "motion_graphics",
  emoji: "motion_graphics",
  icon: "motion_graphics",
  label: "motion_graphics",
  callout: "motion_graphics",
  arrow: "motion_graphics",
  shape: "motion_graphics",
  number: "motion_graphics",
  full_screen_text: "motion_graphics",
  image: "images",
  video: "broll",
  transition: "broll",
  camera_effect: "camera",
  sound_effect: "sound",
  music: "sound",
  brand_overlay: "branding",
};

/**
 * Events that dominate the frame. At most one may be active at any instant
 * (§8.3) — this set is what the density validator counts.
 */
export const MAJOR_EVENT_TYPES: ReadonlySet<TimelineEventType> = new Set([
  "image",
  "video",
  "full_screen_text",
  "callout",
  "number",
]);

/** Small supporting decoration, limited to two concurrent (§8.3). */
export const MINOR_EVENT_TYPES: ReadonlySet<TimelineEventType> = new Set([
  "emoji",
  "icon",
  "shape",
  "arrow",
  "label",
  "caption_highlight",
]);

/** Events that draw nothing and so are exempt from visual density rules. */
export const NON_VISUAL_EVENT_TYPES: ReadonlySet<TimelineEventType> = new Set([
  "audio_source",
  "sound_effect",
  "music",
  "transition",
  "camera_effect",
]);

export function isMajorEvent(event: TimelineEvent): boolean {
  return MAJOR_EVENT_TYPES.has(event.type);
}

export function isMinorEvent(event: TimelineEvent): boolean {
  return MINOR_EVENT_TYPES.has(event.type);
}

export function isVisualEvent(event: TimelineEvent): boolean {
  return !NON_VISUAL_EVENT_TYPES.has(event.type);
}

/** Default priority by type when the planner does not supply one (§8.4). */
export const DEFAULT_PRIORITY: Record<TimelineEventType, number> = {
  video_source: 100,
  audio_source: 100,
  caption: 100,
  full_screen_text: 90,
  brand_overlay: 85,
  number: 80,
  caption_highlight: 70,
  callout: 70,
  image: 60,
  video: 60,
  icon: 50,
  emoji: 50,
  label: 50,
  shape: 40,
  arrow: 40,
  transition: 40,
  camera_effect: 40,
  sound_effect: 30,
  music: 30,
};
