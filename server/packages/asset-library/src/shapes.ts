import type { ShapeDefinition } from "./types.js";

/**
 * Shape library v1.
 *
 * Shapes are structural rather than semantic — they frame, underline or point at
 * something. Selection is driven by the event type that needs them, not by
 * transcript meaning, so tags are sparse by design and shapes are not packed.
 */

const VB = "0 0 100 100";

export const SHAPES: ShapeDefinition[] = [
  {
    id: "circle",
    label: "Circle",
    tags: ["circle", "ring", "highlight", "around"],
    categories: ["transition"],
    viewBox: VB,
    paths: ["M50 6 a44 44 0 1 1-.1 0 z"],
    defaultAspectRatio: 1,
  },
  {
    id: "rectangle",
    label: "Rectangle",
    tags: ["box", "frame", "rectangle", "panel"],
    categories: ["comparison", "definition"],
    viewBox: VB,
    paths: ["M6 20 H94 V80 H6 Z"],
  },
  {
    id: "underline",
    label: "Underline",
    tags: ["underline", "emphasis", "stress"],
    categories: ["transition"],
    viewBox: VB,
    // A slight arc reads as hand-drawn rather than a ruled line.
    paths: ["M6 62 Q50 78 94 58"],
    defaultAspectRatio: 4,
  },
  {
    id: "arrow",
    label: "Arrow",
    tags: ["arrow", "point", "direction", "next"],
    categories: ["transition", "instruction"],
    viewBox: VB,
    paths: ["M10 50 H84", "M66 32 L86 50 L66 68"],
    defaultAspectRatio: 2,
  },
  {
    id: "speech-bubble",
    label: "Speech bubble",
    tags: ["quote", "said", "speech", "comment"],
    categories: ["quote", "story"],
    viewBox: VB,
    paths: ["M10 14 H90 V66 H40 L22 84 V66 H10 Z"],
    defaultAspectRatio: 1.4,
  },
  {
    id: "burst",
    label: "Burst",
    tags: ["burst", "pop", "attention", "new"],
    categories: ["call_to_action", "emotion"],
    viewBox: VB,
    paths: [
      "M50 4 L60 30 L88 22 L72 46 L94 62 L66 66 L70 94 L50 74 L30 94 L34 66 L6 62 L28 46 L12 22 L40 30 Z",
    ],
    defaultAspectRatio: 1,
  },
];

export function shapeById(id: string): ShapeDefinition | undefined {
  return SHAPES.find((s) => s.id === id);
}
