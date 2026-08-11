import { Router } from "express";
import { pool } from "../db/pool.js";
import { requireAuth, requireOrgAccess } from "../middleware/auth.js";

export const donationsRouter = Router();
donationsRouter.use(requireAuth);

function mapDonation(row: Record<string, unknown>) {
  return {
    id: row.id,
    donationNumber: row.donation_number ?? "",
    name: row.name,
    phone: row.phone ?? "",
    projectName: row.project_name ?? "",
    amount: row.amount,
    paymentMethod: row.payment_method ?? "نقد",
    bank: row.bank ?? "",
    accountNumber: row.account_number ?? "",
    status: row.status,
    source: row.source ?? "",
    date: row.date,
  };
}

donationsRouter.get("/", requireOrgAccess("query", "assocId"), async (req, res) => {
  const { assocId } = req.query as { assocId: string };
  const { rows } = await pool.query(
    `select * from public.donations where assoc_id = $1 order by date desc`,
    [assocId],
  );
  res.json(rows.map(mapDonation));
});

donationsRouter.post("/", requireOrgAccess("query", "assocId"), async (req, res) => {
  const { assocId } = req.query as { assocId: string };
  const {
    name,
    amount,
    paymentMethod,
    status,
    date,
    donationNumber,
    phone,
    projectName,
    bank,
    accountNumber,
    source,
  } = req.body as Record<string, unknown>;

  const { rows } = await pool.query(
    `insert into public.donations
       (assoc_id, name, amount, payment_method, status, date, donation_number, phone, project_name, bank, account_number, source)
     values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12)
     returning *`,
    [
      assocId,
      name,
      amount,
      paymentMethod || "نقد",
      status,
      date,
      donationNumber ?? "",
      phone ?? "",
      projectName ?? "",
      bank ?? "",
      accountNumber ?? "",
      source ?? "",
    ],
  );
  res.status(201).json(mapDonation(rows[0]));
});
