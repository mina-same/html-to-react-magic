import { trackAIUsage } from "@/lib/ai-usage";
import { AI_SYSTEM_PROMPT, type AnalysisResultWithFileId } from "./constants";

type AddLog = (text: string, status?: "pending" | "done" | "error") => void;
type MarkLastLog = (status: "done" | "error") => void;

/** Extract up to 10 pages of text from a PDF, or the raw text for other files. */
export async function extractFileContent(file: File): Promise<string> {
  if (file.name.toLowerCase().endsWith(".pdf")) {
    try {
      const pdfjsLib = await import("pdfjs-dist");
      const pdfWorkerUrl = (await import("pdfjs-dist/build/pdf.worker.mjs?url")).default;
      pdfjsLib.GlobalWorkerOptions.workerSrc = pdfWorkerUrl;
      const arrayBuffer = await file.arrayBuffer();
      const pdf = await pdfjsLib.getDocument({ data: arrayBuffer }).promise;
      let text = "";
      for (let i = 1; i <= Math.min(pdf.numPages, 10); i++) {
        const page = await pdf.getPage(i);
        const textContent = await page.getTextContent();
        text += textContent.items.map((item) => ("str" in item ? item.str : "")).join(" ") + "\n";
      }
      return text;
    } catch (err) {
      console.error("PDF text extraction error:", err);
      return "";
    }
  }
  return file.text();
}

/**
 * Rasterise each PDF page to a JPEG and re-embed it, producing a much
 * smaller PDF suitable for upload. The `canvas` property is required by
 * pdfjs-dist's `RenderParameters` (it derives the 2D context from it).
 */
export async function compressPdf(file: File): Promise<File> {
  const [pdfjsLib, { PDFDocument }] = await Promise.all([import("pdfjs-dist"), import("pdf-lib")]);
  const pdfWorkerUrl = (await import("pdfjs-dist/build/pdf.worker.mjs?url")).default;
  pdfjsLib.GlobalWorkerOptions.workerSrc = pdfWorkerUrl;

  const arrayBuffer = await file.arrayBuffer();
  const pdf = await pdfjsLib.getDocument({ data: arrayBuffer }).promise;
  const outDoc = await PDFDocument.create();

  const canvas = document.createElement("canvas");
  const ctx = canvas.getContext("2d")!;
  const scale = 1.2; // ~86 DPI — readable but compact

  for (let i = 1; i <= pdf.numPages; i++) {
    const page = await pdf.getPage(i);
    const viewport = page.getViewport({ scale });
    canvas.width = viewport.width;
    canvas.height = viewport.height;
    await page.render({ canvas, canvasContext: ctx, viewport }).promise;

    const jpegDataUrl = canvas.toDataURL("image/jpeg", 0.7);
    const jpegBlob = await fetch(jpegDataUrl).then((r) => r.blob());
    const jpegBytes = new Uint8Array(await jpegBlob.arrayBuffer());
    const jpegImage = await outDoc.embedJpg(jpegBytes);
    const pg = outDoc.addPage([viewport.width, viewport.height]);
    pg.drawImage(jpegImage, { x: 0, y: 0, width: viewport.width, height: viewport.height });
  }

  const compressed = await outDoc.save();
  return new File([compressed as unknown as BlobPart], file.name, { type: "application/pdf" });
}

/** Ask GPT-4o (vision) to describe the brochure's brand identity for later DALL-E use. */
export async function extractBrandFromPdf(pdfUrl: string): Promise<string> {
  const apiKey = import.meta.env.VITE_OPENAI_API_KEY as string;
  if (!apiKey) return "";
  try {
    const pdfjsLib = await import("pdfjs-dist");
    const pdfWorkerUrl = (await import("pdfjs-dist/build/pdf.worker.mjs?url")).default;
    pdfjsLib.GlobalWorkerOptions.workerSrc = pdfWorkerUrl;
    const arrayBuffer = await (await fetch(pdfUrl)).arrayBuffer();
    const pdf = await pdfjsLib.getDocument({ data: arrayBuffer }).promise;
    const page = await pdf.getPage(1);
    const viewport = page.getViewport({ scale: 1.5 });
    const canvas = document.createElement("canvas");
    canvas.width = viewport.width;
    canvas.height = viewport.height;
    await page.render({ canvas, canvasContext: canvas.getContext("2d")!, viewport }).promise;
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
                text: "Analyze this charity brochure. Extract concisely in English: primary brand colors (hex if visible), logo style/shape, overall visual style. Under 80 words. Used as DALL-E context.",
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
    if (!res.ok) return "";
    const json = await res.json();
    trackAIUsage("brand-extraction", "gpt-4o", json.usage?.total_tokens ?? 0);
    return json.choices[0]?.message?.content ?? "";
  } catch (err) {
    console.warn("Brand extraction failed:", err);
    return "";
  }
}

/**
 * Run the AI analysis. Text-only input uses the chat completions API; a
 * file upload uses the Assistants API (file_search) and returns the OpenAI
 * file id so it can be reused for later content generation.
 */
export async function runAIAnalysis(
  context: string,
  fileObj: File | null | undefined,
  addLog: AddLog,
  markLastLog: MarkLastLog,
  // An OpenAI file id from a previous upload (see saveOpenAiFileId). When a
  // re-analysis is forced without picking a new file, this lets the run
  // reuse the already-uploaded file instead of falling back to the
  // degraded text-only path (which only has a link reference, not the
  // actual file content).
  existingFileId?: string | null,
): Promise<AnalysisResultWithFileId> {
  const apiKey = import.meta.env.VITE_OPENAI_API_KEY;
  if (!apiKey) {
    throw new Error("مفتاح الذكاء الاصطناعي غير مهيأ على الخادم");
  }

  try {
    // --- TEXT ONLY (Fast API) ---
    if (!fileObj && !existingFileId) {
      const res = await fetch("https://api.openai.com/v1/chat/completions", {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${apiKey}` },
        body: JSON.stringify({
          model: "gpt-4o",
          messages: [
            { role: "system", content: AI_SYSTEM_PROMPT },
            { role: "user", content: context },
          ],
          response_format: { type: "json_object" },
          temperature: 0.7,
        }),
      });

      if (res.status === 429) throw new Error("Quota Exceeded");
      if (!res.ok) throw new Error(`فشل الاتصال بـ OpenAI: ${res.status}`);
      const data = await res.json();
      trackAIUsage("profile-analysis", "gpt-4o", data.usage?.total_tokens ?? 0);
      const raw = data.choices[0].message.content;
      const clean = raw
        .replace(/^```(?:json)?\s*/i, "")
        .replace(/\s*```$/, "")
        .trim();
      return JSON.parse(clean);
    }

    // --- FILE UPLOAD (Assistants API) ---
    const headers = {
      Authorization: `Bearer ${apiKey}`,
      "OpenAI-Beta": "assistants=v2",
      "Content-Type": "application/json",
    };

    // 1. Upload File (skip if reusing a file already on OpenAI's servers)
    let fileId: string;
    if (fileObj) {
      addLog("رفع الملف إلى OpenAI Assistants...");
      const formData = new FormData();
      formData.append("purpose", "assistants");
      formData.append("file", fileObj);
      const fileRes = await fetch("https://api.openai.com/v1/files", {
        method: "POST",
        headers: { Authorization: `Bearer ${apiKey}` },
        body: formData,
      });
      if (!fileRes.ok) throw new Error("فشل رفع الملف إلى خوادم OpenAI");
      fileId = (await fileRes.json()).id;
      markLastLog("done");
    } else {
      fileId = existingFileId as string;
      addLog("استخدام الملف المرفوع مسبقاً...", "done");
    }

    // 2. Create Assistant
    addLog("إنشاء مساعد ذكاء اصطناعي للتحليل...");
    const asstRes = await fetch("https://api.openai.com/v1/assistants", {
      method: "POST",
      headers,
      body: JSON.stringify({
        name: "Khalil Analyst",
        model: "gpt-4o",
        instructions: AI_SYSTEM_PROMPT,
        tools: [{ type: "file_search" }],
        response_format: { type: "json_object" },
      }),
    });
    if (!asstRes.ok) throw new Error("فشل إنشاء مساعد الذكاء الاصطناعي");
    const assistantId = (await asstRes.json()).id;
    markLastLog("done");

    // 3. Create Thread + Run
    addLog("جاري قراءة الملف وتحليله (قد يستغرق 30 ثانية)...");
    const thRes = await fetch("https://api.openai.com/v1/threads", {
      method: "POST",
      headers,
      body: JSON.stringify({
        messages: [
          {
            role: "user",
            content: "يرجى تحليل هذا الملف المرفق واستخراج البيانات المطلوبة بصيغة JSON.",
            attachments: [{ file_id: fileId, tools: [{ type: "file_search" }] }],
          },
        ],
      }),
    });
    if (!thRes.ok) throw new Error("فشل إنشاء جلسة التحليل");
    const threadId = (await thRes.json()).id;

    const runRes = await fetch(`https://api.openai.com/v1/threads/${threadId}/runs`, {
      method: "POST",
      headers,
      body: JSON.stringify({ assistant_id: assistantId }),
    });
    if (!runRes.ok) throw new Error("فشل بدء عملية التحليل");
    const runId = (await runRes.json()).id;

    // 4. Poll Run — capped so a stuck/slow OpenAI run can't leave the UI
    // stuck on "analyzing" forever with no way to retry (2s * 60 = 2 min).
    let runStatus = "queued";
    let runTokens = 0;
    const maxPolls = 60;
    for (let poll = 0; runStatus === "queued" || runStatus === "in_progress"; poll++) {
      if (poll >= maxPolls) {
        throw new Error("استغرق التحليل وقتاً أطول من المتوقع. يرجى المحاولة مرة أخرى.");
      }
      await new Promise((r) => setTimeout(r, 2000));
      const chk = await fetch(`https://api.openai.com/v1/threads/${threadId}/runs/${runId}`, {
        headers,
      });
      if (!chk.ok) throw new Error("فشل التحقق من حالة التحليل");
      const run = await chk.json();
      runStatus = run.status;
      runTokens = run.usage?.total_tokens ?? runTokens;
      if (runStatus === "failed" || runStatus === "expired" || runStatus === "cancelled") {
        throw new Error("فشل الذكاء الاصطناعي في قراءة الملف");
      }
    }
    trackAIUsage("profile-analysis", "gpt-4o", runTokens);
    markLastLog("done");

    // 5. Get Messages
    const msgsRes = await fetch(`https://api.openai.com/v1/threads/${threadId}/messages`, {
      headers,
    });
    const msgs = await msgsRes.json();
    const lastMsg = msgs.data[0].content[0].text.value;

    // Delete assistant + thread but keep the file — its ID is saved in DB for reuse
    fetch(`https://api.openai.com/v1/assistants/${assistantId}`, {
      method: "DELETE",
      headers,
    }).catch(() => {});
    fetch(`https://api.openai.com/v1/threads/${threadId}`, { method: "DELETE", headers }).catch(
      () => {},
    );

    const cleanMsg = lastMsg
      .replace(/^```(?:json)?\s*/i, "")
      .replace(/\s*```\s*$/, "")
      .replace(/【[^】]*】/g, "") // strip file citation markers
      .trim();
    return { ...JSON.parse(cleanMsg), _openaiFileId: fileId };
  } catch (err) {
    console.error("AI Analysis error:", err);
    // No placeholder result on failure — the caller shows an error and lets
    // the user retry with the same file/description instead of silently
    // saving canned text as if it were a real analysis.
    if (err instanceof Error && err.message.includes("Quota")) {
      throw new Error("تم تجاوز حد الطلبات للذكاء الاصطناعي. يرجى المحاولة لاحقاً.");
    }
    if (err instanceof Error && (err.message.includes("استغرق") || err.message.includes("فشل"))) {
      throw err; // already a specific, user-facing message from above
    }
    throw new Error("حدث خطأ أثناء الاتصال بالذكاء الاصطناعي");
  }
}
