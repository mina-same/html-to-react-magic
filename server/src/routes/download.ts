import { Router } from "express";
import * as fsp from "fs/promises";
import * as path from "path";
import { exportSRT } from "@engine/timeline-builder";
import { getProject } from "../services/project-service.js";
import { getRenderOutputPath } from "../services/project-service.js";
import { getTimeline } from "../services/timeline-service.js";
import { requireProjectAccess } from "../middleware/project-access.js";

const router = Router();

// Every `:id` here is a project id — authorize it once, for every route.
router.param("id", requireProjectAccess);

// Download rendered MP4
router.get("/projects/:id/download/video", async (req, res) => {
  const project = await getProject(req.params.id);
  if (!project) {
    res.status(404).json({ error: "Project not found" });
    return;
  }

  const outputPath = getRenderOutputPath(project.id);
  try {
    await fsp.access(outputPath);
  } catch {
    res.status(404).json({ error: "Rendered video not found. Start a render first." });
    return;
  }

  const filename = `captions-${project.id.slice(0, 8)}.mp4`;
  res.setHeader("Content-Disposition", `attachment; filename="${filename}"`);
  res.setHeader("Content-Type", "video/mp4");
  res.sendFile(outputPath);
});

// Download SRT file
router.get("/projects/:id/download/srt", async (req, res) => {
  const project = await getProject(req.params.id);
  if (!project) {
    res.status(404).json({ error: "Project not found" });
    return;
  }

  const timeline = await getTimeline(project.id);
  if (!timeline) {
    res.status(400).json({ error: "No captions available to export" });
    return;
  }

  const srt = exportSRT(timeline);
  if (!srt) {
    res.status(400).json({ error: "No captions available to export" });
    return;
  }

  const filename = `captions-${project.id.slice(0, 8)}.srt`;
  res.setHeader("Content-Disposition", `attachment; filename="${filename}"`);
  res.setHeader("Content-Type", "application/x-subrip; charset=utf-8");
  res.send(Buffer.from(srt, "utf-8"));
});

export default router;
