import { Router } from "express";
import { pool } from "../db/pool.js";
import { createSession } from "./session.js";

const GOOGLE_AUTH_URL = "https://accounts.google.com/o/oauth2/v2/auth";
const GOOGLE_TOKEN_URL = "https://oauth2.googleapis.com/token";
const GOOGLE_USERINFO_URL = "https://www.googleapis.com/oauth2/v3/userinfo";

function config() {
  const clientId = process.env.GOOGLE_CLIENT_ID;
  const clientSecret = process.env.GOOGLE_CLIENT_SECRET;
  const redirectUri = process.env.GOOGLE_REDIRECT_URI;
  return { clientId, clientSecret, redirectUri };
}

export const googleAuthRouter = Router();

googleAuthRouter.get("/google", (req, res) => {
  const { clientId, redirectUri } = config();
  if (!clientId || !redirectUri) {
    res.status(503).json({ error: "تسجيل الدخول عبر Google غير مُفعّل على الخادم" });
    return;
  }
  const params = new URLSearchParams({
    client_id: clientId,
    redirect_uri: redirectUri,
    response_type: "code",
    scope: "openid email profile",
    prompt: "select_account",
  });
  res.redirect(`${GOOGLE_AUTH_URL}?${params.toString()}`);
});

googleAuthRouter.get("/google/callback", async (req, res) => {
  const clientUrl = process.env.CLIENT_URL ?? "/";
  const { clientId, clientSecret, redirectUri } = config();
  const code = req.query.code as string | undefined;

  if (!clientId || !clientSecret || !redirectUri) {
    res.status(503).send("تسجيل الدخول عبر Google غير مُفعّل على الخادم");
    return;
  }
  if (!code) {
    res.redirect(`${clientUrl}/login?error=google`);
    return;
  }

  try {
    const tokenRes = await fetch(GOOGLE_TOKEN_URL, {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({
        code,
        client_id: clientId,
        client_secret: clientSecret,
        redirect_uri: redirectUri,
        grant_type: "authorization_code",
      }),
    });
    if (!tokenRes.ok) throw new Error(`token exchange failed: ${tokenRes.status}`);
    const tokenJson = (await tokenRes.json()) as { access_token: string };

    const userRes = await fetch(GOOGLE_USERINFO_URL, {
      headers: { Authorization: `Bearer ${tokenJson.access_token}` },
    });
    if (!userRes.ok) throw new Error(`userinfo fetch failed: ${userRes.status}`);
    const profile = (await userRes.json()) as { sub: string; email: string; name?: string };

    if (!profile.email) throw new Error("Google account has no email");

    // Link by google_id first, then by email, otherwise create a new
    // association account (matches the existing self-serve signup default).
    const { rows: byGoogleId } = await pool.query(
      `select id from public.users where google_id = $1`,
      [profile.sub],
    );
    let userId: string;
    if (byGoogleId.length > 0) {
      userId = byGoogleId[0].id;
    } else {
      const { rows: byEmail } = await pool.query(
        `select id from public.users where lower(email) = lower($1)`,
        [profile.email],
      );
      if (byEmail.length > 0) {
        userId = byEmail[0].id;
        await pool.query(`update public.users set google_id = $1 where id = $2`, [
          profile.sub,
          userId,
        ]);
      } else {
        const { rows: created } = await pool.query(
          `insert into public.users (email, google_id, role, assoc_name)
           values (lower($1), $2, 'association', $3)
           returning id`,
          [profile.email, profile.sub, profile.name ?? null],
        );
        userId = created[0].id;
      }
    }

    await createSession(res, userId);
    res.redirect(clientUrl);
  } catch (err) {
    console.error("[auth/google] failed:", err);
    res.redirect(`${clientUrl}/login?error=google`);
  }
});
