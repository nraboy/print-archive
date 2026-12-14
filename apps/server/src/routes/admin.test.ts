import { randomUUID } from "node:crypto";
import { existsSync } from "node:fs";
import { mkdir, readdir, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import request from "supertest";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  adminStatsSchema,
  libraryCheckSchema,
  projectResponseSchema,
  UNCATEGORIZED_ID,
} from "@print-archive/shared";
import {
  bambuThreeMf,
  binaryStl,
  photo,
  png,
  unzip,
  pdf,
} from "../../test/fixtures";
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

async function createProject(
  title: string,
  files: { name: string; content: Buffer }[],
) {
  let req = member.agent
    .post("/api/projects")
    .field("data", JSON.stringify({ title, categoryId: UNCATEGORIZED_ID }));
  for (const f of files) req = req.attach("files", f.content, f.name);
  const res = await req;
  expect(res.status).toBe(201);
  return projectResponseSchema.parse(res.body).project;
}

describe("admin stats", () => {
  it("counts projects, users, files and storage, and ranks the largest projects", async () => {
    const small = await createProject("Small", [
      { name: "a.stl", content: binaryStl(1) },
    ]);
    const big = await createProject("Big", [
      { name: "b.stl", content: binaryStl(500) },
      { name: "b.3mf", content: await bambuThreeMf() },
    ]);
    // A second version of the big project's STL.
    await member.agent
      .post(
        `/api/projects/${big.id}/sources/${big.sourceFiles[0]!.id}/versions`,
      )
      .attach("file", binaryStl(200), "b.stl")
      .expect(201);
    await member.agent
      .put(`/api/files/${small.sourceFiles[0]!.versions[0]!.id}/thumbnail`)
      .set("Content-Type", "image/png")
      .send(png())
      .expect(200);

    const res = await admin.agent.get("/api/admin/stats");
    expect(res.status).toBe(200);
    const stats = adminStatsSchema.parse(res.body);
    expect(stats).toMatchObject({
      projects: 2,
      users: 2,
      files: 3,
      fileVersions: 4,
    });

    const stlBytes = (n: number) => 84 + 50 * n;
    const threeMfBytes = (await bambuThreeMf()).length;
    expect(stats.largestProjects).toEqual([
      {
        id: big.id,
        title: "Big",
        owner: { id: expect.any(String) as string, username: "partner" },
        bytes: stlBytes(500) + stlBytes(200) + threeMfBytes,
      },
      expect.objectContaining({ title: "Small", bytes: stlBytes(1) }),
    ]);
    // Storage is measured on disk, so it includes thumbnails.
    expect(stats.storageBytes).toBe(
      stlBytes(500) + stlBytes(200) + threeMfBytes + stlBytes(1) + png().length,
    );
  });

  it("is admin only", async () => {
    expect((await request(ctx.app).get("/api/admin/stats")).status).toBe(401);
    expect((await member.agent.get("/api/admin/stats")).status).toBe(403);
    expect((await member.agent.get("/api/admin/backup")).status).toBe(403);
    expect((await member.agent.get("/api/admin/export")).status).toBe(403);
    expect((await request(ctx.app).get("/api/admin/export")).status).toBe(401);
  });
});

describe("database backup", () => {
  it("downloads a working copy of the database and cleans up after itself", async () => {
    await createProject("Backed up", [
      { name: "a.stl", content: binaryStl(1) },
    ]);
    const res = await admin.agent
      .get("/api/admin/backup")
      .buffer(true)
      .parse((response, done) => {
        const chunks: Buffer[] = [];
        response.on("data", (c: Buffer) => chunks.push(c));
        response.on("end", () => done(null, Buffer.concat(chunks)));
      });
    expect(res.status).toBe(200);
    expect(res.headers["content-disposition"]).toMatch(
      /^attachment; filename="print-archive-\d{4}-\d{2}-\d{2}T\d{2}-\d{2}-\d{2}Z\.db"$/,
    );
    const body = res.body as Buffer;
    expect(body.subarray(0, 15).toString("latin1")).toBe("SQLite format 3");

    const copy = path.join(ctx.storage.cacheDir, "check.db");
    await writeFile(copy, body);
    const sqlite = new DatabaseSync(copy, { readOnly: true });
    try {
      const row = sqlite.prepare("SELECT title FROM Project").get() as {
        title: string;
      };
      expect(row.title).toBe("Backed up");
      const users = sqlite.prepare("SELECT COUNT(*) AS n FROM User").get() as {
        n: number;
      };
      expect(users.n).toBe(2);
    } finally {
      sqlite.close();
    }
    // The temporary copy is gone once the download finishes.
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(await readdir(path.join(ctx.storage.cacheDir, "backups"))).toEqual(
      [],
    );
  });
});

describe("library export", () => {
  async function download() {
    const res = await admin.agent
      .get("/api/admin/export")
      .buffer(true)
      .parse((response, done) => {
        const chunks: Buffer[] = [];
        response.on("data", (c: Buffer) => chunks.push(c));
        response.on("end", () => done(null, Buffer.concat(chunks)));
      })
      .expect(200);
    const body = res.body as Buffer;
    expect(Number(res.headers["content-length"])).toBe(body.length);
    return { res, entries: await unzip(body) };
  }

  it("has every version under readable names, with a README per project", async () => {
    const first = await createProject("Desk: Organizer", [
      { name: "base.stl", content: binaryStl(1) },
      { name: "a.3mf", content: await bambuThreeMf() },
      { name: "Guide.pdf", content: pdf() },
    ]);
    await member.agent
      .post(
        `/api/projects/${first.id}/sources/${first.sourceFiles.find((f) => f.kind === "stl")!.id}/versions`,
      )
      .field("notes", "Thicker walls")
      .attach("file", binaryStl(2), "base.stl")
      .expect(201);
    await createProject("desk organizer", [
      { name: "a.stl", content: binaryStl(3) },
    ]);
    await createProject("CON", [{ name: "a.stl", content: binaryStl(1) }]);

    const { res, entries } = await download();
    expect(res.headers["content-disposition"]).toMatch(
      /^attachment; filename=print-archive-export-[\dTZ-]+\.zip$/,
    );
    const profile = first.profiles[0]!.name;
    expect([...entries.keys()].sort()).toEqual(
      [
        "Uncategorized/Desk Organizer/README.md",
        "Uncategorized/Desk Organizer/sources/base_v1.stl",
        "Uncategorized/Desk Organizer/sources/base_v2.stl",
        "Uncategorized/Desk Organizer/documents/Guide_v1.pdf",
        `Uncategorized/Desk Organizer/profiles/${profile}_v1.3mf`,
        "Uncategorized/desk organizer (2)/README.md",
        "Uncategorized/desk organizer (2)/sources/a_v1.stl",
        "Uncategorized/_CON/README.md",
        "Uncategorized/_CON/sources/a_v1.stl",
      ].sort(),
    );
    expect(
      entries.get("Uncategorized/Desk Organizer/sources/base_v2.stl"),
    ).toEqual(binaryStl(2));
    const readme = entries
      .get("Uncategorized/Desk Organizer/README.md")!
      .toString();
    expect(readme).toContain("# Desk: Organizer");
    expect(readme).toContain("- Owner: partner");
    expect(readme).toContain("Thicker walls");
    expect(readme).toContain("## Documents");
  });

  it("states the right length for a large number of entries", async () => {
    // Enough for a central directory over 64 KB, where yazl miscounts.
    for (let i = 0; i < 12; i++) {
      await createProject(
        `${"Long project title ".repeat(4)}${i}`,
        Array.from({ length: 5 }, (_, n) => ({
          name: `${"part".repeat(20)}${n}.stl`,
          content: binaryStl(1),
        })),
      );
    }
    for (let i = 0; i < 800; i++) {
      await ctx.db.project.create({
        data: {
          title: `Empty ${i}`,
          ownerId: member.user.user.id,
          categoryId: UNCATEGORIZED_ID,
        },
      });
    }
    const { entries } = await download();
    expect(entries.size).toBe(12 * 6 + 800);
  }, 30_000); // Hundreds of inserts: too slow for the default on a CI runner.

  it("leaves out a file that's missing from disk and says so", async () => {
    const project = await createProject("Gap", [
      { name: "a.stl", content: binaryStl(1) },
    ]);
    await ctx.storage.removeProject(project.id);
    const { entries } = await download();
    expect([...entries.keys()]).toEqual(["Uncategorized/Gap/README.md"]);
    expect(entries.get("Uncategorized/Gap/README.md")!.toString()).toContain(
      "Missing from the server",
    );
  });
});

describe("library check", () => {
  const partialName = `v1.stl.${randomUUID()}.partial`;

  async function check() {
    const res = await admin.agent.get("/api/admin/library-check").expect(200);
    return libraryCheckSchema.parse(res.body);
  }

  async function put(relative: string, content = "junk") {
    const file = path.join(ctx.storage.filesDir, relative);
    await mkdir(path.dirname(file), { recursive: true });
    await writeFile(file, content);
    return file;
  }

  it("finds nothing wrong in a healthy library", async () => {
    const project = await createProject("Fine", [
      { name: "a.stl", content: binaryStl(1) },
      { name: "a.3mf", content: await bambuThreeMf() },
    ]);
    await member.agent
      .put(`/api/files/${project.sourceFiles[0]!.versions[0]!.id}/thumbnail`)
      .set("Content-Type", "image/png")
      .send(png())
      .expect(200);
    await member.agent
      .post(`/api/projects/${project.id}/photos`)
      .field("data", "{}")
      .attach("file", await photo(), "photo.jpg")
      .expect(201);

    expect(await check()).toEqual({
      missing: [],
      untracked: [],
      partials: [],
    });
  });

  it("reports missing files, untracked files and folders, and partials", async () => {
    const project = await createProject("Broken", [
      { name: "a.stl", content: binaryStl(1) },
    ]);
    const source = project.sourceFiles[0]!;
    await rm(ctx.storage.sourceVersionPath(project.id, source.id, 1, "stl"));
    const sourceDir = `projects/${project.id}/sources/${source.id}`;
    await put(`${sourceDir}/v9.stl`);
    await put(`${sourceDir}/${partialName}`, "half");
    await put("projects/gone/sources/x/v1.stl");
    await put("projects/gone/profiles/y/v1.3mf");
    await put(`${sourceDir}/.DS_Store`);

    expect(await check()).toEqual({
      missing: [
        {
          project: { id: project.id, title: "Broken", trashed: false },
          item: "a.stl v1",
        },
      ],
      untracked: expect.arrayContaining([
        { path: `${sourceDir}/v9.stl`, folder: false, bytes: 4 },
        { path: "projects/gone", folder: true, bytes: 8 },
      ]) as unknown,
      partials: [{ path: `${sourceDir}/${partialName}`, bytes: 4 }],
    });
    expect((await check()).untracked).toHaveLength(2);
  });

  it("deletes partial files and nothing else", async () => {
    const partial = await put(`projects/gone/${partialName}`);
    const stray = await put("projects/gone/v1.stl");
    const lookalike = await put("projects/gone/notes.partial");

    const res = await admin.agent
      .delete("/api/admin/library-check/partials")
      .expect(200);
    expect(res.body).toEqual({ deleted: 1 });
    expect(existsSync(partial)).toBe(false);
    expect(existsSync(stray)).toBe(true);
    expect(existsSync(lookalike)).toBe(true);
  });

  it("is for the admin only", async () => {
    await member.agent.get("/api/admin/library-check").expect(403);
    await member.agent.delete("/api/admin/library-check/partials").expect(403);
    await request(ctx.app).get("/api/admin/library-check").expect(401);
  });
});

describe("startup", () => {
  it("removes staged backups but no other database copies", async () => {
    const staged = path.join(ctx.storage.backupTempDir, `${randomUUID()}.db`);
    const kept = path.join(
      ctx.storage.backupTempDir,
      "pre-migrate-2026-12-11T22-30-05Z.db",
    );
    await writeFile(staged, "copy");
    await writeFile(kept, "copy");
    await ctx.storage.init();
    expect(existsSync(staged)).toBe(false);
    expect(existsSync(kept)).toBe(true);
  });
});
