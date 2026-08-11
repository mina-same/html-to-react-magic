import "dotenv/config";
import express from "express";
import cors from "cors";
import cookieParser from "cookie-parser";
import path from "path";
import { fileURLToPath } from "url";

import { attachUser, requireAuth } from "./middleware/auth.js";
import { authRouter } from "./routes/auth.js";
import { googleAuthRouter } from "./auth/google.js";
import { orgsRouter } from "./routes/orgs.js";
import { employeesRouter } from "./routes/employees.js";
import { tasksRouter } from "./routes/tasks.js";
import { donationsRouter } from "./routes/donations.js";
import { campaignsRouter } from "./routes/campaigns.js";
import { requestsRouter } from "./routes/requests.js";
import { influencersRouter } from "./routes/influencers.js";
import { matchesRouter } from "./routes/matches.js";
import { associationsRouter } from "./routes/associations.js";
import { contentGenerationsRouter } from "./routes/content-generations.js";
import { aiUsageRouter } from "./routes/ai-usage.js";
import { aiRouter } from "./routes/ai.js";
import { uploadsRouter } from "./routes/uploads.js";

import uploadRouter from "./routes/upload.js";
import projectsRouter from "./routes/projects.js";
import transcribeRouter from "./routes/transcribe.js";
import renderRouter from "./routes/render.js";
import downloadRouter from "./routes/download.js";
import timelineRouter from "./routes/timeline.js";
import mediaRouter from "./routes/media.js";
import mediaUploadRouter from "./routes/media-upload.js";
import { startCleanupScheduler } from "./services/cleanup-service.js";
import { UPLOADS_DIR } from "./lib/storage-paths.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PORT = Number(process.env.PORT ?? 4500);
const CLIENT_DIST = path.resolve(__dirname, "../../client/dist");

const app = express();

// nginx terminates TLS in front of this process; trust its X-Forwarded-* headers
// so req.protocol/req.ip reflect the original request.
app.set("trust proxy", 1);

app.use(
  cors({
    origin: process.env.CLIENT_URL ?? "http://localhost:5173",
    credentials: true,
  }),
);
app.use(cookieParser());
app.use(express.json({ limit: "10mb" }));
app.use(attachUser);

app.get("/api/health", (_req, res) => {
  res.json({ ok: true, openaiConfigured: !!process.env.OPENAI_API_KEY });
});

// ─── Auth ──────────────────────────────────────────────────────────────────
app.use("/api/auth", authRouter);
app.use("/api/auth", googleAuthRouter);

// ─── Platform data ───────────────────────────────────────────────────────────
app.use("/api/orgs", orgsRouter);
app.use("/api/employees", employeesRouter);
app.use("/api/tasks", tasksRouter);
app.use("/api/donations", donationsRouter);
app.use("/api/campaigns", campaignsRouter);
app.use("/api/campaign-requests", requestsRouter);
app.use("/api/influencers", influencersRouter);
app.use("/api/matches", matchesRouter);
app.use("/api/associations", associationsRouter);
app.use("/api/content-generations", contentGenerationsRouter);
app.use("/api/ai-usage", aiUsageRouter);
app.use("/api/ai", aiRouter);
app.use("/api/uploads", uploadsRouter);

// ─── Caption / video-editing engine (merged from the former caption-server) ──
app.use("/api/projects", requireAuth, uploadRouter);
app.use("/api/projects", requireAuth, projectsRouter);
app.use("/api/projects", requireAuth, timelineRouter);
app.use("/api/projects", requireAuth, mediaRouter);
app.use("/api/projects", requireAuth, mediaUploadRouter);
app.use("/api/transcribe", requireAuth, transcribeRouter);
app.use("/api", requireAuth, renderRouter);
app.use("/api", requireAuth, downloadRouter);

// ─── Static file serving ─────────────────────────────────────────────────────
app.use("/uploads", express.static(UPLOADS_DIR));

if (process.env.NODE_ENV === "production") {
  app.use(express.static(CLIENT_DIST));
  // SPA fallback. Express 5's path-to-regexp rejects a bare "*" — the wildcard
  // must be named ("/*splat"). Unknown /api and /uploads paths keep returning a
  // real 404 instead of the HTML shell.
  app.get("/*splat", (req, res, next) => {
    if (req.path.startsWith("/api/") || req.path.startsWith("/uploads/")) return next();
    res.sendFile(path.join(CLIENT_DIST, "index.html"));
  });
}

// ─── Error handler ────────────────────────────────────────────────────────────
app.use((err: Error, _req: express.Request, res: express.Response, _next: express.NextFunction) => {
  console.error("[server] Error:", err.message);
  if (err.message?.includes("File too large")) {
    res.status(413).json({ error: `File exceeds ${process.env.MAX_UPLOAD_SIZE_MB ?? 500}MB limit` });
    return;
  }
  res.status(500).json({ error: err.message ?? "Internal server error" });
});

app.listen(PORT, () => {
  console.log(`saaid server running at http://localhost:${PORT}`);
  console.log(`OpenAI key: ${process.env.OPENAI_API_KEY ? "configured" : "NOT SET"}`);
  startCleanupScheduler();
});

export default app;
