import request from "supertest";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  adminTagListResponseSchema,
  UNCATEGORIZED_ID,
} from "@print-archive/shared";
import { binaryStl } from "../../test/fixtures";
import {
  createTestContext,
  registerAgent,
  type TestContext,
} from "../../test/helpers";

let ctx: TestContext;
let admin: Awaited<ReturnType<typeof registerAgent>>;
let member: Awaited<ReturnType<typeof registerAgent>>;

beforeEach(async () => {
  ctx = await createTestContext();
  admin = await registerAgent(ctx.app, "Nic");
  member = await registerAgent(ctx.app, "partner");
});

afterEach(async () => {
  await ctx.cleanup();
});

async function createProject(title: string, tags: string[]) {
  const res = await member.agent
    .post("/api/projects")
    .field(
      "data",
      JSON.stringify({ title, categoryId: UNCATEGORIZED_ID, tags }),
    )
    .attach("files", binaryStl(), `${title}.stl`)
    .expect(201);
  return res.body.project.id as string;
}

async function listTags() {
  const res = await admin.agent.get("/api/admin/tags").expect(200);
  return adminTagListResponseSchema.parse(res.body).tags;
}

async function tagId(name: string) {
  const tag = (await listTags()).find((t) => t.name === name);
  if (!tag) throw new Error(`No tag "${name}"`);
  return tag.id;
}

async function tagNames() {
  return (await listTags()).map((t) => t.name);
}

async function tagsOf(id: string) {
  const res = await request(ctx.app).get(`/api/projects/${id}`).expect(200);
  return res.body.project.tags as string[];
}

const trash = (id: string) =>
  member.agent.delete(`/api/projects/${id}`).expect(204);
const restore = (id: string) =>
  member.agent.post(`/api/trash/${id}/restore`).expect(204);

describe("admin tags", () => {
  it("is admin-only", async () => {
    await createProject("Boat", ["boat"]);
    const id = await tagId("boat");
    const anonymous = request.agent(ctx.app);

    for (const [agent, status] of [
      [anonymous, 401],
      [member.agent, 403],
    ] as const) {
      await agent.get("/api/admin/tags").expect(status);
      await agent
        .patch(`/api/admin/tags/${id}`)
        .send({ name: "ship" })
        .expect(status);
      await agent.delete(`/api/admin/tags/${id}`).expect(status);
      await agent
        .post("/api/admin/tags/merge")
        .send({ sourceIds: [id], targetId: "other" })
        .expect(status);
      await agent.post("/api/admin/tags/cleanup").expect(status);
    }
    expect(await tagNames()).toEqual(["boat"]);
  });

  it("lists tags by name with live and trashed counts", async () => {
    await createProject("One", ["zeta", "alpha"]);
    await trash(await createProject("Two", ["zeta"]));

    expect(await listTags()).toMatchObject([
      { name: "alpha", projectCount: 1, trashedCount: 0 },
      { name: "zeta", projectCount: 1, trashedCount: 1 },
    ]);
  });

  it("renames a tag, following the tag rules", async () => {
    const project = await createProject("Boat", ["boat", "toy"]);
    const id = await tagId("boat");
    const rename = (name: string, tag = id) =>
      admin.agent.patch(`/api/admin/tags/${tag}`).send({ name });

    await rename("  Big   Boat ").expect(200);
    expect(await tagsOf(project)).toEqual(["big boat", "toy"]);

    await rename("big boat").expect(200);
    await rename("TOY").expect(409);
    await rename("a-b").expect(400);
    await rename("ship", "missing").expect(404);
    expect(await tagsOf(project)).toEqual(["big boat", "toy"]);
  });

  it("merges tags without repeating one on a project", async () => {
    const both = await createProject("Both", ["benchy", "benchies"]);
    const one = await createProject("One", ["benchies"]);
    const trashed = await createProject("Gone", ["boaty"]);
    await trash(trashed);

    const res = await admin.agent
      .post("/api/admin/tags/merge")
      .send({
        sourceIds: [await tagId("benchies"), await tagId("boaty")],
        targetId: await tagId("benchy"),
      })
      .expect(200);
    expect(res.body.tag).toMatchObject({
      name: "benchy",
      projectCount: 2,
      trashedCount: 1,
    });

    expect(await tagNames()).toEqual(["benchy"]);
    expect(await tagsOf(both)).toEqual(["benchy"]);
    expect(await tagsOf(one)).toEqual(["benchy"]);
    await restore(trashed);
    expect(await tagsOf(trashed)).toEqual(["benchy"]);

    const found = await request(ctx.app)
      .get("/api/projects?q=benchy")
      .expect(200);
    expect(found.body.projects).toHaveLength(3);
  });

  it("refuses a merge into itself or with a missing tag", async () => {
    await createProject("Boat", ["boat", "ship"]);
    const boat = await tagId("boat");
    const merge = (sourceIds: string[], targetId: string) =>
      admin.agent.post("/api/admin/tags/merge").send({ sourceIds, targetId });

    await merge([boat], boat).expect(400);
    await merge([], boat).expect(400);
    await merge(["missing"], boat).expect(404);
    await merge([boat], "missing").expect(404);
    expect(await tagNames()).toEqual(["boat", "ship"]);
  });

  it("deletes a tag from live and trashed projects", async () => {
    const live = await createProject("Live", ["old", "keep"]);
    const trashed = await createProject("Gone", ["old"]);
    await trash(trashed);
    const id = await tagId("old");

    await admin.agent.delete(`/api/admin/tags/${id}`).expect(204);
    await admin.agent.delete(`/api/admin/tags/${id}`).expect(404);

    expect(await tagsOf(live)).toEqual(["keep"]);
    await restore(trashed);
    expect(await tagsOf(trashed)).toEqual([]);
  });

  it("cleans up unused tags, keeping those on trashed projects", async () => {
    const edited = await createProject("Edited", ["orphan"]);
    await member.agent
      .patch(`/api/projects/${edited}`)
      .send({ title: "Edited", categoryId: UNCATEGORIZED_ID, tags: [] })
      .expect(200);
    const trashed = await createProject("Gone", ["held"]);
    await trash(trashed);
    // Editing a project never removes a tag by itself.
    expect(await tagNames()).toEqual(["held", "orphan"]);

    const res = await admin.agent.post("/api/admin/tags/cleanup").expect(200);
    expect(res.body).toEqual({ deleted: 1 });
    expect(await tagNames()).toEqual(["held"]);
    await restore(trashed);
    expect(await tagsOf(trashed)).toEqual(["held"]);
  });
});
