import { z } from "zod";
import {
  RELATED_PROJECTS_LIMIT,
  UNCATEGORIZED_ID,
  type ProjectListResponse,
  type ProjectSummary,
} from "@print-archive/shared";
import type { Database } from "../db";
import { Prisma } from "../generated/prisma/client";
import { HttpError } from "../middleware/error-handler";
import { LIVE_SQL, projectSummarySelect, toProjectSummary } from "./projects";

const cursorSchema = z.object({ t: z.number().int(), id: z.string().min(1) });

/** Opaque keyset cursor: the last project's creation time and id. */
export function encodeCursor(project: { createdAt: Date; id: string }): string {
  return Buffer.from(
    JSON.stringify({ t: project.createdAt.getTime(), id: project.id }),
  ).toString("base64url");
}

export function decodeCursor(cursor: string): { createdAt: Date; id: string } {
  try {
    const parsed = cursorSchema.parse(
      JSON.parse(Buffer.from(cursor, "base64url").toString("utf8")),
    );
    return { createdAt: new Date(parsed.t), id: parsed.id };
  } catch {
    throw new HttpError(400, "Invalid cursor");
  }
}

export interface ListOptions {
  q?: string | undefined;
  category?: string | undefined;
  owner?: string | undefined;
  designer?: string | undefined;
  cursor?: string | undefined;
  limit: number;
}

/** At most this many words are matched; extra words are ignored. */
const MAX_SEARCH_TERMS = 8;

/**
 * Newest first (creation date, then id), with keyset pagination so every page
 * is equally fast. Every search word must appear in the title, description
 * or a tag. The designer is only a filter, matched exactly.
 *
 * Search uses instr() rather than Prisma's `contains`, which becomes LIKE on
 * SQLite and would treat `%` and `_` as wildcards. Like LIKE, lower() only
 * folds ASCII letters, so matching is case-insensitive for English text.
 */
export async function listProjects(
  db: Database,
  options: ListOptions,
): Promise<ProjectListResponse> {
  const terms = (options.q ?? "")
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, MAX_SEARCH_TERMS);

  const conditions: Prisma.Sql[] = [
    LIVE_SQL,
    ...terms.map(
      (term) => Prisma.sql`(
      instr(lower(p."title"), lower(${term})) > 0
      OR instr(lower(p."description"), lower(${term})) > 0
      OR EXISTS (
        SELECT 1 FROM "_ProjectToTag" pt JOIN "Tag" t ON t."id" = pt."B"
        WHERE pt."A" = p."id" AND instr(lower(t."name"), lower(${term})) > 0
      )
    )`,
    ),
  ];
  if (options.category) {
    conditions.push(Prisma.sql`p."categoryId" = ${options.category}`);
  }
  if (options.owner) {
    conditions.push(
      Prisma.sql`p."ownerId" = (SELECT "id" FROM "User" WHERE "usernameKey" = ${options.owner.toLowerCase()})`,
    );
  }
  if (options.designer) {
    // Designers are saved trimmed, so equality is enough.
    conditions.push(
      Prisma.sql`lower(p."designer") = lower(${options.designer})`,
    );
  }
  if (options.cursor) {
    // Dates are stored as fixed-format ISO text, so text order is time order.
    const { createdAt, id } = decodeCursor(options.cursor);
    conditions.push(
      Prisma.sql`(p."createdAt" < ${createdAt} OR (p."createdAt" = ${createdAt} AND p."id" < ${id}))`,
    );
  }
  const where = Prisma.sql`WHERE ${Prisma.join(conditions, " AND ")}`;

  const ids = await db.$queryRaw<{ id: string }[]>`
    SELECT p."id" AS id FROM "Project" p
    ${where}
    ORDER BY p."createdAt" DESC, p."id" DESC
    LIMIT ${options.limit + 1}
  `;
  const pageIds = ids.slice(0, options.limit).map((row) => row.id);
  const rows = await summariesInOrder(db, pageIds);
  const last = rows.at(-1);
  return {
    projects: rows.map(toProjectSummary),
    nextCursor: ids.length > options.limit && last ? encodeCursor(last) : null,
  };
}

/** Loads project summaries for the given ids, keeping their order. */
async function summariesInOrder(db: Database, ids: string[]) {
  if (ids.length === 0) return [];
  const rows = await db.project.findMany({
    where: { id: { in: ids } },
    select: projectSummarySelect,
  });
  const byId = new Map(rows.map((row) => [row.id, row]));
  return ids.flatMap((id) => {
    const row = byId.get(id);
    return row ? [row] : [];
  });
}

/**
 * Up to 8 projects related by shared tags, with a boost for the same
 * category (except "Uncategorized", which says nothing about relatedness).
 * Newest first breaks ties. Empty when nothing is related.
 */
export async function relatedProjects(
  db: Database,
  project: { id: string; categoryId: string },
): Promise<ProjectSummary[]> {
  const categoryId =
    project.categoryId === UNCATEGORIZED_ID ? null : project.categoryId;

  const ranked = await db.$queryRaw<{ id: string }[]>`
    SELECT id FROM (
      SELECT
        p."id" AS id,
        p."createdAt" AS createdAt,
        (
          SELECT COUNT(*) FROM "_ProjectToTag" pt
          WHERE pt."A" = p."id"
            AND pt."B" IN (SELECT "B" FROM "_ProjectToTag" WHERE "A" = ${project.id})
        ) AS sharedTags,
        CASE WHEN p."categoryId" = ${categoryId} THEN 1 ELSE 0 END AS sameCategory
      FROM "Project" p
      WHERE p."id" != ${project.id} AND ${LIVE_SQL}
    )
    WHERE sharedTags > 0 OR sameCategory = 1
    ORDER BY sharedTags + sameCategory DESC, createdAt DESC, id DESC
    LIMIT ${RELATED_PROJECTS_LIMIT}
  `;
  const rows = await summariesInOrder(
    db,
    ranked.map((r) => r.id),
  );
  return rows.map(toProjectSummary);
}
