import { Router } from "express";
import { isEditingError } from "@engine/shared";
import { getProject, getRenderOutputPath } from "../services/project-service.js";
import { startRender, getJob, cancelJob } from "../services/render-service.js";
import { getTimeline, validateOrThrow } from "../services/timeline-service.js";
import { requireProjectAccess } from "../middleware/project-access.js";

const router = Router();

// Every `:id` here is a project id — authorize it once, for every route.
router.param("id", requireProjectAccess);

// Start a render
router.post("/projects/:id/render", async (req, res) => {
  const project = await getProject(req.params.id);
  if (!project) {
    res.status(404).json({ error: "Project not found" });
    return;
  }
  if (project.status !== "ready" && project.status !== "completed") {
    res.status(409).json({ error: "Project is not ready for rendering" });
    return;
  }

  const stored = await getTimeline(project.id);
  if (!stored) {
    res.status(400).json({
      error: "This project has no timeline yet. Run transcription first.",
    });
    return;
  }

  try {
    // Re-validated on the way out, not just on the way in: the stored document
    // may have been edited since it was built (§2.4).
    const { timeline, warnings } = validateOrThrow(project.id, stored);
    const job = await startRender(timeline, getRenderOutputPath(project.id));
    res.json({ job, warnings });
  } catch (error) {
    if (isEditingError(error)) {
      res.status(422).json(error.toClientJSON());
      return;
    }
    throw error;
  }
});

// Get render job status
router.get("/render-jobs/:jobId", async (req, res) => {
  const job = getJob(req.params.jobId);
  if (!job) {
    res.status(404).json({ error: "Render job not found" });
    return;
  }
  res.json({ job });
});

// Cancel render job
router.post("/render-jobs/:jobId/cancel", async (req, res) => {
  const job = cancelJob(req.params.jobId);
  if (!job) {
    res.status(404).json({ error: "Render job not found" });
    return;
  }
  res.json({ job });
});

export default router;
