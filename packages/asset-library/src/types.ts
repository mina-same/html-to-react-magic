import type { TimelineEventType } from "@engine/timeline-schema";

/**
 * Asset and animation definitions (§10.5, §10.6).
 *
 * The design separates *what an icon means* from *how it is drawn*:
 *
 *   ICON_CATALOG   one semantic concept per entry — "warning", "money", …
 *   ICON_PACKS     each pack draws every concept in its own visual style
 *
 * The AI selects a concept. The active pack decides the artwork. Switching pack
 * restyles every icon in a video without touching a single timeline event, and
 * a user can override the concept or the pack on one event without affecting
 * the rest.
 *
 * Both catalogues are closed sets, so a model cannot invent an asset ID — the
 * timeline validator rejects anything not registered here.
 */

/** Semantic categories an asset suits, used during selection. */
export type SemanticCategory =
  | "question"
  | "warning"
  | "comparison"
  | "number"
  | "money"
  | "time"
  | "success"
  | "failure"
  | "emotion"
  | "action"
  | "instruction"
  | "problem"
  | "solution"
  | "benefit"
  | "objection"
  | "example"
  | "story"
  | "quote"
  | "list"
  | "call_to_action"
  | "transition"
  | "statistic"
  | "definition";

// ─── Semantic catalogue ──────────────────────────────────────────────────────

/** A concept an icon can express, independent of how it looks. */
export interface IconConcept {
  /** Stable semantic ID referenced by timeline events, e.g. `warning`. */
  id: string;
  /** Words that should match this concept during selection. */
  tags: string[];
  categories: SemanticCategory[];
  /** Human-readable name for the review UI's icon picker. */
  label: string;
}

// ─── Packs ───────────────────────────────────────────────────────────────────

export type IconPackId = "outline" | "lucide" | "emoji";

/** How a pack draws one concept. */
export type IconRendering =
  /** Inline SVG path data. Nothing to load, identical on every render. */
  | { kind: "svg"; viewBox: string; paths: string[]; filled?: boolean }
  /** A named icon from `lucide-react`, resolved by the renderer. */
  | { kind: "lucide"; name: string }
  /** A Unicode glyph drawn by the platform emoji font. */
  | { kind: "glyph"; glyph: string };

export interface IconPack {
  id: IconPackId;
  label: string;
  /**
   * Whether this pack's artwork accepts the palette colour. Emoji glyphs carry
   * their own colours, so tinting them does nothing.
   */
  colorable: boolean;
  /** Concept ID → artwork. A pack need not cover every concept. */
  entries: Record<string, IconRendering>;
}

// ─── Shapes ──────────────────────────────────────────────────────────────────

/**
 * Shapes are structural rather than semantic — they frame, underline or point.
 * They are not packed, because there is no meaningful stylistic variation to
 * swap between.
 */
export interface ShapeDefinition {
  id: string;
  label: string;
  tags: string[];
  categories: SemanticCategory[];
  viewBox: string;
  paths: string[];
  filled?: boolean;
  defaultAspectRatio?: number;
}

// ─── Animation ───────────────────────────────────────────────────────────────

export interface AnimationPresetDefinition {
  id: string;
  label: string;
  supportedEventTypes: TimelineEventType[];
  /** Seconds. */
  minDuration: number;
  maxDuration: number;
  allowsExitAnimation: boolean;
  allowsIdleAnimation: boolean;
  intensityRange: [number, number];
  /**
   * Motion family, used to avoid repetition: two different slide presets still
   * read as the same gesture, so they share a family.
   */
  family: "enter" | "emphasis" | "draw" | "value" | "exit" | "idle";
}
