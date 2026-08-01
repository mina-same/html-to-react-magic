import type { CSSProperties } from "react";
import { Img, OffthreadVideo, useCurrentFrame, useVideoConfig } from "remotion";
import type { ImageEvent, TimelineDocument, VideoEvent } from "@engine/timeline-schema";
import { animationStyle } from "./animations";
import { geometryForImageLayout, geometryForVideoLayout, resolveMediaBox } from "./mediaLayouts";

/**
 * Stock image and B-roll renderers (§11.5, §12.6).
 *
 * Both read `event.layout` and `event.animation` only — which asset to show,
 * which layout, which animation are all upstream (planner) decisions; this
 * only draws them.
 */

interface RendererProps<T> {
  event: T;
  timeline: TimelineDocument;
}

/**
 * Media events use `MediaAnimationSchema` (`enter`/`exit`/`idle` preset
 * names), not `AnimationSpec` (`duration`/`intensity`) — a different shape
 * from the one `OverlayRenderers.tsx`'s animations key off, so enter/exit get
 * a fixed, modest duration here rather than reading one that doesn't exist.
 */
function useMediaAnimation(event: { start: number; end: number }) {
  const frame = useCurrentFrame();
  const { fps, width } = useVideoConfig();
  return {
    frame,
    fps,
    durationInFrames: Math.max(1, Math.round((event.end - event.start) * fps)),
    duration: 0.4,
    intensity: 0.6,
    scale: width / 1080,
  };
}

export function ImageEventRenderer({ event, timeline }: RendererProps<ImageEvent>) {
  const anim = useMediaAnimation(event);
  const geometry = geometryForImageLayout(event.layout);
  const box = resolveMediaBox(geometry, anim.scale);

  const enterStyle = animationStyle(event.animation.enter ?? "fade", anim);
  const idleStyle = event.animation.idle ? animationStyle(event.animation.idle, anim) : {};

  return (
    <div style={{ position: "absolute", inset: 0, ...enterStyle }}>
      {box.hasBlurBackdrop && (
        <Img
          src={event.asset.localUrl}
          style={{
            position: "absolute",
            inset: 0,
            width: "100%",
            height: "100%",
            objectFit: "cover",
            filter: "blur(40px) brightness(0.55)",
            transform: "scale(1.15)",
          }}
        />
      )}
      <div style={box.container}>
        <Img src={event.asset.localUrl} style={{ ...box.media, ...idleStyle }} />
      </div>
      {geometry === "phone_frame" && <PhoneNotch scale={anim.scale} />}
      {geometry === "browser_frame" && <BrowserChrome scale={anim.scale} />}
    </div>
  );
}

export function VideoEventRenderer({ event, timeline }: RendererProps<VideoEvent>) {
  const anim = useMediaAnimation(event);
  const geometry = geometryForVideoLayout(event.layout);
  const box = resolveMediaBox(geometry, anim.scale);
  const enterStyle = animationStyle(event.animation.enter ?? "fade", anim);

  // `clipStart` is seconds into the SOURCE clip, not the timeline — Remotion
  // needs it as a frame offset into the underlying file.
  const trimBefore = Math.round(event.clipStart * anim.fps);

  return (
    <div style={{ position: "absolute", inset: 0, ...enterStyle }}>
      <div style={box.container}>
        <OffthreadVideo
          src={event.asset.localUrl}
          trimBefore={trimBefore}
          // Stock footage audio must never compete with the speaker (§12.5);
          // `stockAudioVolume` only ever reaches the validator as 0, but this
          // is the actual enforcement point.
          volume={event.stockAudioVolume}
          style={box.media}
        />
      </div>
      {geometry === "phone_frame" && <PhoneNotch scale={anim.scale} />}
      {geometry === "browser_frame" && <BrowserChrome scale={anim.scale} />}
    </div>
  );
}

// ─── Decorative chrome ───────────────────────────────────────────────────────

function PhoneNotch({ scale }: { scale: number }) {
  const style: CSSProperties = {
    position: "absolute",
    top: "50%",
    left: "50%",
    // Matches the phone_frame container's fixed 380×760 box in mediaLayouts.ts.
    transform: `translate(calc(-50% + 0px), calc(-380px * ${scale}))`,
    width: 120 * scale,
    height: 22 * scale,
    borderRadius: 12 * scale,
    backgroundColor: "#1a1a1a",
    zIndex: 1,
  };
  return <div style={style} />;
}

function BrowserChrome({ scale }: { scale: number }) {
  return (
    <div
      style={{
        position: "absolute",
        top: "50%",
        left: "50%",
        transform: "translate(-50%, -50%)",
        width: "76%",
        height: "50%",
        pointerEvents: "none",
      }}
    >
      <div
        style={{
          position: "absolute",
          top: 0,
          left: 0,
          right: 0,
          height: 34,
          backgroundColor: "#2b2b2b",
          borderTopLeftRadius: 14 * scale,
          borderTopRightRadius: 14 * scale,
          display: "flex",
          alignItems: "center",
          gap: 6 * scale,
          paddingLeft: 12 * scale,
        }}
      >
        {["#ff5f57", "#febc2e", "#28c840"].map((color) => (
          <div
            key={color}
            style={{
              width: 9 * scale,
              height: 9 * scale,
              borderRadius: "50%",
              backgroundColor: color,
            }}
          />
        ))}
      </div>
    </div>
  );
}
