import { mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import request from "supertest";
import { afterEach, beforeEach, expect, it } from "vitest";
import { createApp } from "../app";
import { silentLogger } from "../logger";
import { createTestContext, type TestContext } from "../../test/helpers";

let ctx: TestContext;

beforeEach(async () => {
  ctx = await createTestContext();
});

afterEach(async () => {
  await ctx.cleanup();
});

it("sends them with the app shell, its files and the API", async () => {
  const webDist = path.join(ctx.dir, "web-dist");
  mkdirSync(webDist);
  writeFileSync(path.join(webDist, "index.html"), "<html>shell</html>");
  writeFileSync(path.join(webDist, "app.js"), "console.log(1)");
  const app = createApp({
    db: ctx.db,
    logger: silentLogger,
    storage: ctx.storage,
    maxUploadSizeBytes: 1024,
    auth: { cookieSecure: false },
    webDistDir: webDist,
  });

  for (const url of ["/", "/projects/abc", "/app.js", "/api/health"]) {
    const { headers } = await request(app).get(url).expect(200);
    expect(headers["x-content-type-options"], url).toBe("nosniff");
    expect(headers["referrer-policy"], url).toBe("same-origin");
    const policy = headers["content-security-policy"];
    expect(policy, url).toContain("default-src 'self'");
    expect(policy, url).toContain("script-src 'self';");
    expect(policy, url).toContain("frame-ancestors 'self'");
    // The app is served over plain HTTP on a home network.
    expect(policy, url).not.toContain("upgrade-insecure-requests");
    expect(headers["strict-transport-security"], url).toBeUndefined();
  }
});
