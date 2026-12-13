import type { TrashList } from "@print-archive/shared";
import type { Database } from "../db";
import type { FileStorage } from "../files/storage";
import { HttpError } from "../middleware/error-handler";
import {
  canEdit,
  LIVE,
  projectSummarySelect,
  toProjectSummary,
  type Requester,
} from "./projects";
import { projectSizes } from "./stats";

const TRASHED = { trashedAt: { not: null } };

export async function trashProject(db: Database, id: string): Promise<void> {
  await db.project.updateMany({
    where: { id, ...LIVE },
    data: { trashedAt: new Date() },
  });
}

/**
 * A trashed project the requester may restore or delete. Anyone else's is
 * reported as not found, since the trash is private.
 */
export async function requireTrashed(
  db: Database,
  id: string,
  requester: Requester,
): Promise<void> {
  const project = await db.project.findFirst({
    where: { id, ...TRASHED },
    select: { ownerId: true },
  });
  if (!project || !canEdit(project, requester)) {
    throw new HttpError(404, "That project isn't in the trash");
  }
}

export async function restoreProject(db: Database, id: string): Promise<void> {
  await db.project.updateMany({
    where: { id, ...TRASHED },
    data: { trashedAt: null },
  });
}

/**
 * Deletes a project for good, if it's still in the trash: it may have been
 * restored since it was listed.
 */
export async function deleteTrashedProject(
  db: Database,
  storage: FileStorage,
  id: string,
): Promise<void> {
  const { count } = await db.project.deleteMany({
    where: { id, ...TRASHED },
  });
  if (count > 0) await storage.removeProject(id);
}

/** Empties one owner's trash, or everyone's. */
export async function emptyTrash(
  db: Database,
  storage: FileStorage,
  ownerId?: string,
): Promise<void> {
  const projects = await db.project.findMany({
    where: { ownerId, ...TRASHED },
    select: { id: true },
  });
  for (const { id } of projects) await deleteTrashedProject(db, storage, id);
}

/** One owner's trash, or everyone's. Not paged: it stays household-sized. */
export async function listTrash(
  db: Database,
  ownerId?: string,
): Promise<TrashList> {
  const rows = await db.project.findMany({
    where: { ownerId, ...TRASHED },
    orderBy: [{ trashedAt: "desc" }, { id: "desc" }],
    select: { ...projectSummarySelect, trashedAt: true },
  });
  const sizes = await projectSizes(
    db,
    rows.map((row) => row.id),
  );
  const projects = rows.map((row) => ({
    ...toProjectSummary(row),
    trashedAt: row.trashedAt!.toISOString(),
    bytes: sizes.get(row.id) ?? 0,
  }));
  return {
    projects,
    totalBytes: projects.reduce((total, p) => total + p.bytes, 0),
  };
}
