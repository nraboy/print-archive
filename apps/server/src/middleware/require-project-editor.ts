import type { RequestHandler } from "express";
import type { Database } from "../db";
import { loadEditableProject } from "../services/projects";

/**
 * 404 or 403 before the upload parser runs, so only people who may edit a
 * project can make the server store a file for it. Handlers load the project
 * again: it can change while a large file is arriving.
 */
export function requireProjectEditor(db: Database): RequestHandler {
  return async (req, _res, next) => {
    await loadEditableProject(db, String(req.params.id), req.auth);
    next();
  };
}
