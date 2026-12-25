import { readdir } from "node:fs/promises";
import request from "supertest";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  apiErrorSchema,
  projectResponseSchema,
  UNCATEGORIZED_ID,
  type Project,
} from "@print-archive/shared";
import {
  BAMBU_SETTINGS,
  bambuThreeMf,
  plainThreeMf,
  slicedThreeMf,
} from "../../test/fixtures";
import {
  createTestContext,
  registerAgent,
  type TestContext,
} from "../../test/helpers";

let ctx: TestContext;
let member: Awaited<ReturnType<typeof registerAgent>>;
let admin: Awaited<ReturnType<typeof registerAgent>>;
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

const plates = [
  { name: "Tubes", objects: [{ name: "tube.stl" }] },
  { name: "Lids", objects: [{ name: "lid.stl" }] },
];
const sliced = [
  {
    name: "Tubes",
    objects: ["tube.stl"],
    seconds: 3600,
    grams: 40.25,
    meters: 13.1,
  },
  {
    name: "Lids",
    objects: ["lid.stl"],
    seconds: 900,
    grams: 9.75,
    meters: 3.2,
  },
];

async function projectWithProfile(content?: Buffer): Promise<Project> {
  const res = await member.agent
    .post("/api/projects")
    .field(
      "data",
      JSON.stringify({ title: "Coins", categoryId: UNCATEGORIZED_ID }),
    )
    .attach("files", content ?? (await bambuThreeMf({ plates })), "tube.3mf");
  expect(res.status).toBe(201);
  return projectResponseSchema.parse(res.body).project;
}

function gcodePath(project: Project, versionIndex = 0) {
  const profile = project.profiles[0]!;
  const version = profile.versions[versionIndex]!;
  return `/api/projects/${project.id}/profiles/${profile.id}/versions/${version.id}/gcode`;
}

async function putGcode(
  project: Project,
  content: Buffer,
  {
    agent = member.agent,
    name = "tube.gcode.3mf",
    versionIndex = 0,
    force = false,
  }: {
    agent?: Agent;
    name?: string;
    versionIndex?: number;
    force?: boolean;
  } = {},
) {
  return agent
    .put(`${gcodePath(project, versionIndex)}${force ? "?force=true" : ""}`)
    .attach("file", content, name);
}

describe("gcode.3mf data", () => {
  it("adds totals and per-plate stats to the version, without storing the file", async () => {
    const project = await projectWithProfile();
    const res = await putGcode(
      project,
      await slicedThreeMf({ plates: sliced }),
    );
    expect(res.status).toBe(200);
    const gcode = projectResponseSchema.parse(res.body).project.profiles[0]!
      .versions[0]!.gcode;
    expect(gcode).toMatchObject({
      printSeconds: 4500,
      grams: 50,
      meters: 16.3,
      plates: [
        { index: 1, name: "Tubes", printSeconds: 3600, grams: 40.25 },
        { index: 2, name: "Lids", printSeconds: 900, grams: 9.75 },
      ],
    });
    expect(gcode?.addedAt).toBeTruthy();

    // Anonymous visitors see it too.
    const anon = await request(ctx.app).get(`/api/projects/${project.id}`);
    expect(
      projectResponseSchema.parse(anon.body).project.profiles[0]!.versions[0]!
        .gcode?.printSeconds,
    ).toBe(4500);

    // Never stored: the files volume holds only the 3MF (and nothing is left in the cache).
    const profileDir = ctx.storage.profileDir(
      project.id,
      project.profiles[0]!.id,
    );
    expect(await readdir(profileDir)).toEqual(["v1.3mf"]);
    expect(await readdir(ctx.storage.uploadTempDir)).toEqual([]);
  });

  it("accepts partial slices", async () => {
    const project = await projectWithProfile();
    const res = await putGcode(
      project,
      await slicedThreeMf({ plates: sliced, sliced: [2] }),
    );
    expect(res.status).toBe(200);
    const gcode = projectResponseSchema.parse(res.body).project.profiles[0]!
      .versions[0]!.gcode;
    expect(gcode?.plates.map((p) => p.index)).toEqual([2]);
    expect(gcode?.printSeconds).toBe(900);
  });

  it("rejects a mismatch and lists the differing fields", async () => {
    const project = await projectWithProfile();
    const res = await putGcode(
      project,
      await slicedThreeMf({
        plates: sliced,
        settings: { ...BAMBU_SETTINGS, layer_height: "0.16" },
      }),
    );
    expect(res.status).toBe(422);
    const { error } = apiErrorSchema.parse(res.body);
    expect(error.message).toMatch(/doesn't match v1/);
    expect(error.message).toContain("layer_height: 0.2 vs 0.16");
    expect(error.mismatches).toEqual([
      { field: "layer_height", profile: "0.2", gcode: "0.16" },
    ]);
    const after = await request(ctx.app).get(`/api/projects/${project.id}`);
    expect(
      projectResponseSchema.parse(after.body).project.profiles[0]!.versions[0]!
        .gcode,
    ).toBeNull();
    expect(await readdir(ctx.storage.uploadTempDir)).toEqual([]);
  });

  it("takes a mismatch when forced, and marks it until a match replaces it", async () => {
    const project = await projectWithProfile();
    const mismatched = await slicedThreeMf({
      plates: sliced,
      settings: { ...BAMBU_SETTINGS, layer_height: "0.16" },
    });
    const matching = await slicedThreeMf({ plates: sliced });
    const gcodeOf = (res: { body: unknown }) =>
      projectResponseSchema.parse(res.body).project.profiles[0]!.versions[0]!
        .gcode;

    const forced = await putGcode(project, mismatched, { force: true });
    expect(forced.status).toBe(200);
    expect(gcodeOf(forced)).toMatchObject({ printSeconds: 4500, forced: true });
    // Forcing isn't remembered for the next upload.
    expect((await putGcode(project, mismatched)).status).toBe(422);
    // Checked after another request: a success cleans up as it closes.
    expect(await readdir(ctx.storage.uploadTempDir)).toEqual([]);

    expect(gcodeOf(await putGcode(project, matching))?.forced).toBe(false);
    // Forcing a file that matches doesn't mark it.
    expect(
      gcodeOf(await putGcode(project, matching, { force: true }))?.forced,
    ).toBe(false);
  });

  it("only skips the match when forced", async () => {
    const project = await projectWithProfile();
    const gcode = await slicedThreeMf({ plates: sliced });
    const force = true;
    expect(
      (await putGcode(project, Buffer.from("nope"), { force })).status,
    ).toBe(400);
    expect(
      (await putGcode(project, await bambuThreeMf({ plates }), { force }))
        .status,
    ).toBe(400);
    expect(
      (await putGcode(project, gcode, { force, name: "tube.3mf" })).status,
    ).toBe(400);
    expect(
      (await putGcode(project, gcode, { force, agent: other.agent })).status,
    ).toBe(403);

    const plain = await projectWithProfile(await plainThreeMf());
    const res = await putGcode(plain, gcode, { force });
    expect(res.status).toBe(400);
    expect(res.body.error.message).toMatch(/no slicer settings/);
  });

  it("still reads stats stored before uploads could be forced", async () => {
    const project = await projectWithProfile();
    await ctx.db.profileVersion.update({
      where: { id: project.profiles[0]!.versions[0]!.id },
      data: {
        gcode: JSON.stringify({
          printSeconds: 60,
          grams: 1,
          meters: 1,
          plates: [],
        }),
        gcodeAddedAt: new Date(),
      },
    });
    const res = await request(ctx.app).get(`/api/projects/${project.id}`);
    // Checked on the raw body: the schema would fill in the default itself.
    expect(res.body.project.profiles[0].versions[0].gcode).toMatchObject({
      printSeconds: 60,
      forced: false,
    });
  });

  it("replaces existing data, works for older versions, and can be removed", async () => {
    let project = await projectWithProfile();
    await putGcode(project, await slicedThreeMf({ plates: sliced }));

    // v2 with different settings; v1 keeps its own data.
    const v2 = await member.agent
      .post(
        `/api/projects/${project.id}/profiles/${project.profiles[0]!.id}/versions`,
      )
      .attach(
        "file",
        await bambuThreeMf({
          plates,
          settings: { ...BAMBU_SETTINGS, wall_loops: "4" },
        }),
        "tube.3mf",
      );
    project = projectResponseSchema.parse(v2.body).project;
    const [latest, first] = project.profiles[0]!.versions;
    expect(latest!.gcode).toBeNull();
    expect(first!.gcode?.printSeconds).toBe(4500);

    // v1's gcode doesn't match v2.
    expect(
      (await putGcode(project, await slicedThreeMf({ plates: sliced }))).status,
    ).toBe(422);

    // Replace v1's data with a partial slice (older versions allowed).
    const replaced = await putGcode(
      project,
      await slicedThreeMf({ plates: sliced, sliced: [1] }),
      { versionIndex: 1 },
    );
    expect(replaced.status).toBe(200);
    project = projectResponseSchema.parse(replaced.body).project;
    expect(project.profiles[0]!.versions[1]!.gcode?.printSeconds).toBe(3600);

    // Remove it again.
    const removed = await member.agent.delete(gcodePath(project, 1));
    expect(removed.status).toBe(200);
    expect(
      projectResponseSchema.parse(removed.body).project.profiles[0]!
        .versions[1]!.gcode,
    ).toBeNull();
  });

  it("checks the file type and contents", async () => {
    const project = await projectWithProfile();
    const wrongName = await putGcode(
      project,
      await slicedThreeMf({ plates: sliced }),
      { name: "tube.3mf" },
    );
    expect(wrongName.status).toBe(400);
    expect(wrongName.body.error.message).toMatch(/\.gcode\.3mf/);

    const unsliced = await putGcode(project, await bambuThreeMf({ plates }));
    expect(unsliced.status).toBe(400);
    expect(unsliced.body.error.message).toMatch(/Not a sliced/);

    const junk = await putGcode(project, Buffer.from("nope"));
    expect(junk.status).toBe(400);

    const missing = await member.agent.put(gcodePath(project));
    expect(missing.status).toBe(400);
  });

  it("can't match a profile whose 3MF has no slicer settings", async () => {
    const project = await projectWithProfile(await plainThreeMf());
    const res = await putGcode(
      project,
      await slicedThreeMf({ plates: sliced }),
    );
    expect(res.status).toBe(400);
    expect(res.body.error.message).toMatch(/no slicer settings/);
  });

  it("is limited to the owner and the admin", async () => {
    const project = await projectWithProfile();
    const gcode = await slicedThreeMf({ plates: sliced });
    expect(
      (
        await request(ctx.app)
          .put(gcodePath(project))
          .attach("file", gcode, "a.gcode.3mf")
      ).status,
    ).toBe(401);
    expect(
      (await putGcode(project, gcode, { agent: other.agent })).status,
    ).toBe(403);
    expect((await other.agent.delete(gcodePath(project))).status).toBe(403);
    expect(
      (await putGcode(project, gcode, { agent: admin.agent })).status,
    ).toBe(200);
    expect((await admin.agent.delete(gcodePath(project))).status).toBe(200);
  });

  it("404s for an unknown version", async () => {
    const project = await projectWithProfile();
    const res = await member.agent
      .put(
        `/api/projects/${project.id}/profiles/${project.profiles[0]!.id}/versions/nope/gcode`,
      )
      .attach("file", await slicedThreeMf({ plates: sliced }), "a.gcode.3mf");
    expect(res.status).toBe(404);
  });
});
