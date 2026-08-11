import type { NextFunction, Request, Response } from "express";
import { getProject } from "../services/project-service.js";
import { canAccessAssoc } from "./auth.js";

/**
 * Authorizes a project-scoped route by the project's owning association.
 *
 * Registered with `router.param("id", ...)`, so it runs for every route in a
 * router that takes a project id and cannot be forgotten on a new endpoint —
 * which is how every one of these routes came to be unguarded: each checked
 * that the caller was logged in, none checked *which* association's project
 * they were touching, so any authenticated user could read, edit or delete
 * any other association's video.
 *
 * A project with no recorded owner predates scoping and is admin-only.
 */
export async function requireProjectAccess(
  req: Request,
  res: Response,
  next: NextFunction,
  id: string,
): Promise<void> {
  if (!req.user) {
    res.status(401).json({ error: "غير مصرح" });
    return;
  }
  const project = await getProject(id);
  if (!project) {
    res.status(404).json({ error: "Project not found" });
    return;
  }
  if (!canAccessAssoc(req.user, project.assocId)) {
    res.status(403).json({ error: "ليس لديك صلاحية" });
    return;
  }
  next();
}
