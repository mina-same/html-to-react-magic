import type { TimelineEventType } from "./events.js";

/**
 * Registry interfaces the validator depends on.
 *
 * The asset and animation libraries land in Milestone 3. Defining the
 * interfaces now lets the validator enforce "the AI must select only IDs
 * present in the registry" (§10.5) from day one, and lets Phase 0 pass an
 * empty registry without any conditional logic.
 */

export interface AssetRegistry {
  has(assetId: string): boolean;
  /** Asset kind, used to reject e.g. a shape ID used as an emoji. */
  kindOf(assetId: string): string | undefined;
}

export interface AnimationRegistry {
  has(presetId: string): boolean;
  /** Whether the preset is declared compatible with this event type. */
  supports(presetId: string, eventType: TimelineEventType): boolean;
  /** Allowed duration window, in seconds. */
  durationRange(presetId: string): [number, number] | undefined;
}

/**
 * Registries that accept nothing. Phase 0 emits no asset- or animation-bearing
 * events, so any such event reaching the validator is a bug worth surfacing.
 */
export const EMPTY_ASSET_REGISTRY: AssetRegistry = {
  has: () => false,
  kindOf: () => undefined,
};

export const EMPTY_ANIMATION_REGISTRY: AnimationRegistry = {
  has: () => false,
  supports: () => false,
  durationRange: () => undefined,
};

/**
 * Registries that accept everything. For tests and for local experiments
 * before the real libraries exist — never wire this into production, or §2.4
 * stops holding.
 */
export const PERMISSIVE_ASSET_REGISTRY: AssetRegistry = {
  has: () => true,
  kindOf: () => undefined,
};

export const PERMISSIVE_ANIMATION_REGISTRY: AnimationRegistry = {
  has: () => true,
  supports: () => true,
  durationRange: () => undefined,
};
