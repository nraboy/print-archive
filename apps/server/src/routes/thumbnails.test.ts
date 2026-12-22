import { existsSync, readFileSync } from "node:fs";
import { rm, writeFile } from "node:fs/promises";
import path from "node:path";
import request from "supertest";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  projectListResponseSchema,
  projectResponseSchema,
  UNCATEGORIZED_ID,
  type Project,
} from "@print-archive/shared";
import { binaryStl, fcstd, png } from "../../test/fixtures";
import {
  createTestContext,
  registerAgent,
  type TestContext,
} from "../../test/helpers";

const samples = path.join(import.meta.dirname, "../../test/samples");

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
  files: { name: string; content: Buffer }[],
  agent: Agent = member.agent,
): Promise<Project> {
  let req = agent
    .post("/api/projects")
    .field(
      "data",
      JSON.stringify({ title: "Desk Organizer", categoryId: UNCATEGORIZED_ID }),
    );
  for (const file of files) req = req.attach("files", file.content, file.name);
  const res = await req;
  expect(res.status).toBe(201);
  return projectResponseSchema.parse(res.body).project;
}

function putThumbnail(agent: Agent, versionId: string, body: Buffer) {
  return agent
    .put(`/api/files/${versionId}/thumbnail`)
    .set("Content-Type", "image/png")
    .send(body);
}

async function storeThumbnail(versionId: string, agent: Agent = member.agent) {
  const res = await putThumbnail(agent, versionId, png());
  expect(res.status).toBe(200);
  return projectResponseSchema.parse(res.body).project;
}

const latest = (project: Project, label: string) => {
  const version = project.sourceFiles.find((f) => f.label === label)
    ?.versions[0];
  if (!version) throw new Error(`no ${label}`);
  return version;
};

describe("STL stats", () => {
  it("parses triangle count and dimensions at upload", async () => {
    const project = await createProject([
      {
        name: "box.stl",
        content: readFileSync(path.join(samples, "box-binary.stl")),
      },
      { name: "lid.fcstd", content: await fcstd() },
    ]);
    expect(latest(project, "box.stl").stats).toEqual({
      triangleCount: 12,
      sizeX: 20,
      sizeY: 30,
      sizeZ: 10,
    });
    expect(latest(project, "lid.fcstd").stats).toBeNull();
  });

  it("parses new versions too", async () => {
    const project = await createProject([
      { name: "box.stl", content: binaryStl(1) },
    ]);
    const res = await member.agent
      .post(
        `/api/projects/${project.id}/sources/${project.sourceFiles[0]!.id}/versions`,
      )
      .attach(
        "file",
        readFileSync(path.join(samples, "box-ascii.stl")),
        "box2.stl",
      );
    expect(res.status).toBe(201);
    const updated = projectResponseSchema.parse(res.body).project;
    expect(latest(updated, "box.stl").stats?.triangleCount).toBe(12);
  });
});

describe("thumbnails", () => {
  it("stores a snapshot next to the version and serves it with long caching", async () => {
    const project = await createProject([
      { name: "base.stl", content: binaryStl() },
    ]);
    expect(project.thumbnailUrl).toBeNull();
    const version = latest(project, "base.stl");
    expect(version.thumbnailUrl).toBeNull();

    const updated = await storeThumbnail(version.id);
    const url = latest(updated, "base.stl").thumbnailUrl;
    expect(url).toMatch(
      new RegExp(`^/api/files/${version.id}/thumb\\.png\\?t=\\d+$`),
    );
    expect(updated.thumbnailUrl).toBe(url);

    const fileId = project.sourceFiles[0]!.id;
    expect(
      existsSync(ctx.storage.sourceThumbnailPath(project.id, fileId, 1)),
    ).toBe(true);

    // Anyone may view it.
    const res = await request(ctx.app).get(url!).buffer(true).expect(200);
    expect(res.headers["content-type"]).toBe("image/png");
    expect(res.headers["cache-control"]).toContain("immutable");
    expect(Buffer.from(res.body as Buffer).equals(png())).toBe(true);
  });

  it("doesn't let a missing file's 404 be cached", async () => {
    const project = await createProject([
      { name: "base.stl", content: binaryStl() },
    ]);
    const { id } = latest(project, "base.stl");
    const url = latest(await storeThumbnail(id), "base.stl").thumbnailUrl;
    const fileId = project.sourceFiles[0]!.id;
    await rm(ctx.storage.sourceThumbnailPath(project.id, fileId, 1));

    const res = await request(ctx.app).get(url!).expect(404);
    expect(res.headers["cache-control"] ?? "").not.toContain("immutable");
  });

  it("changes the URL when regenerated", async () => {
    const project = await createProject([
      { name: "base.stl", content: binaryStl() },
    ]);
    const id = latest(project, "base.stl").id;
    const first = latest(await storeThumbnail(id), "base.stl").thumbnailUrl;
    await new Promise((resolve) => setTimeout(resolve, 5));
    const second = latest(
      await storeThumbnail(id, admin.agent),
      "base.stl",
    ).thumbnailUrl;
    expect(second).not.toBe(first);
  });

  it("only lets the owner or admin write, and only valid PNGs for STLs", async () => {
    const project = await createProject([
      { name: "base.stl", content: binaryStl() },
      { name: "lid.fcstd", content: await fcstd() },
    ]);
    const stl = latest(project, "base.stl").id;

    await request(ctx.app)
      .put(`/api/files/${stl}/thumbnail`)
      .set("Content-Type", "image/png")
      .send(png())
      .expect(401);
    await putThumbnail(other.agent, stl, png()).expect(403);
    await putThumbnail(member.agent, stl, Buffer.from("not a png")).expect(400);
    await putThumbnail(member.agent, stl, png(4096, 100)).expect(400);
    await putThumbnail(member.agent, stl, Buffer.alloc(3 * 1024 * 1024)).expect(
      413,
    );
    await member.agent
      .put(`/api/files/${stl}/thumbnail`)
      .set("Content-Type", "image/jpeg")
      .send(Buffer.from("x"))
      .expect(400);
    await putThumbnail(
      member.agent,
      latest(project, "lid.fcstd").id,
      png(),
    ).expect(400);
    await putThumbnail(member.agent, "missing", png()).expect(404);
  });

  it("returns 404 for a version without a thumbnail", async () => {
    const project = await createProject([
      { name: "base.stl", content: binaryStl() },
    ]);
    await request(ctx.app)
      .get(`/api/files/${latest(project, "base.stl").id}/thumb.png`)
      .expect(404);
  });

  it("removes the thumbnail with its version, so a reused v2 starts clean", async () => {
    const project = await createProject([
      { name: "base.stl", content: binaryStl() },
    ]);
    const fileId = project.sourceFiles[0]!.id;
    const upload = () =>
      member.agent
        .post(`/api/projects/${project.id}/sources/${fileId}/versions`)
        .attach("file", binaryStl(2), "base.stl");

    const v2 = latest(
      projectResponseSchema.parse((await upload()).body).project,
      "base.stl",
    );
    await storeThumbnail(v2.id);
    const thumb = ctx.storage.sourceThumbnailPath(project.id, fileId, 2);
    expect(existsSync(thumb)).toBe(true);

    await member.agent
      .delete(`/api/projects/${project.id}/sources/${fileId}/versions/${v2.id}`)
      .expect(204);
    expect(existsSync(thumb)).toBe(false);

    const again = latest(
      projectResponseSchema.parse((await upload()).body).project,
      "base.stl",
    );
    expect(again.version).toBe(2);
    expect(again.id).not.toBe(v2.id);
    expect(again.thumbnailUrl).toBeNull();
  });
});

describe("project thumbnail rule", () => {
  it("uses the oldest STL's latest version, skipping ones without a snapshot", async () => {
    const project = await createProject([
      { name: "lid.fcstd", content: await fcstd() },
      { name: "a.stl", content: binaryStl() },
      { name: "b.stl", content: binaryStl() },
    ]);
    const a = latest(project, "a.stl");
    const b = latest(project, "b.stl");

    // Only b has one so far.
    let current = await storeThumbnail(b.id);
    expect(current.thumbnailUrl).toBe(latest(current, "b.stl").thumbnailUrl);

    // Once the oldest STL has one, it wins.
    current = await storeThumbnail(a.id);
    expect(current.thumbnailUrl).toBe(latest(current, "a.stl").thumbnailUrl);

    // A new version of a without a snapshot yet falls back to b.
    const res = await member.agent
      .post(
        `/api/projects/${project.id}/sources/${project.sourceFiles[1]!.id}/versions`,
      )
      .attach("file", binaryStl(4), "a.stl");
    current = projectResponseSchema.parse(res.body).project;
    expect(current.thumbnailUrl).toBe(latest(current, "b.stl").thumbnailUrl);

    // The grid uses the same rule.
    const list = projectListResponseSchema.parse(
      (await request(ctx.app).get("/api/projects")).body,
    );
    expect(list.projects[0]?.thumbnailUrl).toBe(current.thumbnailUrl);
  });

  it("is a placeholder for FCStd-only projects", async () => {
    const project = await createProject([
      { name: "lid.fcstd", content: await fcstd() },
    ]);
    expect(project.thumbnailUrl).toBeNull();
  });

  it("serves thumbnails even after the stored file is replaced on disk", async () => {
    const project = await createProject([
      { name: "base.stl", content: binaryStl() },
    ]);
    const url = latest(
      await storeThumbnail(latest(project, "base.stl").id),
      "base.stl",
    ).thumbnailUrl!;
    await writeFile(
      ctx.storage.sourceThumbnailPath(
        project.id,
        project.sourceFiles[0]!.id,
        1,
      ),
      png(10, 10, 1),
    );
    const res = await request(ctx.app).get(url).buffer(true).expect(200);
    expect(Buffer.from(res.body as Buffer).equals(png(10, 10, 1))).toBe(true);
  });
});

describe("data folders inside a dot directory", () => {
  it("still serves downloads and thumbnails (e.g. ~/.print-archive)", async () => {
    await ctx.cleanup();
    ctx = await createTestContext({}, { dataSubdir: ".print-archive" });
    member = await registerAgent(ctx.app, "partner");
    const project = await createProject([
      { name: "base.stl", content: binaryStl(2) },
    ]);
    const versionId = project.sourceFiles[0]!.versions.at(-1)!.id;
    await storeThumbnail(versionId);

    const download = await request(ctx.app).get(
      `/api/files/${versionId}/download`,
    );
    expect(download.status).toBe(200);
    expect(download.headers["content-disposition"]).toContain(
      "Desk Organizer_base_v1.stl",
    );
    const thumb = await request(ctx.app).get(
      `/api/files/${versionId}/thumb.png`,
    );
    expect(thumb.status).toBe(200);
  });
});
