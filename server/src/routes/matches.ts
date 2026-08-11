import { Router } from "express";
import { pool } from "../db/pool.js";
import { requireAuth, requireRole } from "../middleware/auth.js";

export const matchesRouter = Router();
matchesRouter.use(requireAuth);

matchesRouter.get("/", requireRole("admin"), async (_req, res) => {
  const { rows } = await pool.query(
    `select m.id, m.assoc_id, m.influencer_id, m.status, m.start_date, m.budget, m.notes, m.created_at,
            u.assoc_name, i.name as influencer_name
     from public.matches m
     left join public.users u on u.id = m.assoc_id
     left join public.influencers i on i.id = m.influencer_id
     order by m.created_at desc`,
  );
  res.json(
    rows.map((r) => ({
      id: r.id,
      orgId: r.assoc_id,
      infId: r.influencer_id,
      orgName: r.assoc_name ?? "—",
      infName: r.influencer_name ?? "—",
      value: r.budget ?? 0,
      status: r.status ?? "active",
      notes: r.notes ?? "",
      date: (r.start_date ?? r.created_at).toISOString?.().slice(0, 10) ?? String(r.start_date),
    })),
  );
});

matchesRouter.post("/", requireRole("admin"), async (req, res) => {
  const { assocId, infId, budget, notes, startDate } = req.body as {
    assocId?: string;
    infId?: number;
    budget?: number;
    notes?: string;
    startDate?: string;
  };
  const { rows } = await pool.query(
    `insert into public.matches (assoc_id, influencer_id, budget, notes, start_date, status)
     values ($1,$2,$3,$4,$5,'active') returning id`,
    [assocId, infId, budget ?? 0, notes ?? "", startDate],
  );
  res.status(201).json({ id: rows[0].id });
});

matchesRouter.patch("/:id", requireRole("admin"), async (req, res) => {
  const { id } = req.params;
  const { status, value, notes } = req.body as { status?: string; value?: number; notes?: string };
  const fields: string[] = [];
  const values: unknown[] = [];
  let i = 1;
  if (status !== undefined) {
    fields.push(`status = $${i++}`);
    values.push(status);
  }
  if (value !== undefined) {
    fields.push(`budget = $${i++}`);
    values.push(value);
  }
  if (notes !== undefined) {
    fields.push(`notes = $${i++}`);
    values.push(notes);
  }
  if (fields.length === 0) {
    res.json({ ok: true });
    return;
  }
  values.push(id);
  await pool.query(`update public.matches set ${fields.join(", ")} where id = $${i}`, values);
  res.json({ ok: true });
});
