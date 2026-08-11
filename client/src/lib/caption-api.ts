import type {
  VideoProject,
  CaptionWord,
  CaptionStyle,
  CaptionGrouping,
  RenderJob,
  TranscribeOptions,
} from "@/types/captions";
import type { TimelineDocument, ExternalAsset } from "@engine/timeline-schema";
import { trackAIUsage } from "@/lib/ai-usage";

// The caption engine is now merged into the same Node server as the rest of
// the API — same origin, so plain relative paths work in both dev (via the
// Vite proxy) and production.
const API_BASE = "";

async function apiFetch<T>(endpoint: string, init?: RequestInit): Promise<T> {
  const url = `${API_BASE}${endpoint}`;
  const res = await fetch(url, {
    credentials: "include",
    headers: { "Content-Type": "application/json", ...init?.headers },
    ...init,
  });
  const body = await res.json().catch(() => ({ error: res.statusText }));
  if (!res.ok) {
    throw new Error((body as { error?: string }).error ?? `HTTP ${res.status}`);
  }
  return body as T;
}

// ─── Projects ────────────────────────────────────────────────────────────────

export async function listProjects(): Promise<VideoProject[]> {
  const data = await apiFetch<{ projects: VideoProject[] }>("/api/projects");
  return data.projects;
}

export async function getProject(projectId: string): Promise<VideoProject> {
  const data = await apiFetch<{ project: VideoProject }>(`/api/projects/${projectId}`);
  return data.project;
}

export async function deleteProject(projectId: string): Promise<void> {
  await apiFetch(`/api/projects/${projectId}`, { method: "DELETE" });
}

// ─── Upload ───────────────────────────────────────────────────────────────────

export async function uploadVideo(
  file: File,
  onProgress?: (pct: number) => void,
): Promise<VideoProject> {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    const formData = new FormData();
    formData.append("video", file);

    xhr.upload.addEventListener("progress", (e) => {
      if (e.lengthComputable && onProgress) {
        onProgress(e.loaded / e.total);
      }
    });

    xhr.addEventListener("load", () => {
      try {
        const body = JSON.parse(xhr.responseText) as { project?: VideoProject; error?: string };
        if (xhr.status >= 400) {
          reject(new Error(body.error ?? `Upload failed: HTTP ${xhr.status}`));
        } else if (body.project) {
          resolve(body.project);
        } else {
          reject(new Error("Unexpected server response"));
        }
      } catch {
        reject(new Error("Failed to parse server response"));
      }
    });

    xhr.addEventListener("error", () => reject(new Error("Network error during upload")));
    xhr.addEventListener("abort", () => reject(new Error("Upload aborted")));

    xhr.open("POST", `${API_BASE}/api/projects`);
    xhr.send(formData);
  });
}

/** Uploads a user's own image/video into an existing project's media folder,
 * returning a server-controlled asset ready to drop into a new timeline event. */
export async function uploadTimelineMedia(
  projectId: string,
  kind: "image" | "video",
  file: File,
  onProgress?: (pct: number) => void,
): Promise<{ asset: ExternalAsset; durationMs?: number }> {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    const formData = new FormData();
    formData.append("kind", kind);
    formData.append("file", file);

    xhr.upload.addEventListener("progress", (e) => {
      if (e.lengthComputable && onProgress) {
        onProgress(e.loaded / e.total);
      }
    });

    xhr.addEventListener("load", () => {
      try {
        const body = JSON.parse(xhr.responseText) as {
          asset?: ExternalAsset;
          durationMs?: number;
          error?: string;
        };
        if (xhr.status >= 400) {
          reject(new Error(body.error ?? `Upload failed: HTTP ${xhr.status}`));
        } else if (body.asset) {
          resolve({ asset: body.asset, durationMs: body.durationMs });
        } else {
          reject(new Error("Unexpected server response"));
        }
      } catch {
        reject(new Error("Failed to parse server response"));
      }
    });

    xhr.addEventListener("error", () => reject(new Error("Network error during upload")));
    xhr.addEventListener("abort", () => reject(new Error("Upload aborted")));

    xhr.open("POST", `${API_BASE}/api/projects/${projectId}/media`);
    xhr.send(formData);
  });
}

// ─── Transcription ────────────────────────────────────────────────────────────

export async function startTranscription(
  projectId: string,
  options: TranscribeOptions = {},
): Promise<void> {
  await apiFetch(`/api/transcribe/${projectId}`, {
    method: "POST",
    body: JSON.stringify(options),
  });
  // Whisper bills per audio minute and reports no token count — log the call with 0 tokens.
  trackAIUsage("caption-transcription", "whisper-1");
}

// ─── Captions ─────────────────────────────────────────────────────────────────

export async function updateCaptions(
  projectId: string,
  captions: CaptionWord[],
): Promise<VideoProject> {
  const data = await apiFetch<{ project: VideoProject }>(`/api/projects/${projectId}/captions`, {
    method: "PATCH",
    body: JSON.stringify({ captions }),
  });
  return data.project;
}

export async function updateStyle(projectId: string, style: CaptionStyle): Promise<VideoProject> {
  const data = await apiFetch<{ project: VideoProject }>(`/api/projects/${projectId}/style`, {
    method: "PATCH",
    body: JSON.stringify({ style }),
  });
  return data.project;
}

export async function updateGrouping(
  projectId: string,
  grouping: CaptionGrouping,
): Promise<VideoProject> {
  const data = await apiFetch<{ project: VideoProject }>(`/api/projects/${projectId}/grouping`, {
    method: "PATCH",
    body: JSON.stringify({ grouping }),
  });
  return data.project;
}

// ─── Timeline ─────────────────────────────────────────────────────────────────

/**
 * The validated timeline behind the current export — captions, highlights,
 * icons, numbers, everything the AI planned. Returns `null` for a project
 * that predates the timeline pipeline or hasn't finished building one yet;
 * callers should fall back to the legacy caption preview in that case.
 */
export async function getTimeline(projectId: string): Promise<TimelineDocument | null> {
  try {
    const data = await apiFetch<{ timeline: TimelineDocument }>(
      `/api/projects/${projectId}/timeline`,
    );
    return data.timeline;
  } catch {
    return null;
  }
}

/** Replaces the timeline — validated server-side exactly like an AI edit (§2.4). */
export async function saveTimeline(
  projectId: string,
  timeline: TimelineDocument,
): Promise<TimelineDocument> {
  const data = await apiFetch<{ timeline: TimelineDocument }>(
    `/api/projects/${projectId}/timeline`,
    {
      method: "PUT",
      body: JSON.stringify({ timeline }),
    },
  );
  return data.timeline;
}

// ─── Render ───────────────────────────────────────────────────────────────────

export async function startRender(projectId: string): Promise<RenderJob> {
  const data = await apiFetch<{ job: RenderJob }>(`/api/projects/${projectId}/render`, {
    method: "POST",
  });
  return data.job;
}

export async function getRenderJob(jobId: string): Promise<RenderJob> {
  const data = await apiFetch<{ job: RenderJob }>(`/api/render-jobs/${jobId}`);
  return data.job;
}

export async function cancelRenderJob(jobId: string): Promise<RenderJob> {
  const data = await apiFetch<{ job: RenderJob }>(`/api/render-jobs/${jobId}/cancel`, {
    method: "POST",
  });
  return data.job;
}

// ─── Downloads ────────────────────────────────────────────────────────────────

export function getVideoDownloadUrl(projectId: string): string {
  return `${API_BASE}/api/projects/${projectId}/download/video`;
}

export function getSRTDownloadUrl(projectId: string): string {
  return `${API_BASE}/api/projects/${projectId}/download/srt`;
}

export function getVideoStreamUrl(projectId: string): string {
  return `${API_BASE}/api/projects/${projectId}/video`;
}

// ─── Health ───────────────────────────────────────────────────────────────────

export async function checkServerHealth(): Promise<{
  ok: boolean;
  openaiConfigured: boolean;
}> {
  try {
    return await apiFetch("/api/health");
  } catch {
    return { ok: false, openaiConfigured: false };
  }
}
