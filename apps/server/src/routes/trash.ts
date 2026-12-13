import { Router } from "express";
import { authOf, requireAdmin, requireAuth } from "../auth/middleware";
import type { Database } from "../db";
import type { FileStorage } from "../files/storage";
import {
  deleteTrashedProject,
  emptyTrash,
  listTrash,
  requireTrashed,
  restoreProject,
} from "../services/trash";

/**
 * Mounted at /api/trash. The list and emptying cover your own projects;
 * restoring and deleting one also work for the admin on anyone's.
 */
export function trashRouter(db: Database, storage: FileStorage): Router {
  const router = Router();
  router.use(requireAuth);

  router.get("/", async (req, res) => {
    res.json(await listTrash(db, authOf(req).userId));
  });

  router.delete("/", async (req, res) => {
    await emptyTrash(db, storage, authOf(req).userId);
    res.status(204).end();
  });

  router.post("/:id/restore", async (req, res) => {
    await requireTrashed(db, req.params.id, req.auth);
    await restoreProject(db, req.params.id);
    res.status(204).end();
  });

  router.delete("/:id", async (req, res) => {
    await requireTrashed(db, req.params.id, req.auth);
    await deleteTrashedProject(db, storage, req.params.id);
    res.status(204).end();
  });

  return router;
}

/** Mounted at /api/admin/trash: everyone's. */
export function adminTrashRouter(db: Database, storage: FileStorage): Router {
  const router = Router();
  router.use(requireAdmin);

  router.get("/", async (_req, res) => {
    res.json(await listTrash(db));
  });

  router.delete("/", async (_req, res) => {
    await emptyTrash(db, storage);
    res.status(204).end();
  });

  return router;
}
