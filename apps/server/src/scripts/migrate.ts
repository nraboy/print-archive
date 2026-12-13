/**
 * Applies pending database migrations, copying the database first so an
 * upgrade can be rolled back. Runs before the server starts (the container
 * entrypoint and `pnpm start`).
 *
 *   node dist/migrate.mjs
 *
 * Copies go to <DATA_DB_DIR>/backups/pre-migrate-<timestamp>.db; the last 5
 * are kept.
 */
import { spawn } from "node:child_process";
import { existsSync } from "node:fs";
import { mkdir, readdir } from "node:fs/promises";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import { ConfigError, loadConfig } from "../config";
import { createLogger, type Logger } from "../logger";
import { copyDatabase } from "./database-copies";

/** Migration folder names (those with a migration.sql), oldest first. */
export async function migrationNames(migrationsDir: string): Promise<string[]> {
  const entries = await readdir(migrationsDir, { withFileTypes: true });
  return entries
    .filter(
      (e) =>
        e.isDirectory() &&
        existsSync(path.join(migrationsDir, e.name, "migration.sql")),
    )
    .map((e) => e.name)
    .sort();
}

/** Names of migrations Prisma has finished applying to this database. */
export function appliedMigrations(databaseFile: string): Set<string> {
  const db = new DatabaseSync(databaseFile, { readOnly: true });
  try {
    const table = db
      .prepare(
        "SELECT name FROM sqlite_master WHERE type = 'table' AND name = '_prisma_migrations'",
      )
      .get();
    if (!table) return new Set();
    const rows = db
      .prepare(
        "SELECT migration_name AS name FROM _prisma_migrations WHERE finished_at IS NOT NULL AND rolled_back_at IS NULL",
      )
      .all() as { name: string }[];
    return new Set(rows.map((row) => row.name));
  } finally {
    db.close();
  }
}

/** Migrations not yet applied; every one of them when there's no database. */
export async function pendingMigrations(
  databaseFile: string,
  migrationsDir: string,
): Promise<string[]> {
  const all = await migrationNames(migrationsDir);
  if (!existsSync(databaseFile)) return all;
  const applied = appliedMigrations(databaseFile);
  return all.filter((name) => !applied.has(name));
}

/**
 * Copies the database when migrations are pending and it already exists.
 * Returns the copy's path, or null when no copy was needed.
 */
export async function copyBeforeMigrating(
  databaseFile: string,
  migrationsDir: string,
  logger: Logger,
): Promise<string | null> {
  const pending = await pendingMigrations(databaseFile, migrationsDir);
  if (pending.length === 0) {
    logger.info("database is up to date");
    return null;
  }
  logger.info("migrations pending", { count: pending.length });
  if (!existsSync(databaseFile)) return null;
  const copy = await copyDatabase(databaseFile, "pre-migrate");
  logger.info("copied database before migrating", { copy });
  return copy;
}

function runPrismaMigrateDeploy(serverDir: string): Promise<number> {
  const prisma = path.join(serverDir, "node_modules", ".bin", "prisma");
  return new Promise((resolve, reject) => {
    const child = spawn(prisma, ["migrate", "deploy"], {
      cwd: serverDir,
      stdio: "inherit",
      env: process.env,
    });
    child.on("error", reject);
    child.on("exit", (code) => resolve(code ?? 1));
  });
}

async function main(): Promise<number> {
  let config;
  try {
    config = loadConfig();
  } catch (error) {
    if (error instanceof ConfigError) {
      process.stderr.write(`${error.message}\n`);
      return 1;
    }
    throw error;
  }
  const logger = createLogger(config.logLevel);
  // dist/migrate.mjs -> the server package folder.
  const serverDir = path.resolve(import.meta.dirname, "..");
  await mkdir(path.dirname(config.databaseFile), { recursive: true });

  const copy = await copyBeforeMigrating(
    config.databaseFile,
    path.join(serverDir, "prisma", "migrations"),
    logger,
  );
  const code = await runPrismaMigrateDeploy(serverDir);
  if (code !== 0) {
    logger.error("migration failed", {
      code,
      ...(copy && { restoreFrom: copy }),
    });
  }
  return code;
}

if (import.meta.filename === process.argv[1]) {
  main().then(
    (code) => process.exit(code),
    (error: unknown) => {
      process.stderr.write(`${String(error)}\n`);
      process.exit(1);
    },
  );
}
