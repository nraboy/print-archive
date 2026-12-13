import request from "supertest";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { authUserResponseSchema } from "@print-archive/shared";
import {
  createTestContext,
  loginAgent,
  registerAgent,
  setCookies,
  type TestContext,
} from "../../test/helpers";

let ctx: TestContext;

beforeEach(async () => {
  ctx = await createTestContext();
});

afterEach(async () => {
  await ctx.cleanup();
});

describe("registration", () => {
  it("makes the first user the admin and later users standard users", async () => {
    const first = await registerAgent(ctx.app, "Nic");
    const second = await registerAgent(ctx.app, "partner");
    expect(first.user.user.role).toBe("admin");
    expect(second.user.user.role).toBe("user");
  });

  it("only ever creates one admin, even for simultaneous first registrations", async () => {
    const results = await Promise.all(
      ["alpha", "bravo", "charlie", "delta"].map((username) =>
        request(ctx.app)
          .post("/api/auth/register")
          .send({ username, password: "password1" }),
      ),
    );
    expect(results.every((r) => r.status === 201)).toBe(true);
    expect(await ctx.db.user.count({ where: { role: "ADMIN" } })).toBe(1);
  });

  it("keeps the registered capitalization and rejects case-insensitive duplicates", async () => {
    const { user } = await registerAgent(ctx.app, "Nic");
    expect(user.user).toMatchObject({ username: "Nic" });

    const dup = await request(ctx.app)
      .post("/api/auth/register")
      .send({ username: "nIC", password: "password1" });
    expect(dup.status).toBe(409);
    expect(dup.body.error.message).toBe("That username is taken");
  });

  it("validates the username and password", async () => {
    const res = await request(ctx.app)
      .post("/api/auth/register")
      .send({ username: "a b", password: "123" });
    expect(res.status).toBe(400);
    const paths = (res.body.error.issues as { path: string }[]).map(
      (i) => i.path,
    );
    expect(paths).toEqual(expect.arrayContaining(["username", "password"]));
  });

  it("logs the new user in with one httpOnly cookie lasting a year", async () => {
    const res = await request(ctx.app)
      .post("/api/auth/register")
      .send({ username: "nic", password: "password1" })
      .expect(201);
    authUserResponseSchema.parse(res.body);

    const cookies = setCookies(res.headers);
    expect([...cookies.keys()]).toEqual(["pa_session"]);
    const cookie = cookies.get("pa_session");
    expect(cookie).toMatch(/HttpOnly/);
    expect(cookie).toMatch(/SameSite=Lax/);
    expect(cookie).toMatch(/Path=\/;/);
    expect(cookie).toMatch(/Max-Age=31536000/);
    expect(cookie).not.toMatch(/Secure/);
  });

  it("marks the cookie Secure when configured", async () => {
    const secureCtx = await createTestContext({
      auth: { cookieSecure: true },
    });
    const res = await request(secureCtx.app)
      .post("/api/auth/register")
      .send({ username: "nic", password: "password1" });
    await secureCtx.cleanup();
    expect(setCookies(res.headers).get("pa_session")).toMatch(/Secure/);
  });

  it("stores only a password hash", async () => {
    await registerAgent(ctx.app, "nic", "password1");
    const row = await ctx.db.user.findFirstOrThrow();
    expect(row.passwordHash).not.toContain("password1");
    expect(row.passwordHash).toMatch(/^\$argon2id\$/);
  });
});

describe("login", () => {
  beforeEach(async () => {
    await registerAgent(ctx.app, "Nic", "password1");
  });

  it("logs in case-insensitively and returns the user", async () => {
    const agent = await loginAgent(ctx.app, "NIC", "password1");
    const me = await agent.get("/api/auth/me").expect(200);
    expect(me.body.user).toMatchObject({ username: "Nic", role: "admin" });
  });

  it("rejects a wrong password and an unknown user with the same message", async () => {
    const wrong = await request(ctx.app)
      .post("/api/auth/login")
      .send({ username: "nic", password: "nope-nope" });
    const unknown = await request(ctx.app)
      .post("/api/auth/login")
      .send({ username: "ghost", password: "password1" });
    expect(wrong.status).toBe(401);
    expect(unknown.status).toBe(401);
    expect(wrong.body).toEqual(unknown.body);
  });
});

describe("sessions", () => {
  const DAY = 24 * 60 * 60 * 1000;
  const HOUR = 60 * 60 * 1000;
  const CLEARED = /^pa_session=;.*Expires=Thu, 01 Jan 1970/;

  async function register() {
    const res = await request(ctx.app)
      .post("/api/auth/register")
      .send({ username: "nic", password: "password1" })
      .expect(201);
    return setCookies(res.headers).get("pa_session")!.split(";")[0]!;
  }
  const me = (cookie: string) =>
    request(ctx.app).get("/api/auth/me").set("Cookie", cookie);

  it("requires authentication for /me", async () => {
    await request(ctx.app).get("/api/auth/me").expect(401);
  });

  it("stores only a hash of the token", async () => {
    const token = (await register()).split("=")[1]!;
    const session = await ctx.db.session.findFirstOrThrow();
    expect(session.tokenHash).toMatch(/^[0-9a-f]{64}$/);
    expect(session.tokenHash).not.toContain(token);
  });

  it("treats an unknown token as anonymous and clears the cookie", async () => {
    const res = await me("pa_session=nonsense").expect(401);
    expect(setCookies(res.headers).get("pa_session")).toMatch(CLEARED);
  });

  it("ends an expired session", async () => {
    const cookie = await register();
    await ctx.db.session.updateMany({
      data: { expiresAt: new Date(Date.now() - 1000) },
    });
    const res = await me(cookie).expect(401);
    expect(setCookies(res.headers).get("pa_session")).toMatch(CLEARED);
    expect(await ctx.db.session.count()).toBe(0);
  });

  it("renews a session used again after a day", async () => {
    const cookie = await register();
    await ctx.db.session.updateMany({
      data: {
        lastUsedAt: new Date(Date.now() - 25 * HOUR),
        expiresAt: new Date(Date.now() + 10 * DAY),
      },
    });

    const res = await me(cookie).expect(200);

    const renewed = setCookies(res.headers).get("pa_session");
    expect(renewed?.split(";")[0]).toBe(cookie);
    expect(renewed).toMatch(/Max-Age=31536000/);
    const session = await ctx.db.session.findFirstOrThrow();
    expect(session.expiresAt.getTime()).toBeGreaterThan(Date.now() + 364 * DAY);
    expect(session.lastUsedAt.getTime()).toBeGreaterThan(Date.now() - HOUR);
  });

  it("doesn't write anything for a session renewed today", async () => {
    const cookie = await register();
    const lastUsedAt = new Date(Date.now() - HOUR);
    await ctx.db.session.updateMany({ data: { lastUsedAt } });

    const res = await me(cookie).expect(200);

    expect(res.headers["set-cookie"]).toBeUndefined();
    const session = await ctx.db.session.findFirstOrThrow();
    expect(session.lastUsedAt).toEqual(lastUsedAt);
  });

  it("logs out: deletes the session and clears the cookie", async () => {
    const cookie = await register();
    const res = await request(ctx.app)
      .post("/api/auth/logout")
      .set("Cookie", cookie)
      .expect(204);
    expect(setCookies(res.headers).get("pa_session")).toMatch(CLEARED);
    expect(await ctx.db.session.count()).toBe(0);
    await me(cookie).expect(401);
  });

  it("logs in over a dead cookie", async () => {
    await register();
    const res = await request(ctx.app)
      .post("/api/auth/login")
      .set("Cookie", "pa_session=nonsense")
      .send({ username: "nic", password: "password1" })
      .expect(200);
    // The browser applies these in order, so the new session has to be last.
    const all = res.headers["set-cookie"] as unknown as string[];
    expect(all.at(-1)).toMatch(/^pa_session=[^;]{20,}/);
  });

  it("has no refresh endpoint", async () => {
    await request(ctx.app).post("/api/auth/refresh").expect(404);
  });
});
