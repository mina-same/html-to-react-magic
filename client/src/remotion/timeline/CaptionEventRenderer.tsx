import type { CSSProperties } from "react";
import { interpolate, spring, useCurrentFrame, useVideoConfig } from "remotion";
import {
  readableTextColor,
  resolveHighlightColor,
  withAlpha,
  type CaptionEvent,
  type CaptionHighlightEvent,
  type CaptionStyle,
  type Palette,
} from "@engine/timeline-schema";

/**
 * A `highlightTheme` other than `auto` forces every highlight in the project
 * onto one preset, overriding whatever the planner varied per word (§10.6) —
 * this is what makes the style panel's theme picker actually take effect.
 */
const THEME_TO_PRESET: Record<Exclude<CaptionStyle["highlightTheme"], "auto">, string> = {
  marker: "highlight",
  underline: "underline_draw",
  glow: "glow",
  outline: "outline",
};

/**
 * Draws one caption page.
 *
 * Every editing decision — which words are on this page, when the page starts
 * and ends, which direction the text runs, which words are emphasised — was
 * made upstream and is read from the events. This component only draws.
 */

/** A semantic emphasis applied to specific words within this page. */
export interface ResolvedHighlight {
  wordIds: string[];
  color: string;
  preset: string;
}

export interface CaptionEventRendererProps {
  event: CaptionEvent;
  style: CaptionStyle;
  /** Composition width, used to scale the 1080px-calibrated style values. */
  compositionWidth: number;
  currentTime: number;
  /** Highlight events currently active over this page. */
  highlights?: ResolvedHighlight[];
}

/** Maps highlight events onto the words they target. */
export function resolveHighlights(
  events: CaptionHighlightEvent[],
  palette: Palette,
): ResolvedHighlight[] {
  return events.map((event) => ({
    wordIds: event.wordIds,
    color: resolveHighlightColor(event.style, palette, event.color),
    preset: event.animation.preset,
  }));
}

export function CaptionEventRenderer({
  event,
  style,
  compositionWidth,
  currentTime,
  highlights = [],
}: CaptionEventRendererProps) {
  const scale = compositionWidth / 1080;

  // The most recently started token stays highlighted through the gaps between
  // words, so the active-word colour never flickers mid-page.
  let activeIndex = -1;
  for (let i = 0; i < event.tokens.length; i++) {
    if (currentTime >= event.tokens[i].start) activeIndex = i;
  }

  const highlightByWordId = new Map<string, ResolvedHighlight>();
  for (const highlight of highlights) {
    for (const wordId of highlight.wordIds) highlightByWordId.set(wordId, highlight);
  }

  // `verticalPosition` is a percentage from the top; the block is pinned by its
  // bottom edge so it grows upward, which is the conventional subtitle
  // behaviour and keeps the last line at a predictable height.
  const bottomPercent = 100 - style.verticalPosition;

  const containerStyle: CSSProperties = {
    position: "absolute",
    left: Math.round(style.horizontalPadding * scale),
    right: Math.round(style.horizontalPadding * scale),
    bottom: `${bottomPercent}%`,
    display: "flex",
    flexDirection: "column",
    alignItems: alignItemsFor(style.textAlign),
    pointerEvents: "none",
  };

  const blockStyle: CSSProperties = {
    display: "flex",
    flexWrap: "wrap",
    justifyContent: alignItemsFor(style.textAlign),
    direction: resolveDirection(style.direction, event.tokens),
    maxWidth: `${style.maxWidth}%`,
    rowGap: Math.round(0.15 * scale * style.fontSize),
    columnGap: Math.round(0.25 * scale * style.fontSize) + Math.round(style.wordSpacing * scale),
    padding: `${Math.round(0.3 * scale * style.fontSize)}px ${Math.round(0.6 * scale * style.fontSize)}px`,
    borderRadius: Math.round(8 * scale),
    backgroundColor:
      style.backgroundOpacity > 0
        ? hexToRgba(style.backgroundColor, style.backgroundOpacity)
        : "transparent",
  };

  return (
    <div style={containerStyle}>
      <div style={blockStyle}>
        {event.tokens.map((token, index) => (
          <WordSpan
            key={`${event.id}_${index}`}
            text={token.text}
            isActive={index === activeIndex}
            activeSince={token.start}
            highlight={token.wordId ? highlightByWordId.get(token.wordId) : undefined}
            style={style}
            scale={scale}
          />
        ))}
      </div>
    </div>
  );
}

// ─── Word ────────────────────────────────────────────────────────────────────

interface WordSpanProps {
  text: string;
  isActive: boolean;
  /** Timeline time at which this word became active, in seconds. */
  activeSince: number;
  highlight?: ResolvedHighlight;
  style: CaptionStyle;
  scale: number;
}

function WordSpan({ text, isActive, activeSince, highlight, style, scale }: WordSpanProps) {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();

  const display = style.textTransform === "uppercase" ? text.toUpperCase() : text;
  const strokeWidth = Math.round(style.strokeWidth * scale);
  const letterSpacing = Math.round(style.letterSpacing * scale * 10) / 10;

  // `highlightTheme` on the project overrides whatever preset this
  // particular word was planned with — a user picking one theme in the
  // style panel expects every highlight to obey it, not just future ones.
  const preset =
    highlight && style.highlightTheme !== "auto"
      ? THEME_TO_PRESET[style.highlightTheme]
      : highlight?.preset;

  // A semantic highlight outranks the active-word colour: emphasis is an
  // editing decision, whereas the active word is just playback feedback.
  const color = highlight ? highlight.color : isActive ? style.activeWordColor : style.textColor;

  const spanStyle: CSSProperties = {
    fontFamily: style.fontFamily,
    fontSize: Math.round(style.fontSize * scale),
    fontWeight: style.fontWeight,
    color: highlight && preset === "highlight" ? readableTextColor(highlight.color) : color,
    display: "inline-block",
    position: "relative",
    letterSpacing: letterSpacing !== 0 ? `${letterSpacing}px` : undefined,
    textShadow: style.shadowEnabled
      ? `0 ${Math.round(2 * scale)}px ${Math.round(8 * scale)}px rgba(0,0,0,0.9), 0 0 ${Math.round(4 * scale)}px rgba(0,0,0,0.8)`
      : undefined,
    WebkitTextStroke: strokeWidth > 0 ? `${strokeWidth}px ${style.strokeColor}` : undefined,
    ...highlightDecoration(highlight, preset, scale, style.fontSize),
    ...activeTransform(style.animation, isActive ? frame - activeSince * fps : -1, fps),
  };

  return (
    <span style={spanStyle}>
      {display}
      {highlight && preset === "underline_draw" && (
        <span
          style={{
            position: "absolute",
            left: 0,
            right: 0,
            bottom: -Math.round(0.06 * style.fontSize * scale),
            height: Math.round(0.09 * style.fontSize * scale),
            borderRadius: 999,
            backgroundColor: highlight.color,
          }}
        />
      )}
    </span>
  );
}

/** Background or glow applied by a highlight preset. */
function highlightDecoration(
  highlight: ResolvedHighlight | undefined,
  preset: string | undefined,
  scale: number,
  fontSize: number,
): CSSProperties {
  if (!highlight) return {};
  switch (preset) {
    case "highlight":
      return {
        backgroundColor: highlight.color,
        padding: `0 ${Math.round(0.12 * fontSize * scale)}px`,
        borderRadius: Math.round(0.08 * fontSize * scale),
      };
    case "glow":
      return { textShadow: `0 0 ${Math.round(0.3 * fontSize * scale)}px ${highlight.color}` };
    case "outline":
      return {
        color: highlight.color,
        padding: `0 ${Math.round(0.1 * fontSize * scale)}px`,
        borderRadius: Math.round(0.07 * fontSize * scale),
        border: `${Math.max(1, Math.round(0.035 * fontSize * scale))}px solid ${highlight.color}`,
        backgroundColor: withAlpha(highlight.color, 0.14),
      };
    default:
      return {};
  }
}

/**
 * Emphasis applied to the active word, driven by frames elapsed since that
 * word became active. Deriving it from the word's own start time — rather than
 * from the absolute frame number — is what makes the animation identical on
 * every render and independent of where the page sits in the video.
 */
function activeTransform(
  animation: CaptionStyle["animation"],
  framesSinceActive: number,
  fps: number,
): CSSProperties {
  if (animation === "none" || framesSinceActive < 0) return { transform: "scale(1)" };

  switch (animation) {
    case "pop": {
      // Overshoots to ~1.18 and settles at 1.12, which reads as a pulse.
      const progress = spring({
        frame: framesSinceActive,
        fps,
        config: { damping: 11, stiffness: 200 },
      });
      const scale = interpolate(progress, [0, 1], [1, 1.12], { extrapolateRight: "clamp" });
      return { transform: `scale(${scale})`, transformOrigin: "center bottom" };
    }
    case "fade": {
      const opacity = interpolate(framesSinceActive, [0, fps * 0.15], [0.55, 1], {
        extrapolateLeft: "clamp",
        extrapolateRight: "clamp",
      });
      return { transform: "scale(1)", opacity };
    }
    case "slide": {
      const offset = interpolate(framesSinceActive, [0, fps * 0.2], [0.14, 0], {
        extrapolateLeft: "clamp",
        extrapolateRight: "clamp",
      });
      return {
        transform: `translateY(${offset}em) scale(1.04)`,
        transformOrigin: "center bottom",
      };
    }
    default:
      return { transform: "scale(1)" };
  }
}

// ─── Helpers ─────────────────────────────────────────────────────────────────

/** "auto" reads the page's own text — an Arabic page renders RTL and an
 * English page renders LTR even within the same project — instead of
 * silently collapsing to LTR the way a bare `direction === "rtl" ? … : "ltr"`
 * check does for any non-"rtl" value, including "auto" itself. */
function resolveDirection(
  dir: CaptionStyle["direction"],
  tokens: { text: string }[],
): "ltr" | "rtl" {
  if (dir === "ltr") return "ltr";
  if (dir === "rtl") return "rtl";
  const rtlRe = /[؀-ۿ]/;
  return tokens.some((t) => rtlRe.test(t.text)) ? "rtl" : "ltr";
}

function alignItemsFor(align: CaptionStyle["textAlign"]): CSSProperties["alignItems"] {
  if (align === "center") return "center";
  if (align === "right") return "flex-end";
  return "flex-start";
}

function hexToRgba(hex: string, opacity: number): string {
  const clean = hex.replace("#", "");
  const r = parseInt(clean.slice(0, 2), 16);
  const g = parseInt(clean.slice(2, 4), 16);
  const b = parseInt(clean.slice(4, 6), 16);
  return `rgba(${r},${g},${b},${opacity})`;
}
