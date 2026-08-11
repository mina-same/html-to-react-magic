import type { Anchor, Position, SafeZones, Size } from "./common.js";

/**
 * Layout maths shared by the validator and the renderer.
 *
 * Both must agree exactly on where an event lands: the validator rejects an
 * overlay that breaches a safe zone, and if the renderer then placed it a few
 * pixels elsewhere the check would be meaningless.
 */

export interface Box {
  left: number;
  top: number;
  width: number;
  height: number;
}

/** Fraction of the composition each anchor sits at. */
const ANCHOR_FRACTIONS: Record<Anchor, { x: number; y: number }> = {
  "top-left": { x: 0, y: 0 },
  "top-center": { x: 0.5, y: 0 },
  "top-right": { x: 1, y: 0 },
  "center-left": { x: 0, y: 0.5 },
  center: { x: 0.5, y: 0.5 },
  "center-right": { x: 1, y: 0.5 },
  "bottom-left": { x: 0, y: 1 },
  "bottom-center": { x: 0.5, y: 1 },
  "bottom-right": { x: 1, y: 1 },
};

/**
 * Resolves an anchor + pixel offset into an absolute box.
 *
 * Sizes and offsets are authored against a 1080px-wide composition and scaled
 * linearly, matching how the caption style already behaves.
 */
export function resolveBox(
  position: Position,
  size: Size,
  compositionWidth: number,
  compositionHeight: number,
): Box {
  const scale = compositionWidth / 1080;
  const width = size.width * scale;
  const height = size.height * scale;
  const fraction = ANCHOR_FRACTIONS[position.anchor];

  // The anchor point names the element's own alignment too: a `top-right`
  // element is flush to the top-right corner, not centred on it.
  const left = fraction.x * compositionWidth - fraction.x * width + position.offsetX * scale;
  const top = fraction.y * compositionHeight - fraction.y * height + position.offsetY * scale;

  return { left, top, width, height };
}

/** Safe zones converted from percentages to an absolute inner rectangle. */
export function safeArea(
  safeZones: SafeZones,
  compositionWidth: number,
  compositionHeight: number,
): Box {
  const left = (safeZones.left / 100) * compositionWidth;
  const top = (safeZones.top / 100) * compositionHeight;
  return {
    left,
    top,
    width: compositionWidth - left - (safeZones.right / 100) * compositionWidth,
    height: compositionHeight - top - (safeZones.bottom / 100) * compositionHeight,
  };
}

/** How far, in pixels, `box` spills outside `area` on its worst edge. */
export function safeZoneBreach(box: Box, area: Box): number {
  return Math.max(
    0,
    area.left - box.left,
    area.top - box.top,
    box.left + box.width - (area.left + area.width),
    box.top + box.height - (area.top + area.height),
  );
}

/** Vertical band the caption block occupies, used to keep overlays clear of it. */
export function captionBand(
  verticalPosition: number,
  compositionHeight: number,
  estimatedLines = 2,
  fontSize = 72,
  compositionWidth = 1080,
): { top: number; bottom: number } {
  const scale = compositionWidth / 1080;
  const lineHeight = fontSize * 1.3 * scale;
  const bottom = compositionHeight * (verticalPosition / 100);
  return { top: bottom - lineHeight * estimatedLines, bottom };
}

export function boxesIntersect(a: Box, b: Box): boolean {
  return !(
    a.left + a.width <= b.left ||
    b.left + b.width <= a.left ||
    a.top + a.height <= b.top ||
    b.top + b.height <= a.top
  );
}
