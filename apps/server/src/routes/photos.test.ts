import { rm } from "node:fs/promises";
import { existsSync, readdirSync } from "node:fs";
import path from "node:path";
import sharp from "sharp";
import request from "supertest";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  collectionResponseSchema,
  dashboardSchema,
  projectListResponseSchema,
  projectResponseSchema,
  UNCATEGORIZED_ID,
  type Photo,
  type Project,
} from "@print-archive/shared";
import { projectThumbnailUrl } from "../services/projects";
import {
  bambuThreeMf,
  bandedPhoto,
  binaryStl,
  cameraPhoto,
  fcstd,
  photo,
  png,
  unzip,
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

async function createProject(
  files: { name: string; content: Buffer }[] = [
    { name: "base.stl", content: binaryStl() },
  ],
  title = "Desk Organizer",
): Promise<Project> {
  let req = member.agent
    .post("/api/projects")
    .field("data", JSON.stringify({ title, categoryId: UNCATEGORIZED_ID }));
  for (const file of files) req = req.attach("files", file.content, file.name);
  const res = await req;
  expect(res.status).toBe(201);
  return projectResponseSchema.parse(res.body).project;
}

function upload(
  projectId: string,
  image: Buffer,
  data: { profileId?: string } = {},
  agent: Agent = member.agent,
) {
  return agent
    .post(`/api/projects/${projectId}/photos`)
    .field("data", JSON.stringify(data))
    .attach("file", image, "IMG_1.jpg");
}

async function addPhoto(
  projectId: string,
  data: { profileId?: string } = {},
  image?: Buffer,
): Promise<Project> {
  const res = await upload(projectId, image ?? (await photo()), data);
  expect(res.status).toBe(201);
  return projectResponseSchema.parse(res.body).project;
}

async function getProject(id: string, agent: Agent = member.agent) {
  const res = await agent.get(`/api/projects/${id}`).expect(200);
  return projectResponseSchema.parse(res.body).project;
}

const folderOf = (projectId: string) =>
  path.join(ctx.storage.filesDir, "projects", projectId);

/** Every photo file of a project, relative to its folder. */
function photoFiles(projectId: string): string[] {
  if (!existsSync(folderOf(projectId))) return [];
  return readdirSync(folderOf(projectId), { recursive: true })
    .map(String)
    .filter((name) => name.endsWith(".webp"))
    .sort();
}

async function image(url: string, agent: Agent = member.agent) {
  const res = await agent
    .get(url)
    .buffer(true)
    .parse((response, callback) => {
      const chunks: Buffer[] = [];
      response.on("data", (chunk: Buffer) => chunks.push(chunk));
      response.on("end", () => callback(null, Buffer.concat(chunks)));
    })
    .expect(200);
  return { res, body: res.body as Buffer };
}

const size = async (data: Buffer) => {
  const { width, height, format } = await sharp(data).metadata();
  return { width, height, format };
};

/** "red" or "blue": the colour of one pixel. */
async function colourAt(data: Buffer, x: number, y: number): Promise<string> {
  const [r, , b] = await sharp(data)
    .extract({ left: x, top: y, width: 1, height: 1 })
    .raw()
    .toBuffer();
  return r! > b! ? "red" : "blue";
}

describe("uploading photos", () => {
  it("stores the two sizes and adds them in order", async () => {
    const project = await createProject();
    await addPhoto(project.id, {}, await photo(4000, 3000));
    const updated = await addPhoto(project.id);

    expect(updated.photos).toHaveLength(2);
    expect(photoFiles(project.id)).toHaveLength(4);
    const [first] = updated.photos;
    expect(await size((await image(first!.smallUrl)).body)).toEqual({
      width: 640,
      height: 480,
      format: "webp",
    });
    expect(await size((await image(first!.largeUrl)).body)).toEqual({
      width: 2400,
      height: 1800,
      format: "webp",
    });
  });

  it("center-crops the thumbnail and keeps the whole photo large", async () => {
    const project = await createProject();
    // 2:1, so 4:3 keeps the middle two thirds: the bands fall outside.
    const updated = await addPhoto(
      project.id,
      {},
      await bandedPhoto(1200, 600, 190),
    );
    const small = (await image(updated.photos[0]!.smallUrl)).body;
    expect(await colourAt(small, 2, 240)).toBe("blue");
    expect(await colourAt(small, 637, 240)).toBe("blue");

    const large = (await image(updated.photos[0]!.largeUrl)).body;
    expect(await size(large)).toMatchObject({ width: 1200, height: 600 });
    expect(await colourAt(large, 2, 300)).toBe("red");
  });

  it("turns photos upright and drops their metadata", async () => {
    const project = await createProject();
    const source = await cameraPhoto(800, 600);
    expect((await sharp(source).metadata()).exif).toBeDefined();

    const updated = await addPhoto(project.id, {}, source);
    const large = (await image(updated.photos[0]!.largeUrl)).body;
    expect(await size(large)).toMatchObject({ width: 600, height: 800 });
    expect((await sharp(large).metadata()).exif).toBeUndefined();
  });

  it("shrinks very large photos, up to 100 megapixels", async () => {
    const project = await createProject();
    const updated = await addPhoto(project.id, {}, await photo(10_000, 9000));
    const large = (await image(updated.photos[0]!.largeUrl)).body;
    expect(await size(large)).toMatchObject({ width: 2400, height: 2160 });

    await upload(project.id, await photo(10_100, 10_000)).expect(400);
  }, 30_000);

  it("accepts PNG and WebP", async () => {
    const project = await createProject();
    await addPhoto(project.id, {}, await photo(800, 600, "png"));
    await addPhoto(project.id, {}, await photo(800, 600, "webp"));
  });

  it.each([
    ["something that isn't an image", () => Promise.resolve(Buffer.from("no"))],
    ["a GIF", () => photo(800, 600, "gif")],
    ["a truncated file", async () => (await photo()).subarray(0, 300)],
    ["a fake PNG header", () => Promise.resolve(png())],
  ])("rejects %s", async (_name, make) => {
    const project = await createProject();
    const res = await upload(project.id, await make());
    expect(res.status).toBe(400);
    expect(photoFiles(project.id)).toEqual([]);
    expect(await ctx.db.photo.count()).toBe(0);
  });

  it("rejects photos over 50 MB", async () => {
    const project = await createProject();
    await upload(project.id, Buffer.alloc(51 * 1024 * 1024)).expect(413);
  });

  it("stops at eight project photos; a profile's is extra", async () => {
    const project = await createProject([
      { name: "a.3mf", content: await bambuThreeMf() },
    ]);
    for (let i = 0; i < 8; i++) await addPhoto(project.id);
    await upload(project.id, await photo()).expect(400);
    await addPhoto(project.id, { profileId: project.profiles[0]!.id });
  });

  it("is for the owner or admin", async () => {
    const project = await createProject();
    const data = await photo();
    await upload(project.id, data, {}, other.agent).expect(403);
    await request(ctx.app)
      .post(`/api/projects/${project.id}/photos`)
      .expect(401);
    await upload(project.id, data, {}, admin.agent).expect(201);
  });

  it("refuses a profile from another project", async () => {
    const project = await createProject();
    const second = await createProject(
      [{ name: "a.3mf", content: await bambuThreeMf() }],
      "Other",
    );
    await upload(project.id, await photo(), {
      profileId: second.profiles[0]!.id,
    }).expect(404);
  });
});

describe("serving photos", () => {
  it("shows them to anyone, cached for good", async () => {
    const project = await createProject();
    const updated = await addPhoto(project.id);
    const { smallUrl, largeUrl } = updated.photos[0]!;

    for (const url of [smallUrl, largeUrl]) {
      const res = await request(ctx.app).get(url).expect(200);
      expect(res.headers["content-type"]).toBe("image/webp");
      expect(res.headers["cache-control"]).toContain("immutable");
    }
  });

  it("doesn't let a missing file's 404 be cached", async () => {
    const project = await createProject();
    const updated = await addPhoto(project.id);
    const { id, smallUrl } = updated.photos[0]!;
    await rm(
      ctx.storage.photoPath(
        { id, projectId: project.id, profileId: null },
        "small",
      ),
    );

    const res = await request(ctx.app).get(smallUrl).expect(404);
    expect(res.headers["cache-control"] ?? "").not.toContain("immutable");
  });

  it("reports unknown photos and sizes as not found", async () => {
    const project = await createProject();
    const updated = await addPhoto(project.id);
    const id = updated.photos[0]!.id;
    await request(ctx.app).get("/api/photos/nope/small.webp").expect(404);
    await request(ctx.app).get(`/api/photos/${id}/full.webp`).expect(404);
  });
});

describe("managing photos", () => {
  const ids = (project: Project) => project.photos.map((p: Photo) => p.id);

  async function withThree() {
    const project = await createProject();
    await addPhoto(project.id);
    await addPhoto(project.id);
    return addPhoto(project.id);
  }

  it("reorders only the whole set", async () => {
    const project = await withThree();
    const order = [...ids(project)].reverse();
    const put = (photoIds: string[]) =>
      member.agent
        .put(`/api/projects/${project.id}/photos/order`)
        .send({ photoIds });

    await put(order.slice(1)).expect(409);
    await put([order[0]!, order[0]!, order[1]!]).expect(409);
    await put([...order.slice(1), "nope"]).expect(409);

    const res = await put(order).expect(200);
    expect(ids(projectResponseSchema.parse(res.body).project)).toEqual(order);
  });

  it("renumbers after deleting, so the next photo is the cover", async () => {
    const project = await withThree();
    const [first, second, third] = ids(project);
    const res = await member.agent
      .delete(`/api/projects/${project.id}/photos/${first}`)
      .expect(200);
    expect(ids(projectResponseSchema.parse(res.body).project)).toEqual([
      second,
      third,
    ]);
    const rows = await ctx.db.photo.findMany({ orderBy: { position: "asc" } });
    expect(rows.map((r) => r.position)).toEqual([0, 1]);
    expect(photoFiles(project.id)).toHaveLength(4);
  });

  it("won't delete another project's photo, or for a stranger", async () => {
    const project = await createProject();
    const second = await createProject(undefined, "Other");
    const id = (await addPhoto(project.id)).photos[0]!.id;
    await member.agent
      .delete(`/api/projects/${second.id}/photos/${id}`)
      .expect(404);
    await other.agent
      .delete(`/api/projects/${project.id}/photos/${id}`)
      .expect(403);
  });
});

describe("profile photos", () => {
  async function withProfile() {
    const project = await createProject([
      { name: "a.3mf", content: await bambuThreeMf({ title: "A" }) },
      { name: "base.stl", content: binaryStl() },
    ]);
    return { project, profileId: project.profiles[0]!.id };
  }

  it("replaces the profile's one photo", async () => {
    const { project, profileId } = await withProfile();
    const first = await addPhoto(project.id, { profileId });
    const second = await addPhoto(project.id, { profileId });
    expect(second.photos).toEqual([]);
    expect(second.profiles[0]!.photo!.id).not.toBe(
      first.profiles[0]!.photo!.id,
    );
    expect(await ctx.db.photo.count()).toBe(1);
    expect(photoFiles(project.id)).toHaveLength(2);
  });

  it("keeps the old photo when the new one is bad", async () => {
    const { project, profileId } = await withProfile();
    const before = await addPhoto(project.id, { profileId });
    await upload(project.id, Buffer.from("no"), { profileId }).expect(400);
    const after = await getProject(project.id);
    expect(after.profiles[0]!.photo).toEqual(before.profiles[0]!.photo);
  });

  it("keeps the old photo when the new one can't be stored", async () => {
    const { project, profileId } = await withProfile();
    const before = await addPhoto(project.id, { profileId });
    const files = photoFiles(project.id);
    const failing = vi
      .spyOn(ctx.storage, "moveIn")
      .mockRejectedValueOnce(new Error("disk full"));

    await upload(project.id, await photo(), { profileId }).expect(500);
    failing.mockRestore();

    const after = await getProject(project.id);
    expect(after.profiles[0]!.photo).toEqual(before.profiles[0]!.photo);
    expect(photoFiles(project.id)).toEqual(files);
  });

  it("leaves nothing behind when the second size can't be stored", async () => {
    const { project } = await withProfile();
    const move = ctx.storage.moveIn.bind(ctx.storage);
    let moves = 0;
    const failing = vi
      .spyOn(ctx.storage, "moveIn")
      .mockImplementation(async (from, to) => {
        if (++moves === 2) throw new Error("disk full");
        await move(from, to);
      });

    await upload(project.id, await photo()).expect(500);
    failing.mockRestore();

    expect(await ctx.db.photo.count()).toBe(0);
    expect(photoFiles(project.id)).toEqual([]);
  });

  it("stays through a new version", async () => {
    const { project, profileId } = await withProfile();
    await addPhoto(project.id, { profileId });
    const res = await member.agent
      .post(`/api/projects/${project.id}/profiles/${profileId}/versions`)
      .attach("file", await bambuThreeMf(), "a2.3mf")
      .expect(201);
    expect(
      projectResponseSchema.parse(res.body).project.profiles[0]!.photo,
    ).not.toBeNull();
  });

  it.each(["profile", "version"])(
    "goes when the %s is deleted",
    async (what) => {
      const { project, profileId } = await withProfile();
      await addPhoto(project.id, { profileId });
      const url = `/api/projects/${project.id}/profiles/${profileId}`;
      await member.agent
        .delete(
          what === "profile"
            ? url
            : `${url}/versions/${project.profiles[0]!.versions[0]!.id}`,
        )
        .expect(204);
      expect(await ctx.db.photo.count()).toBe(0);
      expect(photoFiles(project.id)).toEqual([]);
    },
  );
});

describe("photos with their project", () => {
  it("go when the project is deleted from the trash", async () => {
    const project = await createProject();
    await addPhoto(project.id);
    await member.agent.delete(`/api/projects/${project.id}`).expect(204);
    await member.agent.delete(`/api/trash/${project.id}`).expect(204);
    expect(await ctx.db.photo.count()).toBe(0);
    expect(existsSync(folderOf(project.id))).toBe(false);
  });

  it.each([
    ["delete", 0],
    ["absorb", 2],
  ])("on user %s leaves %i files", async (choice, files) => {
    const project = await createProject();
    await addPhoto(project.id);
    await admin.agent
      .delete(`/api/admin/users/${member.user.user.id}?projects=${choice}`)
      .expect(204);
    expect(photoFiles(project.id)).toHaveLength(files);
  });

  it("count towards storage used", async () => {
    const project = await createProject();
    const bytes = async () => {
      const res = await member.agent.get("/api/dashboard").expect(200);
      return dashboardSchema.parse(res.body).storageBytes;
    };
    const before = await bytes();
    await addPhoto(project.id);
    const row = await ctx.db.photo.findFirstOrThrow();
    expect(await bytes()).toBe(before + row.sizeBytes);
  });

  it("are in the library export", async () => {
    const project = await createProject([
      { name: "a.3mf", content: await bambuThreeMf({ profileTitle: "PLA" }) },
    ]);
    await addPhoto(project.id);
    await addPhoto(project.id, { profileId: project.profiles[0]!.id });
    const { body } = await image("/api/admin/export", admin.agent);
    const entries = await unzip(body);
    const root = "Uncategorized/Desk Organizer";
    expect([...entries.keys()].sort()).toEqual([
      `${root}/README.md`,
      `${root}/photos/PLA.webp`,
      `${root}/photos/photo-1.webp`,
      `${root}/profiles/PLA_v1.3mf`,
    ]);
    expect(entries.get(`${root}/README.md`)!.toString()).toContain(
      "- `photos/photo-1.webp`",
    );
  });
});

describe("the project image", () => {
  const at = new Date(0);
  const coverPhotos = [{ id: "cover" }];
  const profilePhoto = { id: "profile" };
  const version = (id: string) => ({
    versions: [{ id, thumbnailUpdatedAt: at }],
  });

  it("is the first of: cover, profile photo, profile render, STL render", () => {
    const profile = { ...version("p"), photo: profilePhoto };
    const stl = [version("s")];
    expect(
      projectThumbnailUrl({
        coverPhotos,
        defaultProfiles: [profile],
        stlFilesOldestFirst: stl,
      }),
    ).toBe("/api/photos/cover/small.webp");
    expect(
      projectThumbnailUrl({
        coverPhotos: [],
        defaultProfiles: [profile],
        stlFilesOldestFirst: stl,
      }),
    ).toBe("/api/photos/profile/small.webp");
    expect(
      projectThumbnailUrl({
        coverPhotos: [],
        defaultProfiles: [{ ...profile, photo: null }],
        stlFilesOldestFirst: stl,
      }),
    ).toBe("/api/files/p/thumb.png?t=0");
    expect(
      projectThumbnailUrl({
        coverPhotos: [],
        defaultProfiles: [],
        stlFilesOldestFirst: stl,
      }),
    ).toBe("/api/files/s/thumb.png?t=0");
    expect(
      projectThumbnailUrl({
        coverPhotos: [],
        defaultProfiles: [],
        stlFilesOldestFirst: [],
      }),
    ).toBeNull();
  });

  it("is used by the grid, collections and related projects", async () => {
    const project = await createProject([
      { name: "lid.fcstd", content: await fcstd() },
    ]);
    const updated = await addPhoto(project.id);
    const url = updated.photos[0]!.smallUrl;
    expect(updated.thumbnailUrl).toBe(url);

    const list = await member.agent.get("/api/projects").expect(200);
    expect(
      projectListResponseSchema.parse(list.body).projects[0]!.thumbnailUrl,
    ).toBe(url);

    const created = await member.agent
      .post("/api/collections")
      .send({ name: "Favourites" })
      .expect(201);
    const { collection } = collectionResponseSchema.parse(created.body);
    await member.agent
      .put(`/api/collections/${collection.id}/projects/${project.id}`)
      .expect(200);
    const shown = await member.agent
      .get(`/api/collections/${collection.id}`)
      .expect(200);
    expect(collectionResponseSchema.parse(shown.body).collection.coverUrl).toBe(
      url,
    );
  });
});
