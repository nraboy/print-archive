/**
 * Resets the admin's password to a generated temporary password and logs the
 * admin out everywhere. For when the admin is locked out.
 *
 *   pnpm admin:reset-password            (development, from the repo root)
 *   node dist/reset-admin-password.mjs   (production build / container)
 */
import { randomBytes } from "node:crypto";
import { revokeUserSessions } from "../auth/sessions";
import { ConfigError, loadConfig } from "../config";
import { createDatabase, type Database } from "../db";
import { setPassword } from "../services/users";

export interface ResetResult {
  username: string;
  password: string;
}

/** 16 characters from an unambiguous alphabet (no 0/O, 1/l/I). */
export function generateTemporaryPassword(): string {
  const alphabet = "abcdefghijkmnopqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  const bytes = randomBytes(16);
  return Array.from(bytes, (b) => alphabet[b % alphabet.length]).join("");
}

export async function resetAdminPassword(
  db: Database,
): Promise<ResetResult | null> {
  const admin = await db.user.findFirst({ where: { role: "ADMIN" } });
  if (!admin) return null;

  const password = generateTemporaryPassword();
  await setPassword(db, admin.id, password);
  await revokeUserSessions(db, admin.id);
  return { username: admin.username, password };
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

  const db = createDatabase(config.databaseFile);
  try {
    const result = await resetAdminPassword(db);
    if (!result) {
      process.stderr.write(
        "No admin account exists yet. The first user to register becomes the admin.\n",
      );
      return 1;
    }
    process.stdout.write(
      [
        "Admin password reset.",
        `  Username: ${result.username}`,
        `  Temporary password: ${result.password}`,
        "All of the admin's sessions were logged out. Log in and change the password from the Security page.",
        "",
      ].join("\n"),
    );
    return 0;
  } finally {
    await db.$disconnect();
  }
}

// Run only when executed directly, not when imported by tests.
if (import.meta.filename === process.argv[1]) {
  main().then(
    (code) => process.exit(code),
    (error: unknown) => {
      process.stderr.write(`${String(error)}\n`);
      process.exit(1);
    },
  );
}
