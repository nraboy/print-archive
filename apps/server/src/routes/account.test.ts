import { sessionListResponseSchema } from "@print-archive/shared";
import request from "supertest";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  createTestContext,
  loginAgent,
  registerAgent,
  type TestContext,
} from "../../test/helpers";

let ctx: TestContext;

beforeEach(async () => {
  ctx = await createTestContext();
});

afterEach(async () => {
  await ctx.cleanup();
});

describe("POST /api/account/password", () => {
  it("changes the password, keeps this session and logs out other devices", async () => {
    const { agent: laptop } = await registerAgent(ctx.app, "nic", "password1");
    const phone = await loginAgent(ctx.app, "nic", "password1");

    await laptop
      .post("/api/account/password")
      .send({ currentPassword: "password1", newPassword: "password2" })
      .expect(204);

    await laptop.get("/api/auth/me").expect(200);
    await phone.get("/api/auth/me").expect(401);
    await phone.get("/api/auth/me").expect(401);

    await loginAgent(ctx.app, "nic", "password2");
  });

  it("rejects a wrong current password", async () => {
    const { agent } = await registerAgent(ctx.app, "nic", "password1");
    const res = await agent
      .post("/api/account/password")
      .send({ currentPassword: "wrong!", newPassword: "password2" })
      .expect(400);
    expect(res.body.error.message).toBe("Current password is incorrect");
  });

  it("validates the new password", async () => {
    const { agent } = await registerAgent(ctx.app, "nic", "password1");
    await agent
      .post("/api/account/password")
      .send({ currentPassword: "password1", newPassword: "123" })
      .expect(400);
  });

  it("requires login", async () => {
    const { agent } = await registerAgent(ctx.app, "nic");
    await agent.post("/api/auth/logout").expect(204);
    await agent
      .post("/api/account/password")
      .send({ currentPassword: "password1", newPassword: "password2" })
      .expect(401);
  });
});

describe("POST /api/account/sessions/revoke-others", () => {
  const revoke = "/api/account/sessions/revoke-others";

  it("ends the user's other sessions and nobody else's", async () => {
    const { agent: laptop } = await registerAgent(ctx.app, "nic", "password1");
    const phone = await loginAgent(ctx.app, "nic", "password1");
    const { agent: partner } = await registerAgent(ctx.app, "partner");

    await laptop.post(revoke).expect(204);

    await laptop.get("/api/auth/me").expect(200);
    await phone.get("/api/auth/me").expect(401);
    await partner.get("/api/auth/me").expect(200);
  });

  it("requires login", async () => {
    await registerAgent(ctx.app, "nic");
    const { agent: visitor } = await registerAgent(ctx.app, "partner");
    await visitor.post("/api/auth/logout").expect(204);

    await visitor.post(revoke).expect(401);
    expect(await ctx.db.session.count()).toBe(1);
  });
});

const IPHONE =
  "Mozilla/5.0 (iPhone; CPU iPhone OS 18_6 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.6 Mobile/15E148 Safari/604.1";
const WINDOWS =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Safari/537.36";

async function loginFrom(userAgent: string, username = "nic") {
  const agent = request.agent(ctx.app);
  await agent
    .post("/api/auth/login")
    .set("User-Agent", userAgent)
    .send({ username, password: "password1" })
    .expect(200);
  return agent;
}

async function listSessions(agent: ReturnType<typeof request.agent>) {
  const res = await agent.get("/api/account/sessions").expect(200);
  return sessionListResponseSchema.parse(res.body).sessions;
}

describe("GET /api/account/sessions", () => {
  it("lists only your own live sessions with their devices", async () => {
    await registerAgent(ctx.app, "nic");
    await registerAgent(ctx.app, "partner");
    await ctx.db.session.deleteMany();
    const phone = await loginFrom(IPHONE);
    await loginFrom(WINDOWS);
    await loginFrom(WINDOWS, "partner");
    await loginFrom("expired");
    await ctx.db.session.updateMany({
      where: { userAgent: "expired" },
      data: { expiresAt: new Date(Date.now() - 1000) },
    });

    const sessions = await listSessions(phone);
    expect(sessions).toHaveLength(2);
    expect(sessions.find((s) => s.current)).toMatchObject({
      browser: "Safari",
      platform: "iPhone",
      deviceType: "phone",
      ipAddress: "127.0.0.1",
    });
    expect(sessions.find((s) => !s.current)).toMatchObject({
      browser: "Chrome",
      platform: "Windows",
    });
    expect(JSON.stringify(sessions)).not.toContain("tokenHash");
  });

  it("fills in an older session's device when it is renewed", async () => {
    const { agent } = await registerAgent(ctx.app, "nic");
    await ctx.db.session.updateMany({
      data: {
        userAgent: null,
        ipAddress: null,
        lastUsedAt: new Date(Date.now() - 2 * 24 * 60 * 60 * 1000),
      },
    });

    await agent.get("/api/auth/me").set("User-Agent", IPHONE).expect(200);

    const [session] = await listSessions(agent);
    expect(session).toMatchObject({
      platform: "iPhone",
      ipAddress: "127.0.0.1",
    });
  });

  it("requires login", async () => {
    await request(ctx.app).get("/api/account/sessions").expect(401);
  });
});

describe("DELETE /api/account/sessions/:sessionId", () => {
  const url = (id: string) => `/api/account/sessions/${id}`;

  it("ends just that session", async () => {
    const { agent: laptop } = await registerAgent(ctx.app, "nic", "password1");
    const phone = await loginFrom(IPHONE);
    const desktop = await loginFrom(WINDOWS);
    const target = (await listSessions(laptop)).find(
      (s) => s.platform === "iPhone",
    )!;

    await laptop.delete(url(target.id)).expect(204);

    await phone.get("/api/auth/me").expect(401);
    await laptop.get("/api/auth/me").expect(200);
    await desktop.get("/api/auth/me").expect(200);
    await laptop.delete(url(target.id)).expect(404);
  });

  it("can't end someone else's session, even as admin", async () => {
    const { agent: admin } = await registerAgent(ctx.app, "nic");
    const { agent: partner } = await registerAgent(ctx.app, "partner");
    const [theirs] = await listSessions(partner);

    await admin.delete(url(theirs!.id)).expect(404);
    await partner.get("/api/auth/me").expect(200);
  });

  it("leaves the current session to log out", async () => {
    const { agent } = await registerAgent(ctx.app, "nic");
    const [current] = await listSessions(agent);
    await agent.delete(url(current!.id)).expect(400);
    await agent.get("/api/auth/me").expect(200);
  });

  it("requires login", async () => {
    await request(ctx.app).delete(url("any")).expect(401);
  });
});
