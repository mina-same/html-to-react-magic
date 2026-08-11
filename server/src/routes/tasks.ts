import { Router } from "express";
import { pool } from "../db/pool.js";
import { requireAuth, requireOrgAccess } from "../middleware/auth.js";

export const tasksRouter = Router();
tasksRouter.use(requireAuth);

function mapTask(row: Record<string, unknown>) {
  return {
    id: row.id,
    title: row.title,
    status: row.status,
    urgency: row.urgency,
    deadline: row.deadline ?? "",
    assignee: row.assignee ?? 0,
    category: row.category ?? "",
    notes: row.notes ?? "",
  };
}

tasksRouter.get("/", requireOrgAccess("query", "assocId"), async (req, res) => {
  const { assocId } = req.query as { assocId: string };
  const { rows } = await pool.query(`select * from public.tasks where assoc_id = $1 order by created_at`, [
    assocId,
  ]);
  res.json(rows.map(mapTask));
});

tasksRouter.post("/", requireOrgAccess("query", "assocId"), async (req, res) => {
  const { assocId } = req.query as { assocId: string };
  const { title, status, urgency, deadline, assignee, category, notes } = req.body as Record<
    string,
    unknown
  >;
  const { rows } = await pool.query(
    `insert into public.tasks (assoc_id, title, status, urgency, deadline, assignee, category, notes)
     values ($1,$2,$3,$4,$5,$6,$7,$8) returning *`,
    [
      assocId,
      title,
      status ?? "todo",
      urgency ?? "normal",
      deadline || null,
      assignee || null,
      category ?? "عام",
      notes ?? "",
    ],
  );
  res.status(201).json(mapTask(rows[0]));
});

tasksRouter.patch("/:id", async (req, res) => {
  const { id } = req.params;
  const { title, status, urgency, deadline, assignee, category, notes } = req.body as Record<
    string,
    unknown
  >;
  const fields: string[] = [];
  const values: unknown[] = [];
  let i = 1;
  const set = (key: string, val: unknown) => {
    fields.push(`${key} = $${i++}`);
    values.push(val);
  };
  if (title !== undefined) set("title", title);
  if (status !== undefined) set("status", status);
  if (urgency !== undefined) set("urgency", urgency);
  if (deadline !== undefined) set("deadline", deadline || null);
  if (assignee !== undefined) set("assignee", assignee || null);
  if (category !== undefined) set("category", category);
  if (notes !== undefined) set("notes", notes);
  if (fields.length === 0) {
    res.json({ ok: true });
    return;
  }
  values.push(id);
  await pool.query(`update public.tasks set ${fields.join(", ")} where id = $${i}`, values);
  res.json({ ok: true });
});

tasksRouter.delete("/:id", async (req, res) => {
  await pool.query(`delete from public.tasks where id = $1`, [req.params.id]);
  res.json({ ok: true });
});
