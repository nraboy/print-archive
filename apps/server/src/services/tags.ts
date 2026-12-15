import type { AdminTag } from "@print-archive/shared";
import type { Database } from "../db";
import { Prisma } from "../generated/prisma/client";
import { HttpError } from "../middleware/error-handler";

/**
 * Tags with their live and trashed project counts, by name. Every join row
 * has a project (foreign key), so COUNT(p.id) is all projects and
 * COUNT(p.trashedAt) the trashed ones.
 */
export async function listTags(db: Database, id?: string): Promise<AdminTag[]> {
  const where = id ? Prisma.sql`WHERE t."id" = ${id}` : Prisma.empty;
  const rows = await db.$queryRaw<
    {
      id: string;
      name: string;
      total: bigint | number;
      trashed: bigint | number;
    }[]
  >`
    SELECT t."id" AS id, t."name" AS name,
           COUNT(p."id") AS total, COUNT(p."trashedAt") AS trashed
    FROM "Tag" t
    LEFT JOIN "_ProjectToTag" pt ON pt."B" = t."id"
    LEFT JOIN "Project" p ON p."id" = pt."A"
    ${where}
    GROUP BY t."id"
    ORDER BY t."name"`;
  return rows.map((row) => ({
    id: row.id,
    name: row.name,
    projectCount: Number(row.total) - Number(row.trashed),
    trashedCount: Number(row.trashed),
  }));
}

export async function loadTag(db: Database, id: string): Promise<AdminTag> {
  const [tag] = await listTags(db, id);
  if (!tag) throw new HttpError(404, "Tag not found");
  return tag;
}

/**
 * Gives every project tagged with a source the target instead, then deletes
 * the sources (the cascade drops their join rows). INSERT OR IGNORE skips
 * projects that already have the target, so a project never gains a tag.
 */
export async function mergeTags(
  db: Database,
  sourceIds: string[],
  targetId: string,
): Promise<void> {
  const found = await db.tag.count({
    where: { id: { in: [...sourceIds, targetId] } },
  });
  if (found !== sourceIds.length + 1) {
    throw new HttpError(404, "Tag not found");
  }

  await db.$transaction([
    db.$executeRaw`
      INSERT OR IGNORE INTO "_ProjectToTag" ("A", "B")
      SELECT "A", ${targetId} FROM "_ProjectToTag"
      WHERE "B" IN (${Prisma.join(sourceIds)})`,
    db.tag.deleteMany({ where: { id: { in: sourceIds } } }),
  ]);
}

/** Deletes tags no project uses. A trashed project still counts as using one. */
export async function cleanUpTags(db: Database): Promise<number> {
  const { count } = await db.tag.deleteMany({
    where: { projects: { none: {} } },
  });
  return count;
}
