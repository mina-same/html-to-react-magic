import { Router } from "express";
import { pool } from "../db/pool.js";
import { hashPassword, verifyPassword } from "../auth/password.js";
import { createSession, destroySession } from "../auth/session.js";
import { requireAuth } from "../middleware/auth.js";

export const authRouter = Router();

type MeResponse = {
  user: { id: string; email: string } | null;
  role: "admin" | "association" | "employee" | null;
  assocName: string;
  assocId: string | null;
  associationStatus: string | null;
  associationProfile: Record<string, unknown> | null;
};

async function buildMeResponse(userId: string): Promise<MeResponse> {
  const { rows } = await pool.query(
    `select id, email, role, assoc_name, assoc_id from public.users where id = $1`,
    [userId],
  );
  if (rows.length === 0) {
    return {
      user: null,
      role: null,
      assocName: "",
      assocId: null,
      associationStatus: null,
      associationProfile: null,
    };
  }
  const u = rows[0];

  let associationStatus: string | null = null;
  let associationProfile: Record<string, unknown> | null = null;

  if (u.role === "association") {
    const { rows: assocRows } = await pool.query(
      `select * from public.associations where id = $1`,
      [u.id],
    );
    associationProfile = assocRows[0] ?? null;
    associationStatus = (associationProfile?.status as string) ?? null;
  } else if (u.role === "employee" && u.assoc_id) {
    const { rows: assocRows } = await pool.query(
      `select status from public.associations where id = $1`,
      [u.assoc_id],
    );
    associationStatus = assocRows[0]?.status ?? null;
  }

  return {
    user: { id: u.id, email: u.email },
    role: u.role,
    assocName: u.assoc_name ?? "",
    assocId: u.assoc_id,
    associationStatus,
    associationProfile,
  };
}

authRouter.get("/me", async (req, res) => {
  if (!req.user) {
    res.json({
      user: null,
      role: null,
      assocName: "",
      assocId: null,
      associationStatus: null,
      associationProfile: null,
    });
    return;
  }
  res.json(await buildMeResponse(req.user.id));
});

authRouter.post("/login", async (req, res) => {
  const { email, password } = req.body as { email?: string; password?: string };
  if (!email || !password) {
    res.status(400).json({ error: "البريد الإلكتروني وكلمة المرور مطلوبان" });
    return;
  }

  const { rows } = await pool.query(
    `select id, password_hash, role from public.users where lower(email) = lower($1)`,
    [email],
  );
  const user = rows[0];
  if (!user || !user.password_hash || !(await verifyPassword(password, user.password_hash))) {
    res.status(401).json({ error: "البريد الإلكتروني أو كلمة المرور غير صحيحة" });
    return;
  }

  if (user.role === "association") {
    const { rows: assocRows } = await pool.query(
      `select status from public.associations where id = $1`,
      [user.id],
    );
    if (assocRows[0]?.status === "suspended") {
      res.status(403).json({ error: "تم تعليق حساب جمعيتكم. يرجى التواصل مع الإدارة." });
      return;
    }
  }

  await createSession(res, user.id);
  res.json(await buildMeResponse(user.id));
});

authRouter.post("/signup", async (req, res) => {
  const { email, password } = req.body as { email?: string; password?: string };
  if (!email || !password) {
    res.status(400).json({ error: "البريد الإلكتروني وكلمة المرور مطلوبان" });
    return;
  }
  if (password.length < 6) {
    res.status(400).json({ error: "كلمة المرور 6 أحرف على الأقل" });
    return;
  }

  const { rows: existing } = await pool.query(
    `select id from public.users where lower(email) = lower($1)`,
    [email],
  );
  if (existing.length > 0) {
    res.status(409).json({ error: "هذا البريد الإلكتروني مسجّل مسبقاً" });
    return;
  }

  const passwordHash = await hashPassword(password);
  const { rows } = await pool.query(
    `insert into public.users (email, password_hash, role) values (lower($1), $2, 'association')
     returning id`,
    [email, passwordHash],
  );
  const userId = rows[0].id;

  await createSession(res, userId);
  res.status(201).json(await buildMeResponse(userId));
});

authRouter.post("/logout", async (req, res) => {
  await destroySession(req, res);
  res.json({ ok: true });
});

/**
 * No email provider is configured, so self-service reset (which relied on
 * Supabase sending a reset link) isn't available. Surfaces a clear message
 * instead of silently failing; admins can reset a user's password directly.
 */
authRouter.post("/forgot-password", (_req, res) => {
  res.status(503).json({
    error: "إعادة تعيين كلمة المرور غير متاحة حالياً. يرجى التواصل مع مدير المنصة.",
  });
});

authRouter.patch("/assoc-name", requireAuth, async (req, res) => {
  const { name } = req.body as { name?: string };
  if (!name) {
    res.status(400).json({ error: "الاسم مطلوب" });
    return;
  }
  await pool.query(`update public.users set assoc_name = $1 where id = $2`, [name, req.user!.id]);
  res.json({ ok: true });
});
