import type {
  AnimationRegistry,
  AssetRegistry,
  TimelineEventType,
} from "@engine/timeline-schema";
import { ANIMATION_PRESETS, animationPreset } from "./animations.js";
import { ICON_CATALOG } from "./icons.js";
import { SHAPES } from "./shapes.js";

/**
 * Concrete registries backing the timeline validator's
 * `AssetRegistry` / `AnimationRegistry` interfaces.
 *
 * Wiring these in is what turns "the AI may only use registered IDs" from an
 * interface into an enforced rule.
 */

const ICON_IDS = new Set(ICON_CATALOG.map((c) => c.id));
const SHAPE_IDS = new Set(SHAPES.map((s) => s.id));

/**
 * Asset IDs are the *semantic* concept IDs. Which artwork a concept resolves to
 * depends on the active icon pack, and is therefore not a validation concern —
 * every pack falls back to `outline`, which covers the whole catalogue.
 */
export const assetRegistry: AssetRegistry = {
  has(assetId) {
    return ICON_IDS.has(assetId) || SHAPE_IDS.has(assetId);
  },
  kindOf(assetId) {
    if (ICON_IDS.has(assetId)) return "icon";
    if (SHAPE_IDS.has(assetId)) return "shape";
    return undefined;
  },
};

export const animationRegistry: AnimationRegistry = {
  has(presetId) {
    return animationPreset(presetId) !== undefined;
  },
  supports(presetId, eventType) {
    const preset = animationPreset(presetId);
    if (!preset) return false;
    return preset.supportedEventTypes.includes(eventType);
  },
  durationRange(presetId) {
    const preset = animationPreset(presetId);
    return preset ? [preset.minDuration, preset.maxDuration] : undefined;
  },
};

/** Both registries, for passing straight into validation options. */
export const assetLibraryRegistries = {
  assetRegistry,
  animationRegistry,
};

/** Clamps a requested duration into a preset's supported window. */
export function clampAnimationDuration(presetId: string, duration: number): number {
  const preset = animationPreset(presetId);
  if (!preset) return duration;
  return Math.min(Math.max(duration, preset.minDuration), preset.maxDuration);
}

/**
 * First preset from `candidates` that supports `eventType`, else the first
 * supported preset in the catalogue. Used by the planner to degrade gracefully
 * rather than emit an invalid combination.
 */
export function firstSupportedPreset(
  candidates: string[],
  eventType: TimelineEventType,
): string | undefined {
  for (const id of candidates) {
    if (animationRegistry.supports(id, eventType)) return id;
  }
  return ANIMATION_PRESETS.find((p) => p.supportedEventTypes.includes(eventType))?.id;
}
