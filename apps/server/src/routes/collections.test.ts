import request from "supertest";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  collectionListResponseSchema,
  collectionResponseSchema,
  projectResponseSchema,
  UNCATEGORIZED_ID,
  type Project,
} from "@print-archive/shared";
import { binaryStl, png } from "../../test/fixtures";
import {
  createTestContext,
  registerAgent,
  type TestContext,
} from "../../test/helpers";

let ctx: TestContext;
let admin: Awaited<ReturnType<typeof registerAgent>>;
let member: Awaited<ReturnType<typeof registerAgent>>;
let other: Awaited<ReturnType<typeof registerAgent>>;
type Agent = (typeof member)["agent"];

beforeEach(async () => {
  ctx = await createTestContext();
  admin = await registerAgent(ctx.app, "Nic");
  member = await registerAgent(ctx.app, "partner");
  other = await registerAgent(ctx.app, "kid");
});
afterEach(async () => {
  await ctx.cleanup();
});

async function createProject(
  title: string,
  {
    agent = admin.agent,
    thumbnail = false,
  }: { agent?: Agent; thumbnail?: boolean } = {},
): Promise<Project> {
  const res = await agent
    .post("/api/projects")
    .field("data", JSON.stringify({ title, categoryId: UNCATEGORIZED_ID }))
    .attach("files", binaryStl(), `${title}.stl`);
  expect(res.status).toBe(201);
  const project = projectResponseSchema.parse(res.body).project;
  if (!thumbnail) return project;
  const versionId = project.sourceFiles[0]!.versions[0]!.id;
  await agent
    .put(`/api/files/${versionId}/thumbnail`)
    .set("Content-Type", "image/png")
    .send(png())
    .expect(200);
  return projectResponseSchema.parse(
    (await request(ctx.app).get(`/api/projects/${project.id}`)).body,
  ).project;
}

async function createCollection(
  name: string,
  agent: Agent = member.agent,
  description?: string,
) {
  const res = await agent
    .post("/api/collections")
    .send({ name, ...(description !== undefined && { description }) });
  expect(res.status).toBe(201);
  return collectionResponseSchema.parse(res.body).collection;
}

async function add(
  collectionId: string,
  projectId: string,
  agent = member.agent,
) {
  return agent.put(`/api/collections/${collectionId}/projects/${projectId}`);
}

describe("collections", () => {
  it("creates, renames and deletes a collection, validating the fields", async () => {
    const created = await createCollection(
      "  Gifts  ",
      member.agent,
      "For **birthdays**",
    );
    expect(created).toMatchObject({
      name: "Gifts",
      description: "For **birthdays**",
      projectCount: 0,
      coverUrl: null,
      projects: [],
    });

    const renamed = await member.agent
      .patch(`/api/collections/${created.id}`)
      .send({ name: "Presents", description: "" });
    expect(renamed.status).toBe(200);
    expect(collectionResponseSchema.parse(renamed.body).collection.name).toBe(
      "Presents",
    );

    expect(
      (await member.agent.post("/api/collections").send({ name: " " })).status,
    ).toBe(400);
    expect(
      (
        await member.agent
          .post("/api/collections")
          .send({ name: "x".repeat(101) })
      ).status,
    ).toBe(400);
    expect(
      (
        await member.agent
          .post("/api/collections")
          .send({ name: "ok", description: "x".repeat(10_001) })
      ).status,
    ).toBe(400);

    expect(
      (await member.agent.delete(`/api/collections/${created.id}`)).status,
    ).toBe(204);
    expect(
      (await member.agent.get(`/api/collections/${created.id}`)).status,
    ).toBe(404);
  });

  it("is private to its owner", async () => {
    const mine = await createCollection("Mine");
    const project = await createProject("Clip");
    expect((await request(ctx.app).get("/api/collections")).status).toBe(401);
    expect(
      (await request(ctx.app).post("/api/collections").send({ name: "x" }))
        .status,
    ).toBe(401);
    for (const agent of [other.agent, admin.agent]) {
      expect((await agent.get(`/api/collections/${mine.id}`)).status).toBe(404);
      expect(
        (await agent.patch(`/api/collections/${mine.id}`).send({ name: "x" }))
          .status,
      ).toBe(404);
      expect((await agent.delete(`/api/collections/${mine.id}`)).status).toBe(
        404,
      );
      expect((await add(mine.id, project.id, agent)).status).toBe(404);
      const list = collectionListResponseSchema.parse(
        (await agent.get("/api/collections")).body,
      );
      expect(list.collections).toEqual([]);
    }
  });

  it("adds projects from anyone, newest first, and removes them", async () => {
    const collection = await createCollection("Favorites");
    const a = await createProject("Alpha");
    const b = await createProject("Bravo", { agent: other.agent });
    const ownProject = await createProject("Charlie", { agent: member.agent });

    for (const project of [a, b, ownProject]) {
      expect((await add(collection.id, project.id)).status).toBe(200);
      await new Promise((resolve) => setTimeout(resolve, 5));
    }
    // Re-adding is harmless and keeps the original date.
    const again = await add(collection.id, a.id);
    const listed = collectionResponseSchema.parse(again.body).collection;
    expect(listed.projects.map((p) => p.title)).toEqual([
      "Charlie",
      "Bravo",
      "Alpha",
    ]);
    expect(listed.projectCount).toBe(3);
    expect(listed.projects[1]!.owner.username).toBe("kid");

    const removed = await member.agent.delete(
      `/api/collections/${collection.id}/projects/${b.id}`,
    );
    expect(
      collectionResponseSchema
        .parse(removed.body)
        .collection.projects.map((p) => p.title),
    ).toEqual(["Charlie", "Alpha"]);

    expect((await add(collection.id, "nope")).status).toBe(404);
  });

  it("lists my collections alphabetically, flagging which hold a project", async () => {
    const project = await createProject("Alpha");
    const zebra = await createCollection("zebra");
    await createCollection("Apple");
    await add(zebra.id, project.id);
    await createCollection("Theirs", other.agent);

    const res = await member.agent.get(
      `/api/collections?projectId=${project.id}`,
    );
    const { collections } = collectionListResponseSchema.parse(res.body);
    expect(
      collections.map((c) => [c.name, c.containsProject, c.projectCount]),
    ).toEqual([
      ["Apple", false, 0],
      ["zebra", true, 1],
    ]);
    const plain = collectionListResponseSchema.parse(
      (await member.agent.get("/api/collections")).body,
    );
    expect(plain.collections[0]!.containsProject).toBeUndefined();
  });

  it("uses a random project's thumbnail as the cover", async () => {
    const collection = await createCollection("Covers");
    const withThumb = await createProject("Pictured", { thumbnail: true });
    const withThumb2 = await createProject("Pictured 2", { thumbnail: true });
    const without = await createProject("Blank");
    await add(collection.id, without.id);
    expect(
      collectionResponseSchema.parse(
        (await member.agent.get(`/api/collections/${collection.id}`)).body,
      ).collection.coverUrl,
    ).toBeNull();

    await add(collection.id, withThumb.id);
    await add(collection.id, withThumb2.id);
    const seen = new Set<string | null>();
    for (let i = 0; i < 30; i++) {
      const { collections } = collectionListResponseSchema.parse(
        (await member.agent.get("/api/collections")).body,
      );
      seen.add(collections[0]!.coverUrl);
    }
    expect(seen).toEqual(
      new Set([withThumb.thumbnailUrl, withThumb2.thumbnailUrl]),
    );
  });

  it("drops deleted projects, and is deleted with its owner", async () => {
    const collection = await createCollection("Mixed");
    const keep = await createProject("Keep");
    const gone = await createProject("Gone");
    await add(collection.id, keep.id);
    await add(collection.id, gone.id);

    expect((await admin.agent.delete(`/api/projects/${gone.id}`)).status).toBe(
      204,
    );
    const after = await member.agent.get(`/api/collections/${collection.id}`);
    expect(
      collectionResponseSchema
        .parse(after.body)
        .collection.projects.map((p) => p.title),
    ).toEqual(["Keep"]);

    // Deleting the collection leaves the project alone.
    await member.agent.delete(`/api/collections/${collection.id}`).expect(204);
    expect(
      (await request(ctx.app).get(`/api/projects/${keep.id}`)).status,
    ).toBe(200);

    // Deleting the user deletes their collections.
    const other2 = await createCollection("Theirs", other.agent);
    await add(other2.id, keep.id, other.agent);
    const users = await admin.agent.get("/api/admin/users");
    const kid = (
      users.body as { users: { id: string; username: string }[] }
    ).users.find((u) => u.username === "kid")!;
    expect(
      (await admin.agent.delete(`/api/admin/users/${kid.id}`)).status,
    ).toBe(204);
    expect(await ctx.db.collection.count({ where: { id: other2.id } })).toBe(0);
    expect(
      await ctx.db.collectionItem.count({ where: { collectionId: other2.id } }),
    ).toBe(0);
  });
});
