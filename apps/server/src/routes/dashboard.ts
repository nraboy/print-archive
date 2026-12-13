import { Router } from "express";
import {
  DASHBOARD_LIST_LIMIT,
  DASHBOARD_PROJECTS_LIMIT,
  type Dashboard,
  type SourceFileKind,
} from "@print-archive/shared";
import { authOf, requireAuth } from "../auth/middleware";
import type { Database } from "../db";
import {
  LIVE,
  projectSummarySelect,
  toProjectSummary,
} from "../services/projects";
import { largestProjects, ownedBytes } from "../services/stats";

type Upload = Dashboard["latestUploads"][number];

/** The newest versions across one user's source files and profiles. */
async function latestUploads(db: Database, ownerId: string): Promise<Upload[]> {
  const newest = {
    orderBy: [{ createdAt: "desc" as const }, { id: "desc" as const }],
    take: DASHBOARD_LIST_LIMIT,
  };
  const project = { select: { id: true, title: true } };
  const [sources, profiles] = await Promise.all([
    db.sourceFileVersion.findMany({
      ...newest,
      where: { sourceFile: { project: { ownerId, ...LIVE } } },
      select: {
        id: true,
        version: true,
        createdAt: true,
        sourceFile: { select: { label: true, kind: true, project } },
      },
    }),
    db.profileVersion.findMany({
      ...newest,
      where: { profile: { project: { ownerId, ...LIVE } } },
      select: {
        id: true,
        version: true,
        createdAt: true,
        profile: { select: { name: true, project } },
      },
    }),
  ]);
  return [
    ...sources.map((v): Upload => ({
      versionId: v.id,
      name: v.sourceFile.label,
      kind: v.sourceFile.kind as SourceFileKind,
      version: v.version,
      createdAt: v.createdAt.toISOString(),
      project: v.sourceFile.project,
    })),
    ...profiles.map((v): Upload => ({
      versionId: v.id,
      name: v.profile.name,
      kind: "3mf",
      version: v.version,
      createdAt: v.createdAt.toISOString(),
      project: v.profile.project,
    })),
  ]
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
    .slice(0, DASHBOARD_LIST_LIMIT);
}

/** Projects last added to any of the user's collections, each one once. */
async function recentlySaved(db: Database, ownerId: string) {
  const saved = await db.collectionItem.groupBy({
    by: ["projectId"],
    where: { collection: { ownerId }, project: LIVE },
    _max: { addedAt: true },
    orderBy: [{ _max: { addedAt: "desc" } }, { projectId: "asc" }],
    take: DASHBOARD_PROJECTS_LIMIT,
  });
  const ids = saved.map((item) => item.projectId);
  const projects = await db.project.findMany({
    where: { id: { in: ids } },
    select: projectSummarySelect,
  });
  return projects
    .sort((a, b) => ids.indexOf(a.id) - ids.indexOf(b.id))
    .map(toProjectSummary);
}

/** Mounted at /api/dashboard: the signed-in user's own overview. */
export function dashboardRouter(db: Database): Router {
  const router = Router();
  router.use(requireAuth);

  router.get("/", async (req, res) => {
    const ownerId = authOf(req).userId;
    const [
      projects,
      sourceFiles,
      profiles,
      collections,
      storageBytes,
      newest,
      uploads,
      largest,
      saved,
    ] = await Promise.all([
      db.project.count({ where: { ownerId, ...LIVE } }),
      db.sourceFile.count({ where: { project: { ownerId, ...LIVE } } }),
      db.profile.count({ where: { project: { ownerId, ...LIVE } } }),
      db.collection.count({ where: { ownerId } }),
      ownedBytes(db, ownerId),
      db.project.findMany({
        where: { ownerId, ...LIVE },
        orderBy: [{ createdAt: "desc" }, { id: "desc" }],
        take: DASHBOARD_PROJECTS_LIMIT,
        select: projectSummarySelect,
      }),
      latestUploads(db, ownerId),
      largestProjects(db, { ownerId, limit: DASHBOARD_LIST_LIMIT }),
      recentlySaved(db, ownerId),
    ]);
    const body: Dashboard = {
      projects,
      files: sourceFiles + profiles,
      storageBytes,
      collections,
      newestProjects: newest.map(toProjectSummary),
      latestUploads: uploads,
      largestProjects: largest.map(({ id, title, bytes }) => ({
        id,
        title,
        bytes,
      })),
      recentlySaved: saved,
    };
    res.json(body);
  });

  return router;
}
