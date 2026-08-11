import { Router } from "express";
import multer from "multer";
import OpenAI from "openai";
import * as path from "path";
import * as fs from "fs/promises";
import { pool } from "../db/pool.js";
import { requireAuth } from "../middleware/auth.js";
import { ensureUploadsFolder, publicUploadUrl } from "../lib/storage-paths.js";

export const aiRouter = Router();
aiRouter.use(requireAuth);

// Association brochures (PDFs with embedded images) can run well past 20MB
// even after client-side compression — cap generously rather than reject.
const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 100 * 1024 * 1024 } });

function client(): OpenAI {
  const apiKey = process.env.OPENAI_API_KEY;
  if (!apiKey) throw new Error("مفتاح الذكاء الاصطناعي غير مهيأ على الخادم");
  return new OpenAI({ apiKey });
}

async function logUsage(assocId: string, feature: string, model: string, tokensUsed = 0) {
  await pool
    .query(`insert into public.ai_usage (assoc_id, feature, model, tokens_used) values ($1,$2,$3,$4)`, [
      assocId,
      feature,
      model,
      Math.max(0, tokensUsed | 0),
    ])
    .catch((err) => console.warn("[ai-usage] insert failed:", err));
}

const AI_SYSTEM_PROMPT = `أنت خليل، محلل متخصص في الجمعيات الخيرية.
              حلّل الملف أو النص المقدم عن هذه الجمعية تحديداً، واستخرج:
              1. ملخص تنفيذي للجمعية (3-4 أسطر) مبني على محتوى المستند.
              2. 4 أفكار تسويقية، كل فكرة مرتبطة بتفصيلة محددة وردت في المستند
                 (برنامج بعينه، فئة مستفيدين، منطقة، رقم، شراكة، حدث).
              3. 3 نقاط ضعف إعلامية مستنتجة من المستند نفسه: ما الذي يغفله أو
                 يذكره بشكل غامض أو يدّعيه بلا دليل أو أرقام.

              قواعد إلزامية:
              - اختبار لكل فكرة ونقطة ضعف: لو صلحت أن تُقال عن أي جمعية خيرية
                أخرى، فهي مرفوضة. احذفها واكتب بديلاً مرتبطاً بهذا المستند.
              - ممنوع الأفكار العامة الجاهزة مثل: معرض خيري سنوي، حملة توعية على
                وسائل التواصل، شراكات مع المدارس والجامعات، تطبيق موبايل للتبرع
                — إلا إذا ربطتها بتفصيلة محددة من المستند وذكرتها صراحةً داخل نص
                الفكرة.
              - اذكر داخل كل فكرة الدليل الذي بنيتها عليه من المستند.
              - لا تخترع أرقاماً أو أسماء برامج غير موجودة في المستند.
              - إن كان المستند فقيراً بالتفاصيل، فاذكر ذلك صراحةً في نقاط الضعف
                بدل تعويضه بأفكار عامة.

              يجب أن يكون الرد بتنسيق JSON حصراً كالتالي:
              {
                "summary": "...",
                "ideas": ["...", "..."],
                "painPoints": ["...", "..."]
              }`;

const CONTENT_PROMPTS: Record<"post" | "story" | "donation" | "video", string> = {
  post: "اكتب منشوراً احترافياً (3-4 أسطر) يعرّف بالجمعية ويدعو للتبرع. hook قوي، CTA في النهاية. أضف وصف الصورة بالإنجليزية فقط.",
  story:
    "اكتب نص قصة (5-6 أسطر) لـ Instagram Stories عن أثر الجمعية. أضف وصف الخلفية بالإنجليزية فقط.",
  donation: "اكتب نداء تبرع مقنع (4-5 أسطر) مع CTA واضح. أضف وصف صورة مؤثرة بالإنجليزية فقط.",
  video: `اكتب نصاً تسويقياً احترافياً للفيديو (5-6 أسطر فقط) مُهيأ للتحريك الاحترافي:
• السطر 1: hook عاطفي قوي يجذب الانتباه فوراً
• السطر 2-3: إنجازات الجمعية بأرقام حقيقية ملموسة
• السطر 4: رسالة إنسانية مؤثرة تلمس القلوب
• السطر 5-6: CTA مباشر وقوي يحفز التبرع
القواعد: كل سطر 6-10 كلمات فقط، أسلوب خطابي مؤثر، بدون عناوين أو ترقيم أو تنسيق، النص المباشر فقط.`,
};

function stripCodeFence(raw: string): string {
  return raw
    .replace(/^```(?:json)?\s*/i, "")
    .replace(/\s*```$/, "")
    .trim();
}

// ─── Content generation (association profile/content pages) ──────────────────

aiRouter.post("/generate-content", async (req, res) => {
  const { assocName, context, tab, extra } = req.body as {
    assocName?: string;
    context?: string;
    tab?: keyof typeof CONTENT_PROMPTS;
    extra?: string;
  };
  if (!tab || !CONTENT_PROMPTS[tab]) {
    res.status(400).json({ error: "tab غير صالح" });
    return;
  }

  const system =
    `أنت خبير تسويق رقمي للمنظمات الخيرية. الجمعية: ${assocName ?? ""}.\n${context ?? ""}\n` +
    `القواعد: عربية فصيحة خليجية، لا تخترع أرقاماً، hook قوي في البداية.\n` +
    `التنسيق الإلزامي:\n[النص العربي]\nVisual: [English image description only, max 80 words]\n` +
    `Headline: [عنوان عربي قصير جداً 3-6 كلمات فقط، يُكتب فوق الصورة نفسها]`;
  const userMsg = extra ? `تعليمات: ${extra}\nنوع المحتوى: ${CONTENT_PROMPTS[tab]}` : CONTENT_PROMPTS[tab];

  try {
    const completion = await client().chat.completions.create({
      model: "gpt-4o-mini",
      messages: [
        { role: "system", content: system },
        { role: "user", content: userMsg },
      ],
      temperature: 0.75,
      max_tokens: 650,
    });
    await logUsage(req.user!.id, "content-generation", "gpt-4o-mini", completion.usage?.total_tokens);

    const full = completion.choices[0]?.message?.content ?? "";
    const headlineIdx = full.lastIndexOf("Headline:");
    const withoutHeadline = headlineIdx === -1 ? full : full.slice(0, headlineIdx);
    const imageHeadline =
      headlineIdx === -1 ? undefined : full.slice(headlineIdx + 9).trim().slice(0, 60);

    const visualIdx = withoutHeadline.lastIndexOf("Visual:");
    if (visualIdx === -1) {
      res.json({ text: withoutHeadline.trim(), imageHeadline });
      return;
    }
    res.json({
      text: withoutHeadline.slice(0, visualIdx).trim(),
      visualDesc: withoutHeadline.slice(visualIdx + 7).trim().slice(0, 600),
      imageHeadline,
    });
  } catch (err) {
    res.status(500).json({ error: err instanceof Error ? err.message : "OpenAI error" });
  }
});

aiRouter.post("/tts", async (req, res) => {
  const { text } = req.body as { text?: string };
  if (!text) {
    res.status(400).json({ error: "text مطلوب" });
    return;
  }
  try {
    const speech = await client().audio.speech.create({
      model: "tts-1",
      voice: "alloy",
      input: text,
      speed: 0.95,
    });
    await logUsage(req.user!.id, "tts", "tts-1");
    const buffer = Buffer.from(await speech.arrayBuffer());
    res.set("Content-Type", "audio/mpeg");
    res.send(buffer);
  } catch (err) {
    res.status(500).json({ error: err instanceof Error ? err.message : "TTS error" });
  }
});

// ─── Brand extraction ──────────────────────────────────────────────────────

type LogoBox = { x: number; y: number; width: number; height: number };

/**
 * Vision-based brand extraction from a single rasterized page image (client
 * renders the PDF page to JPEG). Also locates the organization's logo
 * graphic on that page, if any, as a normalized bounding box (fractions of
 * the image's width/height, top-left origin) — the client crops that region
 * out of the same canvas and saves it as the association's logo, so users
 * don't have to separately upload one by hand.
 */
aiRouter.post("/extract-brand-vision", async (req, res) => {
  const { imageBase64 } = req.body as { imageBase64?: string };
  if (!imageBase64) {
    res.status(400).json({ error: "imageBase64 مطلوب" });
    return;
  }
  try {
    const completion = await client().chat.completions.create({
      model: "gpt-4o",
      messages: [
        {
          role: "user",
          content: [
            {
              type: "text",
              text: `Analyze this charity organization's brochure page. Respond with JSON only, no markdown fences:
{
  "brand": "concise English description (<80 words) of: 1) primary brand colors (hex if visible), 2) logo style/shape, 3) overall visual style and mood — for DALL-E context",
  "logo": {"x":0-1,"y":0-1,"width":0-1,"height":0-1} or null
}
"logo" is the tightest bounding box around the organization's actual logo/emblem graphic on this page (not a decorative photo or background pattern), as fractions of the full image width/height with (0,0) at the top-left corner. Return null for "logo" if no standalone logo graphic is clearly visible on this page.`,
            },
            {
              type: "image_url",
              image_url: { url: `data:image/jpeg;base64,${imageBase64}`, detail: "high" },
            },
          ],
        },
      ],
      response_format: { type: "json_object" },
      max_tokens: 300,
    });
    await logUsage(req.user!.id, "brand-extraction", "gpt-4o", completion.usage?.total_tokens);

    const raw = completion.choices[0]?.message?.content ?? "{}";
    const parsed = JSON.parse(raw) as { brand?: string; logo?: LogoBox | null };
    const logoBox =
      parsed.logo &&
      [parsed.logo.x, parsed.logo.y, parsed.logo.width, parsed.logo.height].every(
        (n) => typeof n === "number" && n >= 0 && n <= 1,
      ) &&
      parsed.logo.width > 0.01 &&
      parsed.logo.height > 0.01
        ? parsed.logo
        : null;

    res.json({ brand: parsed.brand ?? "", logoBox });
  } catch (err) {
    res.status(500).json({ error: err instanceof Error ? err.message : "vision error" });
  }
});

/** Brand extraction reusing a file already uploaded to OpenAI (via the Assistants API). */
aiRouter.post("/extract-brand-from-file", async (req, res) => {
  const { fileId } = req.body as { fileId?: string };
  if (!fileId) {
    res.status(400).json({ error: "fileId مطلوب" });
    return;
  }
  const openai = client();
  try {
    const assistant = await openai.beta.assistants.create({
      name: "Brand Extractor",
      model: "gpt-4o",
      instructions:
        "Analyze the attached charity organization brochure. Extract concisely in English: 1) primary brand colors (hex if visible), 2) logo style/shape description, 3) overall visual style and mood. Keep it under 80 words. This will be used as DALL-E context.",
      tools: [{ type: "file_search" }],
    });
    const thread = await openai.beta.threads.create({
      messages: [
        {
          role: "user",
          content: "Extract brand identity from this file.",
          attachments: [{ file_id: fileId, tools: [{ type: "file_search" }] }],
        },
      ],
    });
    let run = await openai.beta.threads.runs.create(thread.id, { assistant_id: assistant.id });
    while (run.status === "queued" || run.status === "in_progress") {
      await new Promise((r) => setTimeout(r, 2000));
      run = await openai.beta.threads.runs.retrieve(run.id, { thread_id: thread.id });
    }
    if (run.status !== "completed") throw new Error("failed");
    await logUsage(req.user!.id, "brand-extraction", "gpt-4o", run.usage?.total_tokens);

    const messages = await openai.beta.threads.messages.list(thread.id);
    const first = messages.data[0]?.content[0];
    const brand = first?.type === "text" ? first.text.value : "";

    openai.beta.assistants.delete(assistant.id).catch(() => {});
    openai.beta.threads.delete(thread.id).catch(() => {});

    res.json({ brand: brand.replace(/【[^】]*】/g, "").trim().slice(0, 200) });
  } catch (err) {
    console.warn("Brand extraction from file ID failed:", err);
    res.json({ brand: "" });
  }
});

// ─── Association profile analysis ─────────────────────────────────────────

aiRouter.post("/analyze-profile", upload.single("file"), async (req, res) => {
  const { context, existingFileId } = req.body as { context?: string; existingFileId?: string };
  const fileObj = req.file;
  const openai = client();
  const steps: { text: string; status: "pending" | "done" | "error" }[] = [];
  const addLog = (text: string) => steps.push({ text, status: "pending" });
  const markLastLog = (status: "done" | "error") => {
    if (steps.length) steps[steps.length - 1].status = status;
  };

  try {
    // --- TEXT ONLY (Fast API) ---
    if (!fileObj && !existingFileId) {
      const completion = await openai.chat.completions.create({
        model: "gpt-4o",
        messages: [
          { role: "system", content: AI_SYSTEM_PROMPT },
          { role: "user", content: context ?? "" },
        ],
        response_format: { type: "json_object" },
        temperature: 0.7,
      });
      await logUsage(req.user!.id, "profile-analysis", "gpt-4o", completion.usage?.total_tokens);
      const clean = stripCodeFence(completion.choices[0]?.message?.content ?? "{}");
      res.json({ ...JSON.parse(clean), steps });
      return;
    }

    // --- FILE UPLOAD (Assistants API) ---
    let fileId: string;
    if (fileObj) {
      addLog("رفع الملف إلى OpenAI Assistants...");
      const uploaded = await openai.files.create({
        file: new File([fileObj.buffer], fileObj.originalname, { type: fileObj.mimetype }),
        purpose: "assistants",
      });
      fileId = uploaded.id;
      markLastLog("done");
    } else {
      fileId = existingFileId as string;
      addLog("استخدام الملف المرفوع مسبقاً...");
      markLastLog("done");
    }

    addLog("إنشاء مساعد ذكاء اصطناعي للتحليل...");
    const assistant = await openai.beta.assistants.create({
      name: "Khalil Analyst",
      model: "gpt-4o",
      instructions: AI_SYSTEM_PROMPT,
      tools: [{ type: "file_search" }],
      response_format: { type: "json_object" },
    });
    markLastLog("done");

    addLog("جاري قراءة الملف وتحليله (قد يستغرق 30 ثانية)...");
    const thread = await openai.beta.threads.create({
      messages: [
        {
          role: "user",
          content: context?.trim()
            ? `معلومات الجمعية المسجلة لدينا:\n${context.trim()}\n\nيرجى تحليل الملف المرفق مع الاستعانة بهذه المعلومات، واستخراج البيانات المطلوبة بصيغة JSON.`
            : "يرجى تحليل هذا الملف المرفق واستخراج البيانات المطلوبة بصيغة JSON.",
          attachments: [{ file_id: fileId, tools: [{ type: "file_search" }] }],
        },
      ],
    });

    // 5 minutes — large multi-page brochures can take a while for file_search
    // to index and reason over; the old 2-minute cap was cutting those off.
    const maxPolls = 150;
    async function runOnceAndGetText(): Promise<string> {
      let run = await openai.beta.threads.runs.create(thread.id, { assistant_id: assistant.id });
      for (let poll = 0; run.status === "queued" || run.status === "in_progress"; poll++) {
        if (poll >= maxPolls) {
          throw new Error("استغرق التحليل وقتاً أطول من المتوقع. يرجى المحاولة مرة أخرى.");
        }
        await new Promise((r) => setTimeout(r, 2000));
        run = await openai.beta.threads.runs.retrieve(run.id, { thread_id: thread.id });
        if (["failed", "expired", "cancelled"].includes(run.status)) {
          throw new Error("فشل الذكاء الاصطناعي في قراءة الملف");
        }
      }
      await logUsage(req.user!.id, "profile-analysis", "gpt-4o", run.usage?.total_tokens);
      const messages = await openai.beta.threads.messages.list(thread.id, { limit: 1 });
      const first = messages.data[0]?.content[0];
      return first?.type === "text" ? first.text.value : "{}";
    }

    // The assistant occasionally replies in plain prose instead of the
    // required JSON (e.g. "I couldn't find enough information in this
    // file...") even with response_format set — usually for thin or
    // hard-to-index documents. One corrective retry recovers most of these;
    // if it still fails, surface a clear, actionable message instead of a
    // raw JSON.parse error.
    let parsed: Record<string, unknown> | null = null;
    let lastRawText = "";
    for (let attempt = 1; attempt <= 2; attempt++) {
      lastRawText = await runOnceAndGetText();
      const cleanMsg = stripCodeFence(lastRawText).replace(/【[^】]*】/g, "").trim();
      try {
        parsed = JSON.parse(cleanMsg) as Record<string, unknown>;
        break;
      } catch {
        console.warn(
          `[ai/analyze-profile] attempt ${attempt} returned non-JSON:`,
          cleanMsg.slice(0, 300),
        );
        if (attempt < 2) {
          await openai.beta.threads.messages.create(thread.id, {
            role: "user",
            content:
              'ردّك السابق لم يكن بصيغة JSON صالحة. أعد الرد الآن بصيغة JSON فقط، بدون أي نص أو شرح خارجها، وفق التنسيق المطلوب بالضبط: {"summary": "...", "ideas": ["...", "..."], "painPoints": ["...", "..."]}',
          });
        }
      }
    }
    markLastLog("done");

    openai.beta.assistants.delete(assistant.id).catch(() => {});
    openai.beta.threads.delete(thread.id).catch(() => {});

    if (!parsed) {
      throw new Error(
        "تعذّر على الذكاء الاصطناعي تحليل هذا الملف بالتنسيق المطلوب — قد يكون محتوى الملف غير كافٍ أو يصعب قراءته. جرّب ملفاً آخر أو استخدم وضع كتابة النص بدلاً من رفع الملف.",
      );
    }
    res.json({ ...parsed, _openaiFileId: fileId, steps });
  } catch (err) {
    markLastLog("error");
    console.error("[ai/analyze-profile] failed:", err);
    const message = err instanceof Error ? err.message : "حدث خطأ أثناء الاتصال بالذكاء الاصطناعي";
    res.status(500).json({ error: message, steps });
  }
});

// ─── Image generation (async job queue, mirrors the old edge function) ────

const IMAGE_MODELS = ["gpt-image-1"] as const;
const VALID_TABS = ["post", "story", "donation", "video"] as const;
type Tab = (typeof VALID_TABS)[number];

/** The only sizes gpt-image-1 renders. The client picks one of these from the size preset it resolved. */
const VALID_SIZES = ["1024x1024", "1024x1536", "1536x1024"] as const;
type GenSize = (typeof VALID_SIZES)[number];

function sizesForRequest(size: GenSize): GenSize[] {
  // The requested size first, then square as a fallback: the non-square
  // renders are slower and more prone to timing out, and a square render the
  // client crops to spec still beats failing outright.
  return size === "1024x1024" ? ["1024x1024"] : [size, "1024x1024"];
}

/**
 * Composition guidance derived from the final export ratio the user picked,
 * so the subject survives the crop the client applies afterwards.
 */
function compositionNote(aspect: string, size: GenSize): string {
  const [w, h] = size.split("x").map(Number);
  const shape =
    w === h
      ? "balanced square composition"
      : h > w
        ? "tall portrait composition"
        : "wide landscape composition";
  return ` Design it as a social-media post image with a ${shape} intended for a final ${aspect} crop: keep the key subject centered with generous breathing room near every edge (feeds crop thumbnails and captions/UI overlap the bottom), bold and legible at small mobile sizes, a single clear scroll-stopping focal point, no embedded text or logos.`;
}

aiRouter.post("/generate-image", async (req, res) => {
  const { contentId, tab, prompt, assocName, brandContext, requestId, size, aspect } = req.body as {
    contentId?: number;
    tab?: string;
    prompt?: string;
    assocName?: string;
    brandContext?: string;
    requestId?: string;
    size?: string;
    aspect?: string;
  };
  if (!contentId || !tab || !VALID_TABS.includes(tab as Tab) || !prompt || !requestId) {
    res.status(400).json({ error: "contentId, tab, prompt, requestId مطلوبة" });
    return;
  }
  // Older clients (and the video tab) don't send a size — fall back to square.
  const genSize: GenSize = VALID_SIZES.includes(size as GenSize) ? (size as GenSize) : "1024x1024";
  // Free-form label from the client, only ever interpolated into the prompt.
  const genAspect = (aspect ?? "1:1").replace(/[^0-9.:x]/gi, "").slice(0, 12) || "1:1";

  const assocId = req.user!.id;
  const { rows: contentRows } = await pool.query(
    `select id, assoc_id from public.content_generations where id = $1`,
    [contentId],
  );
  if (!contentRows[0] || contentRows[0].assoc_id !== assocId) {
    res.status(404).json({ error: "المحتوى غير موجود" });
    return;
  }

  const { rows: existingJob } = await pool.query(
    `select id, status from public.image_generation_jobs where assoc_id = $1 and request_id = $2`,
    [assocId, requestId],
  );
  if (existingJob[0]) {
    res.json({ jobId: existingJob[0].id, status: existingJob[0].status });
    return;
  }

  const { rows: jobRows } = await pool.query(
    `insert into public.image_generation_jobs (assoc_id, content_id, tab, request_id, prompt, status)
     values ($1,$2,$3,$4,$5,'queued') returning id, status`,
    [assocId, contentId, tab, requestId, prompt],
  );
  const job = jobRows[0];

  void processImageGeneration({
    jobId: job.id,
    contentId,
    tab: tab as Tab,
    prompt,
    assocName: assocName || "الجمعية",
    brandContext: brandContext || "",
    assocId,
    size: genSize,
    aspect: genAspect,
  });

  res.status(202).json({ jobId: job.id, status: "queued" });
});

async function processImageGeneration(params: {
  jobId: string;
  contentId: number;
  tab: Tab;
  prompt: string;
  assocName: string;
  brandContext: string;
  assocId: string;
  size: GenSize;
  aspect: string;
}) {
  const { jobId, contentId, tab, prompt, assocName, brandContext, assocId, size: genSize, aspect } =
    params;
  const markFailed = async (message: string) => {
    await pool.query(
      `update public.image_generation_jobs set status='failed', error_message=$1 where id=$2`,
      [message, jobId],
    );
  };

  const apiKey = process.env.OPENAI_API_KEY;
  if (!apiKey) {
    await markFailed("OPENAI_API_KEY غير مُعد على السيرفر");
    return;
  }

  await pool.query(`update public.image_generation_jobs set status='processing' where id=$1`, [jobId]);

  const clean = prompt
    .replace(/[^\x20-\x7E]/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 600);
  const brandNote = brandContext ? ` Brand identity: ${brandContext}.` : "";
  const framingNote = compositionNote(aspect, genSize);
  const finalPrompt = clean
    ? `Charity organization marketing photo: ${clean}.${brandNote}${framingNote} Professional, warm Gulf atmosphere, no text.`
    : `Charity organization professional marketing photo.${brandNote}${framingNote} Community, warmth, Gulf region, no text.`;

  try {
    let imageBytes: Buffer | null = null;
    let usedModel = "";
    const errorsByAttempt: string[] = [];

    modelLoop: for (const model of IMAGE_MODELS) {
      for (const size of sizesForRequest(genSize)) {
        let sizeErr = "";
        for (let attempt = 1; attempt <= 4; attempt++) {
          let response: Response;
          try {
            response = await fetch("https://api.openai.com/v1/images/generations", {
              method: "POST",
              headers: { "Content-Type": "application/json", Authorization: `Bearer ${apiKey}` },
              body: JSON.stringify({ model, prompt: finalPrompt, n: 1, size }),
            });
          } catch (fetchErr) {
            sizeErr = fetchErr instanceof Error ? fetchErr.message : "network error";
            if (attempt < 4) {
              await new Promise((r) => setTimeout(r, 800 * attempt));
              continue;
            }
            break;
          }

          if (response.ok) {
            const data = (await response.json()) as { data?: { b64_json?: string; url?: string }[] };
            const item = data.data?.[0];
            if (item?.b64_json) {
              imageBytes = Buffer.from(item.b64_json, "base64");
            } else if (item?.url) {
              const imgRes = await fetch(item.url);
              imageBytes = Buffer.from(await imgRes.arrayBuffer());
            }
            if (imageBytes) {
              usedModel = model;
              break modelLoop;
            }
            sizeErr = "empty response from model";
            break;
          }

          const err = (await response.json().catch(() => ({}))) as {
            error?: { message?: string; code?: string };
          };
          const msg = err.error?.message ?? "";
          sizeErr = msg || `HTTP ${response.status}`;

          if (msg.toLowerCase().includes("billing") || err.error?.code === "insufficient_quota") {
            throw new Error("رصيد OpenAI غير كافٍ. يرجى إضافة رصيد لحسابك.");
          }
          if ((response.status >= 500 || response.status === 429) && attempt < 4) {
            await new Promise((r) => setTimeout(r, 800 * attempt));
            continue;
          }
          break;
        }
        errorsByAttempt.push(`${model} ${size}: ${sizeErr}`);
      }
    }

    if (!imageBytes) {
      throw new Error(errorsByAttempt.join(" | ") || "توليد الصور غير متاح في حسابك");
    }

    const safeName = assocName.replace(/[^a-zA-Z0-9]/g, "_").slice(0, 20);
    const filename = `${safeName}_${Date.now()}.png`;
    const dir = await ensureUploadsFolder("generated");
    await fs.writeFile(path.join(dir, filename), imageBytes);
    const publicUrl = publicUploadUrl("generated", filename);

    const { rows: freshRows } = await pool.query(
      `select content from public.content_generations where id = $1`,
      [contentId],
    );
    const currentContent = (freshRows[0]?.content ?? {}) as Record<string, Record<string, unknown>>;
    const nextContent = {
      ...currentContent,
      [tab]: { ...currentContent[tab], imageUrl: publicUrl, imageBase64: "" },
    };
    await pool.query(`update public.content_generations set content = $1 where id = $2`, [
      JSON.stringify(nextContent),
      contentId,
    ]);

    await pool.query(
      `update public.image_generation_jobs set status='completed', image_path=$1 where id=$2`,
      [filename, jobId],
    );
    await logUsage(assocId, "image-generation", usedModel || "unknown");
  } catch (err) {
    await markFailed(err instanceof Error ? err.message : "فشل توليد الصورة");
  }
}

aiRouter.get("/jobs/:id", async (req, res) => {
  const { rows } = await pool.query(
    `select id, status, content_id, tab, error_message, created_at
     from public.image_generation_jobs where id = $1`,
    [req.params.id],
  );
  res.json(rows[0] ?? null);
});

aiRouter.get("/jobs", async (req, res) => {
  const { contentId } = req.query as { contentId?: string };
  if (!contentId) {
    res.json(null);
    return;
  }
  const { rows } = await pool.query(
    `select id, status, content_id, tab, error_message, created_at
     from public.image_generation_jobs where content_id = $1
     order by created_at desc limit 1`,
    [contentId],
  );
  res.json(rows[0] ?? null);
});
