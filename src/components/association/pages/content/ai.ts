import { supabase } from "@/lib/supabase";
import { trackAIUsage } from "@/lib/ai-usage";
import { PROMPTS, type Tab, type StepStatus } from "./constants";

// ── AI helpers ───────────────────────────────────────────────
export async function callAI(
  assocName: string,
  context: string,
  tab: Tab,
  extra: string,
): Promise<{ text: string; visualDesc?: string; imageHeadline?: string }> {
  const apiKey = import.meta.env.VITE_OPENAI_API_KEY;
  if (!apiKey) throw new Error("VITE_OPENAI_API_KEY غير موجود");

  const system =
    `أنت خبير تسويق رقمي للمنظمات الخيرية. الجمعية: ${assocName}.\n${context}\n` +
    `القواعد: عربية فصيحة خليجية، لا تخترع أرقاماً، hook قوي في البداية.\n` +
    `التنسيق الإلزامي:\n[النص العربي]\nVisual: [English image description only, max 80 words]\n` +
    `Headline: [عنوان عربي قصير جداً 3-6 كلمات فقط، يُكتب فوق الصورة نفسها]`;

  const userMsg = extra ? `تعليمات: ${extra}\nنوع المحتوى: ${PROMPTS[tab]}` : PROMPTS[tab];

  const res = await fetch("https://api.openai.com/v1/chat/completions", {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${apiKey}` },
    body: JSON.stringify({
      model: "gpt-4o-mini",
      messages: [
        { role: "system", content: system },
        { role: "user", content: userMsg },
      ],
      temperature: 0.75,
      max_tokens: 650,
    }),
  });
  if (!res.ok) {
    const err = (await res.json().catch(() => ({}))) as { error?: { message?: string } };
    throw new Error(err.error?.message ?? `OpenAI error ${res.status}`);
  }
  const json = await res.json();
  trackAIUsage("content-generation", "gpt-4o-mini", json.usage?.total_tokens ?? 0);
  const full: string = json.choices[0]?.message?.content ?? "";

  const headlineIdx = full.lastIndexOf("Headline:");
  const withoutHeadline = headlineIdx === -1 ? full : full.slice(0, headlineIdx);
  const imageHeadline =
    headlineIdx === -1
      ? undefined
      : full
          .slice(headlineIdx + 9)
          .trim()
          .slice(0, 60);

  const visualIdx = withoutHeadline.lastIndexOf("Visual:");
  if (visualIdx === -1) return { text: withoutHeadline.trim(), imageHeadline };
  return {
    text: withoutHeadline.slice(0, visualIdx).trim(),
    visualDesc: withoutHeadline
      .slice(visualIdx + 7)
      .trim()
      .slice(0, 600),
    imageHeadline,
  };
}

// Generate Arabic TTS via OpenAI — returns ArrayBuffer (MP3)
export async function generateTTS(text: string, apiKey: string): Promise<ArrayBuffer> {
  const res = await fetch("https://api.openai.com/v1/audio/speech", {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${apiKey}` },
    body: JSON.stringify({
      model: "tts-1",
      voice: "alloy", // works well with Arabic
      input: text,
      speed: 0.95,
    }),
  });
  if (!res.ok) {
    const err = (await res.json().catch(() => ({}))) as { error?: { message?: string } };
    throw new Error(err.error?.message ?? `TTS error ${res.status}`);
  }
  trackAIUsage("tts", "tts-1");
  return res.arrayBuffer();
}

export async function extractBrandFromFileId(fileId: string, apiKey: string): Promise<string> {
  try {
    const headers = {
      Authorization: `Bearer ${apiKey}`,
      "OpenAI-Beta": "assistants=v2",
      "Content-Type": "application/json",
    };

    const asstRes = await fetch("https://api.openai.com/v1/assistants", {
      method: "POST",
      headers,
      body: JSON.stringify({
        name: "Brand Extractor",
        model: "gpt-4o",
        instructions:
          "Analyze the attached charity organization brochure. Extract concisely in English: 1) primary brand colors (hex if visible), 2) logo style/shape description, 3) overall visual style and mood. Keep it under 80 words. This will be used as DALL-E context.",
        tools: [{ type: "file_search" }],
      }),
    });
    const assistantId = (await asstRes.json()).id;

    const thRes = await fetch("https://api.openai.com/v1/threads", {
      method: "POST",
      headers,
      body: JSON.stringify({
        messages: [
          {
            role: "user",
            content: "Extract brand identity from this file.",
            attachments: [{ file_id: fileId, tools: [{ type: "file_search" }] }],
          },
        ],
      }),
    });
    const threadId = (await thRes.json()).id;

    const runRes = await fetch(`https://api.openai.com/v1/threads/${threadId}/runs`, {
      method: "POST",
      headers,
      body: JSON.stringify({ assistant_id: assistantId }),
    });
    const runId = (await runRes.json()).id;

    let status = "queued";
    let runTokens = 0;
    while (status === "queued" || status === "in_progress") {
      await new Promise((r) => setTimeout(r, 2000));
      const chk = await fetch(`https://api.openai.com/v1/threads/${threadId}/runs/${runId}`, {
        headers,
      });
      const run = await chk.json();
      status = run.status;
      runTokens = run.usage?.total_tokens ?? runTokens;
      if (status === "failed") throw new Error("failed");
    }
    trackAIUsage("brand-extraction", "gpt-4o", runTokens);

    const msgsRes = await fetch(`https://api.openai.com/v1/threads/${threadId}/messages`, {
      headers,
    });
    const msgs = await msgsRes.json();
    const brand = msgs.data[0]?.content[0]?.text?.value ?? "";

    fetch(`https://api.openai.com/v1/assistants/${assistantId}`, {
      method: "DELETE",
      headers,
    }).catch(() => {});
    fetch(`https://api.openai.com/v1/threads/${threadId}`, { method: "DELETE", headers }).catch(
      () => {},
    );

    return brand
      .replace(/【[^】]*】/g, "")
      .trim()
      .slice(0, 200);
  } catch (err) {
    console.warn("Brand extraction from file ID failed:", err);
    return "";
  }
}

export async function extractBrandFromPdf(pdfUrl: string, apiKey: string): Promise<string> {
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
    const base64 = canvas.toDataURL("image/jpeg", 0.85).split(",")[1];

    const res = await fetch("https://api.openai.com/v1/chat/completions", {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${apiKey}` },
      body: JSON.stringify({
        model: "gpt-4o",
        messages: [
          {
            role: "user",
            content: [
              {
                type: "text",
                text: "Analyze this charity organization's brochure page. Extract concisely in English: 1) primary brand colors (hex if visible), 2) logo style/shape description, 3) overall visual style and mood. Keep it under 80 words. This will be used as DALL-E context.",
              },
              {
                type: "image_url",
                image_url: { url: `data:image/jpeg;base64,${base64}`, detail: "low" },
              },
            ],
          },
        ],
        max_tokens: 150,
      }),
    });
    if (!res.ok) throw new Error("vision failed");
    const json = await res.json();
    trackAIUsage("brand-extraction", "gpt-4o", json.usage?.total_tokens ?? 0);
    return json.choices[0]?.message?.content ?? "";
  } catch (err) {
    console.warn("Brand extraction failed:", err);
    return "";
  }
}

// ── Image generation: runs server-side (Supabase Edge Function) ────────────
// The OpenAI call and the Storage upload happen inside the `generate-image`
// Edge Function via EdgeRuntime.waitUntil(), so the generation keeps running
// even if the browser tab reloads or is closed right after the request is
// sent. This starts the job and returns its id immediately.
export async function requestImageGeneration(params: {
  contentId: number;
  tab: Tab;
  visualDesc: string;
  assocName: string;
  brandContext?: string;
  requestId: string;
}): Promise<{ jobId: string; status: string }> {
  const { data, error } = await supabase.functions.invoke("generate-image", {
    body: {
      contentId: params.contentId,
      tab: params.tab,
      prompt: params.visualDesc,
      assocName: params.assocName,
      brandContext: params.brandContext ?? "",
      requestId: params.requestId,
    },
  });
  if (error) throw new Error(error.message || "تعذر بدء توليد الصورة");
  if (!data?.jobId) throw new Error(data?.error || "تعذر بدء توليد الصورة");
  return { jobId: data.jobId as string, status: data.status as string };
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
  const { data, error } = await supabase
    .from("image_generation_jobs")
    .select("id, status, content_id, tab, error_message, created_at")
    .eq("id", jobId)
    .maybeSingle();
  if (error) throw new Error(error.message);
  return data as ImageGenerationJob | null;
}

/**
 * Latest job for a content row regardless of status — used so a reload right
 * after a fast failure (e.g. a missing server secret) still tells the user
 * what happened instead of going silent.
 */
export async function fetchLatestImageJob(contentId: number): Promise<ImageGenerationJob | null> {
  const { data, error } = await supabase
    .from("image_generation_jobs")
    .select("id, status, content_id, tab, error_message, created_at")
    .eq("content_id", contentId)
    .order("created_at", { ascending: false })
    .limit(1)
    .maybeSingle();
  if (error) throw new Error(error.message);
  return data as ImageGenerationJob | null;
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
  .cg-send:hover:not(:disabled) { transform:translateY(-1px); box-shadow:0 6px 20px rgba(5,150,105,.35) !important; }
  .cg-send:active:not(:disabled) { transform:translateY(0); }
  .cg-newbtn:hover { background:#059669 !important; color:#fff !important; }
  .cg-composer:focus-within { border-color:#10b981 !important; box-shadow:0 0 0 4px rgba(16,185,129,.1) !important; }
`;
