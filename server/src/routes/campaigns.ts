import { Router } from "express";
import { pool } from "../db/pool.js";
import { requireAuth, requireOrgAccess } from "../middleware/auth.js";

export const campaignsRouter = Router();
campaignsRouter.use(requireAuth);

function mapCampaign(row: Record<string, unknown>) {
  return {
    id: row.id,
    title: row.title,
    status: row.status,
    budget: row.budget,
    reach: row.reach ?? "—",
  };
}

campaignsRouter.get("/", requireOrgAccess("query", "assocId"), async (req, res) => {
  const { assocId } = req.query as { assocId: string };
  const { rows } = await pool.query(
    `select * from public.campaigns where assoc_id = $1 order by created_at desc`,
    [assocId],
  );
  res.json(rows.map(mapCampaign));
});

campaignsRouter.post("/", requireOrgAccess("query", "assocId"), async (req, res) => {
  const { assocId } = req.query as { assocId: string };
  const { title, status, budget, reach } = req.body as Record<string, unknown>;
  const { rows } = await pool.query(
    `insert into public.campaigns (assoc_id, title, status, budget, reach) values ($1,$2,$3,$4,$5)
     returning *`,
    [assocId, title, status ?? "draft", budget ?? 0, reach ?? "—"],
  );
  res.status(201).json(mapCampaign(rows[0]));
});
