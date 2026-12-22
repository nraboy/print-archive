import { existsSync } from "node:fs";
import request from "supertest";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  projectListResponseSchema,
  projectResponseSchema,
  UNCATEGORIZED_ID,
  type Project,
} from "@print-archive/shared";
import {
  bambuThreeMf,
  binaryStl,
  plainThreeMf,
  unzip,
  pdf,
  zipMethods,
} from "../../test/fixtures";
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

type Upload = { name: string; content: Buffer };

async function createProject(
  files: Upload[],
  extra: Record<string, unknown> = {},
  agent: Agent = member.agent,
) {
  let req = agent.post("/api/projects").field(
    "data",
    JSON.stringify({
      title: "Coin Tube",
      categoryId: UNCATEGORIZED_ID,
      ...extra,
    }),
  );
  for (const file of files) req = req.attach("files", file.content, file.name);
  return req;
}

async function created(
  files: Upload[],
  extra: Record<string, unknown> = {},
): Promise<Project> {
  const res = await createProject(files, extra);
  expect(res.status).toBe(201);
  return projectResponseSchema.parse(res.body).project;
}

function addProfile(
  project: Project,
  file: Upload,
  fields: Record<string, string> = {},
  agent: Agent = member.agent,
) {
  let req = agent.post(`/api/projects/${project.id}/profiles`);
  for (const [k, v] of Object.entries(fields)) req = req.field(k, v);
  return req.attach("file", file.content, file.name);
}

async function added(
  project: Project,
  file: Upload,
  fields: Record<string, string> = {},
) {
  const res = await addProfile(project, file, fields);
  expect(res.status).toBe(201);
  return projectResponseSchema.parse(res.body).project;
}

const names = (project: Project) =>
  project.profiles.map((p) => `${p.name}${p.isDefault ? "*" : ""}`);
const tmf = async (name: string, profileTitle?: string) => ({
  name,
  content: await bambuThreeMf(profileTitle ? { profileTitle } : {}),
});

describe("creating profiles", () => {
  it("creates a project from a 3MF, pre-filling name and description", async () => {
    const project = await created([
      {
        name: "tube.3mf",
        content: await bambuThreeMf({
          profileTitle: "Fast PLA",
          profileDescriptionHtml: "<p>Quick</p>",
        }),
      },
    ]);
    expect(project.sourceFiles).toEqual([]);
    expect(project.profiles).toHaveLength(1);
    const [profile] = project.profiles;
    expect(profile).toMatchObject({
      name: "Fast PLA",
      description: "Quick",
      isDefault: true,
    });
    expect(profile!.versions[0]).toMatchObject({
      version: 1,
      originalFilename: "tube.3mf",
      downloadFilename: "Coin Tube_Fast PLA_v1.3mf",
      thumbnailUrl: null,
    });
    expect(profile!.versions[0]!.info.printer).toBe("Bambu Lab X2D");
    expect(
      existsSync(ctx.storage.profileVersionPath(project.id, profile!.id, 1)),
    ).toBe(true);
  });

  it("uses names chosen in the browser, matched by filename", async () => {
    const project = await created(
      [
        await tmf("a.3mf", "Same"),
        await tmf("b.3mf", "Same"),
        { name: "base.stl", content: binaryStl() },
      ],
      {
        profiles: [{ filename: "B.3MF", name: "Renamed", description: "Mine" }],
      },
    );
    expect(names(project)).toEqual(["Same*", "Renamed"]);
    expect(project.profiles[1]?.description).toBe("Mine");
    expect(project.sourceFiles).toHaveLength(1);
  });

  it("falls back to the filename when the 3MF has no name", async () => {
    const project = await created([
      { name: "Plain Part.3mf", content: await plainThreeMf() },
    ]);
    expect(project.profiles[0]?.name).toBe("Plain Part");
    expect(project.profiles[0]?.versions[0]?.info.plates).toEqual([]);
  });

  it("names a profile 'Profile' when neither the 3MF nor the filename has a name", async () => {
    const project = await created([
      { name: ".3mf", content: await plainThreeMf() },
    ]);
    expect(project.profiles[0]?.name).toBe("Profile");
  });

  it("stores 3MFs in Download all without compressing them again", async () => {
    const threeMf = await bambuThreeMf();
    const project = await created([
      { name: "Cube.3mf", content: threeMf },
      { name: "base.stl", content: binaryStl(1) },
    ]);
    const res = await request(ctx.app)
      .get(`/api/projects/${project.id}/download`)
      .responseType("blob")
      .expect(200);
    const zip = res.body as Buffer;
    // bambuThreeMf() has no title, so the profile is named after the file.
    expect((await unzip(zip)).get("profiles/Cube_v1.3mf")).toEqual(threeMf);
    const methods = await zipMethods(zip);
    expect(methods.get("profiles/Cube_v1.3mf")).toBe(0);
    expect(methods.get("sources/base_v1.stl")).toBe(8);
  });

  it("rejects duplicate names (case-insensitive) and leaves nothing behind", async () => {
    const res = await createProject([
      await tmf("a.3mf", "Fast"),
      await tmf("b.3mf", "FAST"),
    ]);
    expect(res.status).toBe(409);
    expect(res.body.error.message).toMatch(/already exists/);
    expect(await ctx.db.project.count()).toBe(0);

    const project = await created([await tmf("a.3mf", "Fast")]);
    const again = await addProfile(project, await tmf("c.3mf", "fast"));
    expect(again.status).toBe(409);
    // Renaming in the browser resolves it.
    const renamed = await added(project, await tmf("c.3mf", "fast"), {
      name: "Fast 2",
    });
    expect(names(renamed)).toEqual(["Fast*", "Fast 2"]);
  });

  it("only takes 3MFs as profiles, and never gcode.3mf", async () => {
    const project = await created([await tmf("a.3mf")]);
    await addProfile(project, { name: "x.stl", content: binaryStl() }).expect(
      400,
    );
    const gcode = await addProfile(project, {
      name: "a.gcode.3mf",
      content: await bambuThreeMf(),
    });
    expect(gcode.status).toBe(400);
    const sources = await member.agent
      .post(`/api/projects/${project.id}/sources`)
      .attach("files", await bambuThreeMf(), "b.3mf");
    expect(sources.status).toBe(400);
    expect(sources.body.error.message).toMatch(/as profiles/);
  });

  it("keeps an emptied description instead of using the 3MF's", async () => {
    const project = await created([await tmf("a.3mf", "A")]);
    const next = await added(
      project,
      {
        name: "b.3mf",
        content: await bambuThreeMf({
          profileTitle: "B",
          profileDescriptionHtml: "<p>From the file</p>",
        }),
      },
      { name: "B", description: "" },
    );
    expect(next.profiles.find((p) => p.name === "B")!.description).toBe("");
  });

  it("only lets the owner or admin add profiles", async () => {
    const project = await created([await tmf("a.3mf", "A")]);
    await addProfile(project, await tmf("b.3mf", "B"), {}, other.agent).expect(
      403,
    );
    await request(ctx.app)
      .post(`/api/projects/${project.id}/profiles`)
      .attach("file", await bambuThreeMf(), "b.3mf")
      .expect(401);
    await addProfile(project, await tmf("b.3mf", "B"), {}, admin.agent).expect(
      201,
    );
  });
});

describe("default profile and ordering", () => {
  it("lists the default first, then alphabetically, and can change the default", async () => {
    let project = await created([await tmf("z.3mf", "Zebra")]);
    project = await added(project, await tmf("b.3mf", "beta"));
    project = await added(project, await tmf("a.3mf", "Alpha"));
    expect(names(project)).toEqual(["Zebra*", "Alpha", "beta"]);

    const beta = project.profiles.find((p) => p.name === "beta")!;
    const res = await member.agent
      .post(`/api/projects/${project.id}/profiles/${beta.id}/default`)
      .expect(200);
    expect(names(projectResponseSchema.parse(res.body).project)).toEqual([
      "beta*",
      "Alpha",
      "Zebra",
    ]);
  });

  it("makes the first remaining profile alphabetically the default when the default is deleted", async () => {
    let project = await created([
      await tmf("m.3mf", "Middle"),
      await tmf("z.3mf", "Zed"),
      await tmf("a.3mf", "Apple"),
    ]);
    expect(names(project)).toEqual(["Middle*", "Apple", "Zed"]);
    await member.agent
      .delete(`/api/projects/${project.id}/profiles/${project.profiles[0]!.id}`)
      .expect(204);
    project = projectResponseSchema.parse(
      (await request(ctx.app).get(`/api/projects/${project.id}`)).body,
    ).project;
    expect(names(project)).toEqual(["Apple*", "Zed"]);
  });
});

describe("editing profiles", () => {
  it("changes only the displayed name and description", async () => {
    const project = await created([await tmf("a.3mf", "Original")]);
    const profile = project.profiles[0]!;
    const res = await member.agent
      .patch(`/api/projects/${project.id}/profiles/${profile.id}`)
      .send({ name: "  Better  ", description: "**New**" })
      .expect(200);
    const updated = projectResponseSchema.parse(res.body).project.profiles[0]!;
    expect(updated).toMatchObject({ name: "Better", description: "**New**" });
    expect(updated.versions[0]?.info.title).toBe("Original");
    expect(updated.versions[0]?.downloadFilename).toBe(
      "Coin Tube_Better_v1.3mf",
    );
  });

  it("rejects a name another profile uses, but allows changing case", async () => {
    let project = await created([await tmf("a.3mf", "One")]);
    project = await added(project, await tmf("b.3mf", "Two"));
    const one = project.profiles.find((p) => p.name === "One")!;
    await member.agent
      .patch(`/api/projects/${project.id}/profiles/${one.id}`)
      .send({ name: "two" })
      .expect(409);
    await member.agent
      .patch(`/api/projects/${project.id}/profiles/${one.id}`)
      .send({ name: "ONE" })
      .expect(200);
    await member.agent
      .patch(`/api/projects/${project.id}/profiles/${one.id}`)
      .send({ name: "" })
      .expect(400);
    await other.agent
      .patch(`/api/projects/${project.id}/profiles/${one.id}`)
      .send({ name: "x" })
      .expect(403);
  });
});

describe("profile versions", () => {
  async function newVersion(project: Project, file: Upload, notes?: string) {
    let req = member.agent.post(
      `/api/projects/${project.id}/profiles/${project.profiles[0]!.id}/versions`,
    );
    if (notes) req = req.field("notes", notes);
    return req.attach("file", file.content, file.name);
  }

  it("adds versions that keep the name but store their own parsed data", async () => {
    const project = await created([await tmf("a.3mf", "Fast")]);
    const res = await newVersion(
      project,
      await tmf("a2.3mf", "Something Else"),
      "Thinner walls",
    );
    expect(res.status).toBe(201);
    const profile = projectResponseSchema.parse(res.body).project.profiles[0]!;
    expect(profile.name).toBe("Fast");
    expect(
      profile.versions.map((v) => [v.version, v.notes, v.info.title]),
    ).toEqual([
      [2, "Thinner walls", "Something Else"],
      [1, null, "Fast"],
    ]);
  });

  it("requires a 3MF", async () => {
    const project = await created([await tmf("a.3mf", "Fast")]);
    const res = await newVersion(project, {
      name: "a.stl",
      content: binaryStl(),
    });
    expect(res.status).toBe(400);
    expect(res.body.error.message).toMatch(/same file type \(3MF\)/);
  });

  it("deletes only the latest version; a reused number starts clean", async () => {
    let project = await created([
      await tmf("a.3mf", "Fast"),
      { name: "base.stl", content: binaryStl() },
    ]);
    project = projectResponseSchema.parse(
      (await newVersion(project, await tmf("a.3mf"))).body,
    ).project;
    const profile = project.profiles[0]!;
    const [v2, v1] = profile.versions;
    await member.agent
      .delete(
        `/api/projects/${project.id}/profiles/${profile.id}/versions/${v1!.id}`,
      )
      .expect(400);
    await member.agent
      .delete(
        `/api/projects/${project.id}/profiles/${profile.id}/versions/${v2!.id}`,
      )
      .expect(204);
    expect(
      existsSync(ctx.storage.profileVersionPath(project.id, profile.id, 2)),
    ).toBe(false);

    // Deleting the only version deletes the profile (another file remains).
    await member.agent
      .delete(
        `/api/projects/${project.id}/profiles/${profile.id}/versions/${v1!.id}`,
      )
      .expect(204);
    expect(await ctx.db.profile.count()).toBe(0);
  });
});

describe("at least one file", () => {
  it("counts profiles and source files together", async () => {
    const project = await created([await tmf("a.3mf", "Only")]);
    const profile = project.profiles[0]!;
    await member.agent
      .delete(`/api/projects/${project.id}/profiles/${profile.id}`)
      .expect(400);
    await member.agent
      .delete(
        `/api/projects/${project.id}/profiles/${profile.id}/versions/${profile.versions[0]!.id}`,
      )
      .expect(400);

    // With an STL added, the profile can go; then the STL is the last file.
    const withStl = projectResponseSchema.parse(
      (
        await member.agent
          .post(`/api/projects/${project.id}/sources`)
          .attach("files", binaryStl(), "base.stl")
      ).body,
    ).project;
    await member.agent
      .delete(`/api/projects/${project.id}/profiles/${profile.id}`)
      .expect(204);
    await member.agent
      .delete(
        `/api/projects/${project.id}/sources/${withStl.sourceFiles[0]!.id}`,
      )
      .expect(400);
  });
});

describe("documents and the last file", () => {
  it("doesn't let a PDF stand in for the last profile", async () => {
    const project = await created([
      await tmf("a.3mf", "Only"),
      { name: "Guide.pdf", content: pdf() },
    ]);
    await member.agent
      .delete(`/api/projects/${project.id}/profiles/${project.profiles[0]!.id}`)
      .expect(400);
  });
});

describe("downloads and thumbnails", () => {
  const png = () => {
    const b = Buffer.alloc(64);
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]).copy(b);
    b.write("IHDR", 12, "latin1");
    b.writeUInt32BE(640, 16);
    b.writeUInt32BE(480, 20);
    return b;
  };

  it("downloads a version as <name>_v<N>.3mf and zips profiles under profiles/", async () => {
    const content = await bambuThreeMf({ profileTitle: "0.4mm PLA" });
    const project = await created([
      { name: "a.3mf", content },
      { name: "base.stl", content: binaryStl() },
    ]);
    const version = project.profiles[0]!.versions[0]!;
    const res = await request(ctx.app)
      .get(version.downloadUrl)
      .buffer(true)
      .responseType("blob")
      .expect(200);
    expect(res.headers["content-disposition"]).toMatch(
      /Coin Tube_0\.4mm PLA_v1\.3mf/,
    );
    expect(Buffer.from(res.body as Buffer).equals(content)).toBe(true);

    // "Open in slicer" URLs end in a filename, which is ignored.
    const named = await request(ctx.app)
      .get(`${version.downloadUrl}/0.4mm_PLA_v1.3mf`)
      .buffer(true)
      .responseType("blob")
      .expect(200);
    expect(Buffer.from(named.body as Buffer).equals(content)).toBe(true);

    const zip = await request(ctx.app)
      .get(`/api/projects/${project.id}/download`)
      .buffer(true)
      .responseType("blob")
      .expect(200);
    const entries = await unzip(Buffer.from(zip.body as Buffer));
    expect([...entries.keys()].sort()).toEqual([
      "profiles/0.4mm PLA_v1.3mf",
      "sources/base_v1.stl",
    ]);
  });

  it("removes a slash from a download filename without cutting the name", async () => {
    const project = await created([await tmf("a.3mf", "0.2/0.4 PLA")]);
    expect(project.profiles[0]!.versions[0]!.downloadFilename).toBe(
      "Coin Tube_0.20.4 PLA_v1.3mf",
    );
  });

  it("numbers ZIP entries whose names match once invalid characters are removed", async () => {
    const project = await created([
      await tmf("a.3mf", "PLA"),
      await tmf("b.3mf", "PLA?"),
      await tmf("c.3mf", "pla*"),
      { name: "base.stl", content: binaryStl(1) },
      { name: "base?.stl", content: binaryStl(2) },
    ]);
    const zip = await request(ctx.app)
      .get(`/api/projects/${project.id}/download`)
      .buffer(true)
      .responseType("blob")
      .expect(200);
    const entries = await unzip(Buffer.from(zip.body as Buffer));
    // Compared case-insensitively, as Windows and macOS would extract them.
    const lower = [...entries.keys()].map((name) => name.toLowerCase());
    expect(lower.sort()).toEqual([
      "profiles/pla_v1 (2).3mf",
      "profiles/pla_v1 (3).3mf",
      "profiles/pla_v1.3mf",
      "sources/base_v1 (2).stl",
      "sources/base_v1.stl",
    ]);
  });

  it("stores profile thumbnails; the default profile's comes first for the project", async () => {
    let project = await created([
      { name: "base.stl", content: binaryStl() },
      await tmf("a.3mf", "A"),
    ]);
    const stl = project.sourceFiles[0]!.versions[0]!;
    const profile = project.profiles[0]!.versions[0]!;

    const put = (id: string) =>
      member.agent
        .put(`/api/files/${id}/thumbnail`)
        .set("Content-Type", "image/png")
        .send(png());
    project = projectResponseSchema.parse(
      (await put(stl.id).expect(200)).body,
    ).project;
    // The default profile has no snapshot yet, so the STL's is used.
    expect(project.thumbnailUrl).toContain(stl.id);
    project = projectResponseSchema.parse(
      (await put(profile.id).expect(200)).body,
    ).project;
    expect(project.thumbnailUrl).toContain(profile.id);
    expect(project.profiles[0]!.versions[0]!.thumbnailUrl).toBe(
      project.thumbnailUrl,
    );

    const list = projectListResponseSchema.parse(
      (await request(ctx.app).get("/api/projects")).body,
    );
    expect(list.projects[0]?.thumbnailUrl).toBe(project.thumbnailUrl);
    await request(ctx.app).get(project.thumbnailUrl!).expect(200);
  });
});

describe("long descriptions", () => {
  it("shortens a 3MF's, instead of refusing the project", async () => {
    const res = await member.agent
      .post("/api/projects")
      .field(
        "data",
        JSON.stringify({ title: "Long", categoryId: "uncategorized" }),
      )
      .attach(
        "files",
        await bambuThreeMf({
          title: "A",
          profileDescriptionHtml: `<p>${"word ".repeat(4000)}</p>`,
        }),
        "a.3mf",
      )
      .expect(201);
    const { project } = projectResponseSchema.parse(res.body);
    expect(project.profiles[0]!.description.length).toBeLessThanOrEqual(10_000);
    expect(project.profiles[0]!.description.endsWith("…")).toBe(true);
  });

  it("accepts five long non-English ones at once", async () => {
    const names = ["a", "b", "c", "d", "e"];
    let req = member.agent.post("/api/projects").field(
      "data",
      JSON.stringify({
        title: "Long",
        categoryId: "uncategorized",
        profiles: names.map((name) => ({
          filename: `${name}.3mf`,
          name,
          // Three bytes each: far more than multer allows a field by default.
          description: "印".repeat(10_000),
        })),
      }),
    );
    for (const name of names) {
      req = req.attach("files", await bambuThreeMf({}), `${name}.3mf`);
    }
    await req.expect(201);
  });
});
