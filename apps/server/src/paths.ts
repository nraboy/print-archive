import path from "node:path";

export const DATABASE_FILENAME = "print-archive.db";

/** Absolute path of the SQLite database file inside the database directory. */
export function databaseFilePath(dbDir: string): string {
  return path.join(path.resolve(dbDir), DATABASE_FILENAME);
}

/** Prisma/SQLite connection URL for the database directory. */
export function databaseUrl(dbDir: string): string {
  return `file:${databaseFilePath(dbDir)}`;
}
