import request from "supertest";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  ownerListResponseSchema,
  projectListResponseSchema,
  relatedProjectsResponseSchema,
  UNCATEGORIZED_ID,
} from "@print-archive/shared";
import {
  createTestContext,
  registerAgent,
  type TestContext,
} from "../../test/helpers";

let ctx: TestContext;
let nicId: string;
let partnerId: string;
let clock: number;

beforeEach(async () => {
  ctx = await createTestContext();
  nicId = (await registerAgent(ctx.app, "Nic")).user.user.id;
  partnerId = (await registerAgent(ctx.app, "partner")).user.user.id;
  await registerAgent(ctx.app, "lurker"); // owns nothing
  clock = Date.UTC(2026, 0, 1);
});

afterEach(async () => {
  await ctx.cleanup();
});

/** Inserts a project row directly (no files needed for browsing). */
async function seed(
  title: string,
  options: {
    description?: string;
    tags?: string[];
    categoryId?: string;
    ownerId?: string;
    designer?: string;
    createdAt?: Date;
  } = {},
): Promise<string> {
  clock += 60_000;
  const project = await ctx.db.project.create({
    data: {
      title,
      description: options.description ?? "",
      ownerId: options.ownerId ?? nicId,
      designer: options.designer ?? null,
      categoryId: options.categoryId ?? UNCATEGORIZED_ID,
      createdAt: options.createdAt ?? new Date(clock),
      tags: {
        connectOrCreate: (options.tags ?? []).map((name) => ({
          where: { name },
          create: { name },
        })),
      },
    },
  });
  return project.id;
}

async function category(name: string): Promise<string> {
  return (
    await ctx.db.category.create({
      data: { name, nameKey: name.toLowerCase() },
    })
  ).id;
}

async function list(query: Record<string, string> = {}) {
  const res = await request(ctx.app).get("/api/projects").query(query);
  expect(res.status).toBe(200);
  return projectListResponseSchema.parse(res.body);
}

async function titles(query: Record<string, string> = {}) {
  return (await list(query)).projects.map((p) => p.title);
}

describe("pagination", () => {
  it("pages newest first with a cursor until the end", async () => {
    for (let i = 1; i <= 30; i++) await seed(`Project ${i}`);

    const first = await list();
    expect(first.projects).toHaveLength(24);
    expect(first.projects[0]?.title).toBe("Project 30");
    expect(first.nextCursor).not.toBeNull();

    const second = await list({ cursor: first.nextCursor! });
    expect(second.projects.map((p) => p.title)).toEqual([
      "Project 6",
      "Project 5",
      "Project 4",
      "Project 3",
      "Project 2",
      "Project 1",
    ]);
    expect(second.nextCursor).toBeNull();
  });

  it("never skips or repeats projects created at the same instant", async () => {
    const same = new Date(Date.UTC(2026, 5, 1));
    const ids = [];
    for (let i = 0; i < 7; i++)
      ids.push(await seed(`Twin ${i}`, { createdAt: same }));

    const seen: string[] = [];
    let cursor: string | null = null;
    do {
      const page = await list({ limit: "3", ...(cursor ? { cursor } : {}) });
      seen.push(...page.projects.map((p) => p.id));
      cursor = page.nextCursor;
    } while (cursor);

    expect(seen).toHaveLength(7);
    expect(new Set(seen)).toEqual(new Set(ids));
  });

  it("rejects a malformed cursor", async () => {
    await request(ctx.app)
      .get("/api/projects")
      .query({ cursor: "not-a-cursor" })
      .expect(400);
  });

  it("returns an empty first page when there are no projects", async () => {
    expect(await list()).toEqual({ projects: [], nextCursor: null });
  });
});

describe("search", () => {
  beforeEach(async () => {
    await seed("Desk Organizer", { tags: ["office"] });
    await seed("Spice Rack", {
      description: "Holds jars in the **kitchen** cabinet",
    });
    await seed("Cable Clip", { tags: ["desk", "cable management"] });
    await seed("100% Infill Cube");
  });

  it("matches titles, descriptions and tags, case-insensitively", async () => {
    expect(await titles({ q: "organizer" })).toEqual(["Desk Organizer"]);
    expect(await titles({ q: "KITCHEN" })).toEqual(["Spice Rack"]);
    expect(await titles({ q: "Management" })).toEqual(["Cable Clip"]);
    expect(await titles({ q: "desk" })).toEqual([
      "Cable Clip",
      "Desk Organizer",
    ]);
  });

  it("doesn't search the original designer", async () => {
    await seed("Wall Hook", { designer: "MakerJoe" });

    expect(await titles({ q: "makerjoe" })).toEqual([]);
  });

  it("requires every word to match somewhere", async () => {
    expect(await titles({ q: "desk office" })).toEqual(["Desk Organizer"]);
    expect(await titles({ q: "desk kitchen" })).toEqual([]);
  });

  it("treats wildcard characters literally", async () => {
    expect(await titles({ q: "100%" })).toEqual(["100% Infill Cube"]);
    expect(await titles({ q: "%" })).toEqual(["100% Infill Cube"]);
    expect(await titles({ q: "_" })).toEqual([]);
  });

  it("ignores an empty query", async () => {
    expect(await titles({ q: "   " })).toHaveLength(4);
  });
});

describe("filters", () => {
  it("filters by category and owner, alone or with search", async () => {
    const kitchen = await category("Kitchen");
    await seed("Spice Rack", { categoryId: kitchen });
    await seed("Knife Block", { categoryId: kitchen, ownerId: partnerId });
    await seed("Hook", { ownerId: partnerId });

    expect(await titles({ category: kitchen })).toEqual([
      "Knife Block",
      "Spice Rack",
    ]);
    expect(await titles({ owner: "PARTNER" })).toEqual(["Hook", "Knife Block"]);
    expect(await titles({ category: kitchen, owner: "partner" })).toEqual([
      "Knife Block",
    ]);
    expect(await titles({ category: kitchen, q: "spice" })).toEqual([
      "Spice Rack",
    ]);
    expect(await titles({ owner: "nobody" })).toEqual([]);
  });
});

describe("designer filter", () => {
  it("matches the whole name, ignoring case, with other filters", async () => {
    const kitchen = await category("Kitchen");
    await seed("Hook", { designer: "MakerJoe" });
    await seed("Rack", {
      designer: "MakerJoe",
      ownerId: partnerId,
      categoryId: kitchen,
    });
    await seed("Clip", { designer: "MakerJoeX" });
    await seed("Cube");

    expect(await titles({ designer: "makerjoe" })).toEqual(["Rack", "Hook"]);
    expect(await titles({ designer: "MAKERJOE" })).toEqual(["Rack", "Hook"]);
    expect(await titles({ designer: "joe" })).toEqual([]);
    expect(await titles({ designer: "makerjoe", owner: "partner" })).toEqual([
      "Rack",
    ]);
    expect(await titles({ designer: "makerjoe", category: kitchen })).toEqual([
      "Rack",
    ]);
    expect(await titles({ designer: "makerjoe", q: "hook" })).toEqual(["Hook"]);
    expect(await titles({ designer: "   " })).toHaveLength(4);
  });

  it("rejects an over-long name", async () => {
    await request(ctx.app)
      .get("/api/projects")
      .query({ designer: "x".repeat(101) })
      .expect(400);
  });
});

describe("GET /api/owners", () => {
  it("lists only users who own projects", async () => {
    await seed("A");
    await seed("B", { ownerId: partnerId });
    await seed("C", { ownerId: partnerId });
    const res = await request(ctx.app).get("/api/owners").expect(200);
    expect(ownerListResponseSchema.parse(res.body).owners).toEqual([
      { id: nicId, username: "Nic", projectCount: 1 },
      { id: partnerId, username: "partner", projectCount: 2 },
    ]);
  });
});

describe("related projects", () => {
  async function related(id: string) {
    const res = await request(ctx.app).get(`/api/projects/${id}/related`);
    expect(res.status).toBe(200);
    return relatedProjectsResponseSchema
      .parse(res.body)
      .projects.map((p) => p.title);
  }

  it("ranks by shared tags with a category boost, newest breaking ties", async () => {
    const office = await category("Office");
    const target = await seed("Desk Organizer", {
      tags: ["desk", "office", "storage"],
      categoryId: office,
    });
    await seed("Two Tags", { tags: ["desk", "storage"] });
    await seed("One Tag Older", { tags: ["desk"] });
    await seed("One Tag Newer", { tags: ["office"] });
    await seed("Same Category Only", { categoryId: office });
    await seed("One Tag Same Category", {
      tags: ["storage"],
      categoryId: office,
    });
    await seed("Unrelated", { tags: ["garden"] });

    expect(await related(target)).toEqual([
      "One Tag Same Category", // 1 tag + category = 2, newer than "Two Tags"
      "Two Tags", // 2
      "Same Category Only", // 1, newest of the 1s
      "One Tag Newer", // 1
      "One Tag Older", // 1
    ]);
  });

  it("doesn't treat Uncategorized as a relationship", async () => {
    const target = await seed("Lonely");
    await seed("Also Uncategorized");
    expect(await related(target)).toEqual([]);
  });

  it("returns at most eight", async () => {
    const target = await seed("Hub", { tags: ["shared"] });
    for (let i = 0; i < 12; i++) await seed(`Spoke ${i}`, { tags: ["shared"] });
    const result = await related(target);
    expect(result).toHaveLength(8);
    expect(result[0]).toBe("Spoke 11");
  });

  it("returns 404 for an unknown project", async () => {
    await request(ctx.app).get("/api/projects/nope/related").expect(404);
  });
});
