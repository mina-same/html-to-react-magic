import { Router } from "express";
import { pool } from "../db/pool.js";
import { requireAuth, requireOrgAccess } from "../middleware/auth.js";

export const aiUsageRouter = Router();
aiUsageRouter.use(requireAuth);

const VALID_FEATURES = [
  "content-generation",
  "tts",
  "image-generation",
  "brand-extraction",
  "profile-analysis",
  "caption-transcription",
];

aiUsageRouter.post("/", async (req, res) => {
  const { feature, model, tokensUsed } = req.body as {
    feature?: string;
    model?: string;
    tokensUsed?: number;
  };
  if (!feature || !VALID_FEATURES.includes(feature) || !model) {
    res.status(400).json({ error: "feature/model غير صالحين" });
    return;
  }
  await pool
    .query(
      `insert into public.ai_usage (assoc_id, feature, model, tokens_used) values ($1,$2,$3,$4)`,
      [req.user!.id, feature, model, Math.max(0, tokensUsed ?? 0)],
    )
    .catch((err) => console.warn("[ai-usage] insert failed:", err));
  res.status(201).json({ ok: true });
});

aiUsageRouter.get("/", requireOrgAccess("query", "assocId"), async (req, res) => {
  const { assocId } = req.query as { assocId: string };
  const { rows } = await pool.query(
    `select tokens_used, created_at from public.ai_usage where assoc_id = $1 order by created_at desc`,
    [assocId],
  );
  res.json({
    totalTokens: rows.reduce((sum, r) => sum + (r.tokens_used ?? 0), 0),
    callCount: rows.length,
    lastUsed: rows[0]?.created_at ?? null,
  });
});
