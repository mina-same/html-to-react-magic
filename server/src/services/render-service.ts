import { spawn } from "child_process";
import * as fs from "fs/promises";
import * as path from "path";
import { fileURLToPath } from "url";
import { randomUUID } from "crypto";
import { durationToFrames, logger } from "@engine/shared";
import { timelineHash, type TimelineDocument } from "@engine/timeline-schema";
import type { RenderJob } from "../types.js";

const MAX_CONCURRENT_RENDERS = Number(process.env.MAX_CONCURRENT_RENDERS ?? "1");

// The Remotion composition source (`src/remotion/*`) lives in the client app
// so it can also be bundled into the browser for the live `@remotion/player`
// preview. Rendering shells out to the Remotion CLI installed in the
// client's node_modules, using the client directory as its project root.
const __dirname = path.dirname(fileURLToPath(import.meta.url));
const CLIENT_DIR = process.env.CLIENT_DIR ?? path.resolve(__dirname, "../../../client");

/**
 * The controlled URL from which the renderer loads a project's source video.
 * Timeline validation only admits URLs under this prefix (§21).
 */
export function videoUrlFor(projectId: string): string {
  return `/api/projects/${projectId}/video`;
}

/** Keys whose string values are asset URLs the renderer must be able to fetch. */
const URL_KEYS = new Set(["src", "localUrl", "videoUrl"]);

/**
 * Rewrites the timeline's origin-relative asset URLs to absolute ones for
 * rendering.
 *
 * The stored timeline keeps relative URLs so a browser resolves them against
 * the serving host (§21 permits the `/` prefix). Headless Chrome renders from
 * the Remotion bundle's own origin, which is not the API, so relative URLs
 * would 404 there. Already-absolute URLs are left alone, which also keeps
 * timelines written before this change renderable.
 */
export function absolutizeTimelineUrls(timeline: TimelineDocument): TimelineDocument {
  const port = process.env.PORT ?? 4500;
  const base = `http://localhost:${port}`;
  const walk = (node: unknown): unknown => {
    if (Array.isArray(node)) return node.map(walk);
    if (node && typeof node === "object") {
      return Object.fromEntries(
        Object.entries(node as Record<string, unknown>).map(([key, value]) => [
          key,
          URL_KEYS.has(key) && typeof value === "string" && value.startsWith("/")
            ? `${base}${value}`
            : walk(value),
        ]),
      );
    }
    return node;
  };
  return walk(timeline) as TimelineDocument;
}

// In-memory job store (reset on server restart, acceptable for local MVP)
const jobs = new Map<string, RenderJob>();
let activeRenders = 0;

export function getJob(jobId: string): RenderJob | null {
  return jobs.get(jobId) ?? null;
}

export function listJobsForProject(projectId: string): RenderJob[] {
  return Array.from(jobs.values()).filter((j) => j.projectId === projectId);
}

function updateJob(jobId: string, updates: Partial<RenderJob>): RenderJob {
  const job = jobs.get(jobId);
  if (!job) throw new Error(`Job ${jobId} not found`);
  const updated = { ...job, ...updates, updatedAt: new Date().toISOString() };
  jobs.set(jobId, updated);
  return updated;
}

/**
 * Queues a render of a validated timeline.
 *
 * The caller is responsible for having validated the document — this function
 * takes a `TimelineDocument` precisely so that an unvalidated object cannot be
 * passed by accident.
 */
export async function startRender(
  timeline: TimelineDocument,
  outputPath: string,
): Promise<RenderJob> {
  const projectId = timeline.projectId;

  // One render per project at a time; a repeat request joins the running job.
  const existing = listJobsForProject(projectId).find(
    (j) => j.status === "queued" || j.status === "rendering",
  );
  if (existing) return existing;

  const jobId = randomUUID();
  const now = new Date().toISOString();
  const job: RenderJob = {
    id: jobId,
    projectId,
    status: "queued",
    progress: 0,
    createdAt: now,
    updatedAt: now,
  };
  jobs.set(jobId, job);

  void executeRender(jobId, timeline, outputPath);
  return job;
}

async function executeRender(
  jobId: string,
  timeline: TimelineDocument,
  outputPath: string,
): Promise<void> {
  const log = logger.child({ projectId: timeline.projectId, jobId, stage: "render_final" });

  while (activeRenders >= MAX_CONCURRENT_RENDERS) {
    await new Promise((r) => setTimeout(r, 1000));
  }

  activeRenders++;
  updateJob(jobId, { status: "rendering", progress: 0 });
  const startedAt = Date.now();

  try {
    // The timeline is the entire input. Duration and resolution come from its
    // metadata via `calculateMetadata`, so the render cannot disagree with the
    // document it was given.
    const propsFile = path.join(path.dirname(outputPath), `render-props-${jobId}.json`);
    await fs.writeFile(propsFile, JSON.stringify({ timeline: absolutizeTimelineUrls(timeline) }));

    const remotionBin = path.join(CLIENT_DIR, "node_modules", ".bin", "remotion");
    // index.tsx calls registerRoot() — required by the Remotion CLI entry-point validator
    const entryPoint = path.join(CLIENT_DIR, "src", "remotion", "index.tsx");

    log.info("render.started", {
      timelineHash: timelineHash(timeline),
      events: timeline.events.length,
      frames: durationToFrames(timeline.metadata.duration, timeline.metadata.fps),
    });

    await runRemotionRender(jobId, remotionBin, entryPoint, outputPath, propsFile);
    await fs.rm(propsFile, { force: true });

    updateJob(jobId, { status: "completed", progress: 1, outputPath });
    log.info("render.completed", { durationMs: Date.now() - startedAt });
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    log.error("render.failed", { error: message, durationMs: Date.now() - startedAt });
    updateJob(jobId, { status: "failed", error: message });
  } finally {
    activeRenders--;
  }
}

function runRemotionRender(
  jobId: string,
  remotionBin: string,
  entryPoint: string,
  outputPath: string,
  propsFile: string,
): Promise<void> {
  return new Promise((resolve, reject) => {
    const args = [
      "render",
      entryPoint,
      "TimelineVideo",
      outputPath,
      `--props=${propsFile}`,
      "--log=error",
      "--overwrite",
    ];

    const child = spawn(remotionBin, args, {
      cwd: CLIENT_DIR,
      stdio: ["ignore", "pipe", "pipe"],
      env: { ...process.env, FORCE_COLOR: "0" },
    });

    let stderr = "";

    child.stdout?.on("data", (chunk: Buffer) => {
      const line = chunk.toString();
      // Parse Remotion progress: "Rendering frame X/Y"
      const match = line.match(/Rendering\s+frame\s+(\d+)\s*\/\s*(\d+)/i);
      if (match) {
        const rendered = parseInt(match[1], 10);
        const total = parseInt(match[2], 10);
        if (total > 0) {
          updateJob(jobId, { progress: rendered / total });
        }
      }
    });

    child.stderr?.on("data", (chunk: Buffer) => {
      stderr += chunk.toString();
      const line = chunk.toString();
      // Remotion also logs to stderr
      const match = line.match(/(\d+)\s*\/\s*(\d+)\s+frames/i);
      if (match) {
        const rendered = parseInt(match[1], 10);
        const total = parseInt(match[2], 10);
        if (total > 0) updateJob(jobId, { progress: rendered / total });
      }
    });

    child.on("close", (code) => {
      if (code === 0) {
        resolve();
      } else {
        reject(
          new Error(
            `Remotion render exited with code ${code}. stderr: ${stderr.slice(-1000)}`,
          ),
        );
      }
    });

    child.on("error", reject);
  });
}

export function cancelJob(jobId: string): RenderJob | null {
  const job = jobs.get(jobId);
  if (!job) return null;
  if (job.status === "queued" || job.status === "rendering") {
    return updateJob(jobId, { status: "cancelled" });
  }
  return job;
}
