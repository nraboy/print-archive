/**
 * Replaces the database with a backup downloaded from the admin dashboard,
 * ending every login. Stop the app first. The current database is copied to
 * <DATA_DB_DIR>/backups/pre-restore-<timestamp>.db (the last 5 are kept);
 * the next start applies any migrations the backup is missing.
 *
 *   node dist/restore-database.mjs <backup.db>
 */
import { existsSync } from "node:fs";
import { copyFile, open, rename, rm } from "node:fs/promises";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import { ConfigError, loadConfig } from "../config";
import { copyDatabase } from "./database-copies";

export class RestoreError extends Error {}

const REQUIRED_TABLES = ["_prisma_migrations", "User", "Project", "Session"];

/** Throws RestoreError unless the file is a healthy Print Archive database. */
export async function checkBackup(file: string): Promise<void> {
  if (!existsSync(file)) throw new RestoreError(`File not found: ${file}`);
  const handle = await open(file, "r");
  const header = Buffer.alloc(16);
  try {
    await handle.read(header, 0, 16, 0);
  } finally {
    await handle.close();
  }
  if (header.toString("latin1") !== "SQLite format 3\0") {
    throw new RestoreError(`${file} isn't an SQLite database`);
  }
  const db = new DatabaseSync(file, { readOnly: true });
  try {
    const tables = new Set(
      (
        db
          .prepare("SELECT name FROM sqlite_master WHERE type = 'table'")
          .all() as { name: string }[]
      ).map((row) => row.name),
    );
    const missing = REQUIRED_TABLES.filter((name) => !tables.has(name));
    if (missing.length > 0) {
      throw new RestoreError(
        `${file} isn't a Print Archive backup (missing ${missing.join(", ")})`,
      );
    }
    const check = db.prepare("PRAGMA quick_check").get() as {
      quick_check: string;
    };
    if (check.quick_check !== "ok") {
      throw new RestoreError(`${file} is damaged: ${check.quick_check}`);
    }
  } finally {
    db.close();
  }
}

/**
 * A backup holds the logins of the day it was taken, including ones ended
 * since (log out, a lost phone, a deleted user). Restoring must not revive them.
 */
function endSessions(file: string): void {
  const db = new DatabaseSync(file);
  try {
    db.exec('DELETE FROM "Session"');
  } finally {
    db.close();
  }
}

/**
 * Validates the backup, copies the current database aside, and swaps the
 * backup in. Returns the path of the copy of the old database, if any.
 */
export async function restoreDatabase(
  backupFile: string,
  databaseFile: string,
): Promise<string | null> {
  await checkBackup(backupFile);
  const previous = existsSync(databaseFile)
    ? await copyDatabase(databaseFile, "pre-restore")
    : null;
  // Copy next to the target first so the final swap is a same-volume rename.
  const staged = `${databaseFile}.restoring`;
  await copyFile(backupFile, staged);
  endSessions(staged);
  await rm(`${databaseFile}-wal`, { force: true });
  await rm(`${databaseFile}-shm`, { force: true });
  await rm(`${databaseFile}-journal`, { force: true });
  await rename(staged, databaseFile);
  return previous;
}

/** True when a server answers on this container's port (it must be stopped). */
async function serverIsRunning(port: number): Promise<boolean> {
  try {
    const res = await fetch(`http://127.0.0.1:${port}/api/health`, {
      signal: AbortSignal.timeout(1000),
    });
    return res.status > 0;
  } catch {
    return false;
  }
}

async function main(args: string[]): Promise<number> {
  const [file] = args;
  if (!file || args.length !== 1) {
    process.stderr.write("Usage: restore-database <backup.db>\n");
    return 2;
  }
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
  if (await serverIsRunning(config.port)) {
    process.stderr.write(
      "Print Archive is running. Stop it first (docker compose stop), then run the restore with `docker compose run --rm`.\n",
    );
    return 1;
  }
  try {
    const previous = await restoreDatabase(
      path.resolve(file),
      config.databaseFile,
    );
    process.stdout.write(
      [
        `Database restored from ${file}. Everyone has to log in again.`,
        previous
          ? `The database it replaced was copied to ${previous}.`
          : "There was no database to replace.",
        "Start Print Archive again; any newer migrations are applied automatically.",
        "",
      ].join("\n"),
    );
    return 0;
  } catch (error) {
    if (error instanceof RestoreError) {
      process.stderr.write(`${error.message}\n`);
      return 1;
    }
    throw error;
  }
}

if (import.meta.filename === process.argv[1]) {
  main(process.argv.slice(2)).then(
    (code) => process.exit(code),
    (error: unknown) => {
      process.stderr.write(`${String(error)}\n`);
      process.exit(1);
    },
  );
}
