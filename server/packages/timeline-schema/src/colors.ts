import type { ColorRole, Palette } from "./style.js";

/**
 * Colour resolution, shared by the renderer and the review UI.
 *
 * Precedence is fixed and deliberate:
 *
 *   1. an explicit `color` on the event   — a user's one-off decision
 *   2. the event's `colorRole`            — the AI's brand-safe choice
 *   3. the palette accent                 — fallback
 *
 * Keeping this in one function means recolouring a whole video is a single
 * palette edit, while a user can still override any individual overlay.
 */
export function resolveColor(
  event: { color?: string; colorRole?: ColorRole },
  palette: Palette,
): string {
  if (event.color) return event.color;
  if (event.colorRole) return palette[event.colorRole];
  return palette.accent;
}

/** Colour for a caption highlight, derived from its semantic style. */
export function resolveHighlightColor(
  style: "emphasis" | "warning" | "success" | "money" | "accent",
  palette: Palette,
  override?: string,
): string {
  if (override) return override;
  switch (style) {
    case "warning":
      return palette.warning;
    case "success":
      return palette.success;
    case "money":
      return palette.money;
    case "emphasis":
      return palette.accent;
    case "accent":
      return palette.secondary;
  }
}

/** `#RRGGBB` → `rgba(r,g,b,a)`. Passes through non-hex values unchanged. */
export function withAlpha(color: string, alpha: number): string {
  if (!color.startsWith("#")) return color;
  const hex = color.slice(1);
  const full =
    hex.length === 3
      ? hex
          .split("")
          .map((c) => c + c)
          .join("")
      : hex;
  const r = parseInt(full.slice(0, 2), 16);
  const g = parseInt(full.slice(2, 4), 16);
  const b = parseInt(full.slice(4, 6), 16);
  return `rgba(${r},${g},${b},${alpha})`;
}

/**
 * Black or white, whichever stays readable on `background`. Used for text sitting
 * inside a palette-coloured pill, where the palette is user-editable and a
 * hardcoded text colour would eventually become unreadable.
 */
export function readableTextColor(background: string): string {
  if (!background.startsWith("#")) return "#FFFFFF";
  const hex = background.slice(1);
  const full =
    hex.length === 3
      ? hex
          .split("")
          .map((c) => c + c)
          .join("")
      : hex;
  const r = parseInt(full.slice(0, 2), 16) / 255;
  const g = parseInt(full.slice(2, 4), 16) / 255;
  const b = parseInt(full.slice(4, 6), 16) / 255;

  // Relative luminance, per WCAG.
  const channel = (c: number) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
  const luminance = 0.2126 * channel(r) + 0.7152 * channel(g) + 0.0722 * channel(b);

  return luminance > 0.45 ? "#111111" : "#FFFFFF";
}
