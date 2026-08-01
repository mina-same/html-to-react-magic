import * as fsp from "fs/promises";
import * as path from "path";
import { EditingError, logger, resolveFeatureFlags } from "@engine/shared";
import {
  loadTimeline,
  repairTimeline,
  timelineHash,
  validateTimeline,
  type TimelineDocument,
  type TimelineEvent,
  type TimelineValidationIssue,
} from "@engine/timeline-schema";
import { assetLibraryRegistries } from "@engine/asset-library";
import { buildTimeline, type BuildTimelineInput } from "@engine/timeline-builder";
import { planMediaEvents, planMotionGraphics } from "@engine/timeline-planner";
import type {
  ImageSearchProvider,
  MediaDownloader,
  VideoSearchProvider,
} from "@engine/media-search";
import type { SemanticAnalysisDocument } from "@engine/ai-engine";
import type { TranscriptDocument } from "@engine/transcript";
import { projectDir } from "./project-service.js";

/**
 * Timeline persistence and validation gate.
 *
 * Every path into the renderer goes through `validateOrThrow`. Nothing else in
 * the server is permitted to hand a timeline to Remotion (§2.4).
 */

export function timelinePath(projectId: string): string {
  return path.join(projectDir(projectId), "timeline.json");
}

export function transcriptPath(projectId: string): string {
  return path.join(projectDir(projectId), "captions", "transcript.json");
}

/** URL prefixes the renderer may load (§21). */
export function allowedUrlPrefixes(): string[] {
  const port = process.env.CAPTION_SERVER_PORT ?? 3001;
  return [`http://localhost:${port}/api/projects/`, `http://127.0.0.1:${port}/api/projects/`];
}

/**
 * Validation options used on every path into the renderer.
 *
 * Wiring the real registries in here is what turns "the AI may only use
 * registered asset and animation IDs" from an interface into an enforced rule.
 */
function validationOptions() {
  return {
    ...assetLibraryRegistries,
    featureFlags: resolveFeatureFlags(),
    allowedUrlPrefixes: allowedUrlPrefixes(),
  };
}

export function analysisPath(projectId: string): string {
  return path.join(projectDir(projectId), "captions", "semantic-analysis.json");
}

// ─── Build ───────────────────────────────────────────────────────────────────

export interface GenerateTimelineInput
  extends Omit<BuildTimelineInput, "featureFlags"> {
  projectId: string;
  /**
   * Semantic analysis. When present and the motion-graphics phase is enabled,
   * the planner adds overlays on top of the caption baseline.
   */
  analysis?: SemanticAnalysisDocument;
  /**
   * Stock media search + storage. Omitting either provider simply skips that
   * kind of opportunity — this function stays vendor-agnostic (§2.3); which
   * vendor to use is decided by the caller (`routes/transcribe.ts`).
   */
  imageProvider?: ImageSearchProvider;
  videoProvider?: VideoSearchProvider;
  downloader?: MediaDownloader;
}

/** Builds, repairs, validates and persists a timeline for a project. */
export async function generateTimeline(input: GenerateTimelineInput): Promise<{
  timeline: TimelineDocument;
  issues: TimelineValidationIssue[];
}> {
  const log = logger.child({ projectId: input.projectId, stage: "timeline_build" });
  const flags = resolveFeatureFlags();

  let { timeline, issues, repairs } = buildTimeline({
    ...input,
    featureFlags: flags,
  });

  // ─── Motion graphics + stock media ─────────────────────────────────────────
  // Planning happens after the caption baseline exists, so overlays are placed
  // with knowledge of the captions they must not cover. Both planners propose
  // independently; ONE repair pass over their combined output is what actually
  // enforces density, rest and conflict rules (§18.2) — the planners are not
  // trusted more than any other event source (§2.4).
  if (input.analysis && (flags.motion_graphics || flags.images || flags.broll)) {
    const plannedEvents: TimelineEvent[] = [];
    let claimedSentenceIds = new Set<string>();

    if (flags.motion_graphics) {
      const motionPlan = planMotionGraphics({
        timeline,
        transcript: input.transcript,
        analysis: input.analysis,
      });
      plannedEvents.push(...motionPlan.events);
      claimedSentenceIds = new Set(
        motionPlan.opportunities.filter((o) => o.accepted).map((o) => o.sentenceId),
      );
      log.info("planner.completed", {
        pass: "motion_graphics",
        considered: motionPlan.opportunities.length,
        accepted: motionPlan.events.length,
        rejected: motionPlan.opportunities.filter((o) => !o.accepted).length,
      });
    }

    const hasMediaProvider = input.imageProvider || input.videoProvider;
    if ((flags.images || flags.broll) && hasMediaProvider && input.downloader) {
      const mediaPlan = await planMediaEvents({
        timeline,
        transcript: input.transcript,
        analysis: input.analysis,
        downloader: input.downloader,
        imageProvider: flags.images ? input.imageProvider : undefined,
        videoProvider: flags.broll ? input.videoProvider : undefined,
        claimedSentenceIds,
      });
      plannedEvents.push(...mediaPlan.events);
      log.info("planner.completed", {
        pass: "media",
        considered: mediaPlan.opportunities.length,
        accepted: mediaPlan.events.length,
        rejected: mediaPlan.opportunities.filter((o) => !o.accepted).length,
      });
    }

    if (plannedEvents.length > 0) {
      const combined: TimelineDocument = {
        ...timeline,
        events: [...timeline.events, ...plannedEvents],
        generation: {
          ...timeline.generation,
          model: input.analysis.model,
          promptVersion: input.analysis.promptVersion,
        },
      };
      const repaired = repairTimeline(combined, validationOptions());
      timeline = repaired.timeline;
      issues = repaired.remainingIssues;
      repairs = [...repairs, ...repaired.actions.map((a) => a.code)];
    }
  }

  const errors = issues.filter((i) => i.severity === "error");
  if (errors.length > 0) {
    log.error("timeline.invalid", { errors });
    throw new EditingError("TIMELINE_VALIDATION_FAILED", {
      userMessage: "We could not build a valid edit for this video.",
      technicalMessage: errors.map((e) => `${e.code}: ${e.message}`).join("; "),
      projectId: input.projectId,
      stage: "timeline_build",
      retryable: false,
      metadata: { errors },
    });
  }

  await saveTimeline(input.projectId, timeline);
  log.info("timeline.built", {
    events: timeline.events.length,
    warnings: issues.length,
    repairs: repairs.length,
    hash: timelineHash(timeline),
  });

  return { timeline, issues };
}

// ─── Persistence ─────────────────────────────────────────────────────────────

export async function saveTimeline(
  projectId: string,
  timeline: TimelineDocument,
): Promise<void> {
  const file = timelinePath(projectId);
  await fsp.mkdir(path.dirname(file), { recursive: true });
  // Written via a temporary file so a crash mid-write cannot leave a truncated
  // timeline that fails to parse on the next read.
  const temp = `${file}.tmp`;
  await fsp.writeFile(temp, JSON.stringify(timeline, null, 2));
  await fsp.rename(temp, file);
}

/** Reads and migrates a stored timeline. Returns null when absent. */
export async function getTimeline(projectId: string): Promise<TimelineDocument | null> {
  try {
    const raw = await fsp.readFile(timelinePath(projectId), "utf-8");
    const { timeline, applied } = loadTimeline(JSON.parse(raw));
    if (applied.length > 0) {
      logger.info("timeline.migrated", { projectId, applied });
      await saveTimeline(projectId, timeline);
    }
    return timeline;
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return null;
    throw new EditingError("STORAGE_FAILED", {
      userMessage: "We could not read this project's edit.",
      technicalMessage: error instanceof Error ? error.message : String(error),
      projectId,
      stage: "timeline_build",
      cause: error,
    });
  }
}

export async function saveTranscript(
  projectId: string,
  transcript: TranscriptDocument,
): Promise<void> {
  const file = transcriptPath(projectId);
  await fsp.mkdir(path.dirname(file), { recursive: true });
  await fsp.writeFile(file, JSON.stringify(transcript, null, 2));
}

export async function getTranscript(projectId: string): Promise<TranscriptDocument | null> {
  try {
    const raw = await fsp.readFile(transcriptPath(projectId), "utf-8");
    return JSON.parse(raw) as TranscriptDocument;
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return null;
    throw error;
  }
}

export async function saveAnalysis(
  projectId: string,
  analysis: SemanticAnalysisDocument,
): Promise<void> {
  const file = analysisPath(projectId);
  await fsp.mkdir(path.dirname(file), { recursive: true });
  await fsp.writeFile(file, JSON.stringify(analysis, null, 2));
}

/**
 * Cached analysis for a project, when it still matches the given transcript and
 * prompt version. A stale cache is treated as absent rather than reused (§20).
 */
export async function getAnalysis(
  projectId: string,
  transcript?: TranscriptDocument,
  promptVersion?: string,
): Promise<SemanticAnalysisDocument | null> {
  try {
    const raw = await fsp.readFile(analysisPath(projectId), "utf-8");
    const analysis = JSON.parse(raw) as SemanticAnalysisDocument;

    if (transcript && analysis.transcriptId !== transcript.id) return null;
    if (promptVersion && analysis.promptVersion !== promptVersion) return null;

    return analysis;
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return null;
    throw error;
  }
}

// ─── Validation gate ─────────────────────────────────────────────────────────

/**
 * The only sanctioned way to obtain a render-ready timeline.
 *
 * Accepts an untrusted value — a stored file, a review-UI edit, or a future AI
 * response — and either returns a validated document or throws. A deterministic
 * repair pass runs first, so a document that only needs clamping or reordering
 * is fixed rather than rejected (§18.2).
 */
export function validateOrThrow(
  projectId: string,
  input: unknown,
): { timeline: TimelineDocument; warnings: TimelineValidationIssue[] } {
  const options = validationOptions();
  const parsed = validateTimeline(input, options);

  if (!parsed.timeline) {
    throw new EditingError("TIMELINE_VALIDATION_FAILED", {
      userMessage: "This edit is not in a valid format.",
      technicalMessage: parsed.errors.map((e) => `${e.code}: ${e.message}`).join("; "),
      projectId,
      stage: "timeline_validation",
      metadata: { errors: parsed.errors },
    });
  }

  const repaired = repairTimeline(parsed.timeline, options);
  const errors = repaired.remainingIssues.filter((i) => i.severity === "error");

  if (errors.length > 0) {
    logger.error("timeline.validation_failed", { projectId, errors, repairs: repaired.actions });
    throw new EditingError("TIMELINE_VALIDATION_FAILED", {
      userMessage: "This edit contains changes we cannot render.",
      technicalMessage: errors.map((e) => `${e.code}: ${e.message}`).join("; "),
      projectId,
      stage: "timeline_validation",
      metadata: { errors },
    });
  }

  if (repaired.actions.length > 0) {
    logger.info("timeline.repaired", { projectId, actions: repaired.actions });
  }

  return {
    timeline: repaired.timeline,
    warnings: repaired.remainingIssues.filter((i) => i.severity === "warning"),
  };
}
