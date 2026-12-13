import { existsSync } from "node:fs";
import sharp from "sharp";
import request from "supertest";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  projectResponseSchema,
  UNCATEGORIZED_ID,
  type Project,
} from "@print-archive/shared";
import { bambuThreeMf } from "../../test/fixtures";
import {
  createTestContext,
  registerAgent,
  type TestContext,
} from "../../test/helpers";
import { createLogger } from "../logger";
import { checkLibrary } from "../services/library-check";
import { backfillPlateImages } from "../services/plate-images";

let ctx: TestContext;
let member: Awaited<ReturnType<typeof registerAgent>>;

beforeEach(async () => {
  ctx = await createTestContext();
  await registerAgent(ctx.app, "Nic");
  member = await registerAgent(ctx.app, "partner");
});
afterEach(async () => {
  await ctx.cleanup();
});

const plate = { name: "", objects: [{ name: "part.stl" }] };
const twoPlates = (images: number[]) =>
  bambuThreeMf({ plates: [plate, plate], images });

async function create(content: Buffer): Promise<Project> {
  const res = await member.agent
    .post("/api/projects")
    .field(
      "data",
      JSON.stringify({ title: "Coin Tube", categoryId: UNCATEGORIZED_ID }),
    )
    .attach("files", content, "tube.3mf");
  expect(res.status).toBe(201);
  return projectResponseSchema.parse(res.body).project;
}

const reload = async (id: string) =>
  projectResponseSchema.parse(
    (await request(ctx.app).get(`/api/projects/${id}`)).body,
  ).project;

const latest = (project: Project) => project.profiles[0]!.versions[0]!;

describe("plate images from a 3MF", () => {
  it("become the thumbnail and the later plates' images", async () => {
    const project = await create(await twoPlates([1, 2]));
    const version = latest(project);
    expect(version.thumbnailFromFile).toBe(true);
    expect(version.plateImages).toEqual([
      { plate: 2, url: `/api/files/${version.id}/plates/2.png` },
    ]);
    expect(project.thumbnailUrl).toBe(version.thumbnailUrl);

    for (const url of [version.thumbnailUrl!, version.plateImages[0]!.url]) {
      const res = await request(ctx.app).get(url).expect(200);
      const meta = await sharp(res.body as Buffer).metadata();
      expect(meta).toMatchObject({ width: 640, height: 480, hasAlpha: true });
    }
    await request(ctx.app)
      .get(`/api/files/${version.id}/plates/3.png`)
      .expect(404);
    expect(await checkLibrary(ctx.db, ctx.storage)).toEqual({
      missing: [],
      untracked: [],
      partials: [],
    });
  });

  it("are left out for plates the 3MF has none for", async () => {
    const version = latest(await create(await twoPlates([2])));
    expect(version.thumbnailUrl).toBeNull();
    expect(version.thumbnailFromFile).toBe(false);
    expect(version.plateImages).toHaveLength(1);
  });

  it("are copied for new versions, and removed with them", async () => {
    const project = await create(await twoPlates([]));
    const profileId = project.profiles[0]!.id;
    const base = `/api/projects/${project.id}/profiles/${profileId}/versions`;
    const res = await member.agent
      .post(base)
      .attach("file", await twoPlates([1, 2]), "tube.3mf")
      .expect(201);
    const version = latest(projectResponseSchema.parse(res.body).project);
    const image = ctx.storage.profilePlatePath(project.id, profileId, 2, 2);
    expect(version.thumbnailFromFile).toBe(true);
    expect(existsSync(image)).toBe(true);

    await member.agent.delete(`${base}/${version.id}`).expect(204);
    expect(existsSync(image)).toBe(false);
  });

  it("are copied at startup for versions that haven't been tried", async () => {
    const project = await create(await twoPlates([1, 2]));
    await ctx.db.profileVersion.updateMany({
      data: { plateImages: null, thumbnailUpdatedAt: null },
    });
    expect(latest(await reload(project.id)).plateImages).toEqual([]);

    await backfillPlateImages(ctx.db, ctx.storage, createLogger("error"));
    const version = latest(await reload(project.id));
    expect(version.thumbnailFromFile).toBe(true);
    expect(version.plateImages).toHaveLength(1);
  });
});
