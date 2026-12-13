import { copyFileSync, mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import express, { type Express } from "express";
import request from "supertest";
import { CLIENT_HEADER } from "@print-archive/shared";
import { inject } from "vitest";
import { createApp, type AppOptions } from "../src/app";
import { createDatabase, type Database } from "../src/db";
import { FileStorage } from "../src/files/storage";
import { silentLogger } from "../src/logger";
import { DATABASE_FILENAME } from "../src/paths";

export interface TestContext {
  app: Express;
  db: Database;
  storage: FileStorage;
  dir: string;
  cleanup: () => Promise<void>;
}

/** Fresh migrated database + app. Call `cleanup` in afterEach/afterAll. */
export async function createTestContext(
  overrides: Partial<Omit<AppOptions, "db" | "storage">> = {},
  { dataSubdir = "" }: { dataSubdir?: string } = {},
): Promise<TestContext> {
  const root = mkdtempSync(path.join(tmpdir(), "print-archive-test-"));
  const dir = path.join(root, dataSubdir);
  mkdirSync(dir, { recursive: true });
  const dbFile = path.join(dir, DATABASE_FILENAME);
  copyFileSync(path.join(inject("templateDbDir"), DATABASE_FILENAME), dbFile);

  const db = createDatabase(dbFile);
  const storage = new FileStorage(
    path.join(dir, "files"),
    path.join(dir, "cache"),
  );
  await storage.init();
  const served = createApp({
    db,
    logger: silentLogger,
    storage,
    maxUploadSizeBytes: 5 * 1024 * 1024,
    auth: { cookieSecure: false },
    rateLimits: false,
    ...overrides,
  });
  // Sends the header the web app always sends, so tests needn't repeat it.
  const app = express();
  app.use((req, _res, next) => {
    req.headers[CLIENT_HEADER.toLowerCase()] ??= "1";
    next();
  }, served);

  return {
    app,
    db,
    storage,
    dir,
    cleanup: async () => {
      await db.$disconnect();
      rmSync(root, { recursive: true, force: true });
    },
  };
}

/** Registers a user through the API and returns a cookie-keeping agent. */
export async function registerAgent(
  app: Express,
  username: string,
  password = "password1",
) {
  const agent = request.agent(app);
  const res = await agent
    .post("/api/auth/register")
    .send({ username, password })
    .expect(201);
  return { agent, user: res.body as { user: { id: string; role: string } } };
}

export async function loginAgent(
  app: Express,
  username: string,
  password = "password1",
) {
  const agent = request.agent(app);
  await agent.post("/api/auth/login").send({ username, password }).expect(200);
  return agent;
}

/** Parses Set-Cookie headers into name → attribute string. */
export function setCookies(
  headers: Record<string, unknown>,
): Map<string, string> {
  const raw = headers["set-cookie"];
  const list = Array.isArray(raw) ? (raw as string[]) : [];
  return new Map(
    list.map((cookie) => [cookie.slice(0, cookie.indexOf("=")), cookie]),
  );
}
