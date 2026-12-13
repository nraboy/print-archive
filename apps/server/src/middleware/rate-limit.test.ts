import request from "supertest";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createTestContext, type TestContext } from "../../test/helpers";

let ctx: TestContext;

beforeEach(async () => {
  ctx = await createTestContext({
    rateLimits: {
      loginPerIp: 5,
      loginPerUsername: 3,
      registerPerIp: 2,
      windowMs: 60_000,
    },
  });
  await request(ctx.app)
    .post("/api/auth/register")
    .send({ username: "nic", password: "password1" });
});

afterEach(async () => {
  await ctx.cleanup();
});

const login = (username: string, password: string) =>
  request(ctx.app).post("/api/auth/login").send({ username, password });

describe("login rate limiting", () => {
  it("blocks a username after repeated failures, even with the right password", async () => {
    for (let i = 0; i < 3; i++) {
      expect((await login("nic", "wrong!!")).status).toBe(401);
    }
    const blocked = await login("NIC", "password1");
    expect(blocked.status).toBe(429);
    expect(blocked.body.error.message).toMatch(/Too many attempts/);
  });

  it("doesn't count successful logins against an IP", async () => {
    // More than the limit of 5.
    for (let i = 0; i < 8; i++) {
      expect((await login("nic", "password1")).status).toBe(200);
    }
    expect((await login("a1", "wrong!!")).status).toBe(401);
  });

  it("blocks an IP after too many failures across usernames", async () => {
    for (const name of ["a1", "a2", "a3", "a4"]) {
      expect((await login(name, "wrong!!")).status).toBe(401);
    }
    // 5th request still allowed, 6th blocked.
    expect((await login("a5", "wrong!!")).status).toBe(401);
    expect((await login("a6", "wrong!!")).status).toBe(429);
  });
});

describe("registration rate limiting", () => {
  it("limits registrations per IP", async () => {
    // One registration already happened in beforeEach.
    const second = await request(ctx.app)
      .post("/api/auth/register")
      .send({ username: "two", password: "password1" });
    const third = await request(ctx.app)
      .post("/api/auth/register")
      .send({ username: "three", password: "password1" });
    expect(second.status).toBe(201);
    expect(third.status).toBe(429);
  });
});
