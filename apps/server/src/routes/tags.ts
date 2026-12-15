import { Router } from "express";
import {
  tagMergeInputSchema,
  tagRenameInputSchema,
  type AdminTagListResponse,
  type AdminTagResponse,
  type TagCleanupResponse,
} from "@print-archive/shared";
import { requireAdmin } from "../auth/middleware";
import type { Database } from "../db";
import { HttpError } from "../middleware/error-handler";
import { isNotFound, isUniqueViolation } from "../services/projects";
import { cleanUpTags, listTags, loadTag, mergeTags } from "../services/tags";

/** Mounted at /api/admin/tags. */
export function adminTagsRouter(db: Database): Router {
  const router = Router();
  router.use(requireAdmin);

  router.get("/", async (_req, res) => {
    const body: AdminTagListResponse = { tags: await listTags(db) };
    res.json(body);
  });

  router.post("/cleanup", async (_req, res) => {
    const body: TagCleanupResponse = { deleted: await cleanUpTags(db) };
    res.json(body);
  });

  router.post("/merge", async (req, res) => {
    const { sourceIds, targetId } = tagMergeInputSchema.parse(req.body);
    await mergeTags(db, sourceIds, targetId);
    const body: AdminTagResponse = { tag: await loadTag(db, targetId) };
    res.json(body);
  });

  router.patch("/:id", async (req, res) => {
    const { name } = tagRenameInputSchema.parse(req.body);
    try {
      await db.tag.update({ where: { id: req.params.id }, data: { name } });
    } catch (error) {
      if (isUniqueViolation(error)) {
        throw new HttpError(409, "A tag with that name exists");
      }
      if (isNotFound(error)) throw new HttpError(404, "Tag not found");
      throw error;
    }
    const body: AdminTagResponse = { tag: await loadTag(db, req.params.id) };
    res.json(body);
  });

  router.delete("/:id", async (req, res) => {
    try {
      await db.tag.delete({ where: { id: req.params.id } });
    } catch (error) {
      if (isNotFound(error)) throw new HttpError(404, "Tag not found");
      throw error;
    }
    res.status(204).end();
  });

  return router;
}
