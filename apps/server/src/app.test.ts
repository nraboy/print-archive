import { mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import request from "supertest";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { healthResponseSchema } from "@print-archive/shared";
import { createApp } from "./app";
import { createLogger, silentLogger } from "./logger";
import { createTestContext, type TestContext } from "../test/helpers";

let ctx: TestContext;

beforeAll(async () => {
  ctx = await createTestContext();
});

afterAll(async () => {
  await ctx.cleanup();
});

describe("GET /api/health", () => {
  it("returns 200 when the database is reachable", async () => {
    const res = await request(ctx.app).get("/api/health");
    expect(res.status).toBe(200);
    const body = healthResponseSchema.parse(res.body);
    expect(body.status).toBe("ok");
    expect(body.database).toBe("ok");
  });

  it("returns 503 when the database query fails", async () => {
    const spy = vi
      .spyOn(ctx.db, "$queryRaw")
      .mockRejectedValueOnce(new Error("disk on fire"));
    const res = await request(ctx.app).get("/api/health");
    spy.mockRestore();
    expect(res.status).toBe(503);
    expect(healthResponseSchema.parse(res.body)).toMatchObject({
      status: "error",
      database: "error",
    });
  });
});

describe("request log", () => {
  /** The levels the request lines of one health check are logged at. */
  async function levels() {
    const lines: string[] = [];
    const app = createApp({
      db: ctx.db,
      logger: createLogger("debug", (line) => lines.push(line)),
      storage: ctx.storage,
      maxUploadSizeBytes: 1024,
      auth: { cookieSecure: false },
    });
    await request(app).get("/api/health?probe=1");
    await vi.waitFor(() => expect(lines.join()).toContain(" request "));
    return lines
      .filter((line) => line.includes(" request "))
      .map((line) => line.split(/\s+/)[1]);
  }

  it("keeps a healthy check to debug and a failed one as an error", async () => {
    expect(await levels()).toEqual(["DEBUG"]);
    const spy = vi
      .spyOn(ctx.db, "$queryRaw")
      .mockRejectedValueOnce(new Error("disk on fire"));
    expect(await levels()).toEqual(["ERROR"]);
    spy.mockRestore();
  });
});

describe("trust proxy", () => {
  /** Whether X-Forwarded-For from this address would be believed. */
  const trusts = (address: string) =>
    (served().get("trust proxy fn") as (ip: string, hop: number) => boolean)(
      address,
      0,
    );
  const served = () =>
    createApp({
      db: ctx.db,
      logger: silentLogger,
      storage: ctx.storage,
      maxUploadSizeBytes: 1024,
      auth: { cookieSecure: false },
    });

  it("believes a proxy on this machine, not one elsewhere on the network", () => {
    expect(trusts("127.0.0.1")).toBe(true);
    expect(trusts("::1")).toBe(true);
    expect(trusts("192.168.1.5")).toBe(false);
    expect(trusts("172.18.0.1")).toBe(false);
  });
});

describe("routing", () => {
  it("returns a JSON 404 for unknown API routes", async () => {
    const res = await request(ctx.app).get("/api/nope");
    expect(res.status).toBe(404);
    expect(res.body).toEqual({
      error: { message: "Not found: GET /api/nope" },
    });
  });

  it("returns 400 for malformed JSON", async () => {
    const res = await request(ctx.app)
      .post("/api/auth/login")
      .set("Content-Type", "application/json")
      .send("{not json");
    expect(res.status).toBe(400);
    expect(res.body).toEqual({ error: { message: "Malformed JSON body" } });
  });

  it.each([
    ["a badly encoded URL", 400, "/api/projects/%E0%A4%A", {}],
    ["an unknown charset", 415, "/api/auth/login", { charset: "nope" }],
    ["an unknown encoding", 415, "/api/auth/login", { encoding: "nope" }],
  ])(
    "answers %s with %i, not a server error",
    async (_label, status, url, headers: Record<string, string>) => {
      const req =
        headers.charset || headers.encoding
          ? request(ctx.app)
              .post(url)
              .set(
                "Content-Type",
                `application/json; charset=${headers.charset ?? "utf-8"}`,
              )
              .set("Content-Encoding", headers.encoding ?? "identity")
              .send("{}")
          : request(ctx.app).get(url);
      const res = await req;
      expect(res.status).toBe(status);
      expect(res.body).toEqual({
        error: { message: "The request couldn't be read" },
      });
    },
  );

  it("serves the SPA shell for non-API routes when a web build exists", async () => {
    // Inside a dot directory, as when installed under e.g. ~/.apps.
    const webDist = path.join(ctx.dir, ".apps", "web-dist");
    mkdirSync(webDist, { recursive: true });
    writeFileSync(path.join(webDist, "index.html"), "<html>shell</html>");
    writeFileSync(path.join(webDist, "app.js"), "console.log(1)");
    mkdirSync(path.join(webDist, "assets"), { recursive: true });
    writeFileSync(
      path.join(webDist, "assets", "index-1a2b3c.js"),
      "console.log(2)",
    );

    const app = createApp({
      db: ctx.db,
      logger: silentLogger,
      storage: ctx.storage,
      maxUploadSizeBytes: 1024,
      auth: { cookieSecure: false },
      rateLimits: false,
      webDistDir: webDist,
    });

    const deepLink = await request(app).get("/projects/123");
    expect(deepLink.status).toBe(200);
    expect(deepLink.text).toContain("shell");

    const asset = await request(app).get("/app.js");
    expect(asset.status).toBe(200);
    expect(asset.text).toContain("console.log");

    const missing = await request(app).get("/assets/old-1a2b3c.js");
    expect(missing.status).toBe(404);

    // Only the hashed files are cached for good.
    const hashed = await request(app).get("/assets/index-1a2b3c.js");
    expect(hashed.status).toBe(200);
    expect(hashed.headers["cache-control"]).toBe(
      "public, max-age=31536000, immutable",
    );
    expect(deepLink.headers["cache-control"]).not.toContain("immutable");
    expect(asset.headers["cache-control"]).not.toContain("immutable");
    expect(missing.headers["cache-control"]).toBeUndefined();

    const api = await request(app).get("/api/nope");
    expect(api.status).toBe(404);
    expect(api.headers["content-type"]).toMatch(/json/);
  });
});
