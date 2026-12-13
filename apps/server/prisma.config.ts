import { existsSync } from "node:fs";
import path from "node:path";
import { defineConfig } from "prisma/config";
import { databaseUrl } from "./src/paths";

// The Prisma CLI runs from apps/server, but the server runs from the repository
// root. Load the root .env and resolve relative data paths from the root so the
// CLI and the server always point at the same database file.
const repoRoot = path.resolve(import.meta.dirname, "../..");
const envFile = path.join(repoRoot, ".env");
if (existsSync(envFile)) {
  process.loadEnvFile(envFile);
}

const dbDir = path.resolve(repoRoot, process.env.DATA_DB_DIR ?? "./data/db");

export default defineConfig({
  schema: "prisma/schema.prisma",
  migrations: {
    path: "prisma/migrations",
  },
  datasource: {
    url: databaseUrl(dbDir),
  },
});
