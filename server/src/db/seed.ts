import "dotenv/config";
import { pool } from "./pool.js";
import { hashPassword } from "../auth/password.js";

const DEFAULT_INFLUENCERS = [
  {
    name: "أبو خالد العوضي",
    platform: "Instagram",
    followers: 320000,
    engagement: 5.2,
    status: "active",
    campaigns: 4,
    niche: "محتوى خيري وعائلي",
    notes: "تعاقد سنوي",
    base_price: 1800,
  },
  {
    name: "هند الرشيدي",
    platform: "X",
    followers: 890000,
    engagement: 3.8,
    status: "active",
    campaigns: 2,
    niche: "شؤون اجتماعية",
    notes: "",
    base_price: 3500,
  },
  {
    name: "أحمد القحطاني",
    platform: "TikTok",
    followers: 1200000,
    engagement: 7.1,
    status: "active",
    campaigns: 1,
    niche: "ترفيهي وخيري",
    notes: "حملة رمضان فقط",
    base_price: 5000,
  },
  {
    name: "نورة العتيبي",
    platform: "Snapchat",
    followers: 450000,
    engagement: 4.5,
    status: "pending",
    campaigns: 0,
    niche: "محتوى عائلي",
    notes: "قيد التفاوض على الأسعار",
    base_price: 2200,
  },
  {
    name: "سالم الدوسري",
    platform: "YouTube",
    followers: 280000,
    engagement: 6.3,
    status: "active",
    campaigns: 1,
    niche: "وثائقي خيري",
    notes: "",
    base_price: 1500,
  },
  {
    name: "ريهام السبيعي",
    platform: "Instagram",
    followers: 175000,
    engagement: 8.9,
    status: "ended",
    campaigns: 2,
    niche: "محتوى نسائي واجتماعي",
    notes: "انتهى عقدها مارس 2025",
    base_price: 250,
  },
];

async function seed() {
  const adminEmail = process.env.ADMIN_EMAIL;
  const adminPassword = process.env.ADMIN_PASSWORD;

  if (adminEmail && adminPassword) {
    const passwordHash = await hashPassword(adminPassword);
    const { rows } = await pool.query(`select id from public.users where lower(email) = lower($1)`, [
      adminEmail,
    ]);
    if (rows.length === 0) {
      await pool.query(
        `insert into public.users (email, password_hash, role) values (lower($1), $2, 'admin')`,
        [adminEmail, passwordHash],
      );
      console.log(`[db:seed] created admin account ${adminEmail}`);
    } else {
      console.log(`[db:seed] admin account ${adminEmail} already exists — skipped`);
    }
  } else {
    console.log("[db:seed] ADMIN_EMAIL/ADMIN_PASSWORD not set — skipping admin seed");
  }

  const { rows: existing } = await pool.query(`select count(*)::int as count from public.influencers`);
  if (existing[0].count === 0) {
    for (const inf of DEFAULT_INFLUENCERS) {
      await pool.query(
        `insert into public.influencers
           (name, platform, followers, engagement, status, campaigns, niche, notes, base_price)
         values ($1,$2,$3,$4,$5,$6,$7,$8,$9)`,
        [
          inf.name,
          inf.platform,
          inf.followers,
          inf.engagement,
          inf.status,
          inf.campaigns,
          inf.niche,
          inf.notes,
          inf.base_price,
        ],
      );
    }
    console.log(`[db:seed] inserted ${DEFAULT_INFLUENCERS.length} default influencers`);
  } else {
    console.log("[db:seed] influencers table already has rows — skipped");
  }

  await pool.end();
}

seed().catch((err) => {
  console.error("[db:seed] failed:", err);
  process.exit(1);
});
