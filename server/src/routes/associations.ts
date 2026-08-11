import { Router } from "express";
import type { NextFunction, Request, Response } from "express";
import { pool } from "../db/pool.js";
import { requireAuth } from "../middleware/auth.js";

export const associationsRouter = Router();
associationsRouter.use(requireAuth);

function requireSelfOrAdmin(req: Request, res: Response, next: NextFunction) {
  if (req.user!.role === "admin" || req.user!.id === req.params.id) {
    next();
    return;
  }
  if (req.user!.role === "employee" && req.user!.assocId === req.params.id) {
    next();
    return;
  }
  res.status(403).json({ error: "ليس لديك صلاحية" });
}

associationsRouter.get("/:id", requireSelfOrAdmin, async (req, res) => {
  const { rows } = await pool.query(
    `select a.*, u.assoc_name from public.associations a
     right join public.users u on u.id = a.id
     where u.id = $1`,
    [req.params.id],
  );
  res.json(rows[0] ?? null);
});

associationsRouter.post("/:id/onboarding", requireSelfOrAdmin, async (req, res) => {
  const { id } = req.params;
  const { assocName, license, region, phone, email } = req.body as {
    assocName?: string;
    license?: string;
    region?: string;
    phone?: string;
    email?: string;
  };
  await pool.query(`update public.users set assoc_name = $1 where id = $2`, [assocName, id]);
  await pool.query(
    `insert into public.associations (id, license, region, phone, email, status, verified, updated_at)
     values ($1,$2,$3,$4,$5,'new',false, now())
     on conflict (id) do update set
       license=$2, region=$3, phone=$4, email=$5, status='new', verified=false, updated_at=now()`,
    [id, license ?? "", region ?? "", phone ?? "", email ?? ""],
  );
  res.json({ ok: true });
});

associationsRouter.patch("/:id/description", requireSelfOrAdmin, async (req, res) => {
  const { id } = req.params;
  const { description, aiResult } = req.body as {
    description?: string;
    aiResult?: { summary: string; ideas: string[]; painPoints: string[] };
  };
  await pool.query(
    `insert into public.associations (id, description, updated_at) values ($1,$2, now())
     on conflict (id) do update set description = $2, updated_at = now()`,
    [id, description ?? ""],
  );
  if (aiResult) {
    await pool.query(
      `update public.associations
       set ai_summary = $1, ai_ideas = $2, ai_pain_points = $3, updated_at = now()
       where id = $4`,
      [aiResult.summary, JSON.stringify(aiResult.ideas), JSON.stringify(aiResult.painPoints), id],
    );
  }
  res.json({ ok: true });
});

const PATCHABLE: Record<string, string> = {
  content: "ai_content",
  pdfUrl: "pdf_url",
  brand: "ai_brand",
  openaiFileId: "openai_file_id",
  logoUrl: "logo_url",
};

for (const [path, column] of Object.entries(PATCHABLE)) {
  const routePath = path.replace(/([A-Z])/g, (m) => `-${m.toLowerCase()}`);
  associationsRouter.patch(`/:id/${routePath}`, requireSelfOrAdmin, async (req, res) => {
    const value = (req.body as Record<string, unknown>)[path];
    const serialized = path === "content" ? JSON.stringify(value) : value;
    await pool.query(
      `insert into public.associations (id, ${column}, updated_at) values ($1,$2, now())
       on conflict (id) do update set ${column} = $2, updated_at = now()`,
      [req.params.id, serialized],
    );
    res.json({ ok: true });
  });
}
