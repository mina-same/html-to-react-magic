import { newId, roundTime, type FeatureFlags } from "@engine/shared";
import {
  CURRENT_SCHEMA_VERSION,
  DEFAULT_TIMELINE_STYLE,
  STANDARD_TRACKS,
  repairTimeline,
  validateRules,
  type AspectRatio,
  type TimelineDocument,
  type TimelineEvent,
  type TimelineStyle,
  type TimelineTrack,
  type TimelineValidationIssue,
} from "@engine/timeline-schema";
import type { TranscriptDocument } from "@engine/transcript";
import { buildCaptionEvents, type CaptionGroupingOptions } from "./captions.js";

/**
 * Phase 0 timeline construction.
 *
 * Produces a complete, valid timeline containing the source video and caption
 * pages, and nothing else. No AI is involved — this is the deterministic
 * baseline every later phase adds events on top of.
 */

export const GENERATOR_VERSION = "0.1.0";

/** Track layout shared by every timeline; z-order follows §8.4 priorities. */
export const DEFAULT_TRACKS: TimelineTrack[] = [
  { id: STANDARD_TRACKS.source, kind: "source", label: "Source", baseZIndex: 0, enabled: true, locked: true },
  { id: STANDARD_TRACKS.visualMedia, kind: "visual_media", label: "Images & B-roll", baseZIndex: 20, enabled: true, locked: false },
  { id: STANDARD_TRACKS.overlays, kind: "overlays", label: "Overlays", baseZIndex: 30, enabled: true, locked: false },
  { id: STANDARD_TRACKS.captions, kind: "captions", label: "Captions", baseZIndex: 40, enabled: true, locked: false },
  { id: STANDARD_TRACKS.camera, kind: "camera", label: "Camera", baseZIndex: 5, enabled: true, locked: false },
  { id: STANDARD_TRACKS.audio, kind: "audio", label: "Audio", baseZIndex: 0, enabled: true, locked: false },
  { id: STANDARD_TRACKS.brand, kind: "brand", label: "Brand", baseZIndex: 60, enabled: true, locked: false },
];

export function aspectRatioFor(width: number, height: number): AspectRatio {
  const ratio = width / height;
  if (Math.abs(ratio - 9 / 16) < 0.12) return "9:16";
  if (Math.abs(ratio - 1) < 0.12) return "1:1";
  return "16:9";
}

export interface BuildTimelineInput {
  projectId: string;
  transcript: TranscriptDocument;
  /** Controlled-storage URL the renderer may load (§21). */
  videoUrl: string;
  audioUrl?: string;
  duration: number;
  fps: number;
  width: number;
  height: number;
  style?: Partial<TimelineStyle>;
  grouping?: Partial<CaptionGroupingOptions>;
  title?: string;
  /** Fixed values keep golden fixtures byte-stable across runs. */
  createdAt?: string;
  runId?: string;
  featureFlags?: FeatureFlags;
}

export interface BuildTimelineResult {
  timeline: TimelineDocument;
  issues: TimelineValidationIssue[];
  repairs: string[];
}

export function buildTimeline(input: BuildTimelineInput): BuildTimelineResult {
  const duration = roundTime(input.duration);
  const style: TimelineStyle = {
    ...DEFAULT_TIMELINE_STYLE,
    ...input.style,
    caption: { ...DEFAULT_TIMELINE_STYLE.caption, ...input.style?.caption },
    limits: { ...DEFAULT_TIMELINE_STYLE.limits, ...input.style?.limits },
    safeZones: { ...DEFAULT_TIMELINE_STYLE.safeZones, ...input.style?.safeZones },
    palette: { ...DEFAULT_TIMELINE_STYLE.palette, ...input.style?.palette },
  };

  // Resolve `auto` direction once, here, rather than letting the renderer
  // inspect the text — the renderer must not make decisions.
  if (style.caption.direction === "auto") {
    style.caption = { ...style.caption, direction: input.transcript.textDirection };
  }

  const sentenceByWord = new Map<string, string>();
  for (const sentence of input.transcript.sentences) {
    for (const wordId of sentence.wordIds) sentenceByWord.set(wordId, sentence.id);
  }

  const events: TimelineEvent[] = [
    {
      id: "event_source_video",
      type: "video_source",
      start: 0,
      end: duration,
      trackId: STANDARD_TRACKS.source,
      zIndex: 0,
      enabled: true,
      src: input.videoUrl,
      trimStart: 0,
      fit: style.videoFit,
      muted: false,
      generatedBy: "system",
      priority: 100,
    },
    ...buildCaptionEvents(input.transcript.words, {
      duration,
      grouping: input.grouping,
      sentenceIdForWord: (wordId) => sentenceByWord.get(wordId),
    }),
  ];

  const timeline: TimelineDocument = {
    schemaVersion: CURRENT_SCHEMA_VERSION,
    projectId: input.projectId,
    metadata: {
      title: input.title,
      duration,
      fps: input.fps,
      width: input.width,
      height: input.height,
      aspectRatio: aspectRatioFor(input.width, input.height),
      language: input.transcript.language,
      textDirection: input.transcript.textDirection,
      createdAt: input.createdAt ?? new Date().toISOString(),
      generatorVersion: GENERATOR_VERSION,
    },
    source: {
      videoUrl: input.videoUrl,
      audioUrl: input.audioUrl,
      transcriptId: input.transcript.id,
    },
    style,
    tracks: DEFAULT_TRACKS,
    events,
    generation: {
      runId: input.runId ?? newId("run"),
    },
  };

  // Run the deterministic repair pass even on our own output: it normalises
  // ordering and fills defaults, so a builder-produced timeline and an
  // AI-produced one are held to exactly the same standard.
  const options = { featureFlags: input.featureFlags };
  const repaired = repairTimeline(timeline, options);

  return {
    timeline: repaired.timeline,
    issues: validateRules(repaired.timeline, options),
    repairs: repaired.actions.map((a) => `${a.code}${a.eventId ? ` (${a.eventId})` : ""}`),
  };
}

/**
 * A minimal valid timeline with no captions.
 *
 * Used as the Remotion Studio placeholder and as a starting point in tests —
 * anywhere a well-formed document is needed but content is not.
 */
export function createEmptyTimeline(
  overrides: Partial<BuildTimelineInput> & Pick<BuildTimelineInput, "projectId" | "videoUrl">,
): TimelineDocument {
  const duration = overrides.duration ?? 10;
  return buildTimeline({
    fps: 30,
    width: 1080,
    height: 1920,
    createdAt: "1970-01-01T00:00:00.000Z",
    runId: "run_placeholder",
    ...overrides,
    duration,
    transcript: overrides.transcript ?? {
      id: "transcript_placeholder",
      projectId: overrides.projectId,
      language: "en",
      textDirection: "ltr",
      duration,
      words: [],
      sentences: [],
      provider: "none",
      createdAt: "1970-01-01T00:00:00.000Z",
    },
  }).timeline;
}
