import { randomBytes, createHash } from "crypto";
import type { Request, Response } from "express";
import { pool } from "../db/pool.js";

export const SESSION_COOKIE = "sid";
const SESSION_TTL_MS = 30 * 24 * 60 * 60 * 1000; // 30 days

export type SessionUser = {
  id: string;
  email: string;
  role: "admin" | "association" | "employee";
  assocName: string | null;
  assocId: string | null;
};

function hashToken(token: string): string {
  return createHash("sha256").update(token).digest("hex");
}

/**
 * Whether to mark the session cookie `Secure`.
 *
 * Defaults to on in production, but is overridable: a production deploy reached
 * over plain HTTP (e.g. by bare IP, before a domain and certificate exist) would
 * otherwise set a cookie the browser accepts and then never sends back, so every
 * login appears to succeed and immediately log out. Set COOKIE_SECURE=false for
 * that phase only, and remove it once the site is on HTTPS.
 */
function useSecureCookie(): boolean {
  const override = process.env.COOKIE_SECURE;
  if (override !== undefined) return override === "true";
  return process.env.NODE_ENV === "production";
}

export async function createSession(res: Response, userId: string): Promise<void> {
  const token = randomBytes(32).toString("hex");
  const expiresAt = new Date(Date.now() + SESSION_TTL_MS);
  await pool.query(`insert into public.sessions (id, user_id, expires_at) values ($1, $2, $3)`, [
    hashToken(token),
    userId,
    expiresAt,
  ]);
  res.cookie(SESSION_COOKIE, token, {
    httpOnly: true,
    secure: useSecureCookie(),
    sameSite: "lax",
    maxAge: SESSION_TTL_MS,
    path: "/",
  });
}

export async function getSessionUser(req: Request): Promise<SessionUser | null> {
  const token = req.cookies?.[SESSION_COOKIE];
  if (!token) return null;

  const { rows } = await pool.query(
    `select u.id, u.email, u.role, u.assoc_name, u.assoc_id
     from public.sessions s
     join public.users u on u.id = s.user_id
     where s.id = $1 and s.expires_at > now()`,
    [hashToken(token)],
  );
  if (rows.length === 0) return null;
  const row = rows[0];
  return {
    id: row.id,
    email: row.email,
    role: row.role,
    assocName: row.assoc_name,
    assocId: row.assoc_id,
  };
}

export async function destroySession(req: Request, res: Response): Promise<void> {
  const token = req.cookies?.[SESSION_COOKIE];
  if (token) {
    await pool.query(`delete from public.sessions where id = $1`, [hashToken(token)]);
  }
  res.clearCookie(SESSION_COOKIE, { path: "/" });
}

/** Revokes every session for a user — used when an association is suspended. */
export async function destroyAllSessionsForUser(userId: string): Promise<void> {
  await pool.query(`delete from public.sessions where user_id = $1`, [userId]);
}
