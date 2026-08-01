import type { ReactNode } from "react";
import type {
  CaptionHighlightEvent,
  TimelineDocument,
  TimelineEvent,
  TimelineEventType,
} from "@engine/timeline-schema";
import { CaptionEventRenderer, resolveHighlights } from "./CaptionEventRenderer";
import {
  CalloutEventRenderer,
  FullScreenTextEventRenderer,
  IconEventRenderer,
  LabelEventRenderer,
  NumberEventRenderer,
  ShapeEventRenderer,
} from "./OverlayRenderers";
import { ImageEventRenderer, VideoEventRenderer } from "./StockMediaRenderers";

/**
 * Event type → renderer.
 *
 * Types belonging to unimplemented phases map to `null` on purpose. A timeline
 * containing them still renders — the unknown events are skipped rather than
 * crashing the process, which is what §27 means by "AI output cannot crash the
 * render". The validator is the first line of defence; this is the second.
 */

export interface EventRenderContext {
  timeline: TimelineDocument;
  /** Current timeline position in seconds. */
  currentTime: number;
  compositionWidth: number;
  compositionHeight: number;
  /** Highlight events active right now, applied to the caption on screen. */
  activeHighlights: CaptionHighlightEvent[];
}

export type EventRenderer<T extends TimelineEvent = TimelineEvent> = (
  event: T,
  context: EventRenderContext,
) => ReactNode;

/**
 * `video_source` and `audio_source` are absent because the composition mounts
 * them directly, outside the overlay stack, so Remotion manages media loading.
 *
 * `caption_highlight` is absent because it draws nothing of its own — it
 * restyles words inside the caption page, and is consumed by `caption` below.
 */
const RENDERERS: Partial<Record<TimelineEventType, EventRenderer>> = {
  caption: (event, context) => {
    if (event.type !== "caption") return null;
    return (
      <CaptionEventRenderer
        event={event}
        style={context.timeline.style.caption}
        compositionWidth={context.compositionWidth}
        currentTime={context.currentTime}
        highlights={resolveHighlights(context.activeHighlights, context.timeline.style.palette)}
      />
    );
  },

  icon: (event, context) => {
    if (event.type !== "icon") return null;
    return <IconEventRenderer event={event} timeline={context.timeline} />;
  },

  emoji: (event, context) => {
    if (event.type !== "emoji") return null;
    return <IconEventRenderer event={event} timeline={context.timeline} />;
  },

  shape: (event, context) => {
    if (event.type !== "shape") return null;
    return <ShapeEventRenderer event={event} timeline={context.timeline} />;
  },

  number: (event, context) => {
    if (event.type !== "number") return null;
    return <NumberEventRenderer event={event} timeline={context.timeline} />;
  },

  label: (event, context) => {
    if (event.type !== "label") return null;
    return <LabelEventRenderer event={event} timeline={context.timeline} />;
  },

  callout: (event, context) => {
    if (event.type !== "callout") return null;
    return <CalloutEventRenderer event={event} timeline={context.timeline} />;
  },

  full_screen_text: (event, context) => {
    if (event.type !== "full_screen_text") return null;
    return <FullScreenTextEventRenderer event={event} timeline={context.timeline} />;
  },

  image: (event, context) => {
    if (event.type !== "image") return null;
    return <ImageEventRenderer event={event} timeline={context.timeline} />;
  },

  video: (event, context) => {
    if (event.type !== "video") return null;
    return <VideoEventRenderer event={event} timeline={context.timeline} />;
  },
};

export function renderEvent(event: TimelineEvent, context: EventRenderContext): ReactNode {
  const renderer = RENDERERS[event.type];
  return renderer ? renderer(event, context) : null;
}

export function hasRenderer(type: TimelineEventType): boolean {
  return RENDERERS[type] !== undefined;
}

/** Event types the current build can draw — useful for diagnostics and tests. */
export const IMPLEMENTED_EVENT_TYPES = Object.keys(RENDERERS) as TimelineEventType[];
