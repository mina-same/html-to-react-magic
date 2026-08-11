import {
  CURRENT_SCHEMA_VERSION,
  DEFAULT_TIMELINE_STYLE,
  STANDARD_TRACKS,
  type TimelineDocument,
  type TimelineEvent,
} from "@engine/timeline-schema";
import { DEFAULT_TRACKS } from "@engine/timeline-builder";

/** Timeline fixtures with every non-deterministic field pinned. */

export const TEST_VIDEO_URL = "storage://projects/project_test/source/video.mp4";

export function makeTimeline(
  events: TimelineEvent[] = [],
  overrides: Partial<TimelineDocument> = {},
): TimelineDocument {
  const duration = overrides.metadata?.duration ?? 60;

  return {
    schemaVersion: CURRENT_SCHEMA_VERSION,
    projectId: "project_test",
    metadata: {
      duration,
      fps: 30,
      width: 1080,
      height: 1920,
      aspectRatio: "9:16",
      language: "en",
      textDirection: "ltr",
      createdAt: "2024-01-01T00:00:00.000Z",
      generatorVersion: "test",
      ...overrides.metadata,
    },
    source: {
      videoUrl: TEST_VIDEO_URL,
      transcriptId: "transcript_test",
      ...overrides.source,
    },
    style: {
      ...DEFAULT_TIMELINE_STYLE,
      ...overrides.style,
    },
    tracks: overrides.tracks ?? DEFAULT_TRACKS,
    events: [sourceEvent(duration), ...events],
    generation: { runId: "run_test", ...overrides.generation },
  };
}

export function sourceEvent(duration = 60): TimelineEvent {
  return {
    id: "event_source_video",
    type: "video_source",
    start: 0,
    end: duration,
    trackId: STANDARD_TRACKS.source,
    zIndex: 0,
    enabled: true,
    src: TEST_VIDEO_URL,
    trimStart: 0,
    fit: "contain",
    muted: false,
    generatedBy: "system",
    priority: 100,
  };
}

/** A major visual event — the kind subject to the concurrency limit. */
export function imageEvent(
  id: string,
  start: number,
  end: number,
  priority = 60,
): TimelineEvent {
  return {
    id,
    type: "image",
    start,
    end,
    trackId: STANDARD_TRACKS.visualMedia,
    zIndex: 20,
    enabled: true,
    priority,
    asset: {
      provider: "pexels",
      providerAssetId: "123",
      localUrl: "storage://projects/project_test/images/123.jpg",
      license: "pexels-license",
    },
    layout: "picture_in_picture",
    animation: { enter: "fade", exit: "fade" },
    generatedBy: "ai",
  };
}

/** A B-roll event, with an explicitly chosen segment of the stock clip. */
export function videoEvent(
  id: string,
  start: number,
  end: number,
  clip: { start: number; end: number },
): TimelineEvent {
  return {
    id,
    type: "video",
    start,
    end,
    trackId: STANDARD_TRACKS.visualMedia,
    zIndex: 20,
    enabled: true,
    priority: 60,
    asset: {
      provider: "pexels",
      providerAssetId: "456",
      localUrl: "storage://projects/project_test/videos/456.mp4",
      license: "pexels-license",
    },
    layout: "full_screen",
    animation: { enter: "fade", exit: "fade" },
    clipStart: clip.start,
    clipEnd: clip.end,
    stockAudioVolume: 0,
    generatedBy: "ai",
  };
}

/** A minor overlay — subject to the looser minor concurrency limit. */
export function emojiEvent(
  id: string,
  start: number,
  end: number,
  priority = 50,
): TimelineEvent {
  return {
    id,
    type: "emoji",
    start,
    end,
    trackId: STANDARD_TRACKS.overlays,
    zIndex: 30,
    enabled: true,
    priority,
    assetId: "warning",
    animation: { preset: "pop", duration: 0.35 },
    // Inside the default safe zone: the top 8% is reserved for platform UI, so
    // an overlay any higher than this is a genuine breach.
    position: { anchor: "top-right", offsetX: -70, offsetY: 260 },
    size: { width: 120, height: 120 },
    generatedBy: "ai",
  };
}

export function captionEvent(
  id: string,
  start: number,
  end: number,
  text = "hello world",
): TimelineEvent {
  const words = text.split(" ");
  const step = (end - start) / words.length;
  return {
    id,
    type: "caption",
    start,
    end,
    trackId: STANDARD_TRACKS.captions,
    zIndex: 40,
    enabled: true,
    priority: 100,
    text,
    tokens: words.map((word, index) => ({
      text: word,
      start: Number((start + index * step).toFixed(3)),
      end: Number((start + (index + 1) * step).toFixed(3)),
      wordId: `word_${index}`,
    })),
    generatedBy: "system",
  };
}
