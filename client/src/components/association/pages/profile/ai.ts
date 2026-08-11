import { apiFetch } from "@/lib/api";
import { cropAndUploadLogo, type LogoBox } from "@/lib/logo-extract";
import type { AnalysisResultWithFileId } from "./constants";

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

export interface BrandExtractionResult {
  brand: string;
  /** URL of the logo auto-cropped from the brochure's first page, if one was found. */
  logoUrl: string | null;
}

/**
 * Rasterizes the brochure's first page and asks the server (GPT-4o vision)
 * for its brand identity — and to locate the organization's logo on that
 * page, which gets cropped out of this same render and uploaded so it can
 * be saved as the association's logo automatically.
 */
export async function extractBrandFromPdf(pdfUrl: string): Promise<BrandExtractionResult> {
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

/**
 * Runs the AI analysis on the server (which holds the OpenAI key). A file
 * upload uses the Assistants API (file_search) server-side and returns the
 * OpenAI file id so it can be reused for later content generation.
 *
 * The granular multi-step log the old in-browser version streamed (upload →
 * create assistant → poll run → ...) now all happens inside one server
 * request; `addLog`/`markLastLog` are still called before/after so the UI
 * keeps a step for this stage.
 */
export async function runAIAnalysis(
  context: string,
  fileObj: File | null | undefined,
  addLog: AddLog,
  markLastLog: MarkLastLog,
  existingFileId?: string | null,
): Promise<AnalysisResultWithFileId> {
  addLog(
    fileObj || existingFileId ? "رفع الملف وتحليله على الخادم..." : "تحليل النص على الخادم...",
  );
  try {
    let response: Response;
    if (fileObj) {
      const formData = new FormData();
      formData.append("file", fileObj);
      // The association's own description grounds the analysis; without it the
      // model has only the file and falls back to generic charity advice.
      if (context) formData.append("context", context);
      response = await fetch("/api/ai/analyze-profile", {
        method: "POST",
        credentials: "include",
        body: formData,
      });
    } else {
      response = await fetch("/api/ai/analyze-profile", {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ context, existingFileId: existingFileId ?? undefined }),
      });
    }

    const body = (await response.json().catch(() => ({}))) as AnalysisResultWithFileId & {
      error?: string;
    };
    if (!response.ok) throw new Error(body.error ?? `HTTP ${response.status}`);
    markLastLog("done");
    return body;
  } catch (err) {
    markLastLog("error");
    console.error("AI Analysis error:", err);
    if (err instanceof Error && err.message.includes("Quota")) {
      throw new Error("تم تجاوز حد الطلبات للذكاء الاصطناعي. يرجى المحاولة لاحقاً.");
    }
    if (err instanceof Error && (err.message.includes("استغرق") || err.message.includes("فشل"))) {
      throw err;
    }
    throw new Error("حدث خطأ أثناء الاتصال بالذكاء الاصطناعي");
  }
}
