import { Router } from "express";
import { pool } from "../db/pool.js";
import { hashPassword } from "../auth/password.js";
import { requireAuth, requireOrgAccess, requireRole } from "../middleware/auth.js";

export const employeesRouter = Router();
employeesRouter.use(requireAuth);

function mapEmployee(row: Record<string, unknown>) {
  return {
    id: row.id,
    name: row.name,
    role: row.role,
    status: row.status,
    color: row.color,
  };
}

employeesRouter.get("/", requireOrgAccess("query", "assocId"), async (req, res) => {
  const { assocId } = req.query as { assocId: string };
  const { rows } = await pool.query(
    `select * from public.employees where assoc_id = $1 order by created_at`,
    [assocId],
  );
  res.json(rows.map(mapEmployee));
});

employeesRouter.post("/", requireOrgAccess("query", "assocId"), async (req, res) => {
  const { assocId } = req.query as { assocId: string };
  const { name, role, status, color } = req.body as {
    name?: string;
    role?: string;
    status?: string;
    color?: string;
  };
  const { rows } = await pool.query(
    `insert into public.employees (assoc_id, name, role, status, color) values ($1,$2,$3,$4,$5)
     returning *`,
    [assocId, name, role ?? "", status ?? "active", color ?? "#2d7a52"],
  );
  res.status(201).json(mapEmployee(rows[0]));
});

/** Provisions an employee login account — ports the `create-employee` edge function. */
employeesRouter.post("/account", requireRole("admin", "association"), async (req, res) => {
  const { email, password, name, role, status, assocId } = req.body as {
    email?: string;
    password?: string;
    name?: string;
    role?: string;
    status?: string;
    assocId?: string;
  };

  if (!email || !password || !name || !assocId) {
    res.status(400).json({ error: "الاسم والبريد والكلمة السرية ومعرف الجمعية مطلوبون" });
    return;
  }
  if (req.user!.role === "association" && req.user!.id !== assocId) {
    res.status(403).json({ error: "ليس لديك صلاحية إضافة موظفين لهذه الجمعية" });
    return;
  }

  const { rows: existing } = await pool.query(
    `select id from public.employees where lower(email) = lower($1) and assoc_id = $2`,
    [email, assocId],
  );
  if (existing.length > 0) {
    res.status(409).json({ error: "يوجد موظف بهذا البريد الإلكتروني في جمعيتك بالفعل" });
    return;
  }

  const { rows: existingUser } = await pool.query(
    `select id from public.users where lower(email) = lower($1)`,
    [email],
  );
  if (existingUser.length > 0) {
    res.status(409).json({ error: "هذا البريد الإلكتروني مسجّل مسبقاً في النظام" });
    return;
  }
  if (password.length < 6) {
    res.status(400).json({ error: "كلمة المرور يجب أن تكون 6 أحرف على الأقل" });
    return;
  }

  const passwordHash = await hashPassword(password);
  const { rows: userRows } = await pool.query(
    `insert into public.users (email, password_hash, role, assoc_id) values (lower($1),$2,'employee',$3)
     returning id`,
    [email, passwordHash, assocId],
  );
  const userId = userRows[0].id;

  const { rows } = await pool.query(
    `insert into public.employees (assoc_id, user_id, email, name, role, status, color)
     values ($1,$2,$3,$4,$5,$6,'#7c3aed') returning *`,
    [assocId, userId, email, name, role ?? "", status ?? "active"],
  );

  res.status(201).json({ id: userId, employee: mapEmployee(rows[0]) });
});

employeesRouter.patch("/:id", async (req, res) => {
  const { id } = req.params;
  const { name, role, status, color } = req.body as {
    name?: string;
    role?: string;
    status?: string;
    color?: string;
  };
  const fields: string[] = [];
  const values: unknown[] = [];
  let i = 1;
  for (const [key, val] of Object.entries({ name, role, status, color })) {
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
  await pool.query(`update public.employees set ${fields.join(", ")} where id = $${i}`, values);
  res.json({ ok: true });
});

employeesRouter.delete("/:id", async (req, res) => {
  await pool.query(`delete from public.employees where id = $1`, [req.params.id]);
  res.json({ ok: true });
});

/** The signed-in employee's own row within their association. */
employeesRouter.get("/me", async (req, res) => {
  const { assocId } = req.query as { assocId?: string };
  if (!assocId || !req.user) {
    res.json(null);
    return;
  }
  const { rows } = await pool.query(
    `select * from public.employees where assoc_id = $1 and user_id = $2`,
    [assocId, req.user.id],
  );
  res.json(rows[0] ? mapEmployee(rows[0]) : null);
});
