import {
  chmodSync,
  existsSync,
  readdirSync,
  readFileSync,
  rmSync,
} from "node:fs";
import path from "node:path";
import { gzipSync, zstdCompressSync } from "node:zlib";
import request from "supertest";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  projectListResponseSchema,
  projectResponseSchema,
  UNCATEGORIZED_ID,
  type Project,
} from "@print-archive/shared";
import { asciiStl, binaryStl, fcstd, pdf, unzip } from "../../test/fixtures";
import {
  createTestContext,
  registerAgent,
  type TestContext,
} from "../../test/helpers";

let ctx: TestContext;
let owner: Awaited<ReturnType<typeof registerAgent>>; // admin (first user)
let member: Awaited<ReturnType<typeof registerAgent>>;
let other: Awaited<ReturnType<typeof registerAgent>>;

beforeEach(async () => {
  ctx = await createTestContext();
  owner = await registerAgent(ctx.app, "Nic");
  member = await registerAgent(ctx.app, "partner");
  other = await registerAgent(ctx.app, "kid");
});

afterEach(async () => {
  await ctx.cleanup();
});

type Agent = (typeof member)["agent"];
type Upload = { name: string; content: Buffer };

async function createProject(
  agent: Agent,
  data: Record<string, unknown>,
  files: Upload[],
) {
  let req = agent.post("/api/projects").field("data", JSON.stringify(data));
  for (const file of files) req = req.attach("files", file.content, file.name);
  return req;
}

async function createSimpleProject(
  agent: Agent = member.agent,
  files: Upload[] = [{ name: "base.stl", content: binaryStl() }],
): Promise<Project> {
  const res = await createProject(
    agent,
    { title: "Desk Organizer", categoryId: UNCATEGORIZED_ID },
    files,
  );
  expect(res.status).toBe(201);
  return projectResponseSchema.parse(res.body).project;
}

function uploadsLeftInCache(): string[] {
  return readdirSync(ctx.storage.uploadTempDir);
}

describe("creating projects", () => {
  it("creates a project with metadata and source files at v1", async () => {
    const res = await createProject(
      member.agent,
      {
        title: "  Desk Organizer ",
        description: "# Hello\nA **tidy** desk.",
        categoryId: UNCATEGORIZED_ID,
        tags: ["Desk", "office SUPPLIES", "desk"],
        sourceUrl: "https://makerworld.com/models/1",
        designer: "Someone",
        license: "cc-by-4.0",
      },
      [
        { name: "base.stl", content: binaryStl(3) },
        { name: "lid.FCStd", content: await fcstd() },
      ],
    );
    expect(res.status).toBe(201);
    const { project } = projectResponseSchema.parse(res.body);

    expect(project).toMatchObject({
      title: "Desk Organizer",
      tags: ["desk", "office supplies"],
      license: "cc-by-4.0",
      owner: { username: "partner" },
      category: { id: UNCATEGORIZED_ID, name: "Uncategorized" },
    });
    expect(project.sourceFiles.map((f) => [f.label, f.kind])).toEqual([
      ["base.stl", "stl"],
      ["lid.FCStd", "fcstd"],
    ]);
    const base = project.sourceFiles[0]!;
    expect(base.versions).toHaveLength(1);
    expect(base.versions[0]).toMatchObject({
      version: 1,
      sizeBytes: 84 + 3 * 50,
      downloadFilename: "Desk Organizer_base_v1.stl",
    });

    const onDisk = ctx.storage.sourceVersionPath(project.id, base.id, 1, "stl");
    expect(onDisk).toBe(
      path.join(
        ctx.dir,
        "files/projects",
        project.id,
        "sources",
        base.id,
        "v1.stl",
      ),
    );
    expect(readFileSync(onDisk)).toEqual(binaryStl(3));
    expect(uploadsLeftInCache()).toEqual([]);
  });

  it("accepts ASCII STLs and keeps UTF-8 filenames", async () => {
    const project = await createSimpleProject(member.agent, [
      { name: "Zahnrad ü.stl", content: asciiStl() },
    ]);
    expect(project.sourceFiles[0]?.label).toBe("Zahnrad ü.stl");
  });

  it("requires login", async () => {
    await request(ctx.app)
      .post("/api/projects")
      .field(
        "data",
        JSON.stringify({ title: "x", categoryId: UNCATEGORIZED_ID }),
      )
      .attach("files", binaryStl(), "a.stl")
      .expect(401);
  });

  it("requires a title and at least one file", async () => {
    const noTitle = await createProject(
      member.agent,
      { title: "", categoryId: UNCATEGORIZED_ID },
      [{ name: "a.stl", content: binaryStl() }],
    );
    expect(noTitle.status).toBe(400);

    const noFiles = await createProject(
      member.agent,
      { title: "x", categoryId: UNCATEGORIZED_ID },
      [],
    );
    expect(noFiles.status).toBe(400);
    expect(noFiles.body.error.message).toBe("Add at least one file");
  });

  it("rejects an unknown category", async () => {
    const res = await createProject(
      member.agent,
      { title: "x", categoryId: "nope" },
      [{ name: "a.stl", content: binaryStl() }],
    );
    expect(res.status).toBe(400);
    expect(res.body.error.message).toBe("That category doesn't exist");
  });

  it.each([
    ["uncompressed", Buffer.from("BLENDER-v405 data")],
    ["gzip-compressed (before Blender 3.0)", gzipSync("BLENDER-v293 data")],
    ["Zstandard-compressed", zstdCompressSync("BLENDER-v405 data")],
  ])("stores a Blender file: %s", async (_label, content) => {
    const project = await createSimpleProject(member.agent, [
      { name: "lid.blend", content },
    ]);
    expect(project.sourceFiles[0]).toMatchObject({
      label: "lid.blend",
      kind: "blend",
    });
    expect(project.sourceFiles[0]!.versions[0]).toMatchObject({
      downloadFilename: "Desk Organizer_lid_v1.blend",
      stats: null,
    });
  });

  it("stores STEP files under either extension and takes either as a new version", async () => {
    const step = Buffer.from("ISO-10303-21;\nHEADER;\nENDSEC;\n");
    const project = await createSimpleProject(member.agent, [
      { name: "lid.step", content: step },
      { name: "base.STP", content: step },
    ]);
    expect(project.sourceFiles.map((f) => f.kind)).toEqual(["step", "step"]);
    const base = project.sourceFiles.find((f) => f.label === "base.STP")!;
    expect(base.versions[0]).toMatchObject({
      downloadFilename: "Desk Organizer_base_v1.STP",
      stats: null,
    });

    const res = await member.agent
      .post(`/api/projects/${project.id}/sources/${base.id}/versions`)
      .attach("file", step, "base.step");
    expect(res.status).toBe(201);
  });

  it.each([
    [
      "an unsupported type",
      "model.obj",
      Buffer.from("v 0 0 0"),
      /only STL, FCStd, Blender, STEP, PDF and 3MF/,
    ],
    [
      "a fake 3MF",
      "plate.3mf",
      Buffer.from("PK\u0003\u0004"),
      /not a valid 3MF/,
    ],
    [
      "a gcode.3mf",
      "plate.gcode.3mf",
      Buffer.from("PK\u0003\u0004"),
      /only be added to an existing profile/,
    ],
    [
      "a fake STL",
      "fake.stl",
      Buffer.from("not a mesh at all"),
      /not a valid STL/,
    ],
    [
      "a fake FCStd",
      "fake.fcstd",
      Buffer.from("not a zip"),
      /not a valid FCSTD/,
    ],
    [
      "a fake STEP file",
      "fake.stp",
      Buffer.from("not a step file"),
      /not a valid STEP/,
    ],
    [
      "a fake Blender file",
      "fake.blend",
      Buffer.from("not a blend"),
      /not a valid BLEND/,
    ],
    [
      "a compressed file that isn't a Blender file",
      "fake.blend",
      gzipSync("something else entirely"),
      /not a valid BLEND/,
    ],
    [
      "a truncated compressed Blender file",
      "cut.blend",
      zstdCompressSync("BLENDER-v405").subarray(0, 6),
      /not a valid BLEND/,
    ],
  ])(
    "rejects %s and leaves nothing behind",
    async (_label, name, content, message) => {
      const res = await createProject(
        member.agent,
        { title: "x", categoryId: UNCATEGORIZED_ID },
        [{ name, content }],
      );
      expect(res.status).toBe(400);
      expect(res.body.error.message).toMatch(message);
      expect(await ctx.db.project.count()).toBe(0);
      expect(uploadsLeftInCache()).toEqual([]);
    },
  );

  it("rejects duplicate names in one upload, case-insensitively", async () => {
    const res = await createProject(
      member.agent,
      { title: "x", categoryId: UNCATEGORIZED_ID },
      [
        { name: "base.stl", content: binaryStl() },
        { name: "BASE.STL", content: binaryStl() },
      ],
    );
    expect(res.status).toBe(409);
    expect(await ctx.db.project.count()).toBe(0);
  });

  it("rejects more than five files", async () => {
    const files = Array.from({ length: 6 }, (_, i) => ({
      name: `p${i}.stl`,
      content: binaryStl(),
    }));
    const res = await createProject(
      member.agent,
      { title: "x", categoryId: UNCATEGORIZED_ID },
      files,
    );
    expect(res.status).toBe(400);
    expect(res.body.error.message).toBe("Upload at most 5 files at a time");
  });

  it("rejects files over the size limit", async () => {
    const small = await createTestContext({ maxUploadSizeBytes: 100 });
    const { agent } = await registerAgent(small.app, "nic");
    const res = await agent
      .post("/api/projects")
      .field(
        "data",
        JSON.stringify({ title: "x", categoryId: UNCATEGORIZED_ID }),
      )
      .attach("files", binaryStl(5), "big.stl");
    expect(res.status).toBe(413);
    await small.cleanup();
  });
});

describe("viewing projects", () => {
  it("lets anonymous visitors list and view projects, newest first", async () => {
    const first = await createSimpleProject();
    const second = await createSimpleProject(other.agent);

    const list = await request(ctx.app).get("/api/projects").expect(200);
    expect(
      projectListResponseSchema.parse(list.body).projects.map((p) => p.id),
    ).toEqual([second.id, first.id]);

    await request(ctx.app).get(`/api/projects/${first.id}`).expect(200);
  });

  it("lists each project's designer, or null without one", async () => {
    await createSimpleProject();
    await createProject(
      member.agent,
      { title: "Fidget", categoryId: UNCATEGORIZED_ID, designer: "Someone" },
      [{ name: "base.stl", content: binaryStl() }],
    );

    const list = await request(ctx.app).get("/api/projects").expect(200);
    expect(
      projectListResponseSchema
        .parse(list.body)
        .projects.map((p) => p.designer),
    ).toEqual(["Someone", null]);
  });

  it("returns 404 for a missing project", async () => {
    await request(ctx.app).get("/api/projects/nope").expect(404);
  });
});

describe("editing projects", () => {
  it("updates metadata and replaces tags", async () => {
    const project = await createSimpleProject();
    const category = await ctx.db.category.create({
      data: { name: "Garage", nameKey: "garage" },
    });
    const res = await member.agent
      .patch(`/api/projects/${project.id}`)
      .send({
        title: "Renamed",
        categoryId: category.id,
        tags: ["Garage"],
        sourceUrl: "",
        license: "mit",
      })
      .expect(200);
    expect(res.body.project).toMatchObject({
      title: "Renamed",
      category: { name: "Garage" },
      tags: ["garage"],
      sourceUrl: null,
      license: "mit",
    });
  });

  it("allows the admin but not other users", async () => {
    const project = await createSimpleProject();
    const body = { title: "Changed", categoryId: UNCATEGORIZED_ID };
    await other.agent
      .patch(`/api/projects/${project.id}`)
      .send(body)
      .expect(403);
    await owner.agent
      .patch(`/api/projects/${project.id}`)
      .send(body)
      .expect(200);
  });
});

describe("source files and versions", () => {
  it("adds more source files, rejecting names already in the project", async () => {
    const project = await createSimpleProject();
    await member.agent
      .post(`/api/projects/${project.id}/sources`)
      .attach("files", binaryStl(), "lid.stl")
      .expect(201);
    const dup = await member.agent
      .post(`/api/projects/${project.id}/sources`)
      .attach("files", binaryStl(), "Base.stl");
    expect(dup.status).toBe(409);
  });

  it("uploads a new version with notes and keeps the label", async () => {
    const project = await createSimpleProject();
    const file = project.sourceFiles[0]!;
    const res = await member.agent
      .post(`/api/projects/${project.id}/sources/${file.id}/versions`)
      .field("notes", "Thicker walls")
      .attach("file", binaryStl(2), "base_final_FINAL.stl")
      .expect(201);

    const updated = projectResponseSchema.parse(res.body).project
      .sourceFiles[0]!;
    expect(updated.label).toBe("base.stl");
    expect(updated.versions.map((v) => [v.version, v.notes])).toEqual([
      [2, "Thicker walls"],
      [1, null],
    ]);
    expect(updated.versions[0]?.downloadFilename).toBe(
      "Desk Organizer_base_v2.stl",
    );
    expect(updated.versions[0]?.originalFilename).toBe("base_final_FINAL.stl");
    expect(
      existsSync(ctx.storage.sourceVersionPath(project.id, file.id, 2, "stl")),
    ).toBe(true);
  });

  it("requires a new version to be the same file type", async () => {
    const project = await createSimpleProject();
    const file = project.sourceFiles[0]!;
    const res = await member.agent
      .post(`/api/projects/${project.id}/sources/${file.id}/versions`)
      .attach("file", await fcstd(), "base.fcstd");
    expect(res.status).toBe(400);
    expect(res.body.error.message).toMatch(/same file type/);
  });

  it("only deletes the latest version and reuses its number", async () => {
    const project = await createSimpleProject();
    const file = project.sourceFiles[0]!;
    const upload = () =>
      member.agent
        .post(`/api/projects/${project.id}/sources/${file.id}/versions`)
        .attach("file", binaryStl(), "base.stl")
        .expect(201);
    await upload();
    const v3 = projectResponseSchema.parse((await upload()).body).project
      .sourceFiles[0]!.versions;
    const [latest, , oldest] = v3;

    await member.agent
      .delete(
        `/api/projects/${project.id}/sources/${file.id}/versions/${oldest!.id}`,
      )
      .expect(400);
    await member.agent
      .delete(
        `/api/projects/${project.id}/sources/${file.id}/versions/${latest!.id}`,
      )
      .expect(204);
    expect(
      existsSync(ctx.storage.sourceVersionPath(project.id, file.id, 3, "stl")),
    ).toBe(false);

    const again = projectResponseSchema.parse((await upload()).body).project
      .sourceFiles[0]!.versions[0]!;
    expect(again.version).toBe(3);
    expect(again.id).not.toBe(latest!.id);
  });

  it("never removes the project's last file", async () => {
    const project = await createSimpleProject();
    const file = project.sourceFiles[0]!;
    const onlyVersion = file.versions[0]!;

    const viaVersion = await member.agent.delete(
      `/api/projects/${project.id}/sources/${file.id}/versions/${onlyVersion.id}`,
    );
    expect(viaVersion.status).toBe(400);
    const viaFile = await member.agent.delete(
      `/api/projects/${project.id}/sources/${file.id}`,
    );
    expect(viaFile.status).toBe(400);
    expect(viaFile.body.error.message).toMatch(/at least one file/);
  });

  it("deletes a whole file (and its folder) when others remain", async () => {
    const project = await createSimpleProject(member.agent, [
      { name: "base.stl", content: binaryStl() },
      { name: "lid.stl", content: binaryStl() },
    ]);
    const lid = project.sourceFiles[1]!;
    await member.agent
      .delete(`/api/projects/${project.id}/sources/${lid.id}`)
      .expect(204);
    expect(existsSync(ctx.storage.sourceFileDir(project.id, lid.id))).toBe(
      false,
    );
    expect(await ctx.db.sourceFile.count()).toBe(1);
  });

  it("deleting a file's only version removes the file when others remain", async () => {
    const project = await createSimpleProject(member.agent, [
      { name: "base.stl", content: binaryStl() },
      { name: "lid.stl", content: binaryStl() },
    ]);
    const lid = project.sourceFiles[1]!;
    await member.agent
      .delete(
        `/api/projects/${project.id}/sources/${lid.id}/versions/${lid.versions[0]!.id}`,
      )
      .expect(204);
    expect(await ctx.db.sourceFile.count()).toBe(1);
  });

  it("forbids changes by other users", async () => {
    const project = await createSimpleProject();
    const file = project.sourceFiles[0]!;
    await other.agent
      .post(`/api/projects/${project.id}/sources/${file.id}/versions`)
      .attach("file", binaryStl(), "base.stl")
      .expect(403);
    await other.agent.delete(`/api/projects/${project.id}`).expect(403);
    expect(uploadsLeftInCache()).toEqual([]);
  });
});

describe("downloads", () => {
  it("downloads a version as <label>_v<N>.<ext>, anonymously", async () => {
    const project = await createSimpleProject();
    const file = project.sourceFiles[0]!;
    await member.agent
      .post(`/api/projects/${project.id}/sources/${file.id}/versions`)
      .attach("file", binaryStl(4), "whatever.stl")
      .expect(201);

    const v1 = await request(ctx.app)
      .get(file.versions[0]!.downloadUrl)
      .responseType("blob")
      .expect(200);
    expect(v1.headers["content-disposition"]).toMatch(
      /filename="?Desk Organizer_base_v1\.stl"?/,
    );
    expect(v1.body).toEqual(binaryStl());
  });

  it("returns 404 for an unknown version", async () => {
    await request(ctx.app).get("/api/files/nope/download").expect(404);
  });

  it("zips the latest version of every file", async () => {
    const project = await createSimpleProject(member.agent, [
      { name: "base.stl", content: binaryStl(1) },
      { name: "lid.fcstd", content: await fcstd() },
    ]);
    const base = project.sourceFiles[0]!;
    await member.agent
      .post(`/api/projects/${project.id}/sources/${base.id}/versions`)
      .attach("file", binaryStl(2), "base.stl")
      .expect(201);

    const res = await request(ctx.app)
      .get(`/api/projects/${project.id}/download`)
      .responseType("blob")
      .expect(200);
    expect(res.headers["content-type"]).toBe("application/zip");
    expect(res.headers["content-disposition"]).toContain(
      'filename="Desk Organizer.zip"',
    );

    const entries = await unzip(res.body as Buffer);
    expect([...entries.keys()].sort()).toEqual([
      "sources/base_v2.stl",
      "sources/lid_v1.fcstd",
    ]);
    expect(entries.get("sources/base_v2.stl")).toEqual(binaryStl(2));
  });

  it("fails the ZIP, not the server, when a file is missing", async () => {
    const project = await createSimpleProject();
    const file = project.sourceFiles[0]!;
    rmSync(ctx.storage.sourceVersionPath(project.id, file.id, 1, "stl"));

    const res = await request(ctx.app)
      .get(`/api/projects/${project.id}/download`)
      .expect(500);
    expect(res.body.error.message).toContain("base.stl");
  });

  // Root can read anything, so the file wouldn't be unreadable.
  it.skipIf(process.getuid?.() === 0)(
    "cuts the download off when a file can't be read",
    async () => {
      const project = await createSimpleProject();
      const file = project.sourceFiles[0]!;
      chmodSync(
        ctx.storage.sourceVersionPath(project.id, file.id, 1, "stl"),
        0o000,
      );

      await expect(
        request(ctx.app)
          .get(`/api/projects/${project.id}/download`)
          .responseType("blob"),
      ).rejects.toThrow();
    },
  );
});

describe("broken uploads", () => {
  it("are the client's error, not the server's", async () => {
    const res = await member.agent
      .post("/api/projects")
      .set("Content-Type", "multipart/form-data; boundary=x")
      .send("garbage");
    expect(res.status).toBe(400);
    expect(res.body).toEqual({
      error: { message: "The upload couldn't be read" },
    });
    expect(uploadsLeftInCache()).toEqual([]);
  });
});

describe("deleting projects", () => {
  it("moves the project to the trash, keeping its rows and folder", async () => {
    const project = await createSimpleProject();
    await member.agent.delete(`/api/projects/${project.id}`).expect(204);
    const row = await ctx.db.project.findUnique({ where: { id: project.id } });
    expect(row?.trashedAt).toBeInstanceOf(Date);
    expect(existsSync(ctx.storage.projectDir(project.id))).toBe(true);
    await request(ctx.app).get(`/api/projects/${project.id}`).expect(404);
    await member.agent.delete(`/api/projects/${project.id}`).expect(404);
  });

  it("lets the admin delete anyone's project", async () => {
    const project = await createSimpleProject();
    await owner.agent.delete(`/api/projects/${project.id}`).expect(204);
  });
});

describe("renaming source files", () => {
  const step = () => Buffer.from("ISO-10303-21;\nHEADER;\nENDSEC;\n");

  const rename = (
    project: Project,
    file: { id: string },
    name: unknown,
    agent: Agent = member.agent,
  ) =>
    agent
      .patch(`/api/projects/${project.id}/sources/${file.id}`)
      .send({ name });

  async function renamed(project: Project, file: { id: string }, name: string) {
    const res = await rename(project, file, name).expect(200);
    return projectResponseSchema
      .parse(res.body)
      .project.sourceFiles.find((f) => f.id === file.id)!;
  }

  it("renames every version's download but keeps what each was uploaded as", async () => {
    const project = await createSimpleProject();
    const file = project.sourceFiles[0]!;
    await member.agent
      .post(`/api/projects/${project.id}/sources/${file.id}/versions`)
      .attach("file", binaryStl(2), "base_final_FINAL.stl")
      .expect(201);

    const updated = await renamed(project, file, "  Organizer base  ");
    expect(updated.label).toBe("Organizer base.stl");
    expect(
      updated.versions.map((v) => [v.downloadFilename, v.originalFilename]),
    ).toEqual([
      ["Desk Organizer_Organizer base_v2.stl", "base_final_FINAL.stl"],
      ["Desk Organizer_Organizer base_v1.stl", "base.stl"],
    ]);

    const download = await request(ctx.app)
      .get(updated.versions[1]!.downloadUrl)
      .responseType("blob")
      .expect(200);
    expect(download.headers["content-disposition"]).toMatch(
      /filename="?Desk Organizer_Organizer base_v1\.stl"?/,
    );
    expect(download.body).toEqual(binaryStl());
  });

  it("names the file in Download all and keeps it on disk where it was", async () => {
    const project = await createSimpleProject();
    const file = project.sourceFiles[0]!;
    await renamed(project, file, "Organizer base");

    const res = await request(ctx.app)
      .get(`/api/projects/${project.id}/download`)
      .responseType("blob")
      .expect(200);
    const entries = await unzip(res.body as Buffer);
    expect([...entries.keys()]).toEqual(["sources/Organizer base_v1.stl"]);
    expect(
      existsSync(ctx.storage.sourceVersionPath(project.id, file.id, 1, "stl")),
    ).toBe(true);
  });

  it("names the file in the library export", async () => {
    const project = await createSimpleProject();
    await renamed(project, project.sourceFiles[0]!, "Organizer base");

    const res = await owner.agent
      .get("/api/admin/export")
      .responseType("blob")
      .expect(200);
    const names = [...(await unzip(res.body as Buffer)).keys()];
    expect(names.some((n) => n.includes("Organizer base_v1.stl"))).toBe(true);
    expect(names.some((n) => n.includes("/base_v1.stl"))).toBe(false);
  });

  it("always keeps the extension", async () => {
    const project = await createSimpleProject(member.agent, [
      { name: "base.stl", content: binaryStl() },
      { name: "lid.STP", content: step() },
    ]);
    const [base, lid] = project.sourceFiles;
    expect((await renamed(project, base!, "top.stl")).label).toBe("top.stl");
    expect((await renamed(project, base!, "TOP.STL")).label).toBe("TOP.stl");
    expect((await renamed(project, base!, "top.pdf")).label).toBe(
      "top.pdf.stl",
    );
    expect((await renamed(project, lid!, "cover")).label).toBe("cover.STP");
  });

  it("rejects a name another file has, in any case, but allows a case change", async () => {
    const project = await createSimpleProject(member.agent, [
      { name: "base.stl", content: binaryStl() },
      { name: "lid.stl", content: binaryStl() },
    ]);
    const [base] = project.sourceFiles;
    const taken = await rename(project, base!, "LID").expect(409);
    expect(taken.body.error.message).toContain("LID.stl");
    expect((await renamed(project, base!, "BASE")).label).toBe("BASE.stl");
  });

  it("only allows a name that works as a filename", async () => {
    const project = await createSimpleProject();
    const file = project.sourceFiles[0]!;
    for (const name of ["", "   ", "a/b", "a:b", "what?", "x".repeat(201), 5]) {
      await rename(project, file, name).expect(400);
    }
    await member.agent
      .patch(`/api/projects/${project.id}/sources/${file.id}`)
      .send({})
      .expect(400);
    await renamed(project, file, "x".repeat(200));
  });

  it("is for the owner and the admin", async () => {
    const project = await createSimpleProject();
    const file = project.sourceFiles[0]!;
    await rename(project, file, "x", other.agent).expect(403);
    await request(ctx.app)
      .patch(`/api/projects/${project.id}/sources/${file.id}`)
      .send({ name: "x" })
      .expect(401);
    await rename(project, file, "by admin", owner.agent).expect(200);
    await rename(project, { id: "nope" }, "x").expect(404);

    await member.agent.delete(`/api/projects/${project.id}`).expect(204);
    await rename(project, file, "after trash").expect(404);
  });

  it("renames documents too", async () => {
    const project = await createSimpleProject(member.agent, [
      { name: "base.stl", content: binaryStl() },
      { name: "Guide.pdf", content: pdf() },
    ]);
    const guide = project.sourceFiles.find((f) => f.kind === "pdf")!;
    const updated = await renamed(project, guide, "Assembly guide");
    expect(updated.versions[0]?.downloadFilename).toBe(
      "Desk Organizer_Assembly guide_v1.pdf",
    );
  });
  it("follows a project rename and cuts a long project title", async () => {
    const project = await createSimpleProject();
    const long = "A".repeat(80);
    const res = await member.agent
      .patch(`/api/projects/${project.id}`)
      .send({ title: long, categoryId: UNCATEGORIZED_ID })
      .expect(200);
    const version = projectResponseSchema.parse(res.body).project
      .sourceFiles[0]!.versions[0]!;
    expect(version.downloadFilename).toBe(`${"A".repeat(50)}_base_v1.stl`);

    const download = await request(ctx.app)
      .get(version.downloadUrl)
      .responseType("blob")
      .expect(200);
    expect(download.headers["content-disposition"]).toContain(
      `${"A".repeat(50)}_base_v1.stl`,
    );
  });

  it("keeps a long project and file name within 240 bytes", async () => {
    const project = await createSimpleProject();
    await member.agent
      .patch(`/api/projects/${project.id}`)
      .send({ title: "A".repeat(80), categoryId: UNCATEGORIZED_ID })
      .expect(200);
    const updated = await renamed(
      project,
      project.sourceFiles[0]!,
      "b".repeat(200),
    );
    const version = updated.versions[0]!;
    expect(Buffer.byteLength(version.downloadFilename)).toBeLessThanOrEqual(
      240,
    );
    expect(version.downloadFilename).toMatch(/^A{50}_b+_v1\.stl$/);

    const download = await request(ctx.app)
      .get(version.downloadUrl)
      .responseType("blob")
      .expect(200);
    expect(download.headers["content-disposition"]).toContain(
      version.downloadFilename,
    );
  });
});

describe("PDF documents", () => {
  const stl = () => ({ name: "base.stl", content: binaryStl() });
  const guide = () => ({ name: "Guide.pdf", content: pdf() });
  const NEEDS_FILE = /needs at least one file/;

  const document = (project: Project) =>
    project.sourceFiles.find((f) => f.kind === "pdf")!;

  it("are stored as versioned files beside the models", async () => {
    const project = await createSimpleProject(member.agent, [stl(), guide()]);
    expect(project.sourceFiles.map((f) => f.kind).sort()).toEqual([
      "pdf",
      "stl",
    ]);
    expect(document(project).versions[0]).toMatchObject({
      downloadFilename: "Desk Organizer_Guide_v1.pdf",
      stats: null,
      thumbnailUrl: null,
    });

    const res = await request(ctx.app)
      .get(document(project).versions[0]!.downloadUrl)
      .expect(200);
    expect(res.headers["content-disposition"]).toMatch(/^attachment/);
    expect(res.headers["content-type"]).toBe("application/pdf");
  });

  it("can't make up a project on their own", async () => {
    const res = await createProject(
      member.agent,
      { title: "Manual", categoryId: UNCATEGORIZED_ID },
      [guide()],
    );
    expect(res.status).toBe(400);
    expect(res.text).toMatch(/at least one model or 3MF profile/);
    expect(await ctx.db.project.count()).toBe(0);
  });

  it("must have a PDF header", async () => {
    const res = await createProject(
      member.agent,
      { title: "Fake", categoryId: UNCATEGORIZED_ID },
      [stl(), { name: "Guide.pdf", content: Buffer.from("just text") }],
    );
    expect(res.status).toBe(400);
    expect(res.text).toMatch(/not a valid PDF/);
  });

  it("take new versions that are PDFs only", async () => {
    const project = await createSimpleProject();
    const added = projectResponseSchema.parse(
      (
        await member.agent
          .post(`/api/projects/${project.id}/sources`)
          .attach("files", pdf(), "Guide.pdf")
          .expect(201)
      ).body,
    ).project;
    const url = `/api/projects/${project.id}/sources/${document(added).id}/versions`;

    await member.agent.post(url).attach("file", pdf(), "new.pdf").expect(201);
    const res = await member.agent
      .post(url)
      .attach("file", binaryStl(), "base.stl")
      .expect(400);
    expect(res.text).toMatch(/same file type \(PDF\)/);
  });

  it("can always be deleted, but don't stand in for a model", async () => {
    const project = await createSimpleProject(member.agent, [stl(), guide()]);
    const base = `/api/projects/${project.id}/sources`;
    const model = project.sourceFiles.find((f) => f.kind === "stl")!;

    const refused = await member.agent
      .delete(`${base}/${model.id}`)
      .expect(400);
    expect(refused.text).toMatch(NEEDS_FILE);
    await member.agent
      .delete(`${base}/${model.id}/versions/${model.versions[0]!.id}`)
      .expect(400);
    await member.agent.delete(`${base}/${document(project).id}`).expect(204);

    // By way of its only version too.
    const again = projectResponseSchema.parse(
      (
        await member.agent
          .post(base)
          .attach("files", pdf(), "Guide.pdf")
          .expect(201)
      ).body,
    ).project;
    const file = document(again);
    await member.agent
      .delete(`${base}/${file.id}/versions/${file.versions[0]!.id}`)
      .expect(204);
  });

  it("are in their own folder of the download", async () => {
    const project = await createSimpleProject(member.agent, [stl(), guide()]);
    const res = await request(ctx.app)
      .get(`/api/projects/${project.id}/download`)
      .buffer(true)
      .parse((response, done) => {
        const chunks: Buffer[] = [];
        response.on("data", (c: Buffer) => chunks.push(c));
        response.on("end", () => done(null, Buffer.concat(chunks)));
      })
      .expect(200);
    const entries = await unzip(res.body as Buffer);
    expect([...entries.keys()].sort()).toEqual([
      "documents/Guide_v1.pdf",
      "sources/base_v1.stl",
    ]);
  });
});
