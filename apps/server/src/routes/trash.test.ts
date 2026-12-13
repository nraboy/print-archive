import { existsSync } from "node:fs";
import request from "supertest";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  adminStatsSchema,
  categoryListResponseSchema,
  collectionListResponseSchema,
  collectionResponseSchema,
  dashboardSchema,
  libraryCheckSchema,
  ownerListResponseSchema,
  projectListResponseSchema,
  projectResponseSchema,
  relatedProjectsResponseSchema,
  trashListResponseSchema,
  UNCATEGORIZED_ID,
  usersListResponseSchema,
  type Project,
} from "@print-archive/shared";
import { binaryStl, photo, png, unzip } from "../../test/fixtures";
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
  agent: Agent = member.agent,
): Promise<Project> {
  const res = await agent
    .post("/api/projects")
    .field(
      "data",
      JSON.stringify({ title, categoryId: UNCATEGORIZED_ID, tags: ["desk"] }),
    )
    .attach("files", binaryStl(), "base.stl")
    .expect(201);
  return projectResponseSchema.parse(res.body).project;
}

async function trash(project: Project, agent: Agent = member.agent) {
  await agent.delete(`/api/projects/${project.id}`).expect(204);
}

async function listTrash(agent: Agent = member.agent, path = "/api/trash") {
  const res = await agent.get(path).expect(200);
  return trashListResponseSchema.parse(res.body);
}

async function gridTitles(query = "") {
  const res = await request(ctx.app).get(`/api/projects${query}`).expect(200);
  return projectListResponseSchema.parse(res.body).projects.map((p) => p.title);
}

async function saveToCollection(projects: Project[]): Promise<string> {
  const res = await other.agent
    .post("/api/collections")
    .send({ name: "Favorites" })
    .expect(201);
  const { id } = collectionResponseSchema.parse(res.body).collection;
  for (const project of projects) {
    await other.agent
      .put(`/api/collections/${id}/projects/${project.id}`)
      .expect(200);
  }
  return id;
}

async function collection(id: string) {
  const res = await other.agent.get(`/api/collections/${id}`).expect(200);
  return collectionResponseSchema.parse(res.body).collection;
}

async function download(path: string): Promise<Buffer> {
  const res = await admin.agent
    .get(path)
    .buffer(true)
    .parse((response, done) => {
      const chunks: Buffer[] = [];
      response.on("data", (chunk: Buffer) => chunks.push(chunk));
      response.on("end", () => done(null, Buffer.concat(chunks)));
    })
    .expect(200);
  return res.body as Buffer;
}

describe("a trashed project", () => {
  let gone: Project;
  let kept: Project;
  let collectionId: string;

  beforeEach(async () => {
    gone = await createProject("Gone");
    kept = await createProject("Kept", other.agent);
    collectionId = await saveToCollection([gone, kept]);
    await trash(gone);
  });

  it("is left out of the grid, search, categories, owners and related", async () => {
    expect(await gridTitles()).toEqual(["Kept"]);
    expect(await gridTitles("?q=gone")).toEqual([]);
    expect(await gridTitles("?owner=partner")).toEqual([]);

    const categories = categoryListResponseSchema.parse(
      (await request(ctx.app).get("/api/categories")).body,
    ).categories;
    expect(
      categories.find((c) => c.id === UNCATEGORIZED_ID)?.projectCount,
    ).toBe(1);

    const { owners } = ownerListResponseSchema.parse(
      (await request(ctx.app).get("/api/owners")).body,
    );
    expect(owners.map((o) => o.username)).toEqual(["kid"]);

    const related = await request(ctx.app).get(
      `/api/projects/${kept.id}/related`,
    );
    expect(relatedProjectsResponseSchema.parse(related.body).projects).toEqual(
      [],
    );
  });

  it("can't be viewed, downloaded or changed, by anyone", async () => {
    const version = gone.sourceFiles[0]!.versions[0]!.id;
    for (const path of [
      `/api/projects/${gone.id}`,
      `/api/projects/${gone.id}/related`,
      `/api/projects/${gone.id}/download`,
      `/api/files/${version}/download`,
    ]) {
      expect((await member.agent.get(path)).status, path).toBe(404);
    }
    for (const agent of [member.agent, admin.agent]) {
      await agent
        .patch(`/api/projects/${gone.id}`)
        .send({ title: "New", categoryId: UNCATEGORIZED_ID })
        .expect(404);
    }
    await member.agent
      .post(`/api/projects/${gone.id}/sources`)
      .attach("files", binaryStl(), "more.stl")
      .expect(404);
    await member.agent
      .put(`/api/files/${version}/thumbnail`)
      .set("Content-Type", "image/png")
      .send(png())
      .expect(404);
    await other.agent
      .put(`/api/collections/${collectionId}/projects/${gone.id}`)
      .expect(404);
  });

  it("is hidden from its collection, which shows it again on restore", async () => {
    const hidden = await collection(collectionId);
    expect(hidden.projects.map((p) => p.title)).toEqual(["Kept"]);
    expect(hidden.projectCount).toBe(1);
    const list = collectionListResponseSchema.parse(
      (await other.agent.get("/api/collections")).body,
    );
    expect(list.collections[0]?.projectCount).toBe(1);

    await member.agent.post(`/api/trash/${gone.id}/restore`).expect(204);
    const restored = await collection(collectionId);
    expect(restored.projects.map((p) => p.title).sort()).toEqual([
      "Gone",
      "Kept",
    ]);
  });

  it("is left out of dashboards, admin stats and the export", async () => {
    const dashboard = dashboardSchema.parse(
      (await member.agent.get("/api/dashboard")).body,
    );
    expect(dashboard).toMatchObject({
      projects: 0,
      files: 0,
      storageBytes: 0,
      newestProjects: [],
      latestUploads: [],
      largestProjects: [],
    });
    const saver = dashboardSchema.parse(
      (await other.agent.get("/api/dashboard")).body,
    );
    expect(saver.recentlySaved.map((p) => p.title)).toEqual(["Kept"]);

    const stats = adminStatsSchema.parse(
      (await admin.agent.get("/api/admin/stats")).body,
    );
    expect(stats).toMatchObject({ projects: 1, files: 1, fileVersions: 1 });
    expect(stats.largestProjects.map((p) => p.title)).toEqual(["Kept"]);
    expect(stats.trash).toEqual({
      projects: 1,
      bytes: binaryStl().length,
    });

    const files = [
      ...(await unzip(await download("/api/admin/export"))).keys(),
    ];
    expect(files.some((name) => name.includes("Gone"))).toBe(false);
    expect(files.some((name) => name.includes("Kept"))).toBe(true);
  });

  it("isn't reported by the library check, unless a file is missing", async () => {
    const check = async () =>
      libraryCheckSchema.parse(
        (await admin.agent.get("/api/admin/library-check")).body,
      );
    expect(await check()).toEqual({
      missing: [],
      untracked: [],
      partials: [],
    });

    await ctx.storage.removeProject(gone.id);
    expect((await check()).missing[0]?.project).toEqual({
      id: gone.id,
      title: "Gone",
      trashed: true,
    });
  });
});

describe("the trash", () => {
  it("lists your own projects with sizes, and everyone's for the admin", async () => {
    const first = await createProject("First");
    const second = await createProject("Second", other.agent);
    await trash(first);
    await trash(second, other.agent);

    const mine = await listTrash();
    expect(mine.projects).toMatchObject([
      {
        id: first.id,
        title: "First",
        owner: { username: "partner" },
        bytes: binaryStl().length,
      },
    ]);
    expect(mine.totalBytes).toBe(binaryStl().length);

    const all = await listTrash(admin.agent, "/api/admin/trash");
    expect(all.projects.map((p) => p.title)).toEqual(["Second", "First"]);
    expect(all.totalBytes).toBe(2 * binaryStl().length);
    // The admin's own trash is only their own.
    expect((await listTrash(admin.agent)).projects).toEqual([]);

    await member.agent.get("/api/admin/trash").expect(403);
    await member.agent.delete("/api/admin/trash").expect(403);
    await request(ctx.app).get("/api/trash").expect(401);
  });

  it("still serves a trashed project's thumbnail and photos", async () => {
    const project = await createProject("Pictured");
    const version = project.sourceFiles[0]!.versions[0]!.id;
    await member.agent
      .put(`/api/files/${version}/thumbnail`)
      .set("Content-Type", "image/png")
      .send(png())
      .expect(200);
    const added = await member.agent
      .post(`/api/projects/${project.id}/photos`)
      .field("data", "{}")
      .attach("file", await photo(800, 600), "print.jpg")
      .expect(201);
    const [picture] = projectResponseSchema.parse(added.body).project.photos;
    await trash(project);

    const [listed] = (await listTrash()).projects;
    await request(ctx.app).get(listed!.thumbnailUrl!).expect(200);
    await request(ctx.app).get(picture!.smallUrl).expect(200);
    await request(ctx.app).get(`/api/files/${version}/thumb.png`).expect(200);
  });

  it("puts a restored project back where it was", async () => {
    const older = await createProject("Older");
    await createProject("Newer");
    await trash(older);
    await member.agent.post(`/api/trash/${older.id}/restore`).expect(204);

    expect(await gridTitles()).toEqual(["Newer", "Older"]);
    await request(ctx.app).get(`/api/projects/${older.id}`).expect(200);
    expect((await listTrash()).projects).toEqual([]);
  });

  it("lets only the owner or the admin restore and delete", async () => {
    const first = await createProject("First");
    const second = await createProject("Second");
    await trash(first);
    await trash(second, admin.agent);

    await other.agent.post(`/api/trash/${first.id}/restore`).expect(404);
    await other.agent.delete(`/api/trash/${first.id}`).expect(404);
    await request(ctx.app).post(`/api/trash/${first.id}/restore`).expect(401);

    await admin.agent.post(`/api/trash/${first.id}/restore`).expect(204);
    // The owner decides about a project the admin trashed.
    await member.agent.delete(`/api/trash/${second.id}`).expect(204);
    expect(existsSync(ctx.storage.projectDir(second.id))).toBe(false);
    expect(await ctx.db.project.count()).toBe(1);
  });

  it("can't delete or restore a project that isn't in it", async () => {
    const project = await createProject("Live");
    await member.agent.delete(`/api/trash/${project.id}`).expect(404);
    await member.agent.post(`/api/trash/${project.id}/restore`).expect(404);
    expect(existsSync(ctx.storage.projectDir(project.id))).toBe(true);
  });

  it("is emptied for one user, or for everyone by the admin", async () => {
    const live = await createProject("Live");
    const mine = await createProject("Mine");
    const theirs = await createProject("Theirs", other.agent);
    await trash(mine);
    await trash(theirs, other.agent);

    await member.agent.delete("/api/trash").expect(204);
    expect(existsSync(ctx.storage.projectDir(mine.id))).toBe(false);
    expect((await listTrash(other.agent)).projects).toHaveLength(1);

    await admin.agent.delete("/api/admin/trash").expect(204);
    expect(existsSync(ctx.storage.projectDir(theirs.id))).toBe(false);
    expect(existsSync(ctx.storage.projectDir(live.id))).toBe(true);
    expect(await ctx.db.project.count()).toBe(1);
  });

  it("moves to the admin when its owner is absorbed", async () => {
    const project = await createProject("Kept for later");
    await trash(project);

    const { users } = usersListResponseSchema.parse(
      (await admin.agent.get("/api/admin/users")).body,
    );
    expect(users.find((u) => u.username === "partner")).toMatchObject({
      projectCount: 1,
      trashedProjectCount: 1,
    });

    await admin.agent
      .delete(`/api/admin/users/${member.user.user.id}?projects=absorb`)
      .expect(204);
    expect((await listTrash(admin.agent)).projects).toMatchObject([
      { id: project.id, owner: { username: "Nic" } },
    ]);
  });

  it("is deleted along with its owner's projects", async () => {
    const project = await createProject("Going");
    await trash(project);
    await admin.agent
      .delete(`/api/admin/users/${member.user.user.id}?projects=delete`)
      .expect(204);
    expect(await ctx.db.project.count()).toBe(0);
    expect(existsSync(ctx.storage.projectDir(project.id))).toBe(false);
  });
});
