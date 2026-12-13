import type { Project } from "@print-archive/shared";
import { afterEach, describe, expect, it, vi } from "vitest";
import { calls, mockFetch } from "@/test/fetch-mock";
import {
  AUTO_RENDER_MAX_BYTES,
  generateThumbnail,
  generateThumbnails,
  pendingThumbnails,
  thumbnailJobs,
} from "./thumbnails";

// jsdom has no WebGL: stand in for the three.js renderer.
vi.mock("./viewer/scene", () => ({
  parseStl: vi.fn((data: ArrayBuffer) => {
    if (data.byteLength === 0) throw new Error("The model has no triangles");
    return { fake: "geometry" };
  }),
  renderSnapshot: vi.fn(() =>
    Promise.resolve(new Blob(["png"], { type: "image/png" })),
  ),
}));

afterEach(() => {
  vi.unstubAllGlobals();
});

const version = (
  id: string,
  name: string,
  thumbnailUrl: string | null = null,
) => ({
  id,
  version: 1,
  originalFilename: name,
  sizeBytes: 1,
  notes: null,
  createdAt: "2026-12-11T00:00:00.000Z",
  downloadUrl: `/api/files/${id}/download`,
  downloadFilename: name,
  stats: null,
  thumbnailUrl,
});

function projectWith(
  files: { kind: "stl" | "fcstd"; label: string; id: string; thumb?: string }[],
): Project {
  return {
    id: "p1",
    title: "T",
    description: "",
    category: { id: "uncategorized", name: "Uncategorized" },
    tags: [],
    sourceUrl: null,
    designer: null,
    license: "none",
    owner: { id: "u1", username: "Nic" },
    createdAt: "2026-12-11T00:00:00.000Z",
    updatedAt: "2026-12-11T00:00:00.000Z",
    thumbnailUrl: null,
    profiles: [],
    photos: [],
    sourceFiles: files.map((f) => ({
      id: `f-${f.id}`,
      label: f.label,
      kind: f.kind,
      createdAt: "2026-12-11T00:00:00.000Z",
      versions: [version(f.id, f.label, f.thumb ?? null)],
    })),
  };
}

describe("pendingThumbnails", () => {
  it("pairs STL versions lacking a thumbnail with the local file", () => {
    const local = [
      new File(["a"], "Base.STL"),
      new File(["b"], "lid.fcstd"),
      new File(["c"], "done.stl"),
    ];
    const project = projectWith([
      { kind: "stl", label: "Base.STL", id: "v1" },
      { kind: "fcstd", label: "lid.fcstd", id: "v2" },
      { kind: "stl", label: "done.stl", id: "v3", thumb: "/x.png" },
      { kind: "stl", label: "other.stl", id: "v4" }, // uploaded earlier
    ]);
    expect(pendingThumbnails(project, local)).toEqual([
      { versionId: "v1", source: local[0], format: "stl" },
    ]);
  });
});

describe("automatic rendering", () => {
  it("leaves big models alone", () => {
    const file = new File(["a"], "big.stl");
    const project = projectWith([{ kind: "stl", label: "big.stl", id: "v1" }]);
    project.sourceFiles[0]!.versions[0]!.sizeBytes =
      AUTO_RENDER_MAX_BYTES.stl + 1;
    expect(pendingThumbnails(project, [file])).toEqual([]);
  });
});

describe("generateThumbnail", () => {
  it("renders the local file and stores the PNG", async () => {
    const stored = projectWith([
      { kind: "stl", label: "a.stl", id: "v1", thumb: "/t.png" },
    ]);
    let sent: RequestInit | undefined;
    const fetchMock = mockFetch({
      "GET /api/auth/me": () => ({ status: 200, body: { user: {} } }),
      "PUT /api/files/v1/thumbnail": (init) => {
        sent = init;
        return { status: 200, body: { project: stored } };
      },
    });
    await expect(generateThumbnail("v1", new Blob(["solid"]))).resolves.toEqual(
      stored,
    );
    expect(calls(fetchMock)).toEqual([
      "GET /api/auth/me",
      "PUT /api/files/v1/thumbnail",
    ]);
    expect((sent?.headers as Record<string, string>)["Content-Type"]).toBe(
      "image/png",
    );
    expect(sent?.body).toBeInstanceOf(Blob);
  });

  it("downloads the model when given a URL", async () => {
    const stored = projectWith([]);
    const fetchMock = mockFetch({
      "GET /api/files/v1/download": () => ({ status: 200, body: "solid" }),
      "GET /api/auth/me": () => ({ status: 200, body: { user: {} } }),
      "PUT /api/files/v1/thumbnail": () => ({
        status: 200,
        body: { project: stored },
      }),
    });
    await generateThumbnail("v1", "/api/files/v1/download");
    expect(calls(fetchMock)[0]).toBe("GET /api/files/v1/download");
  });
});

describe("generateThumbnails", () => {
  it("records failures and keeps going", async () => {
    const stored = projectWith([]);
    mockFetch({
      "GET /api/auth/me": () => ({ status: 200, body: { user: {} } }),
      "PUT /api/files/good/thumbnail": () => ({
        status: 200,
        body: { project: stored },
      }),
    });
    vi.spyOn(console, "warn").mockImplementation(() => {});
    const done: Project[] = [];
    await generateThumbnails(
      [
        { versionId: "bad", source: new Blob([]), format: "stl" },
        { versionId: "good", source: new Blob(["solid"]), format: "stl" },
      ],
      (project) => done.push(project),
    );
    expect(done).toEqual([stored]);
    expect(thumbnailJobs().failed).toEqual(new Set(["bad"]));
    expect(thumbnailJobs().inProgress.size).toBe(0);
  });
});
