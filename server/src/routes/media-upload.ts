import { Router } from "express";
import multer from "multer";
import * as fsp from "fs/promises";
import * as path from "path";
import * as os from "os";
import { newId } from "@engine/shared";
import { getProject } from "../services/project-service.js";
import { inspectMedia } from "../services/media-service.js";
import { mediaDir, mediaUrlFor, type MediaKind } from "../services/media-download-service.js";
import { requireProjectAccess } from "../middleware/project-access.js";

/**
 * Lets a user add their own image/video into an existing project's timeline,
 * alongside the AI-picked Pexels stock media (§11.7). Stored under the same
 * `media/<images|videos>/` convention and served back through the existing
 * `GET /:id/media/:kind/:filename` route, so the resulting asset is a
 * server-controlled URL just like a downloaded stock asset (§21) — the
 * timeline validator doesn't need to know an asset came from a user's device
 * instead of Pexels.
 */

const MAX_IMAGE_MB = Number(process.env.MAX_IMAGE_SIZE_MB ?? "20");
const MAX_VIDEO_MB = Number(process.env.MAX_VIDEO_SIZE_MB ?? "150");

const ACCEPTED_IMAGE_EXT = new Set(["jpg", "jpeg", "png", "webp"]);
const ACCEPTED_IMAGE_MIME = new Set(["image/jpeg", "image/png", "image/webp"]);
const ACCEPTED_VIDEO_EXT = new Set(["mp4", "mov", "webm", "m4v"]);
const ACCEPTED_VIDEO_MIME = new Set([
  "video/mp4",
  "video/quicktime",
  "video/webm",
  "video/x-m4v",
  "application/octet-stream", // some browsers send this for .mov
]);

const upload = multer({
  dest: path.join(os.tmpdir(), "caption-media-uploads"),
  limits: { fileSize: Math.max(MAX_IMAGE_MB, MAX_VIDEO_MB) * 1024 * 1024 },
});

const router = Router();

// Every `:id` here is a project id — authorize it once, for every route.
router.param("id", requireProjectAccess);

router.post<{ id: string }>("/:id/media", upload.single("file"), async (req, res) => {
  const { id } = req.params;
  const file = req.file;
  const kindField =
    req.body.kind === "video" ? "video" : req.body.kind === "image" ? "image" : null;

  if (!file) {
    res.status(400).json({ error: "No file provided" });
    return;
  }
  if (!kindField) {
    await fsp.rm(file.path, { force: true });
    res.status(400).json({ error: '`kind` must be "image" or "video"' });
    return;
  }

  const project = await getProject(id);
  if (!project) {
    await fsp.rm(file.path, { force: true });
    res.status(404).json({ error: "Project not found" });
    return;
  }

  const ext = path.extname(file.originalname).replace(/^\./, "").toLowerCase();

  try {
    if (kindField === "image") {
      if (!ACCEPTED_IMAGE_EXT.has(ext) || !ACCEPTED_IMAGE_MIME.has(file.mimetype)) {
        res.status(400).json({ error: `Unsupported image format: .${ext} (${file.mimetype})` });
        return;
      }
      if (file.size > MAX_IMAGE_MB * 1024 * 1024) {
        res.status(400).json({ error: `Image exceeds ${MAX_IMAGE_MB}MB limit` });
        return;
      }

      const kind: MediaKind = "images";
      const filename = `${newId("asset")}.${ext}`;
      const dir = mediaDir(id, kind);
      await fsp.mkdir(dir, { recursive: true });
      await fsp.copyFile(file.path, path.join(dir, filename));

      res.json({
        asset: {
          provider: "upload",
          providerAssetId: filename,
          localUrl: mediaUrlFor(id, kind, filename),
          license: "user-upload",
        },
      });
      return;
    }

    if (!ACCEPTED_VIDEO_EXT.has(ext) || !ACCEPTED_VIDEO_MIME.has(file.mimetype)) {
      res.status(400).json({ error: `Unsupported video format: .${ext} (${file.mimetype})` });
      return;
    }
    if (file.size > MAX_VIDEO_MB * 1024 * 1024) {
      res.status(400).json({ error: `Video exceeds ${MAX_VIDEO_MB}MB limit` });
      return;
    }

    const metadata = await inspectMedia(file.path);
    const kind: MediaKind = "videos";
    const filename = `${newId("asset")}.${ext}`;
    const dir = mediaDir(id, kind);
    await fsp.mkdir(dir, { recursive: true });
    await fsp.copyFile(file.path, path.join(dir, filename));

    res.json({
      asset: {
        provider: "upload",
        providerAssetId: filename,
        localUrl: mediaUrlFor(id, kind, filename),
        license: "user-upload",
      },
      durationMs: metadata.durationMs,
    });
  } catch (err) {
    console.error("[media-upload] Error:", err);
    res.status(500).json({ error: err instanceof Error ? err.message : "Upload failed" });
  } finally {
    await fsp.rm(file.path, { force: true }).catch(() => {});
  }
});

export default router;
