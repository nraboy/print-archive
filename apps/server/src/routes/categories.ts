import { Router } from "express";
import {
  BUILT_IN_CATEGORY_IDS,
  categoryInputSchema,
  UNCATEGORIZED_ID,
  type Category,
  type CategoryListResponse,
} from "@print-archive/shared";
import { requireAdmin } from "../auth/middleware";
import type { Database } from "../db";
import { HttpError } from "../middleware/error-handler";
import { LIVE } from "../services/projects";
import { isUniqueViolation } from "../services/projects";

function toCategoryDto(category: {
  id: string;
  name: string;
  _count: { projects: number };
}): Category {
  return {
    id: category.id,
    name: category.name,
    builtIn: BUILT_IN_CATEGORY_IDS.has(category.id),
    projectCount: category._count.projects,
  };
}

async function listCategories(db: Database): Promise<CategoryListResponse> {
  const categories = await db.category.findMany({
    orderBy: { nameKey: "asc" },
    include: { _count: { select: { projects: { where: LIVE } } } },
  });
  return { categories: categories.map(toCategoryDto) };
}

const NAME_TAKEN = () => new HttpError(409, "A category with that name exists");

/** Public: anyone can list categories (for filters and the project form). */
export function categoriesRouter(db: Database): Router {
  const router = Router();
  router.get("/", async (_req, res) => {
    res.json(await listCategories(db));
  });
  return router;
}

export function adminCategoriesRouter(db: Database): Router {
  const router = Router();
  router.use(requireAdmin);

  router.post("/", async (req, res) => {
    const { name } = categoryInputSchema.parse(req.body);
    try {
      const category = await db.category.create({
        data: { name, nameKey: name.toLowerCase() },
        include: { _count: { select: { projects: { where: LIVE } } } },
      });
      res.status(201).json({ category: toCategoryDto(category) });
    } catch (error) {
      if (isUniqueViolation(error)) throw NAME_TAKEN();
      throw error;
    }
  });

  router.patch("/:id", async (req, res) => {
    if (BUILT_IN_CATEGORY_IDS.has(req.params.id)) {
      throw new HttpError(400, "Built-in categories can't be renamed");
    }
    const { name } = categoryInputSchema.parse(req.body);
    try {
      const category = await db.category.update({
        where: { id: req.params.id },
        data: { name, nameKey: name.toLowerCase() },
        include: { _count: { select: { projects: { where: LIVE } } } },
      });
      res.json({ category: toCategoryDto(category) });
    } catch (error) {
      if (isUniqueViolation(error)) throw NAME_TAKEN();
      if (isNotFound(error)) throw new HttpError(404, "Category not found");
      throw error;
    }
  });

  // Projects in a deleted category move to Uncategorized.
  router.delete("/:id", async (req, res) => {
    const { id } = req.params;
    if (BUILT_IN_CATEGORY_IDS.has(id)) {
      throw new HttpError(400, "Built-in categories can't be deleted");
    }
    const category = await db.category.findUnique({ where: { id } });
    if (!category) throw new HttpError(404, "Category not found");

    await db.$transaction([
      db.project.updateMany({
        where: { categoryId: id },
        data: { categoryId: UNCATEGORIZED_ID },
      }),
      db.category.delete({ where: { id } }),
    ]);
    res.status(204).end();
  });

  return router;
}

function isNotFound(error: unknown): boolean {
  return (
    typeof error === "object" &&
    error !== null &&
    "code" in error &&
    error.code === "P2025"
  );
}
