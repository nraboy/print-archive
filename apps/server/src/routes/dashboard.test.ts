import request from "supertest";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  dashboardSchema,
  projectResponseSchema,
  UNCATEGORIZED_ID,
} from "@print-archive/shared";
import { bambuThreeMf, binaryStl } from "../../test/fixtures";
import {
  createTestContext,
  registerAgent,
  type TestContext,
} from "../../test/helpers";

type Agent = Awaited<ReturnType<typeof registerAgent>>["agent"];

let ctx: TestContext;
let admin: Agent;
let member: Agent;

beforeEach(async () => {
  ctx = await createTestContext();
  admin = (await registerAgent(ctx.app, "Nic")).agent;
  member = (await registerAgent(ctx.app, "partner")).agent;
});
afterEach(async () => {
  await ctx.cleanup();
});

async function createProject(
  agent: Agent,
  title: string,
  files: { name: string; content: Buffer }[] = [
    { name: "a.stl", content: binaryStl(1) },
  ],
) {
  let req = agent
    .post("/api/projects")
    .field("data", JSON.stringify({ title, categoryId: UNCATEGORIZED_ID }));
  for (const f of files) req = req.attach("files", f.content, f.name);
  const res = await req;
  expect(res.status).toBe(201);
  return projectResponseSchema.parse(res.body).project;
}

async function dashboard(agent: Agent) {
  const res = await agent.get("/api/dashboard");
  expect(res.status).toBe(200);
  return dashboardSchema.parse(res.body);
}

async function save(agent: Agent, name: string, projectIds: string[]) {
  const res = await agent.post("/api/collections").send({ name });
  const { id } = (res.body as { collection: { id: string } }).collection;
  for (const projectId of projectIds) {
    const added = await agent.put(
      `/api/collections/${id}/projects/${projectId}`,
    );
    expect(added.status).toBe(200);
  }
}

describe("dashboard", () => {
  it("needs a login", async () => {
    await request(ctx.app).get("/api/dashboard").expect(401);
  });

  it("is empty for a new user, whatever others have", async () => {
    const other = await createProject(admin, "Not yours");
    await save(admin, "Private", [other.id]);
    expect(await dashboard(member)).toEqual({
      projects: 0,
      files: 0,
      storageBytes: 0,
      collections: 0,
      newestProjects: [],
      latestUploads: [],
      largestProjects: [],
      recentlySaved: [],
    });
  });

  it("counts and lists only the user's own projects, the admin's included", async () => {
    const small = await createProject(member, "Small");
    const threeMf = await bambuThreeMf();
    const big = await createProject(member, "Big", [
      { name: "b.stl", content: binaryStl(500) },
      { name: "b.3mf", content: threeMf },
    ]);
    await createProject(admin, "Admin's");
    // A new version of the older project is the latest upload.
    await member
      .post(
        `/api/projects/${small.id}/sources/${small.sourceFiles[0]!.id}/versions`,
      )
      .attach("file", binaryStl(2), "a.stl")
      .expect(201);

    const mine = await dashboard(member);
    const stlBytes = (n: number) => 84 + 50 * n;
    const bigBytes = stlBytes(500) + threeMf.length;
    const smallBytes = stlBytes(1) + stlBytes(2);
    expect(mine).toMatchObject({
      projects: 2,
      files: 3,
      storageBytes: bigBytes + smallBytes,
      largestProjects: [
        { id: big.id, title: "Big", bytes: bigBytes },
        { id: small.id, title: "Small", bytes: smallBytes },
      ],
    });
    expect(mine.newestProjects.map((p) => p.title)).toEqual(["Big", "Small"]);
    expect(mine.latestUploads).toHaveLength(4);
    expect(mine.latestUploads[0]).toMatchObject({
      name: "a.stl",
      kind: "stl",
      version: 2,
      project: { id: small.id, title: "Small" },
    });
    expect(mine.latestUploads.map((u) => u.kind)).toContain("3mf");

    const admins = await dashboard(admin);
    expect(admins.projects).toBe(1);
    expect(admins.newestProjects.map((p) => p.title)).toEqual(["Admin's"]);
  });

  it("lists recently saved projects once, newest first", async () => {
    const one = await createProject(admin, "One");
    const two = await createProject(admin, "Two");
    await save(member, "First", [one.id, two.id]);
    await save(member, "Second", [one.id]);
    const { collections, recentlySaved } = await dashboard(member);
    expect(collections).toBe(2);
    expect(recentlySaved.map((p) => p.title)).toEqual(["One", "Two"]);
  });

  it("adds up more than 2 GB", async () => {
    await createProject(member, "Huge", [
      { name: "a.stl", content: binaryStl(1) },
      { name: "b.stl", content: binaryStl(1) },
    ]);
    await ctx.db.sourceFileVersion.updateMany({
      data: { sizeBytes: 1_500_000_000 },
    });
    const mine = await dashboard(member);
    expect(mine.storageBytes).toBe(3_000_000_000);
    expect(mine.largestProjects[0]!.bytes).toBe(3_000_000_000);
  });
});
