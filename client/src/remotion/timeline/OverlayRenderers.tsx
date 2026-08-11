import type { CSSProperties, ReactNode } from "react";
import { useCurrentFrame, useVideoConfig } from "remotion";
import { shapeById } from "@engine/asset-library";
import {
  readableTextColor,
  resolveBox,
  resolveColor,
  withAlpha,
  type CalloutEvent,
  type EmojiEvent,
  type FullScreenTextEvent,
  type IconEvent,
  type LabelEvent,
  type NumberEvent,
  type ShapeEvent,
  type TimelineDocument,
} from "@engine/timeline-schema";
import { animationStyle, countUpValue, drawProgress, typewriterLength } from "./animations";
import { IconGlyph } from "./IconGlyph";

/**
 * Motion-graphic overlay renderers.
 *
 * Each reads a validated event and draws it. None of them decides anything:
 * position, colour, animation, duration and content all arrive on the event.
 */

interface RendererProps<T> {
  event: T;
  timeline: TimelineDocument;
}

/** Frame-derived animation inputs shared by every overlay. */
function useAnimation(event: { start: number; end: number; animation?: { duration?: number; intensity?: number } }) {
  const frame = useCurrentFrame();
  const { fps, width } = useVideoConfig();
  return {
    frame,
    fps,
    durationInFrames: Math.max(1, Math.round((event.end - event.start) * fps)),
    duration: event.animation?.duration ?? 0.4,
    intensity: event.animation?.intensity ?? 0.6,
    scale: width / 1080,
  };
}

/** Positions a box using the same maths the safe-zone validator uses. */
function positionedStyle(
  event: { position: { anchor: string; offsetX: number; offsetY: number } },
  size: { width: number; height: number },
  timeline: TimelineDocument,
): CSSProperties {
  const box = resolveBox(
    event.position as Parameters<typeof resolveBox>[0],
    size,
    timeline.metadata.width,
    timeline.metadata.height,
  );
  return { position: "absolute", left: box.left, top: box.top, width: box.width, height: box.height };
}

// ─── Icon and emoji ──────────────────────────────────────────────────────────

export function IconEventRenderer({ event, timeline }: RendererProps<IconEvent | EmojiEvent>) {
  const anim = useAnimation(event);
  const isEmoji = event.type === "emoji";

  // An emoji event is the same concept drawn through the emoji pack, so the two
  // event types differ only in which pack they default to.
  const packId = event.iconPack ?? (isEmoji ? "emoji" : timeline.style.iconPack);
  const color = isEmoji
    ? timeline.style.palette.neutral
    : resolveColor(event as IconEvent, timeline.style.palette);

  const size = Math.min(event.size.width, event.size.height) * anim.scale;

  return (
    <div
      style={{
        ...positionedStyle(event, event.size, timeline),
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        color,
        ...animationStyle(event.animation.preset, anim),
      }}
    >
      <IconGlyph conceptId={event.assetId} packId={packId} size={size} color={color} />
    </div>
  );
}

// ─── Shape ───────────────────────────────────────────────────────────────────

export function ShapeEventRenderer({ event, timeline }: RendererProps<ShapeEvent>) {
  const anim = useAnimation(event);
  const shape = shapeById(event.assetId);
  if (!shape) return null;

  const color = resolveColor(event, timeline.style.palette);
  const isDraw = event.animation.preset.endsWith("_draw");
  const progress = drawProgress(anim);

  return (
    <div
      style={{
        ...positionedStyle(event, event.size, timeline),
        color,
        ...(isDraw ? {} : animationStyle(event.animation.preset, anim)),
      }}
    >
      <svg
        width="100%"
        height="100%"
        viewBox={shape.viewBox}
        preserveAspectRatio="none"
        fill={event.filled ?? shape.filled ? color : "none"}
        stroke={event.filled ?? shape.filled ? "none" : color}
        strokeWidth={5}
        strokeLinecap="round"
        strokeLinejoin="round"
      >
        {shape.paths.map((d, i) => (
          <path
            key={i}
            d={d}
            // Drawing is a dash offset animation: the stroke is one long dash
            // that is progressively revealed.
            {...(isDraw
              ? {
                  pathLength: 1,
                  strokeDasharray: 1,
                  strokeDashoffset: 1 - progress,
                }
              : {})}
          />
        ))}
      </svg>
    </div>
  );
}

// ─── Number ──────────────────────────────────────────────────────────────────

export function NumberEventRenderer({ event, timeline }: RendererProps<NumberEvent>) {
  const anim = useAnimation(event);
  const color = resolveColor(event, timeline.style.palette);

  const isCounting = event.animation.preset === "count_up";
  const value = isCounting
    ? countUpValue(event.value, event.animation.from ?? 0, anim)
    : event.value;

  const display = `${event.prefix}${formatValue(value, event.decimals)}${event.suffix}`;
  const fontSize = 180 * anim.scale;

  const box = positionedStyle(event, { width: 700, height: 320 }, timeline);

  return (
    <div
      style={{
        ...box,
        display: "flex",
        flexDirection: "column",
        alignItems: "center",
        justifyContent: "center",
        gap: 8 * anim.scale,
        ...animationStyle(isCounting ? "pop" : event.animation.preset, anim),
      }}
    >
      <span
        style={{
          fontFamily: timeline.style.fontFamily,
          fontSize,
          fontWeight: 900,
          color,
          lineHeight: 1,
          letterSpacing: -2 * anim.scale,
          textShadow: `0 ${4 * anim.scale}px ${16 * anim.scale}px rgba(0,0,0,0.75)`,
          // Tabular figures stop the layout jittering as digits change.
          fontVariantNumeric: "tabular-nums",
        }}
      >
        {display}
      </span>
      {event.caption && (
        <span
          style={{
            fontFamily: timeline.style.fontFamily,
            fontSize: 42 * anim.scale,
            fontWeight: 700,
            color: timeline.style.palette.neutral,
            textShadow: `0 ${2 * anim.scale}px ${10 * anim.scale}px rgba(0,0,0,0.8)`,
          }}
        >
          {event.caption}
        </span>
      )}

      {event.animation.preset === "progress_bar" && (
        <ProgressBar value={value} max={100} color={color} scale={anim.scale} />
      )}
    </div>
  );
}

function ProgressBar({
  value,
  max,
  color,
  scale,
}: {
  value: number;
  max: number;
  color: string;
  scale: number;
}) {
  const percent = Math.max(0, Math.min(100, (value / max) * 100));
  return (
    <div
      style={{
        width: 460 * scale,
        height: 22 * scale,
        borderRadius: 999,
        backgroundColor: "rgba(255,255,255,0.22)",
        overflow: "hidden",
      }}
    >
      <div style={{ width: `${percent}%`, height: "100%", backgroundColor: color }} />
    </div>
  );
}

function formatValue(value: number, decimals: number): string {
  return value.toLocaleString("en-US", {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  });
}

// ─── Label and callout ───────────────────────────────────────────────────────

export function LabelEventRenderer({ event, timeline }: RendererProps<LabelEvent>) {
  const anim = useAnimation(event);
  const background = resolveColor(event, timeline.style.palette);
  const textColor = event.textColor ?? readableTextColor(background);

  const text =
    event.animation.preset === "typewriter"
      ? event.text.slice(0, typewriterLength(event.text, anim))
      : event.text;

  return (
    <div
      style={{
        ...positionedStyle(event, { width: 520, height: 130 }, timeline),
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        ...animationStyle(event.animation.preset, anim),
      }}
    >
      <span
        style={{
          fontFamily: timeline.style.fontFamily,
          fontSize: 52 * anim.scale,
          fontWeight: 800,
          color: textColor,
          backgroundColor: event.variant === "plain" ? "transparent" : background,
          padding:
            event.variant === "plain"
              ? 0
              : `${14 * anim.scale}px ${30 * anim.scale}px`,
          borderRadius: event.variant === "pill" ? 999 : 12 * anim.scale,
          whiteSpace: "nowrap",
          direction: timeline.metadata.textDirection,
        }}
      >
        {text}
      </span>
    </div>
  );
}

export function CalloutEventRenderer({ event, timeline }: RendererProps<CalloutEvent>) {
  const anim = useAnimation(event);
  const accent = resolveColor(event, timeline.style.palette);
  const textColor = event.textColor ?? timeline.style.palette.neutral;

  const text =
    event.animation.preset === "typewriter"
      ? event.text.slice(0, typewriterLength(event.text, anim))
      : event.text;

  return (
    <div
      style={{
        ...positionedStyle(event, { width: 760, height: 240 }, timeline),
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        ...animationStyle(event.animation.preset, anim),
      }}
    >
      <div
        style={{
          maxWidth: "100%",
          padding: `${24 * anim.scale}px ${32 * anim.scale}px`,
          borderRadius: 20 * anim.scale,
          backgroundColor: withAlpha(timeline.style.palette.background, 0.82),
          borderLeft:
            event.variant === "underline_note" ? undefined : `${8 * anim.scale}px solid ${accent}`,
          borderBottom:
            event.variant === "underline_note" ? `${8 * anim.scale}px solid ${accent}` : undefined,
          direction: timeline.metadata.textDirection,
        }}
      >
        <span
          style={{
            fontFamily: timeline.style.fontFamily,
            fontSize: 46 * anim.scale,
            fontWeight: 700,
            color: textColor,
            lineHeight: 1.3,
          }}
        >
          {text}
        </span>
      </div>
    </div>
  );
}

// ─── Full-screen text ────────────────────────────────────────────────────────

export function FullScreenTextEventRenderer({
  event,
  timeline,
}: RendererProps<FullScreenTextEvent>) {
  const anim = useAnimation(event);
  const color = resolveColor(event, timeline.style.palette);
  const revealed = event.animation.preset === "word_reveal";

  return (
    <div
      style={{
        position: "absolute",
        inset: 0,
        display: "flex",
        flexDirection: "column",
        alignItems: "center",
        justifyContent: "center",
        gap: 18 * anim.scale,
        padding: `0 ${80 * anim.scale}px`,
        // Dim the video so the text stays readable over any footage.
        backgroundColor: withAlpha(timeline.style.palette.background, event.backdropOpacity),
        direction: timeline.metadata.textDirection,
        ...animationStyle(revealed ? "fade" : event.animation.preset, anim),
      }}
    >
      {event.lines.map((line, index) => (
        <span
          key={index}
          style={{
            fontFamily: timeline.style.fontFamily,
            fontSize: (event.emphasis === "strong" ? 96 : 72) * anim.scale,
            fontWeight: 900,
            color,
            textAlign: "center",
            lineHeight: 1.15,
            textTransform: event.emphasis === "strong" ? "uppercase" : "none",
            // Reveal lines one after another rather than all at once.
            ...(revealed
              ? animationStyle("slide_up", {
                  ...anim,
                  frame: anim.frame - index * Math.round(anim.fps * 0.18),
                })
              : {}),
          }}
        >
          {line}
        </span>
      ))}
    </div>
  );
}

/** Wrapper so the registry can return a single node per event type. */
export function renderOverlay(node: ReactNode): ReactNode {
  return node;
}
