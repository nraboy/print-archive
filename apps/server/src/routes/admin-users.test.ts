import { existsSync } from "node:fs";
import request from "supertest";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  UNCATEGORIZED_ID,
  usersListResponseSchema,
} from "@print-archive/shared";
import { binaryStl } from "../../test/fixtures";
import {
  createTestContext,
  loginAgent,
  registerAgent,
  type TestContext,
} from "../../test/helpers";

let ctx: TestContext;
let admin: Awaited<ReturnType<typeof registerAgent>>;
let member: Awaited<ReturnType<typeof registerAgent>>;

beforeEach(async () => {
  ctx = await createTestContext();
  admin = await registerAgent(ctx.app, "Nic", "password1");
  member = await registerAgent(ctx.app, "partner", "password1");
});

afterEach(async () => {
  await ctx.cleanup();
});

describe("access control", () => {
  it("rejects anonymous users and standard users", async () => {
    await request(ctx.app).get("/api/admin/users").expect(401);
    await member.agent.get("/api/admin/users").expect(403);
  });
});

describe("GET /api/admin/users", () => {
  it("lists users oldest first", async () => {
    const res = await admin.agent.get("/api/admin/users").expect(200);
    const { users } = usersListResponseSchema.parse(res.body);
    expect(users.map((u) => [u.username, u.role, u.projectCount])).toEqual([
      ["Nic", "admin", 0],
      ["partner", "user", 0],
    ]);
  });
});

describe("POST /api/admin/users", () => {
  it("creates a standard user who can log in", async () => {
    const res = await admin.agent
      .post("/api/admin/users")
      .send({ username: "Kid", password: "password9" })
      .expect(201);
    expect(res.body.user).toMatchObject({ username: "Kid", role: "user" });
    await loginAgent(ctx.app, "kid", "password9");
  });

  it("rejects duplicate usernames", async () => {
    await admin.agent
      .post("/api/admin/users")
      .send({ username: "PARTNER", password: "password9" })
      .expect(409);
  });

  it("does not create an admin even on an empty database", async () => {
    await ctx.db.user.deleteMany({ where: { role: "USER" } });
    await admin.agent
      .post("/api/admin/users")
      .send({ username: "another", password: "password9" })
      .expect(201);
    expect(await ctx.db.user.count({ where: { role: "ADMIN" } })).toBe(1);
  });
});

describe("POST /api/admin/users/:id/password", () => {
  it("resets the password and logs the user out everywhere", async () => {
    const id = member.user.user.id;
    await admin.agent
      .post(`/api/admin/users/${id}/password`)
      .send({ newPassword: "newpass1" })
      .expect(204);

    await member.agent.get("/api/auth/me").expect(401);
    await member.agent.get("/api/auth/me").expect(401);
    await loginAgent(ctx.app, "partner", "newpass1");
  });

  it("returns 404 for an unknown user", async () => {
    await admin.agent
      .post("/api/admin/users/nope/password")
      .send({ newPassword: "newpass1" })
      .expect(404);
  });
});

describe("DELETE /api/admin/users/:id", () => {
  it("deletes the user and revokes their sessions immediately", async () => {
    await admin.agent
      .delete(`/api/admin/users/${member.user.user.id}`)
      .expect(204);
    await member.agent.get("/api/auth/me").expect(401);
    expect(
      await ctx.db.session.count({ where: { userId: member.user.user.id } }),
    ).toBe(0);
    await request(ctx.app)
      .post("/api/auth/login")
      .send({ username: "partner", password: "password1" })
      .expect(401);
  });

  it("refuses to delete the admin", async () => {
    const res = await admin.agent
      .delete(`/api/admin/users/${admin.user.user.id}`)
      .expect(400);
    expect(res.body.error.message).toBe("The admin account can't be deleted");
  });
});

describe("deleting a user who owns projects", () => {
  async function memberProject(title: string): Promise<string> {
    const res = await member.agent
      .post("/api/projects")
      .field("data", JSON.stringify({ title, categoryId: UNCATEGORIZED_ID }))
      .attach("files", binaryStl(), "part.stl")
      .expect(201);
    return res.body.project.id as string;
  }

  it("requires a choice when the user has projects", async () => {
    await memberProject("Hook");
    const res = await admin.agent
      .delete(`/api/admin/users/${member.user.user.id}`)
      .expect(400);
    expect(res.body.error.message).toMatch(/absorb or delete/);
  });

  it("absorbs the projects into the admin's account", async () => {
    const id = await memberProject("Hook");
    await admin.agent
      .delete(`/api/admin/users/${member.user.user.id}?projects=absorb`)
      .expect(204);
    const project = await request(ctx.app)
      .get(`/api/projects/${id}`)
      .expect(200);
    expect(project.body.project.owner.username).toBe("Nic");
    expect(existsSync(ctx.storage.projectDir(id))).toBe(true);
  });

  it("deletes the projects and their files", async () => {
    const id = await memberProject("Hook");
    await admin.agent
      .delete(`/api/admin/users/${member.user.user.id}?projects=delete`)
      .expect(204);
    await request(ctx.app).get(`/api/projects/${id}`).expect(404);
    expect(existsSync(ctx.storage.projectDir(id))).toBe(false);
  });
});

describe("POST /api/admin/users/sessions/revoke-all", () => {
  const revoke = "/api/admin/users/sessions/revoke-all";

  it("ends every session but the one asking", async () => {
    const elsewhere = await loginAgent(ctx.app, "Nic", "password1");

    await admin.agent.post(revoke).expect(204);

    await admin.agent.get("/api/auth/me").expect(200);
    await elsewhere.get("/api/auth/me").expect(401);
    await member.agent.get("/api/auth/me").expect(401);
    expect(await ctx.db.session.count()).toBe(1);
  });

  it("is for the admin only", async () => {
    await request(ctx.app).post(revoke).expect(401);
    await member.agent.post(revoke).expect(403);
    expect(await ctx.db.session.count()).toBe(2);
  });
});
