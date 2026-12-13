import { PrismaBetterSqlite3 } from "@prisma/adapter-better-sqlite3";
import { PrismaClient } from "./generated/prisma/client";

export type Database = PrismaClient;

export function createDatabase(databaseFile: string): Database {
  const adapter = new PrismaBetterSqlite3({ url: `file:${databaseFile}` });
  return new PrismaClient({ adapter });
}
