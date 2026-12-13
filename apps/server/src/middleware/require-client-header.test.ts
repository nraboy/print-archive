import request from "supertest";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { CLIENT_HEADER } from "@print-archive/shared";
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

/** The app as served: the test context's own one adds the header. */
const app = () =>
  createApp({
    db: ctx.db,
    logger: silentLogger,
    storage: ctx.storage,
    maxUploadSizeBytes: 1024,
    auth: { cookieSecure: false },
    rateLimits: false,
  });

const account = { username: "nic", password: "password1" };

describe("requests that change something", () => {
  it.each([
    ["post", "/api/auth/register"],
    ["post", "/api/auth/logout"],
    ["put", "/api/files/any/thumbnail"],
    ["patch", "/api/projects/any"],
    ["delete", "/api/projects/any"],
  ] as const)("refuses %s %s without the header", async (method, url) => {
    const res = await request(app())[method](url).send(account);
    expect(res.status).toBe(403);
    expect(res.body.error.message).toContain(CLIENT_HEADER);
    expect(await ctx.db.user.count()).toBe(0);
  });

  it("can't be used to act with someone's cookie", async () => {
    const real = app();
    const res = await request(real)
      .post("/api/auth/register")
      .set(CLIENT_HEADER, "1")
      .send(account)
      .expect(201);
    const cookie = (res.headers["set-cookie"] as unknown as string[])[0]!;

    // What a form on another port of the same host could send.
    await request(real)
      .post("/api/auth/logout")
      .set("Cookie", cookie.split(";")[0]!)
      .type("form")
      .expect(403);
    expect(await ctx.db.session.count()).toBe(1);
  });

  it("allows reading without the header", async () => {
    await request(app()).get("/api/projects").expect(200);
    await request(app()).head("/api/projects").expect(200);
  });
});
