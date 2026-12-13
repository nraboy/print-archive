import { existsSync } from "node:fs";
import { mkdir, readdir, rm } from "node:fs/promises";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";

/** How many copies of each kind (pre-migrate, pre-restore) are kept. */
export const KEPT_COPIES = 5;

/** `2026-12-11T22-30-05Z`: sortable and safe in filenames. */
export function fileTimestamp(date: Date): string {
  return date
    .toISOString()
    .replace(/\.\d{3}Z$/, "Z")
    .replace(/:/g, "-");
}

/** The copies folder inside the database volume. */
export function backupsDir(databaseFile: string): string {
  return path.join(path.dirname(databaseFile), "backups");
}

/**
 * Copies the database to `<db dir>/backups/<prefix>-<timestamp>.db` with
 * VACUUM INTO (a consistent copy even if a journal is present), then keeps
 * only the newest KEPT_COPIES copies with that prefix.
 */
export async function copyDatabase(
  databaseFile: string,
  prefix: string,
  now = new Date(),
): Promise<string> {
  const dir = backupsDir(databaseFile);
  await mkdir(dir, { recursive: true });
  let target = path.join(dir, `${prefix}-${fileTimestamp(now)}.db`);
  for (let n = 2; existsSync(target); n++) {
    target = path.join(dir, `${prefix}-${fileTimestamp(now)}-${n}.db`);
  }
  const db = new DatabaseSync(databaseFile, { readOnly: true });
  try {
    db.prepare("VACUUM INTO ?").run(target);
  } finally {
    db.close();
  }
  await pruneCopies(dir, prefix);
  return target;
}

/** Deletes all but the newest `keep` copies named `<prefix>-*.db`. */
export async function pruneCopies(
  dir: string,
  prefix: string,
  keep = KEPT_COPIES,
): Promise<string[]> {
  const pattern = new RegExp(
    `^${prefix}-\\d{4}-\\d{2}-\\d{2}T\\d{2}-\\d{2}-\\d{2}Z(-\\d+)?\\.db$`,
  );
  const copies = (await readdir(dir))
    .filter((name) => pattern.test(name))
    // Timestamps sort as text; a "-N" suffix sorts after its base name.
    .sort((a, b) => (a < b ? 1 : a > b ? -1 : 0));
  const removed = copies.slice(keep);
  await Promise.all(removed.map((name) => rm(path.join(dir, name))));
  return removed;
}
