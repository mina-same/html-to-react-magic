import type { NextFunction, Request, Response } from "express";
import { getSessionUser, type SessionUser } from "../auth/session.js";

declare global {
  // eslint-disable-next-line @typescript-eslint/no-namespace
  namespace Express {
    interface Request {
      user?: SessionUser;
    }
  }
}

export async function attachUser(req: Request, _res: Response, next: NextFunction) {
  req.user = (await getSessionUser(req)) ?? undefined;
  next();
}

export function requireAuth(req: Request, res: Response, next: NextFunction) {
  if (!req.user) {
    res.status(401).json({ error: "غير مصرح" });
    return;
  }
  next();
}

export function requireRole(...roles: SessionUser["role"][]) {
  return (req: Request, res: Response, next: NextFunction) => {
    if (!req.user || !roles.includes(req.user.role)) {
      res.status(403).json({ error: "ليس لديك صلاحية" });
      return;
    }
    next();
  };
}

/**
 * Authorizes access to a resource scoped by `assocId` (a route param or
 * query string field), mirroring the app's former Postgres RLS policies:
 * admins see everything, an association only its own rows, an employee
 * only their own association's rows.
 */
export function requireOrgAccess(assocIdSource: "params" | "query" = "params", field = "assocId") {
  return (req: Request, res: Response, next: NextFunction) => {
    if (!req.user) {
      res.status(401).json({ error: "غير مصرح" });
      return;
    }
    const assocId = req[assocIdSource][field] as string | undefined;
    if (req.user.role === "admin") {
      next();
      return;
    }
    if (req.user.role === "association" && assocId === req.user.id) {
      next();
      return;
    }
    if (req.user.role === "employee" && assocId === req.user.assocId) {
      next();
      return;
    }
    res.status(403).json({ error: "ليس لديك صلاحية" });
  };
}

/**
 * The association whose data this user may see, or `null` for an admin, who
 * may see all of it. Same rule as `requireOrgAccess`, for resources whose
 * owning association is stored on the record rather than passed in the URL.
 */
export function assocScopeFor(user: SessionUser): string | null {
  if (user.role === "admin") return null;
  return user.role === "association" ? user.id : user.assocId;
}

/** Whether `user` may read or modify a resource owned by `assocId`. */
export function canAccessAssoc(user: SessionUser, assocId: string | undefined): boolean {
  const scope = assocScopeFor(user);
  if (scope === null) return true;
  return assocId !== undefined && assocId === scope;
}
