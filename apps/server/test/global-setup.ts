import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import type { TestProject } from "vitest/node";

/**
 * Applies the real Prisma migrations once to a template database. Each test
 * file copies it, so tests run against the same schema as production.
 */
export default function setup(project: TestProject) {
  const dir = mkdtempSync(path.join(tmpdir(), "print-archive-template-"));
  const serverDir = path.resolve(import.meta.dirname, "..");

  execFileSync("pnpm", ["exec", "prisma", "migrate", "deploy"], {
    cwd: serverDir,
    env: { ...process.env, DATA_DB_DIR: dir },
    stdio: "pipe",
  });

  project.provide("templateDbDir", dir);
  return () => rmSync(dir, { recursive: true, force: true });
}

declare module "vitest" {
  export interface ProvidedContext {
    templateDbDir: string;
  }
}
