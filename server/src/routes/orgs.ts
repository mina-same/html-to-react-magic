import { Router } from "express";
import { pool } from "../db/pool.js";
import { hashPassword } from "../auth/password.js";
import { requireRole } from "../middleware/auth.js";

export const orgsRouter = Router();
orgsRouter.use(requireRole("admin"));

orgsRouter.get("/", async (_req, res) => {
  const { rows } = await pool.query(
    `select u.id, u.assoc_name, u.created_at,
            a.license, a.region, a.phone, a.email, a.description, a.status, a.verified
     from public.users u
     left join public.associations a on a.id = u.id
     where u.role = 'association'
     order by u.created_at desc`,
  );
  res.json(
    rows.map((r) => ({
      id: r.id,
      name: r.assoc_name ?? "",
      license: r.license ?? "",
      region: r.region ?? "",
      phone: r.phone ?? "",
      email: r.email ?? "",
      description: r.description ?? "",
      status: r.status ?? "active",
      verified: r.verified ?? false,
      date: (r.created_at as Date).toISOString().slice(0, 10),
    })),
  );
});

orgsRouter.post("/", async (req, res) => {
  const { email, password, assocName, license, region, phone, status } = req.body as {
    email?: string;
    password?: string;
    assocName?: string;
    license?: string;
    region?: string;
    phone?: string;
    status?: string;
  };
  if (!email || !password || !assocName) {
    res.status(400).json({ error: "البريد والكلمة السرية واسم الجمعية مطلوبون" });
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
    `insert into public.users (email, password_hash, role, assoc_name)
     values (lower($1), $2, 'association', $3) returning id`,
    [email, passwordHash, assocName],
  );
  const id = rows[0].id;

  await pool.query(
    `insert into public.associations (id, license, region, phone, email, description, status, verified)
     values ($1,$2,$3,$4,$5,'',$6,false)
     on conflict (id) do update set license=$2, region=$3, phone=$4, email=$5, status=$6`,
    [id, license ?? "", region ?? "", phone ?? "", email, status ?? "new"],
  );

  res.status(201).json({ id });
});

orgsRouter.patch("/:id", async (req, res) => {
  const { id } = req.params;
  const { name, license, region, phone, email, description, status } = req.body as {
    name?: string;
    license?: string;
    region?: string;
    phone?: string;
    email?: string;
    description?: string;
    status?: string;
  };

  if (name !== undefined) {
    await pool.query(`update public.users set assoc_name = $1 where id = $2`, [name, id]);
  }
  await pool.query(
    `insert into public.associations (id, license, region, phone, email, description, status, updated_at)
     values ($1,$2,$3,$4,$5,$6,$7, now())
     on conflict (id) do update set
       license=$2, region=$3, phone=$4, email=$5, description=$6, status=$7, updated_at=now()`,
    [id, license ?? "", region ?? "", phone ?? "", email ?? "", description ?? "", status ?? "active"],
  );
  res.json({ ok: true });
});

orgsRouter.patch("/:id/status", async (req, res) => {
  const { id } = req.params;
  const { status } = req.body as { status?: string };
  if (!status) {
    res.status(400).json({ error: "status مطلوب" });
    return;
  }
  await pool.query(
    `insert into public.associations (id, status, updated_at) values ($1, $2, now())
     on conflict (id) do update set status = $2, updated_at = now()`,
    [id, status],
  );
  res.json({ ok: true });
});
