import { Router } from "express";
import multer from "multer";
import { randomUUID } from "crypto";
import * as path from "path";
import * as fs from "fs/promises";
import { requireAuth } from "../middleware/auth.js";
import { ensureUploadsFolder, publicUploadUrl } from "../lib/storage-paths.js";

export const uploadsRouter = Router();
uploadsRouter.use(requireAuth);

// Generous limit — this endpoint also receives the in-browser-recorded video
// clips from the content-generation video tab, not just images.
const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 200 * 1024 * 1024 } });

/** Allows nested folders (e.g. "logos/extracted") while blocking path traversal. */
function sanitizeFolder(input?: string): string {
  if (!input) return "misc";
  const segments = input
    .split("/")
    .map((seg) => seg.replace(/[^a-zA-Z0-9_-]/g, ""))
    .filter(Boolean);
  return segments.length > 0 ? segments.join("/") : "misc";
}

const EXT_BY_MIME: Record<string, string> = {
  "image/png": ".png",
  "image/jpeg": ".jpg",
  "image/webp": ".webp",
  "image/gif": ".gif",
  "audio/mpeg": ".mp3",
  "audio/mp4": ".m4a",
  "video/webm": ".webm",
  "video/mp4": ".mp4",
  "application/pdf": ".pdf",
};

/**
 * Client-recorded `Blob`s (canvas compositing, MediaRecorder audio/video)
 * arrive with a generic filename and no extension — fall back to the MIME
 * type so the stored file still gets one, which `express.static` needs to
 * serve the right `Content-Type`.
 */
function resolveExtension(originalname: string, mimetype: string): string {
  const fromName = path.extname(originalname);
  if (fromName) return fromName;
  return EXT_BY_MIME[mimetype] ?? "";
}

/** Generic file upload, replacing every `supabase.storage.from("images").upload(...)` call site. */
uploadsRouter.post("/", upload.single("file"), async (req, res) => {
  if (!req.file) {
    res.status(400).json({ error: "لم يتم اختيار ملف" });
    return;
  }
  const folder = sanitizeFolder(req.body.folder as string | undefined);
  const ext = resolveExtension(req.file.originalname, req.file.mimetype);
  const filename = `${randomUUID()}${ext}`;
  const dir = await ensureUploadsFolder(folder);
  await fs.writeFile(path.join(dir, filename), req.file.buffer);
  res.status(201).json({ url: publicUploadUrl(folder, filename) });
});
