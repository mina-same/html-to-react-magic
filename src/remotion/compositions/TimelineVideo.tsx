import { useMemo } from "react";
import {
  AbsoluteFill,
  Audio,
  OffthreadVideo,
  Sequence,
  useCurrentFrame,
  useVideoConfig,
} from "remotion";
import type { TimelineDocument, TimelineEvent } from "@engine/timeline-schema";
import { renderEvent } from "../timeline/registry";

/**
 * The timeline renderer.
 *
 * Reads a validated `TimelineDocument` and executes it. It never groups words,
 * never picks an asset, never chooses timing, and never calls a model (§2.1).
 * Given the same document and the same source files it must produce the same
 * frames every time, so nothing here may read the clock, use randomness, or
 * depend on network state.
 */

// A type alias rather than an interface: Remotion's `Composition` constrains
// props to `Record<string, unknown>`, which interfaces do not implicitly satisfy.
export type TimelineVideoProps = {
  timeline: TimelineDocument;
};

export function TimelineVideo({ timeline }: TimelineVideoProps) {
  const frame = useCurrentFrame();
  const { fps, width, height } = useVideoConfig();
  const currentTime = frame / fps;

  // Sorting by z-index gives a deterministic paint order regardless of the
  // order events happen to appear in the document.
  const { sourceVideo, sourceAudio, overlays, highlights } = useMemo(
    () => partition(timeline),
    [timeline],
  );

  // Caption highlights restyle words inside the caption page rather than
  // drawing separately, so they are resolved here and passed down.
  const activeHighlights = highlights.filter(
    (h) => currentTime >= h.start && currentTime < h.end,
  );

  // `split_screen` is the one media layout that reshapes the SOURCE video
  // rather than just floating over it — every other layout (picture-in-
  // picture, full-screen, cards, frames, ...) only affects the overlay's own
  // box (see mediaLayouts.ts). So this is the one place the source layer
  // needs to know what the overlay stack is doing.
  const splitScreenActive = overlays.some(
    (e) =>
      (e.type === "image" || e.type === "video") &&
      e.layout === "split_screen" &&
      currentTime >= e.start &&
      currentTime < e.end,
  );

  const context = {
    timeline,
    currentTime,
    compositionWidth: width,
    compositionHeight: height,
    activeHighlights,
  };

  return (
    <AbsoluteFill style={{ backgroundColor: timeline.style.palette.background }}>
      {/*
        OffthreadVideo, not Video: the browser's <video> element returns
        slightly different decoded pixels run to run when seeking H.264, which
        breaks the determinism §2.1 requires. OffthreadVideo extracts each
        frame with FFmpeg instead, which is reproducible.
      */}
      {sourceVideo && (
        <div
          style={
            splitScreenActive
              ? { position: "absolute", bottom: 0, left: 0, right: 0, height: "50%" }
              : { position: "absolute", inset: 0 }
          }
        >
          <OffthreadVideo
            src={sourceVideo.src}
            trimBefore={Math.round(sourceVideo.trimStart * fps)}
            muted={sourceVideo.muted}
            style={{
              width: "100%",
              height: "100%",
              // A halved split-screen pane rarely shares the source's aspect
              // ratio, so `contain` would letterbox it — `cover` fills the
              // pane the way the overlay's own half already does.
              objectFit: splitScreenActive ? "cover" : sourceVideo.fit,
            }}
          />
        </div>
      )}

      {sourceAudio && (
        <Audio
          src={sourceAudio.src}
          startFrom={Math.round(sourceAudio.trimStart * fps)}
          volume={sourceAudio.volume}
        />
      )}

      {overlays.map((event) => {
        const from = Math.round(event.start * fps);
        const durationInFrames = Math.max(1, Math.round(event.end * fps) - from);
        return (
          <Sequence
            key={event.id}
            from={from}
            durationInFrames={durationInFrames}
            layout="none"
            name={`${event.type}:${event.id}`}
          >
            <AbsoluteFill style={{ zIndex: event.zIndex, opacity: event.opacity ?? 1 }}>
              {renderEvent(event, context)}
            </AbsoluteFill>
          </Sequence>
        );
      })}
    </AbsoluteFill>
  );
}

/**
 * Splits the event list into the media Remotion mounts directly and the
 * overlays drawn through the registry.
 */
function partition(timeline: TimelineDocument) {
  let sourceVideo: Extract<TimelineEvent, { type: "video_source" }> | undefined;
  let sourceAudio: Extract<TimelineEvent, { type: "audio_source" }> | undefined;
  const overlays: TimelineEvent[] = [];
  const highlights: Extract<TimelineEvent, { type: "caption_highlight" }>[] = [];

  for (const event of timeline.events) {
    if (!event.enabled) continue;
    if (event.type === "video_source") {
      sourceVideo = event;
    } else if (event.type === "audio_source") {
      sourceAudio = event;
    } else if (event.type === "caption_highlight") {
      // Consumed by the caption renderer, not drawn on its own.
      highlights.push(event);
    } else {
      overlays.push(event);
    }
  }

  overlays.sort((a, b) => a.zIndex - b.zIndex || a.start - b.start || a.id.localeCompare(b.id));
  return { sourceVideo, sourceAudio, overlays, highlights };
}
