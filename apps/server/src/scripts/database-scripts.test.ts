import { copyFileSync, existsSync, mkdtempSync, rmSync } from "node:fs";
import { mkdir, readdir, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import { afterEach, beforeEach, describe, expect, inject, it } from "vitest";
import { silentLogger } from "../logger";
import { DATABASE_FILENAME } from "../paths";
import {
  copyDatabase,
  fileTimestamp,
  KEPT_COPIES,
  pruneCopies,
} from "./database-copies";
import {
  copyBeforeMigrating,
  migrationNames,
  pendingMigrations,
} from "./migrate";
import { checkBackup, restoreDatabase, RestoreError } from "./restore-database";

const migrationsDir = path.resolve(
  import.meta.dirname,
  "../../prisma/migrations",
);

let dir: string;
let dbFile: string;

/** A copy of the fully migrated template database, with one user. */
function migratedDatabase(file: string, username = "Nic") {
  copyFileSync(path.join(inject("templateDbDir"), DATABASE_FILENAME), file);
  const db = new DatabaseSync(file);
  db.prepare(
    "INSERT INTO User (id, username, usernameKey, passwordHash, role, createdAt, updatedAt) VALUES (?, ?, ?, 'x', 'ADMIN', ?, ?)",
  ).run(
    `u-${username}`,
    username,
    username.toLowerCase(),
    new Date().toISOString(),
    new Date().toISOString(),
  );
  db.close();
}

function usernames(file: string): string[] {
  const db = new DatabaseSync(file, { readOnly: true });
  try {
    return (
      db.prepare("SELECT username FROM User").all() as { username: string }[]
    ).map((r) => r.username);
  } finally {
    db.close();
  }
}

beforeEach(() => {
  dir = mkdtempSync(path.join(tmpdir(), "print-archive-scripts-"));
  dbFile = path.join(dir, DATABASE_FILENAME);
});
afterEach(() => {
  rmSync(dir, { recursive: true, force: true });
});

describe("database copies", () => {
  it("names copies by time and keeps only the newest five of each kind", async () => {
    expect(fileTimestamp(new Date("2026-12-11T22:30:05.123Z"))).toBe(
      "2026-12-11T22-30-05Z",
    );
    const backups = path.join(dir, "backups");
    await mkdir(backups);
    const names = Array.from(
      { length: 7 },
      (_, i) => `pre-migrate-2026-12-0${i + 1}T00-00-00Z.db`,
    );
    for (const name of [
      ...names,
      "pre-restore-2026-01-01T00-00-00Z.db",
      "notes.txt",
    ]) {
      await writeFile(path.join(backups, name), "");
    }
    const removed = await pruneCopies(backups, "pre-migrate");
    expect(removed.sort()).toEqual(names.slice(0, 2));
    expect((await readdir(backups)).sort()).toEqual(
      [
        ...names.slice(2),
        "notes.txt",
        "pre-restore-2026-01-01T00-00-00Z.db",
      ].sort(),
    );
  });

  it("copies the database with VACUUM INTO, never overwriting a copy", async () => {
    migratedDatabase(dbFile);
    const now = new Date("2026-12-11T22:30:05Z");
    const first = await copyDatabase(dbFile, "pre-migrate", now);
    const second = await copyDatabase(dbFile, "pre-migrate", now);
    expect(path.basename(first)).toBe("pre-migrate-2026-12-11T22-30-05Z.db");
    expect(path.basename(second)).toBe("pre-migrate-2026-12-11T22-30-05Z-2.db");
    expect(usernames(first)).toEqual(["Nic"]);

    for (let i = 0; i < KEPT_COPIES + 2; i++) {
      await copyDatabase(
        dbFile,
        "pre-migrate",
        new Date(Date.UTC(2027, 0, i + 1)),
      );
    }
    expect(await readdir(path.join(dir, "backups"))).toHaveLength(KEPT_COPIES);
  });
});

describe("migrate", () => {
  it("finds no pending migrations on a migrated database, and all on a new one", async () => {
    const all = await migrationNames(migrationsDir);
    expect(all[0]).toBe("0_init");
    expect(all).toEqual([...all].sort());
    expect(await pendingMigrations(dbFile, migrationsDir)).toEqual(all);
    migratedDatabase(dbFile);
    expect(await pendingMigrations(dbFile, migrationsDir)).toEqual([]);
  });

  it("copies the database only when migrations are pending", async () => {
    expect(
      await copyBeforeMigrating(dbFile, migrationsDir, silentLogger),
    ).toBeNull();

    migratedDatabase(dbFile);
    expect(
      await copyBeforeMigrating(dbFile, migrationsDir, silentLogger),
    ).toBeNull();
    expect(existsSync(path.join(dir, "backups"))).toBe(false);

    // Pretend the newest migration hasn't run yet.
    const newest = (await migrationNames(migrationsDir)).at(-1)!;
    const db = new DatabaseSync(dbFile);
    db.prepare("DELETE FROM _prisma_migrations WHERE migration_name = ?").run(
      newest,
    );
    db.close();
    expect(await pendingMigrations(dbFile, migrationsDir)).toEqual([newest]);
    const copy = await copyBeforeMigrating(dbFile, migrationsDir, silentLogger);
    expect(copy).toMatch(/backups\/pre-migrate-.*\.db$/);
    expect(usernames(copy!)).toEqual(["Nic"]);
  });
});

describe("restore", () => {
  it("swaps in a valid backup and keeps a copy of the replaced database", async () => {
    migratedDatabase(dbFile, "Current");
    const backup = path.join(dir, "download.db");
    migratedDatabase(backup, "Restored");
    await writeFile(`${dbFile}-wal`, "stale");

    const previous = await restoreDatabase(backup, dbFile);
    expect(usernames(dbFile)).toEqual(["Restored"]);
    expect(usernames(previous!)).toEqual(["Current"]);
    expect(path.basename(previous!)).toMatch(/^pre-restore-/);
    expect(existsSync(`${dbFile}-wal`)).toBe(false);
    expect(existsSync(`${dbFile}.restoring`)).toBe(false);
  });

  it("doesn't bring back logins", async () => {
    const backup = path.join(dir, "download.db");
    migratedDatabase(backup);
    const seed = new DatabaseSync(backup);
    const now = new Date().toISOString();
    seed
      .prepare(
        "INSERT INTO Session (id, userId, tokenHash, expiresAt, createdAt, lastUsedAt) VALUES ('s1', 'u-Nic', 'hash', ?, ?, ?)",
      )
      .run(new Date(Date.now() + 60_000).toISOString(), now, now);
    seed.close();
    const sessions = (file: string) => {
      const db = new DatabaseSync(file, { readOnly: true });
      try {
        return db.prepare("SELECT id FROM Session").all().length;
      } finally {
        db.close();
      }
    };

    await restoreDatabase(backup, dbFile);

    expect(sessions(dbFile)).toBe(0);
    expect(usernames(dbFile)).toEqual(["Nic"]);
    // The downloaded backup itself is left as it was.
    expect(sessions(backup)).toBe(1);
  });

  it("restores into an empty database folder", async () => {
    const backup = path.join(dir, "download.db");
    migratedDatabase(backup);
    expect(await restoreDatabase(backup, dbFile)).toBeNull();
    expect(usernames(dbFile)).toEqual(["Nic"]);
  });

  it("refuses files that aren't healthy Print Archive databases", async () => {
    await expect(checkBackup(path.join(dir, "missing.db"))).rejects.toThrow(
      /not found/,
    );
    const text = path.join(dir, "notes.db");
    await writeFile(text, "hello");
    await expect(checkBackup(text)).rejects.toThrow(/isn't an SQLite database/);
    const other = path.join(dir, "other.db");
    const db = new DatabaseSync(other);
    db.exec("CREATE TABLE things (id INTEGER)");
    db.close();
    await expect(checkBackup(other)).rejects.toThrow(RestoreError);
    await expect(checkBackup(other)).rejects.toThrow(
      /missing _prisma_migrations, User, Project, Session/,
    );

    // Nothing was touched.
    migratedDatabase(dbFile);
    await expect(restoreDatabase(other, dbFile)).rejects.toThrow(RestoreError);
    expect(usernames(dbFile)).toEqual(["Nic"]);
  });
});
