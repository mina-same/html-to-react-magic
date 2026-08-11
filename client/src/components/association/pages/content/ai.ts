import { apiFetch } from "@/lib/api";
import { cropAndUploadLogo, type LogoBox } from "@/lib/logo-extract";
import type { Tab, StepStatus } from "./constants";

// ── AI helpers — all of these now call the Node server, which holds the
// OpenAI key server-side (never exposed to the browser). ────────────────

export async function callAI(
  assocName: string,
  context: string,
  tab: Tab,
  extra: string,
): Promise<{ text: string; visualDesc?: string; imageHeadline?: string }> {
  return apiFetch("/api/ai/generate-content", {
    method: "POST",
    body: JSON.stringify({ assocName, context, tab, extra }),
  });
}

// Generate Arabic TTS via the server — returns an ArrayBuffer (MP3).
export async function generateTTS(text: string): Promise<ArrayBuffer> {
  const res = await fetch("/api/ai/tts", {
    method: "POST",
    credentials: "include",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ text }),
  });
  if (!res.ok) {
    const err = (await res.json().catch(() => ({}))) as { error?: string };
    throw new Error(err.error ?? `TTS error ${res.status}`);
  }
  return res.arrayBuffer();
}

export async function extractBrandFromFileId(fileId: string): Promise<string> {
  try {
    const { brand } = await apiFetch<{ brand: string }>("/api/ai/extract-brand-from-file", {
      method: "POST",
      body: JSON.stringify({ fileId }),
    });
    return brand;
  } catch (err) {
    console.warn("Brand extraction from file ID failed:", err);
    return "";
  }
}

export interface BrandExtractionResult {
  brand: string;
  /** URL of the logo auto-cropped from the brochure's first page, if one was found. */
  logoUrl: string | null;
}

export async function extractBrandFromPdf(pdfUrl: string): Promise<BrandExtractionResult> {
  try {
    const pdfjsLib = await import("pdfjs-dist");
    const pdfWorkerUrl = (await import("pdfjs-dist/build/pdf.worker.mjs?url")).default;
    pdfjsLib.GlobalWorkerOptions.workerSrc = pdfWorkerUrl;

    const resp = await fetch(pdfUrl);
    const arrayBuffer = await resp.arrayBuffer();
    const pdf = await pdfjsLib.getDocument({ data: arrayBuffer }).promise;
    const page = await pdf.getPage(1);
    const viewport = page.getViewport({ scale: 1.5 });

    const canvas = document.createElement("canvas");
    canvas.width = viewport.width;
    canvas.height = viewport.height;
    const ctx = canvas.getContext("2d");
    if (!ctx) throw new Error("canvas 2d context unavailable");
    // pdfjs-dist v4+ requires the `canvas` property on render parameters.
    await page.render({ canvasContext: ctx, viewport, canvas }).promise;
    const imageBase64 = canvas.toDataURL("image/jpeg", 0.85).split(",")[1];

    const { brand, logoBox } = await apiFetch<{ brand: string; logoBox: LogoBox | null }>(
      "/api/ai/extract-brand-vision",
      { method: "POST", body: JSON.stringify({ imageBase64 }) },
    );
    const logoUrl = logoBox ? await cropAndUploadLogo(canvas, logoBox) : null;
    return { brand, logoUrl };
  } catch (err) {
    console.warn("Brand extraction failed:", err);
    return { brand: "", logoUrl: null };
  }
}

// ── Image generation: runs server-side (async job queue) ───────────────
// The server starts a background job and returns immediately, so the
// generation keeps running even if the browser tab reloads or is closed
// right after the request is sent.
export async function requestImageGeneration(params: {
  contentId: number;
  tab: Tab;
  visualDesc: string;
  assocName: string;
  brandContext?: string;
  requestId: string;
  /** One of gpt-image-1's three render sizes, derived from the picked preset. */
  size: string;
  /** Target export ratio ("9:16", "1.91:1", …) — steers the composition prompt. */
  aspect: string;
}): Promise<{ jobId: string; status: string }> {
  return apiFetch("/api/ai/generate-image", {
    method: "POST",
    body: JSON.stringify({
      contentId: params.contentId,
      tab: params.tab,
      prompt: params.visualDesc,
      assocName: params.assocName,
      brandContext: params.brandContext ?? "",
      requestId: params.requestId,
      size: params.size,
      aspect: params.aspect,
    }),
  });
}

export interface ImageGenerationJob {
  id: string;
  status: "queued" | "processing" | "completed" | "failed";
  content_id: number;
  tab: Tab;
  error_message: string | null;
  created_at: string;
}

async function fetchImageJob(jobId: string): Promise<ImageGenerationJob | null> {
  return apiFetch(`/api/ai/jobs/${jobId}`);
}

/**
 * Latest job for a content row regardless of status — used so a reload right
 * after a fast failure (e.g. a missing server secret) still tells the user
 * what happened instead of going silent.
 */
export async function fetchLatestImageJob(contentId: number): Promise<ImageGenerationJob | null> {
  return apiFetch(`/api/ai/jobs?contentId=${contentId}`);
}

/** Poll a job until it reaches a terminal state. The image itself lands in `content_generations` server-side. */
export async function pollImageJob(
  jobId: string,
  setImgStep: (s: StepStatus, detail: string) => void,
  { intervalMs = 2000, timeoutMs = 180_000 } = {},
): Promise<ImageGenerationJob> {
  const start = Date.now();
  let lastStatus = "";
  const labels: Record<ImageGenerationJob["status"], string> = {
    queued: "بانتظار بدء التوليد على السيرفر...",
    processing: "جاري توليد الصورة على السيرفر...",
    completed: "اكتمل التوليد",
    failed: "فشل التوليد",
  };
  for (;;) {
    const job = await fetchImageJob(jobId);
    if (!job) throw new Error("تعذر العثور على مهمة التوليد");
    if (job.status !== lastStatus) {
      lastStatus = job.status;
      const uiStatus: StepStatus =
        job.status === "failed" ? "error" : job.status === "completed" ? "ok" : "loading";
      setImgStep(
        uiStatus,
        job.status === "failed" ? (job.error_message ?? labels.failed) : labels[job.status],
      );
    }
    if (job.status === "completed" || job.status === "failed") return job;
    if (Date.now() - start > timeoutMs) throw new Error("انتهت مهلة توليد الصورة");
    await new Promise((r) => setTimeout(r, intervalMs));
  }
}

/** Shared keyframes + hover styles injected once by the orchestrator. */
export const CONTENT_PAGE_STYLES = `
  @keyframes cgSpin    { to { transform: rotate(360deg); } }
  @keyframes cgShimmer { to { background-position: -200% 0; } }
  @keyframes cgFadeUp  { from { opacity:0; transform:translateY(6px); } to { opacity:1; transform:none; } }
  .cg-si:hover:not([data-sel=true]):not([data-tmp=true]) { background:#f8fafc !important; }
  .cg-tab:hover:not([data-active=true]) { color:#0f172a !important; }
  .cg-ghost:hover:not(:disabled) { background:#f0fdf4 !important; border-color:#bbf7d0 !important; color:#166534 !important; }
  .cg-outline:hover:not(:disabled) { background:#f8fafc !important; border-color:#cbd5e1 !important; }
  .cg-imgbtn:hover:not(:disabled) { background:#e7f5ec !important; border-color:#86efac !important; }
  .cg-chip:hover { filter:brightness(.97); transform:translateY(-1px); }
  .cg-preset:hover:not([data-sel=true]) { border-color:#cbd5e1 !important; transform:translateY(-2px); box-shadow:0 5px 16px rgba(0,0,0,.07) !important; }
  .cg-preset[data-sel=true] { transform:translateY(-1px); }
  .cg-send:hover:not(:disabled) { transform:translateY(-1px); box-shadow:0 6px 20px rgba(5,150,105,.35) !important; }
  .cg-send:active:not(:disabled) { transform:translateY(0); }
  .cg-newbtn:hover { background:#059669 !important; color:#fff !important; }
  .cg-composer:focus-within { border-color:#10b981 !important; box-shadow:0 0 0 4px rgba(16,185,129,.1) !important; }
`;
