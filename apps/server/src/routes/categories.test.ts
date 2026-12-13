import request from "supertest";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  BUILT_IN_CATEGORY_IDS,
  categoryListResponseSchema,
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

async function list() {
  const res = await request(ctx.app).get("/api/categories").expect(200);
  return categoryListResponseSchema.parse(res.body).categories;
}

describe("categories", () => {
  it("starts with the starter categories and built-in Uncategorized", async () => {
    const categories = await list();
    expect(categories.map((c) => c.name)).toEqual([
      "3D Printing",
      "Art",
      "Education",
      "Fashion",
      "Household",
      "Miniatures",
      "Tools",
      "Toys & Games",
      "Uncategorized",
    ]);
    // All built in, and the seeded ids match the ones the app protects.
    expect(categories.every((c) => c.builtIn)).toBe(true);
    expect(new Set(categories.map((c) => c.id))).toEqual(BUILT_IN_CATEGORY_IDS);
  });

  it("lets the admin create and rename categories, case-insensitively unique", async () => {
    const created = await admin.agent
      .post("/api/admin/categories")
      .send({ name: "Kitchen" })
      .expect(201);
    await admin.agent
      .post("/api/admin/categories")
      .send({ name: "KITCHEN" })
      .expect(409);
    await admin.agent
      .patch(`/api/admin/categories/${created.body.category.id}`)
      .send({ name: "Kitchen & Dining" })
      .expect(200);
    const names = (await list()).map((c) => c.name);
    expect(names).toContain("Kitchen & Dining");
    expect(names).not.toContain("Kitchen");
  });

  it("is admin-only", async () => {
    await member.agent
      .post("/api/admin/categories")
      .send({ name: "Mine" })
      .expect(403);
    await request(ctx.app)
      .post("/api/admin/categories")
      .send({ name: "Mine" })
      .expect(401);
  });

  it("protects the built-in categories", async () => {
    for (const id of BUILT_IN_CATEGORY_IDS) {
      await admin.agent
        .patch(`/api/admin/categories/${id}`)
        .send({ name: "Misc" })
        .expect(400);
      await admin.agent.delete(`/api/admin/categories/${id}`).expect(400);
    }
    expect(await list()).toHaveLength(BUILT_IN_CATEGORY_IDS.size);
  });

  it("moves projects to Uncategorized when their category is deleted", async () => {
    const tools = await admin.agent
      .post("/api/admin/categories")
      .send({ name: "Garage" })
      .expect(201);
    const toolsId = tools.body.category.id as string;

    const project = await member.agent
      .post("/api/projects")
      .field("data", JSON.stringify({ title: "Wrench", categoryId: toolsId }))
      .attach("files", binaryStl(), "wrench.stl")
      .expect(201);
    expect((await list()).find((c) => c.id === toolsId)?.projectCount).toBe(1);

    await admin.agent.delete(`/api/admin/categories/${toolsId}`).expect(204);
    const after = await request(ctx.app)
      .get(`/api/projects/${project.body.project.id}`)
      .expect(200);
    expect(after.body.project.category.id).toBe(UNCATEGORIZED_ID);
  });
});
