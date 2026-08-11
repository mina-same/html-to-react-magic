import { Router } from "express";
import * as fs from "fs";
import * as fsp from "fs/promises";
import { resolveSafeMediaPath, type MediaKind } from "../services/media-download-service.js";
import { requireProjectAccess } from "../middleware/project-access.js";

/**
 * Serves downloaded stock media back to the renderer and the review UI.
 *
 * This is the "server-controlled URL" the timeline validator requires in
 * place of a provider's own CDN link (§21) — filenames are checked against a
 * strict pattern and resolved paths are verified to stay inside the
 * project's media directory before anything is read from disk.
 */

const router = Router();

// Every `:id` here is a project id — authorize it once, for every route.
router.param("id", requireProjectAccess);

const CONTENT_TYPES: Record<string, string> = {
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  png: "image/png",
  webp: "image/webp",
  mp4: "video/mp4",
};

router.get("/:id/media/:kind/:filename", async (req, res) => {
  const { id, kind, filename } = req.params;
  if (kind !== "images" && kind !== "videos") {
    res.status(400).json({ error: "Invalid media kind" });
    return;
  }

  const filePath = resolveSafeMediaPath(id, kind as MediaKind, filename);
  if (!filePath) {
    res.status(400).json({ error: "Invalid filename" });
    return;
  }

  let stat: Awaited<ReturnType<typeof fsp.stat>>;
  try {
    stat = await fsp.stat(filePath);
  } catch {
    res.status(404).json({ error: "Media file not found" });
    return;
  }

  const ext = filename.split(".").pop()?.toLowerCase() ?? "";
  const contentType = CONTENT_TYPES[ext] ?? "application/octet-stream";
  const total = Number(stat.size);
  const range = req.headers.range;

  // Videos need Range support so Remotion (and any <video> preview) can seek;
  // images are always served whole.
  if (range && contentType.startsWith("video/")) {
    const [startStr, endStr] = range.replace("bytes=", "").split("-");
    const start = parseInt(startStr, 10);
    const end = endStr ? Math.min(parseInt(endStr, 10), total - 1) : total - 1;

    if (isNaN(start) || start >= total) {
      res.status(416).set("Content-Range", `bytes */${total}`).end();
      return;
    }

    res.writeHead(206, {
      "Content-Range": `bytes ${start}-${end}/${total}`,
      "Accept-Ranges": "bytes",
      "Content-Length": end - start + 1,
      "Content-Type": contentType,
    });
    fs.createReadStream(filePath, { start, end }).pipe(res);
  } else {
    res.writeHead(200, {
      "Content-Length": total,
      "Accept-Ranges": "bytes",
      "Content-Type": contentType,
      "Cache-Control": "public, max-age=31536000, immutable",
    });
    fs.createReadStream(filePath).pipe(res);
  }
});

export default router;
