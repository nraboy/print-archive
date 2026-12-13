import type { Database } from "../db";
import { Prisma } from "../generated/prisma/client";
import { LIVE_SQL } from "./projects";

/** A project's size from the database: every file version and photo. */
const projectBytes = Prisma.sql`
  (COALESCE((SELECT SUM(v.sizeBytes) FROM SourceFileVersion v
             JOIN SourceFile f ON f.id = v.sourceFileId
             WHERE f.projectId = p.id), 0)
   + COALESCE((SELECT SUM(v.sizeBytes) FROM ProfileVersion v
             JOIN Profile pr ON pr.id = v.profileId
             WHERE pr.projectId = p.id), 0)
   + COALESCE((SELECT SUM(ph.sizeBytes) FROM Photo ph
             WHERE ph.projectId = p.id), 0))`;

/** The biggest projects, of everyone or of one owner. */
export async function largestProjects(
  db: Database,
  { ownerId, limit }: { ownerId?: string; limit: number },
) {
  const rows = await db.$queryRaw<
    {
      id: string;
      title: string;
      ownerId: string;
      username: string;
      bytes: bigint | number;
    }[]
  >`
    SELECT p.id, p.title, u.id AS ownerId, u.username, ${projectBytes} AS bytes
    FROM Project p JOIN User u ON u.id = p.ownerId
    WHERE ${LIVE_SQL}
    ${ownerId === undefined ? Prisma.empty : Prisma.sql`AND p.ownerId = ${ownerId}`}
    ORDER BY bytes DESC, p.createdAt DESC
    LIMIT ${limit}`;
  return rows.map((row) => ({
    id: row.id,
    title: row.title,
    owner: { id: row.ownerId, username: row.username },
    bytes: Number(row.bytes),
  }));
}

/** Size of every file version and photo in one user's projects. */
export async function ownedBytes(
  db: Database,
  ownerId: string,
): Promise<number> {
  const rows = await db.$queryRaw<{ bytes: bigint | number }[]>`
    SELECT COALESCE(SUM(${projectBytes}), 0) AS bytes
    FROM Project p WHERE p.ownerId = ${ownerId} AND ${LIVE_SQL}`;
  return Number(rows[0]?.bytes ?? 0);
}

/** The size of each of the given projects. */
export async function projectSizes(
  db: Database,
  ids: string[],
): Promise<Map<string, number>> {
  if (ids.length === 0) return new Map();
  const rows = await db.$queryRaw<{ id: string; bytes: bigint | number }[]>`
    SELECT p.id, ${projectBytes} AS bytes
    FROM Project p WHERE p.id IN (${Prisma.join(ids)})`;
  return new Map(rows.map((row) => [row.id, Number(row.bytes)]));
}

/** Size of everything in the trash. */
export async function trashBytes(db: Database): Promise<number> {
  const rows = await db.$queryRaw<{ bytes: bigint | number }[]>`
    SELECT COALESCE(SUM(${projectBytes}), 0) AS bytes
    FROM Project p WHERE p.trashedAt IS NOT NULL`;
  return Number(rows[0]?.bytes ?? 0);
}
