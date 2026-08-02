import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};

const MODELS = ["gpt-image-1", "dall-e-3", "dall-e-2"] as const;
const VALID_TABS = ["post", "story", "donation", "video"] as const;
type Tab = (typeof VALID_TABS)[number];

// Facebook's own feed-post spec is ~1.91:1 landscape (1200x630). dall-e-2
// only supports square sizes, so it stays square as the last-resort fallback.
const SIZE_BY_MODEL: Record<(typeof MODELS)[number], string> = {
  "gpt-image-1": "1536x1024",
  "dall-e-3": "1792x1024",
  "dall-e-2": "1024x1024",
};

function pickSize(model: (typeof MODELS)[number], tab: Tab): string {
  return tab === "post" ? SIZE_BY_MODEL[model] : "1024x1024";
}

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...CORS, "Content-Type": "application/json" },
  });
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: CORS });

  const authHeader = req.headers.get("Authorization");
  if (!authHeader) return json({ error: "غير مصرح" }, 401);

  const callerClient = createClient(
    Deno.env.get("SUPABASE_URL")!,
    Deno.env.get("SUPABASE_ANON_KEY")!,
    { global: { headers: { Authorization: authHeader } } },
  );
  const {
    data: { user },
    error: authError,
  } = await callerClient.auth.getUser();
  if (authError || !user) return json({ error: "غير مصرح" }, 401);

  let body: {
    contentId?: number;
    tab?: string;
    prompt?: string;
    assocName?: string;
    brandContext?: string;
    requestId?: string;
  };
  try {
    body = await req.json();
  } catch {
    return json({ error: "طلب غير صالح" }, 400);
  }

  const { contentId, tab, prompt, assocName, brandContext, requestId } = body;
  if (!contentId || !tab || !VALID_TABS.includes(tab as Tab) || !prompt || !requestId) {
    return json({ error: "contentId, tab, prompt, requestId مطلوبة" }, 400);
  }

  const admin = createClient(
    Deno.env.get("SUPABASE_URL")!,
    Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!,
  );

  // Confirm the content row exists and belongs to the caller before doing anything.
  const { data: contentRow, error: contentErr } = await admin
    .from("content_generations")
    .select("id, assoc_id")
    .eq("id", contentId)
    .maybeSingle();
  if (contentErr || !contentRow || contentRow.assoc_id !== user.id) {
    return json({ error: "المحتوى غير موجود" }, 404);
  }

  // Idempotency: a retried requestId returns the existing job instead of starting a new one.
  const { data: existingJob } = await admin
    .from("image_generation_jobs")
    .select("id, status")
    .eq("assoc_id", user.id)
    .eq("request_id", requestId)
    .maybeSingle();
  if (existingJob) {
    return json({ jobId: existingJob.id, status: existingJob.status }, 200);
  }

  const { data: job, error: insertError } = await admin
    .from("image_generation_jobs")
    .insert({
      assoc_id: user.id,
      content_id: contentId,
      tab,
      request_id: requestId,
      prompt,
      status: "queued",
    })
    .select("id, status")
    .single();
  if (insertError || !job) {
    return json({ error: insertError?.message ?? "تعذر إنشاء المهمة" }, 500);
  }

  // Keep generating after the response is sent — this is what lets the client
  // reload or navigate away without killing the in-flight generation.
  EdgeRuntime.waitUntil(
    processImageGeneration({
      admin,
      jobId: job.id,
      contentId,
      tab: tab as Tab,
      prompt,
      assocName: assocName || "الجمعية",
      brandContext: brandContext || "",
      assocId: user.id,
    }),
  );

  return json({ jobId: job.id, status: "queued" }, 202);
});

async function processImageGeneration({
  admin,
  jobId,
  contentId,
  tab,
  prompt,
  assocName,
  brandContext,
  assocId,
}: {
  // deno-lint-ignore no-explicit-any
  admin: any;
  jobId: string;
  contentId: number;
  tab: Tab;
  prompt: string;
  assocName: string;
  brandContext: string;
  assocId: string;
}) {
  const markFailed = async (message: string) => {
    await admin
      .from("image_generation_jobs")
      .update({ status: "failed", error_message: message, updated_at: new Date().toISOString() })
      .eq("id", jobId);
  };

  const apiKey = Deno.env.get("OPENAI_API_KEY");
  if (!apiKey) {
    await markFailed("OPENAI_API_KEY غير مُعد على السيرفر");
    return;
  }

  await admin
    .from("image_generation_jobs")
    .update({ status: "processing", updated_at: new Date().toISOString() })
    .eq("id", jobId);

  const clean = prompt
    .replace(/[^\x20-\x7E]/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 600);
  const brandNote = brandContext ? ` Brand identity: ${brandContext}.` : "";
  const facebookNote =
    tab === "post"
      ? " Design it specifically as a Facebook feed post image: landscape composition (~1.91:1, matching Facebook's 1200x630 share format), key subject centered with generous breathing room near every edge since Facebook crops thumbnails, bold and legible at small mobile feed sizes, single clear scroll-stopping focal point, no embedded text or logos."
      : "";
  const finalPrompt = clean
    ? `Charity organization marketing photo: ${clean}.${brandNote}${facebookNote} Professional, warm Gulf atmosphere, no text.`
    : `Charity organization professional marketing photo.${brandNote}${facebookNote} Community, warmth, Gulf region, no text.`;

  try {
    let imageBytes: Uint8Array | null = null;
    let usedModel = "";
    // One entry per model actually tried — so a total failure reports what
    // happened with the *primary* model too, not just whichever was last.
    const errorsByModel: string[] = [];

    modelLoop: for (const model of MODELS) {
      // Up to 2 retries per model: transient network/5xx blips and rate
      // limits (429) shouldn't burn the whole fallback chain on their own.
      let modelErr = "";
      for (let attempt = 1; attempt <= 3; attempt++) {
        let res: Response;
        try {
          res = await fetch("https://api.openai.com/v1/images/generations", {
            method: "POST",
            headers: { "Content-Type": "application/json", Authorization: `Bearer ${apiKey}` },
            body: JSON.stringify({ model, prompt: finalPrompt, n: 1, size: pickSize(model, tab) }),
          });
        } catch (fetchErr) {
          modelErr = fetchErr instanceof Error ? fetchErr.message : "network error";
          if (attempt < 3) {
            await new Promise((r) => setTimeout(r, 800 * attempt));
            continue;
          }
          break;
        }

        if (res.ok) {
          const data = await res.json();
          const item = data.data?.[0];
          if (item?.b64_json) {
            imageBytes = Uint8Array.from(atob(item.b64_json), (c: string) => c.charCodeAt(0));
          } else if (item?.url) {
            const imgRes = await fetch(item.url);
            imageBytes = new Uint8Array(await imgRes.arrayBuffer());
          }
          if (imageBytes) {
            usedModel = model;
            break modelLoop;
          }
          modelErr = "empty response from model";
          break;
        }

        const err = await res
          .json()
          .catch(() => ({}) as { error?: { message?: string; code?: string } });
        const msg = err.error?.message ?? "";
        modelErr = msg || `HTTP ${res.status}`;

        if (msg.toLowerCase().includes("billing") || err.error?.code === "insufficient_quota") {
          throw new Error("رصيد OpenAI غير كافٍ. يرجى إضافة رصيد لحسابك.");
        }
        // Retry the same model on a transient server-side error or rate
        // limit, then fall through to the next model either way — a model
        // being unavailable (400/404), rate-limited (429), or flaking (5xx)
        // all just mean "try again / try the next one," not "give up."
        if ((res.status >= 500 || res.status === 429) && attempt < 3) {
          await new Promise((r) => setTimeout(r, 800 * attempt));
          continue;
        }
        break;
      }
      errorsByModel.push(`${model}: ${modelErr}`);
    }

    if (!imageBytes) {
      throw new Error(errorsByModel.join(" | ") || "توليد الصور غير متاح في حسابك");
    }

    const safeName = assocName.replace(/[^a-zA-Z0-9]/g, "_").slice(0, 20);
    const path = `generated/${safeName}_${Date.now()}.png`;
    const { error: uploadError } = await admin.storage
      .from("images")
      .upload(path, imageBytes, { contentType: "image/png" });
    if (uploadError) throw new Error(uploadError.message);

    const {
      data: { publicUrl },
    } = admin.storage.from("images").getPublicUrl(path);

    // Re-read content right before merging to minimize clobbering a concurrent edit.
    const { data: freshRow, error: readErr } = await admin
      .from("content_generations")
      .select("content")
      .eq("id", contentId)
      .single();
    if (readErr) throw new Error(readErr.message);

    const currentContent = (freshRow?.content ?? {}) as Record<string, Record<string, unknown>>;
    const nextContent = {
      ...currentContent,
      [tab]: { ...currentContent[tab], imageUrl: publicUrl, imageBase64: "" },
    };

    const { error: updateErr } = await admin
      .from("content_generations")
      .update({ content: nextContent })
      .eq("id", contentId);
    if (updateErr) throw new Error(updateErr.message);

    await admin
      .from("image_generation_jobs")
      .update({ status: "completed", image_path: path, updated_at: new Date().toISOString() })
      .eq("id", jobId);

    await admin
      .from("ai_usage")
      .insert({ assoc_id: assocId, feature: "image-generation", model: usedModel || "unknown" });
  } catch (err) {
    await markFailed(err instanceof Error ? err.message : "فشل توليد الصورة");
  }
}
