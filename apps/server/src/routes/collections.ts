import { Router } from "express";
import { z } from "zod";
import {
  collectionInputSchema,
  type Collection,
  type CollectionListResponse,
  type CollectionResponse,
  type CollectionSummary,
} from "@print-archive/shared";
import { authOf, requireAuth } from "../auth/middleware";
import type { Database } from "../db";
import type { Prisma } from "../generated/prisma/client";
import { HttpError } from "../middleware/error-handler";
import {
  LIVE,
  projectSummarySelect,
  toProjectSummary,
} from "../services/projects";

const itemsInclude = {
  items: {
    // Trashed projects stay in the collection, hidden until restored.
    where: { project: LIVE },
    orderBy: [{ addedAt: "desc" }, { projectId: "asc" }],
    include: { project: { select: projectSummarySelect } },
  },
} satisfies Prisma.CollectionInclude;

type CollectionRow = Prisma.CollectionGetPayload<{
  include: typeof itemsInclude;
}>;

function pickRandom<T>(list: T[]): T | undefined {
  return list[Math.floor(Math.random() * list.length)];
}

function toSummary(
  row: CollectionRow,
  projectId?: string,
): CollectionSummary & { projects: Collection["projects"] } {
  const projects = row.items.map((item) => ({
    ...toProjectSummary(item.project),
    addedAt: item.addedAt.toISOString(),
  }));
  const covers = projects.flatMap((p) =>
    p.thumbnailUrl ? [p.thumbnailUrl] : [],
  );
  return {
    id: row.id,
    name: row.name,
    description: row.description,
    projectCount: projects.length,
    // A different random cover each time; there is no stored choice.
    coverUrl: pickRandom(covers) ?? null,
    createdAt: row.createdAt.toISOString(),
    ...(projectId !== undefined && {
      containsProject: row.items.some((item) => item.projectId === projectId),
    }),
    projects,
  };
}

const listQuerySchema = z.object({ projectId: z.string().optional() });

/**
 * Mounted at /api/collections. Collections are private: every route needs a
 * login, and another user's collection is reported as not found.
 */
export function collectionsRouter(db: Database): Router {
  const router = Router();
  router.use(requireAuth);

  async function findOwned(id: string | undefined, userId: string) {
    const row = await db.collection.findFirst({
      where: { id, ownerId: userId },
      include: itemsInclude,
    });
    if (!row) throw new HttpError(404, "Collection not found");
    return row;
  }

  async function respond(
    res: Parameters<Parameters<Router["get"]>[1]>[1],
    id: string,
    userId: string,
    status = 200,
  ) {
    const body: CollectionResponse = {
      collection: toSummary(await findOwned(id, userId)),
    };
    res.status(status).json(body);
  }

  // Mine, alphabetically. With ?projectId=, says which contain that project.
  router.get("/", async (req, res) => {
    const { userId } = authOf(req);
    const { projectId } = listQuerySchema.parse(req.query);
    const rows = await db.collection.findMany({
      where: { ownerId: userId },
      include: itemsInclude,
    });
    const body: CollectionListResponse = {
      collections: rows
        .map((row) => {
          const { projects: _projects, ...summary } = toSummary(row, projectId);
          return summary;
        })
        .sort(
          (a, b) =>
            a.name.localeCompare(b.name, undefined, { sensitivity: "base" }) ||
            a.id.localeCompare(b.id),
        ),
    };
    res.json(body);
  });

  router.post("/", async (req, res) => {
    const { userId } = authOf(req);
    const input = collectionInputSchema.parse(req.body);
    const row = await db.collection.create({
      data: { ...input, ownerId: userId },
    });
    await respond(res, row.id, userId, 201);
  });

  router.get("/:id", async (req, res) => {
    const { userId } = authOf(req);
    await respond(res, req.params.id, userId);
  });

  router.patch("/:id", async (req, res) => {
    const { userId } = authOf(req);
    const row = await findOwned(req.params.id, userId);
    const input = collectionInputSchema.parse(req.body);
    await db.collection.update({ where: { id: row.id }, data: input });
    await respond(res, row.id, userId);
  });

  router.delete("/:id", async (req, res) => {
    const { userId } = authOf(req);
    const row = await findOwned(req.params.id, userId);
    // Only the bookmarks go; the projects are untouched.
    await db.collection.delete({ where: { id: row.id } });
    res.status(204).end();
  });

  // Add a project (idempotent: re-adding keeps its original date).
  router.put("/:id/projects/:projectId", async (req, res) => {
    const { userId } = authOf(req);
    const row = await findOwned(req.params.id, userId);
    const project = await db.project.findFirst({
      where: { id: req.params.projectId, ...LIVE },
      select: { id: true },
    });
    if (!project) throw new HttpError(404, "Project not found");
    await db.collectionItem.upsert({
      where: {
        collectionId_projectId: { collectionId: row.id, projectId: project.id },
      },
      create: { collectionId: row.id, projectId: project.id },
      update: {},
    });
    await db.collection.update({
      where: { id: row.id },
      data: { updatedAt: new Date() },
    });
    await respond(res, row.id, userId);
  });

  router.delete("/:id/projects/:projectId", async (req, res) => {
    const { userId } = authOf(req);
    const row = await findOwned(req.params.id, userId);
    await db.collectionItem.deleteMany({
      where: { collectionId: row.id, projectId: req.params.projectId },
    });
    await respond(res, row.id, userId);
  });

  return router;
}
