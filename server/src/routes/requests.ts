import { Router } from "express";
import { pool } from "../db/pool.js";
import { requireAuth, requireRole } from "../middleware/auth.js";

export const requestsRouter = Router();
requestsRouter.use(requireAuth);

requestsRouter.post("/", async (req, res) => {
  const { assocId, influencerId, type, budget, startDate, duration, message } = req.body as {
    assocId?: string;
    influencerId?: number;
    type?: string;
    budget?: number;
    startDate?: string;
    duration?: string;
    message?: string;
  };
  if (req.user!.role !== "admin" && req.user!.id !== assocId) {
    res.status(403).json({ error: "ليس لديك صلاحية" });
    return;
  }
  await pool.query(
    `insert into public.campaign_requests (assoc_id, influencer_id, type, budget, start_date, duration, message)
     values ($1,$2,$3,$4,$5,$6,$7)`,
    [assocId, influencerId, type ?? "خيرية", budget, startDate, duration ?? "أسبوع", message],
  );
  res.status(201).json({ ok: true });
});

requestsRouter.get("/", requireRole("admin"), async (_req, res) => {
  const { rows } = await pool.query(
    `select cr.id, cr.assoc_id, cr.influencer_id, cr.type, cr.budget, cr.start_date, cr.duration,
            cr.message, cr.status, cr.created_at,
            u.assoc_name, i.name as influencer_name
     from public.campaign_requests cr
     left join public.users u on u.id = cr.assoc_id
     left join public.influencers i on i.id = cr.influencer_id
     order by cr.created_at desc`,
  );
  res.json(
    rows.map((r) => ({
      id: r.id,
      orgId: r.assoc_id,
      infId: r.influencer_id,
      orgName: r.assoc_name ?? "—",
      infName: r.influencer_name ?? "—",
      type: r.type ?? "",
      budget: r.budget ?? 0,
      date: (r.start_date ?? r.created_at).toISOString?.().slice(0, 10) ?? String(r.start_date),
      duration: r.duration ?? "",
      message: r.message ?? "",
      status: r.status,
    })),
  );
});

requestsRouter.patch("/:id", requireRole("admin"), async (req, res) => {
  const { id } = req.params;
  const { type, budget, duration, message, status } = req.body as Record<string, unknown>;
  const fields: string[] = [];
  const values: unknown[] = [];
  let i = 1;
  for (const [key, val] of Object.entries({ type, budget, duration, message, status })) {
    if (val !== undefined) {
      fields.push(`${key} = $${i++}`);
      values.push(val);
    }
  }
  if (fields.length === 0) {
    res.json({ ok: true });
    return;
  }
  values.push(id);
  await pool.query(`update public.campaign_requests set ${fields.join(", ")} where id = $${i}`, values);
  res.json({ ok: true });
});
