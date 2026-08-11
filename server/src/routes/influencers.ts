import { Router } from "express";
import { pool } from "../db/pool.js";
import { requireAuth, requireRole } from "../middleware/auth.js";

export const influencersRouter = Router();
influencersRouter.use(requireAuth);

function mapInfluencer(row: Record<string, unknown>) {
  return {
    id: row.id,
    name: row.name,
    platform: row.platform,
    followers: row.followers,
    engagement: Number(row.engagement),
    status: row.status,
    campaigns: row.campaigns,
    niche: row.niche ?? "",
    notes: row.notes ?? "",
    basePrice: row.base_price,
    bio: row.bio ?? "",
    location: row.location ?? "",
    audience: row.audience ?? "",
    instagramHandle: row.instagram_handle ?? "",
    xHandle: row.x_handle ?? "",
    tiktokHandle: row.tiktok_handle ?? "",
    youtubeHandle: row.youtube_handle ?? "",
    snapchatHandle: row.snapchat_handle ?? "",
    website: row.website ?? "",
    email: row.email ?? "",
    phone: row.phone ?? "",
  };
}

influencersRouter.get("/", async (_req, res) => {
  const { rows } = await pool.query(`select * from public.influencers order by name`);
  res.json(rows.map(mapInfluencer));
});

influencersRouter.post("/", requireRole("admin"), async (req, res) => {
  const b = req.body as Record<string, unknown>;
  const { rows } = await pool.query(
    `insert into public.influencers
       (name, platform, followers, engagement, status, campaigns, niche, notes, base_price, bio,
        location, audience, instagram_handle, x_handle, tiktok_handle, youtube_handle,
        snapchat_handle, website, email, phone)
     values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20)
     returning *`,
    [
      b.name,
      b.platform,
      b.followers ?? 0,
      b.engagement ?? 0,
      b.status ?? "active",
      b.campaigns ?? 0,
      b.niche ?? "",
      b.notes ?? "",
      b.basePrice ?? 0,
      b.bio ?? "",
      b.location ?? "",
      b.audience ?? "",
      b.instagramHandle ?? "",
      b.xHandle ?? "",
      b.tiktokHandle ?? "",
      b.youtubeHandle ?? "",
      b.snapchatHandle ?? "",
      b.website ?? "",
      b.email ?? "",
      b.phone ?? "",
    ],
  );
  res.status(201).json(mapInfluencer(rows[0]));
});

const COLUMN_BY_FIELD: Record<string, string> = {
  name: "name",
  platform: "platform",
  followers: "followers",
  engagement: "engagement",
  status: "status",
  niche: "niche",
  notes: "notes",
  basePrice: "base_price",
  bio: "bio",
  location: "location",
  audience: "audience",
  instagramHandle: "instagram_handle",
  xHandle: "x_handle",
  tiktokHandle: "tiktok_handle",
  youtubeHandle: "youtube_handle",
  snapchatHandle: "snapchat_handle",
  website: "website",
  email: "email",
  phone: "phone",
};

influencersRouter.patch("/:id", requireRole("admin"), async (req, res) => {
  const { id } = req.params;
  const b = req.body as Record<string, unknown>;
  const fields: string[] = [];
  const values: unknown[] = [];
  let i = 1;
  for (const [field, column] of Object.entries(COLUMN_BY_FIELD)) {
    if (b[field] !== undefined) {
      fields.push(`${column} = $${i++}`);
      values.push(b[field]);
    }
  }
  if (fields.length === 0) {
    res.json({ ok: true });
    return;
  }
  values.push(id);
  await pool.query(`update public.influencers set ${fields.join(", ")} where id = $${i}`, values);
  res.json({ ok: true });
});

influencersRouter.delete("/:id", requireRole("admin"), async (req, res) => {
  await pool.query(`delete from public.influencers where id = $1`, [req.params.id]);
  res.json({ ok: true });
});
