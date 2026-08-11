import { z } from "zod";
import { AspectRatioSchema, TimeSchema, TimelineTrackSchema } from "./common.js";
import { TimelineEventSchema } from "./events.js";
import { TimelineStyleSchema } from "./style.js";

/**
 * The root timeline document (§7).
 *
 * This is the single contract between the AI engine and the renderer. The
 * renderer reads it and nothing else; it never calls a model, never searches
 * for media, and never re-derives an editing decision (§2.1).
 */

/** Bump on any breaking change, and add a migration in `migrations.ts`. */
export const CURRENT_SCHEMA_VERSION = "1.0.0";

export const TimelineMetadataSchema = z.object({
  title: z.string().optional(),
  /** Total timeline length in seconds; every event must end within it. */
  duration: TimeSchema.refine((n) => n > 0, "duration must be greater than 0"),
  fps: z.number().positive().max(120),
  width: z.number().int().positive(),
  height: z.number().int().positive(),
  aspectRatio: AspectRatioSchema,
  language: z.string().min(2),
  textDirection: z.enum(["ltr", "rtl"]).default("ltr"),
  createdAt: z.string().datetime(),
  generatorVersion: z.string().min(1),
});
export type TimelineMetadata = z.infer<typeof TimelineMetadataSchema>;

export const TimelineSourceSchema = z.object({
  /**
   * Must resolve to project-controlled storage. §21 forbids the renderer from
   * fetching arbitrary remote URLs; the validator enforces it.
   */
  videoUrl: z.string().min(1),
  audioUrl: z.string().min(1).optional(),
  transcriptId: z.string().min(1),
});

export const TimelineGenerationSchema = z.object({
  model: z.string().optional(),
  promptVersion: z.string().optional(),
  /** Correlates this timeline with logs, traces and cost records (§22). */
  runId: z.string().min(1),
});

export const TimelineDocumentSchema = z.object({
  schemaVersion: z.string().min(1),
  projectId: z.string().min(1),
  metadata: TimelineMetadataSchema,
  source: TimelineSourceSchema,
  style: TimelineStyleSchema,
  tracks: z.array(TimelineTrackSchema).min(1),
  events: z.array(TimelineEventSchema),
  generation: TimelineGenerationSchema,
});

export type TimelineDocument = z.infer<typeof TimelineDocumentSchema>;

/**
 * Stable hash of a timeline, used as the cache key for rendered previews
 * (§20). Keys are sorted so that logically identical documents hash equal
 * regardless of property order.
 */
export function timelineHash(timeline: TimelineDocument): string {
  const canonical = JSON.stringify(timeline, Object.keys(timeline).sort());
  let h1 = 0x811c9dc5;
  let h2 = 0x01000193;
  for (let i = 0; i < canonical.length; i++) {
    const c = canonical.charCodeAt(i);
    h1 = Math.imul(h1 ^ c, 0x01000193);
    h2 = Math.imul(h2 + c, 0x85ebca6b) ^ (h2 >>> 13);
  }
  return (
    (h1 >>> 0).toString(16).padStart(8, "0") + (h2 >>> 0).toString(16).padStart(8, "0")
  );
}
