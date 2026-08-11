import type { CSSProperties } from "react";
import * as LucideIcons from "lucide-react";
import { resolveIcon, type IconPackId } from "@engine/asset-library";

/**
 * Draws one icon concept through a pack.
 *
 * The timeline stores a *semantic* concept ("warning"), never artwork. This is
 * where a concept becomes pixels, and it is the only place that knows packs
 * exist — so adding a pack changes nothing else in the renderer.
 */

export interface IconGlyphProps {
  /** Semantic concept ID from the icon catalogue. */
  conceptId: string;
  packId: IconPackId;
  /** Rendered size in composition pixels. */
  size: number;
  color: string;
  style?: CSSProperties;
}

export function IconGlyph({ conceptId, packId, size, color, style }: IconGlyphProps) {
  const resolved = resolveIcon(conceptId, packId);

  // An unknown concept draws nothing rather than throwing. The validator
  // rejects unregistered IDs long before this point; this is the backstop.
  if (!resolved) return null;

  const { rendering, colorable } = resolved;
  const tint = colorable ? color : undefined;

  switch (rendering.kind) {
    case "glyph":
      return (
        <span
          style={{
            fontSize: size * 0.86,
            lineHeight: 1,
            display: "inline-block",
            // Emoji carry their own colours; a text shadow keeps them legible
            // against a bright frame without altering them.
            textShadow: `0 ${size * 0.03}px ${size * 0.08}px rgba(0,0,0,0.45)`,
            ...style,
          }}
        >
          {rendering.glyph}
        </span>
      );

    case "lucide": {
      const Icon = (LucideIcons as unknown as Record<string, LucideIcons.LucideIcon>)[
        rendering.name
      ];
      if (!Icon) return null;
      return (
        <Icon
          size={size}
          color={tint}
          strokeWidth={2.25}
          absoluteStrokeWidth
          style={{ display: "block", ...style }}
        />
      );
    }

    case "svg":
      return (
        <svg
          width={size}
          height={size}
          viewBox={rendering.viewBox}
          fill={rendering.filled ? tint : "none"}
          stroke={rendering.filled ? "none" : tint}
          strokeWidth={rendering.filled ? 0 : 2}
          strokeLinecap="round"
          strokeLinejoin="round"
          style={{ display: "block", ...style }}
        >
          {rendering.paths.map((d, i) => (
            <path key={i} d={d} />
          ))}
        </svg>
      );
  }
}
