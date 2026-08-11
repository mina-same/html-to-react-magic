import type { AnimationPresetDefinition } from "./types.js";

/**
 * Animation preset catalogue (§10.6).
 *
 * Each preset is implemented once as a reusable Remotion component. The AI
 * chooses a preset ID, a duration and an intensity — never animation code.
 *
 * `family` groups presets by gesture so the density validator can catch
 * repetition: two different slide directions still read as the same move.
 */

const OVERLAY_TYPES = ["emoji", "icon", "shape", "label", "callout", "arrow"] as const;

export const ANIMATION_PRESETS: AnimationPresetDefinition[] = [
  // ─── Entrances ─────────────────────────────────────────────────────────────
  {
    id: "pop",
    label: "Pop",
    supportedEventTypes: [...OVERLAY_TYPES, "number", "full_screen_text"],
    minDuration: 0.2,
    maxDuration: 1,
    allowsExitAnimation: true,
    allowsIdleAnimation: false,
    intensityRange: [0.3, 1],
    family: "enter",
  },
  {
    id: "spring_in",
    label: "Spring in",
    supportedEventTypes: [...OVERLAY_TYPES, "number", "full_screen_text"],
    minDuration: 0.3,
    maxDuration: 1.2,
    allowsExitAnimation: true,
    allowsIdleAnimation: false,
    intensityRange: [0.2, 1],
    family: "enter",
  },
  {
    id: "slide_up",
    label: "Slide up",
    supportedEventTypes: [...OVERLAY_TYPES, "number", "full_screen_text", "image", "video"],
    minDuration: 0.25,
    maxDuration: 1,
    allowsExitAnimation: true,
    allowsIdleAnimation: false,
    intensityRange: [0.2, 1],
    family: "enter",
  },
  {
    id: "slide_down",
    label: "Slide down",
    supportedEventTypes: [...OVERLAY_TYPES, "number", "image", "video"],
    minDuration: 0.25,
    maxDuration: 1,
    allowsExitAnimation: true,
    allowsIdleAnimation: false,
    intensityRange: [0.2, 1],
    family: "enter",
  },
  {
    id: "slide_left",
    label: "Slide from right",
    supportedEventTypes: [...OVERLAY_TYPES, "number", "image", "video"],
    minDuration: 0.25,
    maxDuration: 1,
    allowsExitAnimation: true,
    allowsIdleAnimation: false,
    intensityRange: [0.2, 1],
    family: "enter",
  },
  {
    id: "slide_right",
    label: "Slide from left",
    supportedEventTypes: [...OVERLAY_TYPES, "number", "image", "video"],
    minDuration: 0.25,
    maxDuration: 1,
    allowsExitAnimation: true,
    allowsIdleAnimation: false,
    intensityRange: [0.2, 1],
    family: "enter",
  },
  {
    id: "fade",
    label: "Fade",
    supportedEventTypes: [
      ...OVERLAY_TYPES,
      "number",
      "full_screen_text",
      "image",
      "video",
      "brand_overlay",
    ],
    minDuration: 0.15,
    maxDuration: 1.5,
    allowsExitAnimation: true,
    allowsIdleAnimation: false,
    intensityRange: [0.1, 0.6],
    family: "enter",
  },
  {
    id: "scale",
    label: "Scale in",
    supportedEventTypes: [...OVERLAY_TYPES, "number", "image"],
    minDuration: 0.2,
    maxDuration: 1,
    allowsExitAnimation: true,
    allowsIdleAnimation: false,
    intensityRange: [0.2, 1],
    family: "enter",
  },
  {
    id: "typewriter",
    label: "Typewriter",
    supportedEventTypes: ["label", "callout", "full_screen_text"],
    minDuration: 0.4,
    maxDuration: 2.5,
    allowsExitAnimation: true,
    allowsIdleAnimation: false,
    intensityRange: [0.3, 1],
    family: "enter",
  },
  {
    id: "word_reveal",
    label: "Word reveal",
    supportedEventTypes: ["full_screen_text", "callout"],
    minDuration: 0.4,
    maxDuration: 2.5,
    allowsExitAnimation: true,
    allowsIdleAnimation: false,
    intensityRange: [0.3, 1],
    family: "enter",
  },

  // ─── Emphasis ──────────────────────────────────────────────────────────────
  {
    id: "bounce",
    label: "Bounce",
    supportedEventTypes: [...OVERLAY_TYPES, "number"],
    minDuration: 0.3,
    maxDuration: 1.2,
    allowsExitAnimation: false,
    allowsIdleAnimation: true,
    intensityRange: [0.3, 1],
    family: "emphasis",
  },
  {
    id: "pulse",
    label: "Pulse",
    supportedEventTypes: [...OVERLAY_TYPES, "number", "caption_highlight"],
    minDuration: 0.3,
    maxDuration: 2,
    allowsExitAnimation: false,
    allowsIdleAnimation: true,
    intensityRange: [0.2, 0.8],
    family: "emphasis",
  },
  {
    id: "shake",
    label: "Shake",
    supportedEventTypes: [...OVERLAY_TYPES, "caption_highlight"],
    minDuration: 0.2,
    maxDuration: 0.8,
    allowsExitAnimation: false,
    allowsIdleAnimation: false,
    intensityRange: [0.2, 0.7],
    family: "emphasis",
  },
  {
    id: "flash",
    label: "Flash",
    supportedEventTypes: [...OVERLAY_TYPES, "caption_highlight"],
    minDuration: 0.15,
    maxDuration: 0.6,
    allowsExitAnimation: false,
    allowsIdleAnimation: false,
    intensityRange: [0.2, 0.8],
    family: "emphasis",
  },
  {
    id: "glow",
    label: "Glow",
    supportedEventTypes: [...OVERLAY_TYPES, "caption_highlight", "number"],
    minDuration: 0.3,
    maxDuration: 2,
    allowsExitAnimation: false,
    allowsIdleAnimation: true,
    intensityRange: [0.2, 1],
    family: "emphasis",
  },
  {
    id: "rotate",
    label: "Rotate in",
    supportedEventTypes: [...OVERLAY_TYPES],
    minDuration: 0.3,
    maxDuration: 1.2,
    allowsExitAnimation: true,
    allowsIdleAnimation: false,
    intensityRange: [0.2, 1],
    family: "enter",
  },

  // ─── Caption highlight treatments ──────────────────────────────────────────
  {
    id: "highlight",
    label: "Highlight box",
    supportedEventTypes: ["caption_highlight"],
    minDuration: 0.15,
    maxDuration: 1.5,
    allowsExitAnimation: false,
    allowsIdleAnimation: false,
    intensityRange: [0.2, 1],
    family: "emphasis",
  },
  {
    id: "underline_draw",
    label: "Underline draw",
    supportedEventTypes: ["caption_highlight", "shape"],
    minDuration: 0.2,
    maxDuration: 1,
    allowsExitAnimation: false,
    allowsIdleAnimation: false,
    intensityRange: [0.3, 1],
    family: "draw",
  },
  {
    id: "outline",
    label: "Outline chip",
    supportedEventTypes: ["caption_highlight"],
    minDuration: 0.15,
    maxDuration: 1.5,
    allowsExitAnimation: false,
    allowsIdleAnimation: false,
    intensityRange: [0.2, 1],
    family: "emphasis",
  },
  {
    id: "circle_draw",
    label: "Circle draw",
    supportedEventTypes: ["caption_highlight", "shape"],
    minDuration: 0.3,
    maxDuration: 1.2,
    allowsExitAnimation: false,
    allowsIdleAnimation: false,
    intensityRange: [0.3, 1],
    family: "draw",
  },
  {
    id: "arrow_draw",
    label: "Arrow draw",
    supportedEventTypes: ["arrow", "shape"],
    minDuration: 0.3,
    maxDuration: 1.2,
    allowsExitAnimation: false,
    allowsIdleAnimation: false,
    intensityRange: [0.3, 1],
    family: "draw",
  },

  // ─── Value-driven ──────────────────────────────────────────────────────────
  {
    id: "count_up",
    label: "Count up",
    supportedEventTypes: ["number"],
    minDuration: 0.4,
    maxDuration: 2.5,
    allowsExitAnimation: true,
    allowsIdleAnimation: false,
    intensityRange: [0.2, 1],
    family: "value",
  },
  {
    id: "progress_bar",
    label: "Progress bar",
    supportedEventTypes: ["number"],
    minDuration: 0.5,
    maxDuration: 2.5,
    allowsExitAnimation: true,
    allowsIdleAnimation: false,
    intensityRange: [0.2, 1],
    family: "value",
  },

  // ─── Idle ──────────────────────────────────────────────────────────────────
  {
    id: "slow_zoom",
    label: "Slow zoom",
    supportedEventTypes: ["image", "video"],
    minDuration: 1,
    maxDuration: 12,
    allowsExitAnimation: false,
    allowsIdleAnimation: true,
    intensityRange: [0.1, 0.5],
    family: "idle",
  },
];

export const ANIMATION_PRESET_IDS: ReadonlySet<string> = new Set(
  ANIMATION_PRESETS.map((p) => p.id),
);

export function animationPreset(id: string): AnimationPresetDefinition | undefined {
  return ANIMATION_PRESETS.find((p) => p.id === id);
}

/** Presets usable for a given event type, for the review UI's picker. */
export function presetsForEventType(eventType: string): AnimationPresetDefinition[] {
  return ANIMATION_PRESETS.filter((p) =>
    (p.supportedEventTypes as readonly string[]).includes(eventType),
  );
}
