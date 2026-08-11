import { Router } from "express";
import { isEditingError } from "@engine/shared";
import { timelineHash, validateTimeline } from "@engine/timeline-schema";
import { getProject } from "../services/project-service.js";
import {
  allowedUrlPrefixes,
  generateTimeline,
  getTimeline,
  getTranscript,
  saveTimeline,
  validateOrThrow,
} from "../services/timeline-service.js";
import { videoUrlFor } from "../services/render-service.js";
import { requireProjectAccess } from "../middleware/project-access.js";

const router = Router();

// Every `:id` here is a project id — authorize it once, for every route.
router.param("id", requireProjectAccess);

/** Read the current timeline. */
router.get("/:id/timeline", async (req, res) => {
  const timeline = await getTimeline(req.params.id);
  if (!timeline) {
    res.status(404).json({ error: "No timeline for this project" });
    return;
  }
  res.json({ timeline, hash: timelineHash(timeline) });
});

/**
 * Replace the timeline — the write path for the review interface.
 *
 * A human edit is validated exactly as strictly as an AI-generated one. There
 * is no trusted source of timelines.
 */
router.put("/:id/timeline", async (req, res) => {
  const project = await getProject(req.params.id);
  if (!project) {
    res.status(404).json({ error: "Project not found" });
    return;
  }

  const incoming = (req.body as { timeline?: unknown }).timeline;
  if (!incoming || typeof incoming !== "object") {
    res.status(400).json({ error: "Body must contain a `timeline` object" });
    return;
  }

  // A timeline may not be reassigned to a different project by editing its body.
  if ((incoming as { projectId?: unknown }).projectId !== project.id) {
    res.status(400).json({ error: "timeline.projectId does not match this project" });
    return;
  }

  try {
    const { timeline, warnings } = validateOrThrow(project.id, incoming);
    await saveTimeline(project.id, timeline);
    res.json({ timeline, warnings, hash: timelineHash(timeline) });
  } catch (error) {
    if (isEditingError(error)) {
      res.status(422).json({ ...error.toClientJSON(), issues: error.metadata.errors });
      return;
    }
    throw error;
  }
});

/**
 * Validate a timeline without storing it, so the review UI can show problems
 * before the user commits an edit.
 */
router.post("/:id/timeline/validate", async (req, res) => {
  const result = validateTimeline((req.body as { timeline?: unknown }).timeline, {
    allowedUrlPrefixes: allowedUrlPrefixes(),
  });
  res.json({
    valid: result.valid,
    errors: result.errors,
    warnings: result.warnings,
  });
});

/**
 * Rebuild the timeline from the stored transcript, discarding manual edits.
 * Used when caption grouping or style changes.
 */
router.post("/:id/timeline/rebuild", async (req, res) => {
  const project = await getProject(req.params.id);
  if (!project) {
    res.status(404).json({ error: "Project not found" });
    return;
  }

  const transcript = await getTranscript(project.id);
  if (!transcript) {
    res.status(400).json({ error: "No transcript for this project" });
    return;
  }

  const { grouping, style } = req.body as { grouping?: unknown; style?: unknown };

  try {
    const { timeline, issues } = await generateTimeline({
      projectId: project.id,
      transcript,
      videoUrl: videoUrlFor(project.id),
      duration: project.durationMs / 1000,
      fps: project.fps,
      width: project.width,
      height: project.height,
      grouping: grouping as Parameters<typeof generateTimeline>[0]["grouping"],
      style: style as Parameters<typeof generateTimeline>[0]["style"],
    });
    res.json({ timeline, warnings: issues, hash: timelineHash(timeline) });
  } catch (error) {
    if (isEditingError(error)) {
      res.status(422).json(error.toClientJSON());
      return;
    }
    throw error;
  }
});

export default router;
