import { Router } from "express";
import { pool } from "../db/pool.js";
import { requireAuth, requireOrgAccess } from "../middleware/auth.js";

export const contentGenerationsRouter = Router();
contentGenerationsRouter.use(requireAuth);

function mapRow(row: Record<string, unknown>) {
  return {
    id: row.id,
    prompt: row.prompt ?? "",
    content: row.content,
    createdAt: row.created_at,
    tokensUsed: row.tokens_used ?? 0,
  };
}

contentGenerationsRouter.get("/", requireOrgAccess("query", "assocId"), async (req, res) => {
  const { assocId } = req.query as { assocId: string };
  const { rows } = await pool.query(
    `select id, prompt, content, created_at, tokens_used from public.content_generations
     where assoc_id = $1 order by created_at desc limit 50`,
    [assocId],
  );
  res.json(rows.map(mapRow));
});

contentGenerationsRouter.get("/:id", async (req, res) => {
  const { rows } = await pool.query(
    `select id, prompt, content, created_at, tokens_used from public.content_generations where id = $1`,
    [req.params.id],
  );
  res.json(rows[0] ? mapRow(rows[0]) : null);
});

contentGenerationsRouter.post("/", requireOrgAccess("query", "assocId"), async (req, res) => {
  const { assocId } = req.query as { assocId: string };
  const { prompt, content, tokensUsed } = req.body as {
    prompt?: string;
    content?: unknown;
    tokensUsed?: number;
  };
  const { rows } = await pool.query(
    `insert into public.content_generations (assoc_id, prompt, content, tokens_used)
     values ($1,$2,$3,$4) returning id, prompt, content, created_at, tokens_used`,
    [assocId, prompt ?? "", JSON.stringify(content ?? {}), tokensUsed ?? 0],
  );
  res.status(201).json(mapRow(rows[0]));
});

contentGenerationsRouter.patch("/:id", async (req, res) => {
  const { id } = req.params;
  const { content, tokensUsed, prompt } = req.body as {
    content?: unknown;
    tokensUsed?: number;
    prompt?: string;
  };
  const fields: string[] = [];
  const values: unknown[] = [];
  let i = 1;
  if (content !== undefined) {
    fields.push(`content = $${i++}`);
    values.push(JSON.stringify(content));
  }
  if (tokensUsed !== undefined) {
    fields.push(`tokens_used = $${i++}`);
    values.push(tokensUsed);
  }
  if (prompt !== undefined) {
    fields.push(`prompt = $${i++}`);
    values.push(prompt);
  }
  if (fields.length === 0) {
    res.json({ ok: true });
    return;
  }
  values.push(id);
  await pool.query(`update public.content_generations set ${fields.join(", ")} where id = $${i}`, values);
  res.json({ ok: true });
});

contentGenerationsRouter.post("/bulk-delete", async (req, res) => {
  const { ids } = req.body as { ids?: number[] };
  if (!ids || ids.length === 0) {
    res.json({ ok: true });
    return;
  }
  await pool.query(`delete from public.content_generations where id = any($1::int[])`, [ids]);
  res.json({ ok: true });
});
