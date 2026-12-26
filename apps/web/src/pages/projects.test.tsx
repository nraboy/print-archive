import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import {
  createEvent,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router";
import { afterEach, describe, expect, it, vi } from "vitest";
import { AppRoutes } from "@/App";
import { ThemeProvider } from "@/components/theme-provider";
import { calls, memberUser, mockFetch, type Handler } from "@/test/fetch-mock";
import { mockXhr } from "@/test/xhr-mock";

const anonymous: Handler = () => ({
  status: 401,
  body: { error: { message: "Authentication required" } },
});
const categories: Handler = () => ({
  status: 200,
  body: {
    categories: [
      {
        id: "uncategorized",
        name: "Uncategorized",
        builtIn: true,
        projectCount: 0,
      },
    ],
  },
});

const version = (n: number, notes: string | null = null) => ({
  id: `v${n}`,
  version: n,
  originalFilename: "base.stl",
  sizeBytes: 2048,
  notes,
  createdAt: "2026-12-11T00:00:00.000Z",
  downloadUrl: `/api/files/v${n}/download`,
  downloadFilename: `base_v${n}.stl`,
  stats: { triangleCount: 12_345, sizeX: 20, sizeY: 30.5, sizeZ: 10 },
  thumbnailUrl: n === 2 ? `/api/files/v${n}/thumb.png?t=1` : null,
});

function project() {
  return {
    id: "p1",
    title: "Desk Organizer",
    description: "A **tidy** desk.\n\n<script>alert(1)</script>",
    category: { id: "uncategorized", name: "Uncategorized" },
    tags: ["desk", "office"],
    sourceUrl: "https://makerworld.com/models/1",
    designer: "Someone",
    license: "cc-by-4.0",
    owner: { id: "u2", username: "partner" },
    createdAt: "2026-12-11T00:00:00.000Z",
    updatedAt: "2026-12-11T00:00:00.000Z",
    thumbnailUrl: "/api/files/v2/thumb.png?t=1",
    profiles: [],
    photos: [],
    sourceFiles: [
      {
        id: "f1",
        label: "base.stl",
        kind: "stl",
        createdAt: "2026-12-11T00:00:00.000Z",
        versions: [version(2, "Thicker walls"), version(1)],
      },
    ],
  };
}

const info = {
  application: "BambuStudio-02.09.02.65",
  title: "Fast",
  description: null,
  printer: "Bambu Lab X2D",
  nozzleDiameters: [0.4, 0.4],
  filaments: [
    {
      type: "PLA",
      color: "#9D432C",
      vendor: "Bambu Lab",
      profile: "Bambu PLA Basic",
    },
  ],
  plates: [
    {
      index: 1,
      name: "US Dollar",
      objects: [
        {
          name: "tube.stl",
          overrides: [{ key: "layer_height", value: "0.16" }],
        },
      ],
    },
    { index: 2, name: null, objects: [] },
  ],
  settings: [{ key: "wall_loops", label: "Wall loops", value: "2" }],
};

const profileVersion = (id: string, n: number) => ({
  id,
  version: n,
  originalFilename: "tube.3mf",
  sizeBytes: 4096,
  notes: null,
  createdAt: "2026-12-11T00:00:00.000Z",
  downloadUrl: `/api/files/${id}/download`,
  downloadFilename: `x_v${n}.3mf`,
  thumbnailUrl: null,
  thumbnailFromFile: false,
  plateImages: [],
  info,
  gcode: null,
});

function withProfiles() {
  return {
    ...project(),
    profiles: [
      {
        id: "pr1",
        name: "Fast PLA",
        description: "Quick **draft**",
        isDefault: true,
        createdAt: "2026-12-11T00:00:00.000Z",
        photo: null,
        versions: [profileVersion("pv1", 1)],
      },
      {
        id: "pr2",
        name: "Strong PETG",
        description: "",
        isDefault: false,
        createdAt: "2026-12-11T00:00:00.000Z",
        photo: null,
        versions: [profileVersion("pv2", 1)],
      },
    ],
  };
}

function withDocument() {
  const base = project();
  return {
    ...base,
    sourceFiles: [
      ...base.sourceFiles,
      {
        id: "f2",
        label: "Guide.pdf",
        kind: "pdf",
        createdAt: "2026-12-11T00:00:00.000Z",
        versions: [
          {
            ...version(1),
            id: "d1",
            originalFilename: "Guide.pdf",
            downloadUrl: "/api/files/d1/download",
            downloadFilename: "Guide_v1.pdf",
            stats: null,
          },
        ],
      },
    ],
  };
}

function renderAt(path: string) {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  return render(
    <ThemeProvider>
      <QueryClientProvider client={queryClient}>
        <MemoryRouter initialEntries={[path]}>
          <AppRoutes />
        </MemoryRouter>
      </QueryClientProvider>
    </ThemeProvider>,
  );
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("project page", () => {
  it("shows details, safe markdown and the latest version to visitors", async () => {
    mockFetch({
      "GET /api/auth/me": anonymous,
      "GET /api/projects/p1": () => ({
        status: 200,
        body: { project: project() },
      }),
    });
    const { container } = renderAt("/projects/p1");

    expect(
      await screen.findByRole("heading", { name: "Desk Organizer" }),
    ).toBeVisible();
    expect(screen.getByText("tidy").tagName).toBe("STRONG");
    expect(container.querySelector("script")).toBeNull();
    expect(screen.getByText("CC BY 4.0")).toBeVisible();
    expect(screen.getByText("v2")).toBeVisible();
    expect(screen.getByRole("link", { name: "Download all" })).toHaveAttribute(
      "href",
      "/api/projects/p1/download",
    );
    expect(screen.getByRole("link", { name: "Download" })).toHaveAttribute(
      "href",
      "/api/files/v2/download",
    );
    expect(
      screen.getByRole("img", { name: /^Desk Organizer: / }),
    ).toHaveAttribute("src", "/api/files/v2/thumb.png?t=1");
    expect(
      screen.getAllByRole("button", { name: /View in 3D/ }).length,
    ).toBeGreaterThan(0);
    // No editing for visitors.
    expect(
      screen.queryByRole("link", { name: "Edit" }),
    ).not.toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: /New version/ }),
    ).not.toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: /thumbnail/ }),
    ).not.toBeInTheDocument();
  });

  it("shows STL details for the selected version", async () => {
    mockFetch({
      "GET /api/auth/me": anonymous,
      "GET /api/projects/p1": () => ({
        status: 200,
        body: { project: project() },
      }),
    });
    renderAt("/projects/p1");
    const user = userEvent.setup();
    await user.click(await screen.findByRole("button", { name: "Details" }));
    const dialog = await screen.findByRole("dialog");
    expect(within(dialog).getByText("base.stl · v2")).toBeVisible();
    expect(within(dialog).getByText("20 × 30.5 × 10 mm")).toBeVisible();
    expect(within(dialog).getByText("12,345")).toBeVisible();
    expect(within(dialog).getByText("2 KB")).toBeVisible();
    expect(within(dialog).getByText("Thicker walls")).toBeVisible();
  });

  it("links owner, category, tags and designer to filtered views and lists related projects", async () => {
    mockFetch({
      "GET /api/auth/me": anonymous,
      "GET /api/projects/p1": () => ({
        status: 200,
        body: { project: project() },
      }),
      "GET /api/projects/p1/related": () => ({
        status: 200,
        body: {
          projects: [
            {
              id: "p9",
              title: "Pen Cup",
              createdAt: "2026-12-11T00:00:00.000Z",
              owner: { id: "u1", username: "Nic" },
              designer: null,
              thumbnailUrl: null,
            },
          ],
        },
      }),
    });
    renderAt("/projects/p1");

    expect(
      await screen.findByRole("link", { name: "partner" }),
    ).toHaveAttribute("href", "/?owner=partner");
    expect(screen.getByRole("link", { name: "Uncategorized" })).toHaveAttribute(
      "href",
      "/?category=uncategorized",
    );
    expect(screen.getByRole("link", { name: "desk" })).toHaveAttribute(
      "href",
      "/?q=desk",
    );
    expect(screen.getByRole("link", { name: "someone" })).toHaveAttribute(
      "href",
      "/?designer=Someone",
    );
    const related = await screen.findByRole("list", {
      name: "Related projects",
    });
    expect(
      within(related).getByRole("link", { name: /Pen Cup/ }),
    ).toHaveAttribute("href", "/projects/p9");
  });

  it("gives the owner editing controls", async () => {
    mockFetch({
      "GET /api/auth/me": () => ({ status: 200, body: { user: memberUser } }),
      "GET /api/projects/p1": () => ({
        status: 200,
        body: { project: project() },
      }),
    });
    renderAt("/projects/p1");

    expect(await screen.findByRole("link", { name: "Edit" })).toBeVisible();
    // New versions and deletion are on the edit page.
    expect(
      screen.queryByRole("button", { name: /New version|Delete (v|file)/ }),
    ).not.toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: "Regenerate thumbnail for base.stl" }),
    ).toBeVisible();
  });

  it("shows not found for a missing project", async () => {
    mockFetch({
      "GET /api/auth/me": anonymous,
      "GET /api/projects/nope": () => ({
        status: 404,
        body: { error: { message: "Project not found" } },
      }),
    });
    renderAt("/projects/nope");
    expect(
      await screen.findByRole("heading", { name: "Page not found" }),
    ).toBeVisible();
  });
});

const photo = (id: string) => ({
  id,
  smallUrl: `/api/photos/${id}/small.webp`,
  largeUrl: `/api/photos/${id}/large.webp`,
});

describe("photos", () => {
  const visit = (body: object) => {
    mockFetch({
      "GET /api/auth/me": anonymous,
      "GET /api/projects/p1": () => ({ status: 200, body: { project: body } }),
    });
    renderAt("/projects/p1");
  };
  const stripNames = async () =>
    within(await screen.findByRole("list", { name: "Previews" }))
      .getAllByRole("button")
      .map((button) => button.getAttribute("aria-label"));
  const shownImage = () =>
    screen.getByRole("img", { name: /^Desk Organizer: / });

  it("come first, each profile's before its plates", async () => {
    const base = withProfiles();
    visit({
      ...base,
      photos: [photo("a"), photo("b")],
      profiles: [base.profiles[0], { ...base.profiles[1], photo: photo("c") }],
    });

    expect(await stripNames()).toEqual([
      "Photo 1",
      "Photo 2",
      "Fast PLA, Plate 1: US Dollar",
      "Fast PLA, Plate 2",
      "Strong PETG, Photo",
      "Strong PETG, Plate 1: US Dollar",
      "Strong PETG, Plate 2",
    ]);
    // The cover is shown large, and still opens the model.
    expect(shownImage()).toHaveAttribute("src", "/api/photos/a/large.webp");
    expect(
      screen.getAllByRole("button", { name: /View in 3D/ }).length,
    ).toBeGreaterThan(0);
    // The list shows the profile's photo instead of its render.
    const petg = screen.getByRole("radio", { name: /Strong PETG/ });
    expect(petg.querySelector("img")).toHaveAttribute(
      "src",
      "/api/photos/c/small.webp",
    );
  });

  it("keep an STL's render beside a cover", async () => {
    visit({
      ...project(),
      photos: [photo("a")],
      thumbnailUrl: "/api/photos/a/small.webp",
    });
    expect(await stripNames()).toEqual(["Photo 1", "base.stl v2"]);
    // A photo gets a blurred backdrop; a render doesn't.
    expect(screen.getByTestId("backdrop")).toHaveAttribute(
      "src",
      "/api/photos/a/small.webp",
    );
    await userEvent.click(screen.getByRole("button", { name: "base.stl v2" }));
    expect(shownImage()).toHaveAttribute("src", "/api/files/v2/thumb.png?t=1");
    expect(screen.queryByTestId("backdrop")).not.toBeInTheDocument();
    expect(screen.queryByTestId("backdrop")).not.toBeInTheDocument();
  });

  it("show without a 3D view when nothing is viewable", async () => {
    const base = project();
    visit({
      ...base,
      photos: [photo("a")],
      sourceFiles: [{ ...base.sourceFiles[0], kind: "fcstd" }],
    });
    expect(await stripNames()).toEqual(["Photo 1"]);
    expect(
      screen.queryByRole("button", { name: /View in 3D/ }),
    ).not.toBeInTheDocument();
  });

  it("are managed on the edit page", async () => {
    let current = { ...project(), photos: [photo("a"), photo("b")] };
    const fetchMock = mockFetch({
      "GET /api/auth/me": () => ({ status: 200, body: { user: memberUser } }),
      "GET /api/categories": categories,
      "GET /api/projects/p1": () => ({
        status: 200,
        body: { project: current },
      }),
      "PUT /api/projects/p1/photos/order": (init) => {
        expect(JSON.parse(init!.body as string)).toEqual({
          photoIds: ["b", "a"],
        });
        current = { ...current, photos: [photo("b"), photo("a")] };
        return { status: 200, body: { project: current } };
      },
    });
    renderAt("/projects/p1/edit");
    const user = userEvent.setup();

    await user.click(
      await screen.findByRole("button", { name: "Manage photo 2" }),
    );
    await user.click(
      await screen.findByRole("menuitem", { name: "Make cover" }),
    );
    await waitFor(() =>
      expect(
        screen.getByRole("img", { name: "Desk Organizer: photo 1" }),
      ).toHaveAttribute("src", "/api/photos/b/small.webp"),
    );
    expect(calls(fetchMock)).toContain("PUT /api/projects/p1/photos/order");
  });

  it("upload as picked, up to the room left", async () => {
    const seven = ["a", "b", "c", "d", "e", "f", "g"].map(photo);
    mockFetch({
      "GET /api/auth/me": () => ({ status: 200, body: { user: memberUser } }),
      "GET /api/categories": categories,
      "GET /api/projects/p1": () => ({
        status: 200,
        body: { project: { ...project(), photos: seven } },
      }),
    });
    const sent = mockXhr([
      {
        status: 201,
        body: {
          project: { ...project(), photos: [...seven, photo("h")] },
        },
      },
    ]);
    renderAt("/projects/p1/edit");
    const user = userEvent.setup();

    await user.click(await screen.findByRole("button", { name: "Add photos" }));
    // The project's photos come first on the page.
    const [chooser] = await screen.findAllByLabelText("Choose a photo");
    await user.upload(chooser!, [
      new File(["x"], "one.jpg", { type: "image/jpeg" }),
      new File(["x"], "two.jpg", { type: "image/jpeg" }),
    ]);

    expect(
      await screen.findByText("A project can have at most 8 photos"),
    ).toBeVisible();
    expect(sent).toEqual(["POST /api/projects/p1/photos"]);
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Add photos" })).toBeDisabled();
  });

  it("change a profile's photo from its menu only on Save", async () => {
    const base = withProfiles();
    const [first] = base.profiles;
    const body = {
      ...base,
      profiles: [{ ...first, photo: photo("mine") }],
    };
    const fetched = mockFetch({
      "GET /api/auth/me": () => ({ status: 200, body: { user: memberUser } }),
      "GET /api/categories": categories,
      "GET /api/projects/p1": () => ({ status: 200, body: { project: body } }),
      "PATCH /api/projects/p1/profiles/pr1": () => ({
        status: 200,
        body: { project: body },
      }),
      "DELETE /api/projects/p1/photos/mine": () => ({
        status: 200,
        body: { project: base },
      }),
    });
    renderAt("/projects/p1");
    const user = userEvent.setup();
    const open = async () => {
      await user.click(
        await screen.findByRole("button", { name: `Manage ${first!.name}` }),
      );
      await user.click(screen.getByRole("menuitem", { name: "Edit details" }));
    };

    await open();
    await user.click(screen.getByRole("button", { name: "Remove photo" }));
    expect(
      screen.getByRole("button", { name: "Add photo" }),
    ).toBeInTheDocument();
    await user.keyboard("{Escape}");
    expect(calls(fetched)).not.toContain("DELETE /api/projects/p1/photos/mine");

    await open();
    await user.click(screen.getByRole("button", { name: "Remove photo" }));
    await user.click(screen.getByRole("button", { name: "Save" }));
    await waitFor(() =>
      expect(screen.queryByRole("dialog")).not.toBeInTheDocument(),
    );
    expect(calls(fetched)).toContain("DELETE /api/projects/p1/photos/mine");
  });

  it("reject other file types before uploading", async () => {
    mockFetch({
      "GET /api/auth/me": () => ({ status: 200, body: { user: memberUser } }),
      "GET /api/categories": categories,
    });
    renderAt("/projects/new");
    const user = userEvent.setup({ applyAccept: false });
    await user.upload(
      await screen.findByLabelText("Photos (optional)"),
      new File(["x"], "cat.heic", { type: "image/heic" }),
    );
    expect(
      screen.getByText("cat.heic: photos must be JPG, PNG or WebP images"),
    ).toBeVisible();
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });
});

describe("edit project page", () => {
  const signedIn: Handler = () => ({ status: 200, body: { user: memberUser } });

  it("has a back button to the project", async () => {
    mockFetch({
      "GET /api/auth/me": signedIn,
      "GET /api/categories": categories,
      "GET /api/projects/p1": () => ({
        status: 200,
        body: { project: project() },
      }),
    });
    renderAt("/projects/p1/edit");

    expect(
      await screen.findByRole("link", { name: "Back to project" }),
    ).toHaveAttribute("href", "/projects/p1");
  });

  it("shows older versions on demand and only deletes the latest", async () => {
    let current = project();
    const fetchMock = mockFetch({
      "GET /api/auth/me": signedIn,
      "GET /api/categories": categories,
      "GET /api/projects/p1": () => ({
        status: 200,
        body: { project: current },
      }),
      "DELETE /api/projects/p1/sources/f1/versions/v2": () => {
        current = project();
        current.sourceFiles[0]!.versions = [version(1)];
        return { status: 204 };
      },
    });
    renderAt("/projects/p1/edit");
    const user = userEvent.setup();

    const list = await screen.findByRole("list", {
      name: "Versions of base.stl",
    });
    // Only the current version until the older ones are asked for.
    expect(within(list).getAllByRole("listitem")).toHaveLength(1);
    const older = screen.getByRole("button", { name: "1 older version" });
    expect(older).toHaveAttribute("aria-expanded", "false");
    await user.click(older);
    expect(older).toHaveAttribute("aria-expanded", "true");
    const olderList = screen.getByRole("list", {
      name: "Older versions of base.stl",
    });
    expect(within(olderList).getAllByRole("listitem")).toHaveLength(1);
    // The toggle stays above what it shows.
    expect(older.compareDocumentPosition(olderList)).toBe(
      Node.DOCUMENT_POSITION_FOLLOWING,
    );
    // Notes are in a tooltip, only on versions that have them.
    expect(screen.queryByText("Thicker walls")).not.toBeInTheDocument();
    expect(
      within(olderList).queryByRole("button", {
        name: "Notes for base.stl v1",
      }),
    ).not.toBeInTheDocument();
    await user.hover(
      within(list).getByRole("button", { name: "Notes for base.stl v2" }),
    );
    expect(await screen.findByRole("tooltip")).toHaveTextContent(
      "Thicker walls",
    );
    expect(
      within(olderList).getByRole("link", { name: "Download base.stl v1" }),
    ).toHaveAttribute("href", "/api/files/v1/download");
    expect(screen.getByRole("button", { name: "New version" })).toBeVisible();
    // Deleting is behind the menu.
    expect(
      screen.queryByRole("button", { name: /Delete/ }),
    ).not.toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Manage base.stl" }));
    const menu = await screen.findByRole("menu");
    // The project's only file can't be deleted, though its versions can.
    expect(
      within(menu).getByRole("menuitem", { name: "Delete file (last file)" }),
    ).toHaveAttribute("aria-disabled", "true");
    await user.click(
      within(menu).getByRole("menuitem", {
        name: "Delete latest version (v2)",
      }),
    );

    const dialog = await screen.findByRole("alertdialog");
    expect(
      within(dialog).getByText(/v1 becomes the current version/),
    ).toBeVisible();
    await user.click(within(dialog).getByRole("button", { name: "Delete v2" }));
    await waitFor(() =>
      expect(within(list).getAllByRole("listitem")).toHaveLength(1),
    );
    expect(calls(fetchMock)).toContain(
      "DELETE /api/projects/p1/sources/f1/versions/v2",
    );
    // One version left: no history, and only the whole file could go.
    expect(
      screen.queryByRole("button", { name: /older version/ }),
    ).not.toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Manage base.stl" }));
    expect(
      within(await screen.findByRole("menu")).queryByRole("menuitem", {
        name: /latest version/,
      }),
    ).not.toBeInTheDocument();
  });

  it("deletes a whole profile", async () => {
    const fetchMock = mockFetch({
      "GET /api/auth/me": signedIn,
      "GET /api/categories": categories,
      "GET /api/projects/p1": () => ({
        status: 200,
        body: { project: withProfiles() },
      }),
      "DELETE /api/projects/p1/profiles/pr2": () => ({ status: 204 }),
    });
    renderAt("/projects/p1/edit");
    const user = userEvent.setup();

    await user.click(
      await screen.findByRole("button", { name: "Manage Strong PETG" }),
    );
    await user.click(
      await screen.findByRole("menuitem", { name: "Delete profile" }),
    );
    const dialog = await screen.findByRole("alertdialog", {
      name: "Delete Strong PETG?",
    });
    await user.click(
      within(dialog).getByRole("button", { name: "Delete profile" }),
    );
    await waitFor(() =>
      expect(calls(fetchMock)).toContain(
        "DELETE /api/projects/p1/profiles/pr2",
      ),
    );
  });
});

describe("new project page", () => {
  it("requires a title and a file before uploading", async () => {
    const fetchMock = mockFetch({
      "GET /api/auth/me": () => ({ status: 200, body: { user: memberUser } }),
      "GET /api/categories": categories,
    });
    renderAt("/projects/new");
    const user = userEvent.setup();
    await user.click(
      await screen.findByRole("button", { name: "Create project" }),
    );

    expect(screen.getByText("Title is required")).toBeVisible();
    expect(screen.getByText("Add at least one file")).toBeVisible();
    expect(calls(fetchMock)).not.toContain("POST /api/projects");
  });

  it("rejects unsupported files before uploading", async () => {
    mockFetch({
      "GET /api/auth/me": () => ({ status: 200, body: { user: memberUser } }),
      "GET /api/categories": categories,
    });
    renderAt("/projects/new");
    const user = userEvent.setup({ applyAccept: false });
    await user.type(await screen.findByLabelText("Title"), "Hook");
    expect(
      screen.getByRole("combobox", { name: "Category" }),
    ).toHaveTextContent("Uncategorized");
    await user.upload(screen.getByLabelText("Files"), [
      new File(["x"], "hook.stl"),
      new File(["x"], "plate.obj"),
    ]);
    const chosen = screen.getByRole("list", { name: "Chosen files" });
    expect(within(chosen).getAllByRole("listitem")).toHaveLength(1);
    expect(within(chosen).getByText("hook.stl")).toBeVisible();
    expect(
      screen.getByText("Not a supported file type: plate.obj."),
    ).toBeVisible();
  });

  it("turns away a gcode.3mf as soon as it's picked", async () => {
    mockFetch({
      "GET /api/auth/me": () => ({ status: 200, body: { user: memberUser } }),
      "GET /api/categories": categories,
    });
    renderAt("/projects/new");
    const user = userEvent.setup();
    await user.upload(await screen.findByLabelText("Files"), [
      new File(["x"], "plate.3mf"),
      new File(["x"], "tube.gcode.3mf"),
    ]);
    const chosen = screen.getByRole("list", { name: "Chosen files" });
    expect(within(chosen).getAllByRole("listitem")).toHaveLength(1);
    expect(screen.getByRole("alert")).toHaveTextContent("tube.gcode.3mf");
    const names = screen.getByRole("group", { name: "Profile names" });
    expect(within(names).getAllByRole("textbox")).toHaveLength(1);
  });

  it("is only for logged-in users", async () => {
    mockFetch({
      "GET /api/auth/me": anonymous,
    });
    renderAt("/projects/new");
    expect(await screen.findByRole("button", { name: "Log in" })).toBeVisible();
  });
});

describe("profiles", () => {
  it("selects the default profile and shows its basic info", async () => {
    mockFetch({
      "GET /api/auth/me": anonymous,
      "GET /api/projects/p1": () => ({
        status: 200,
        body: { project: withProfiles() },
      }),
    });
    renderAt("/projects/p1");
    const picker = await screen.findByRole("radiogroup", { name: "Profile" });
    const cards = within(picker).getAllByRole("radio");
    // Default first, selected when the page opens.
    expect(cards[0]).toHaveTextContent("Fast PLA");
    expect(cards[0]).toHaveTextContent("Default");
    expect(cards[0]).toBeChecked();
    expect(cards[1]).toHaveTextContent("Strong PETG");
    expect(cards[1]).not.toBeChecked();
    // On each card; the selected profile's area doesn't repeat it.
    expect(screen.getAllByText("0.4mm PLA · 2 plates")).toHaveLength(2);
    // The description is behind the card's info button, only where there is one.
    expect(screen.queryByText("draft")).not.toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: "About Strong PETG" }),
    ).not.toBeInTheDocument();
    expect(
      screen
        .getAllByRole("link", { name: /^Download( 3MF)?$/ })
        .map((a) => a.getAttribute("href")),
    ).toEqual(["/api/files/pv1/download", "/api/files/v2/download"]);
    expect(screen.getByRole("link", { name: "Download 3MF" })).toHaveAttribute(
      "href",
      "/api/files/pv1/download",
    );
    expect(
      screen.queryByRole("button", { name: /Add profile/ }),
    ).not.toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: /Make default/ }),
    ).not.toBeInTheDocument();
  });

  it("shows a profile's description without selecting it", async () => {
    mockFetch({
      "GET /api/auth/me": anonymous,
      "GET /api/projects/p1": () => ({
        status: 200,
        body: { project: withProfiles() },
      }),
    });
    renderAt("/projects/p1?profile=pr2");
    const user = userEvent.setup();
    await user.click(
      await screen.findByRole("button", { name: "About Fast PLA" }),
    );
    const dialog = await screen.findByRole("dialog", { name: "Fast PLA" });
    expect(within(dialog).getByText("draft").tagName).toBe("STRONG");
    await user.keyboard("{Escape}");
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(screen.getByRole("radio", { name: /Strong PETG/ })).toBeChecked();
  });

  it("keeps version notes in the info modal, not on the card", async () => {
    const loaded = withProfiles();
    loaded.profiles[1]!.versions = [
      { ...profileVersion("pv3", 2), notes: "Added a brim" as never },
      profileVersion("pv2", 1),
    ];
    mockFetch({
      "GET /api/auth/me": anonymous,
      "GET /api/projects/p1": () => ({
        status: 200,
        body: { project: loaded },
      }),
    });
    renderAt("/projects/p1?profile=pr2");
    const user = userEvent.setup();
    const about = await screen.findByRole("button", {
      name: "About Strong PETG",
    });
    expect(screen.queryByText("Added a brim")).not.toBeInTheDocument();
    await user.click(about);
    const dialog = await screen.findByRole("dialog", { name: "Strong PETG" });
    expect(within(dialog).getByText("Added a brim")).toBeVisible();
    expect(within(dialog).getByText("v2")).toBeVisible();
  });

  it("opens the profile named in the URL and shows extended info", async () => {
    mockFetch({
      "GET /api/auth/me": anonymous,
      "GET /api/projects/p1": () => ({
        status: 200,
        body: { project: withProfiles() },
      }),
    });
    renderAt("/projects/p1?profile=pr2");
    const user = userEvent.setup();
    expect(
      await screen.findByRole("radio", { name: /Strong PETG/ }),
    ).toBeChecked();
    const profiles = screen
      .getByRole("heading", { name: /^Profiles/ })
      .closest("section")!;
    await user.click(
      within(profiles).getByRole("button", { name: "Print settings" }),
    );
    const dialog = await screen.findByRole("dialog");
    expect(within(dialog).getByText("Bambu Lab X2D")).toBeVisible();
    expect(within(dialog).getByText("Wall loops")).toBeVisible();
    expect(within(dialog).getByText("1. US Dollar")).toBeVisible();
    expect(
      within(dialog).getByText("tube.stl (layer height 0.16)"),
    ).toBeVisible();
    expect(within(dialog).getByText("2. Plate 2")).toBeVisible();
  });

  it("turns away a gcode.3mf in Add profile", async () => {
    mockFetch({
      "GET /api/auth/me": () => ({ status: 200, body: { user: memberUser } }),
      "GET /api/projects/p1": () => ({
        status: 200,
        body: { project: withProfiles() },
      }),
    });
    renderAt("/projects/p1");
    const user = userEvent.setup();
    await user.click(
      await screen.findByRole("button", { name: /Add profile/ }),
    );
    const dialog = await screen.findByRole("dialog");
    const input = dialog.querySelector<HTMLInputElement>('input[type="file"]')!;
    await user.upload(input, new File(["x"], "tube.gcode.3mf"));
    expect(within(dialog).getByRole("alert")).toHaveTextContent(
      "Sliced gcode.3mf files can't be added here",
    );
    expect(within(dialog).queryByLabelText("Name")).not.toBeInTheDocument();
  });

  it("gives the owner profile controls", async () => {
    mockFetch({
      "GET /api/auth/me": () => ({ status: 200, body: { user: memberUser } }),
      "GET /api/projects/p1": () => ({
        status: 200,
        body: { project: withProfiles() },
      }),
    });
    renderAt("/projects/p1?profile=pr2");
    expect(
      await screen.findByRole("button", { name: /Add profile/ }),
    ).toBeVisible();
    // Owner tools live in one menu.
    const user = userEvent.setup();
    await user.click(
      screen.getByRole("button", { name: "Manage Strong PETG" }),
    );
    const menu = await screen.findByRole("menu");
    expect(
      within(menu).getByRole("menuitem", { name: /Make default/ }),
    ).toBeVisible();
    expect(
      within(menu).queryByRole("menuitem", { name: /new version|Delete/i }),
    ).not.toBeInTheDocument();
    expect(
      within(menu).getByRole("menuitem", { name: /Generate thumbnail/ }),
    ).toBeVisible();
  });
});

describe("sliced (gcode.3mf) data", () => {
  const gcode = {
    printSeconds: 7500,
    grams: 50.25,
    meters: 16.3,
    addedAt: "2026-12-11T00:00:00.000Z",
    plates: [
      {
        index: 1,
        name: "US Dollar",
        printSeconds: 7500,
        grams: 50.25,
        meters: 16.3,
        filaments: [
          { type: "PLA", color: "#9D432C", grams: 50.25, meters: 16.3 },
        ],
      },
    ],
  };
  function slicedProject() {
    const p = withProfiles();
    p.profiles[0]!.versions[0] = {
      ...p.profiles[0]!.versions[0]!,
      gcode,
    } as never;
    return p;
  }

  it("shows total time and grams, and per-plate stats in the details", async () => {
    mockFetch({
      "GET /api/auth/me": anonymous,
      "GET /api/projects/p1": () => ({
        status: 200,
        body: { project: slicedProject() },
      }),
    });
    renderAt("/projects/p1");
    expect(
      await screen.findByText("2h 05m · 50.3 g (1 of 2 plates sliced)"),
    ).toBeVisible();
    expect(
      screen.queryByRole("button", { name: /gcode\.3mf/ }),
    ).not.toBeInTheDocument();
    const user = userEvent.setup();
    const profiles = screen
      .getByRole("heading", { name: /^Profiles/ })
      .closest("section")!;
    await user.click(
      within(profiles).getByRole("button", { name: "Print settings" }),
    );
    const dialog = await screen.findByRole("dialog");
    expect(within(dialog).getByText("2h 05m")).toBeVisible();
    expect(within(dialog).getByText("2h 05m · 50.3 g · 16.30 m")).toBeVisible();
    expect(within(dialog).getByText("Not sliced")).toBeVisible();
  });

  it("shows one plate's settings from its large image", async () => {
    mockFetch({
      "GET /api/auth/me": anonymous,
      "GET /api/projects/p1": () => ({
        status: 200,
        body: { project: slicedProject() },
      }),
    });
    renderAt("/projects/p1");
    const user = userEvent.setup();
    const strip = await screen.findByRole("list", { name: "Previews" });
    // The button over the large image comes before the profile's own.
    const openFromImage = async () => {
      await user.click(
        screen.getAllByRole("button", { name: "Print settings" })[0]!,
      );
      return screen.findByRole("dialog");
    };

    const first = await openFromImage();
    expect(
      within(first).getByRole("heading", {
        name: "Fast PLA · v1 · Plate 1: US Dollar",
      }),
    ).toBeVisible();
    expect(within(first).getByText("2h 05m")).toBeVisible();
    expect(within(first).getByText("50.3 g · 16.30 m")).toBeVisible();
    expect(within(first).getByText("PLA · 50.3 g")).toBeVisible();
    expect(within(first).getByText("Wall loops")).toBeVisible();
    expect(
      within(first).getByText("tube.stl (layer height 0.16)"),
    ).toBeVisible();
    expect(within(first).queryByText(/2\. Plate 2/)).not.toBeInTheDocument();
    await user.keyboard("{Escape}");

    // An unsliced plate only knows the profile's filaments.
    await user.click(
      within(strip).getByRole("button", { name: /^Fast PLA, Plate 2/ }),
    );
    const second = await openFromImage();
    expect(within(second).getByText("Not sliced")).toBeVisible();
    expect(within(second).getByText("Profile filaments")).toBeVisible();
    expect(within(second).getByText("Bambu Lab PLA")).toBeVisible();
    expect(within(second).getByText("Empty")).toBeVisible();
  });

  it("lets the owner upload a gcode.3mf and lists mismatched fields", async () => {
    mockFetch({
      "GET /api/auth/me": () => ({ status: 200, body: { user: memberUser } }),
      "GET /api/projects/p1": () => ({
        status: 200,
        body: { project: withProfiles() },
      }),
    });
    const sent = mockXhr([
      {
        status: 422,
        body: {
          error: {
            message: "doesn't match",
            mismatches: [
              { field: "layer_height", profile: "0.2", gcode: "0.16" },
            ],
          },
        },
      },
      { status: 200, body: { project: slicedProject() } },
    ]);
    renderAt("/projects/p1");
    const user = userEvent.setup();
    await user.click(
      await screen.findByRole("button", { name: "Manage Fast PLA" }),
    );
    await user.click(
      await screen.findByRole("menuitem", { name: "Add gcode.3mf (v1)" }),
    );
    const dialog = await screen.findByRole("dialog");
    const input = dialog.querySelector<HTMLInputElement>('input[type="file"]')!;

    await user.upload(input, new File(["x"], "tube.3mf"));
    await user.click(within(dialog).getByRole("button", { name: "Upload" }));
    expect(
      within(dialog).getByRole("heading", {
        name: /sliced data for .+ \(v1\)/,
      }),
    ).toBeInTheDocument();
    expect(
      within(dialog).getByText(/Choose a \.gcode\.3mf file/),
    ).toBeVisible();

    await user.upload(input, new File(["x"], "tube.gcode.3mf"));
    await user.click(within(dialog).getByRole("button", { name: "Upload" }));
    expect(await within(dialog).findByText("layer_height")).toBeVisible();
    expect(within(dialog).getByText("0.16")).toBeVisible();
    expect(
      within(dialog).getByText(/doesn't match v1 of Fast PLA/),
    ).toBeVisible();

    expect(
      within(dialog).queryByRole("button", { name: "Upload" }),
    ).not.toBeInTheDocument();
    await user.click(
      within(dialog).getByRole("button", { name: "Force Upload" }),
    );
    await waitFor(() =>
      expect(screen.queryByRole("dialog")).not.toBeInTheDocument(),
    );
    expect(
      await screen.findByText("2h 05m · 50.3 g (1 of 2 plates sliced)"),
    ).toBeVisible();
    await user.click(screen.getByRole("button", { name: "Manage Fast PLA" }));
    const menu = await screen.findByRole("menu");
    expect(
      within(menu).getByRole("menuitem", { name: "Replace gcode.3mf (v1)" }),
    ).toBeVisible();
    expect(
      within(menu).getByRole("menuitem", { name: /Remove sliced data/ }),
    ).toBeVisible();
    expect(sent).toEqual([
      "PUT /api/projects/p1/profiles/pr1/versions/pv1/gcode",
      "PUT /api/projects/p1/profiles/pr1/versions/pv1/gcode?force=true",
    ]);
  });

  /** Opens the gcode.3mf dialog, whose uploads get `responses` in turn. */
  async function openGcodeDialog(responses: Parameters<typeof mockXhr>[0]) {
    mockFetch({
      "GET /api/auth/me": () => ({ status: 200, body: { user: memberUser } }),
      "GET /api/projects/p1": () => ({
        status: 200,
        body: { project: withProfiles() },
      }),
    });
    const sent = mockXhr(responses);
    renderAt("/projects/p1");
    const user = userEvent.setup();
    await user.click(
      await screen.findByRole("button", { name: "Manage Fast PLA" }),
    );
    await user.click(
      await screen.findByRole("menuitem", { name: "Add gcode.3mf (v1)" }),
    );
    const dialog = await screen.findByRole("dialog");
    const input = dialog.querySelector<HTMLInputElement>('input[type="file"]')!;
    await user.upload(input, new File(["x"], "tube.gcode.3mf"));
    await user.click(within(dialog).getByRole("button", { name: "Upload" }));
    return { sent, user, dialog };
  }

  const mismatch = {
    status: 422,
    body: {
      error: {
        message: "doesn't match",
        mismatches: [{ field: "layer_height", profile: "0.2", gcode: "0.16" }],
      },
    },
  };

  it("swaps the picker for a way back after a mismatch", async () => {
    const { sent, user, dialog } = await openGcodeDialog([mismatch, mismatch]);
    expect(await within(dialog).findByText("layer_height")).toBeVisible();
    expect(
      within(dialog).getByText(/^tube\.gcode\.3mf doesn't match/),
    ).toBeVisible();
    expect(dialog.querySelector('input[type="file"]')).toBeNull();
    // Still no navigating away when a file is dropped on the dialog.
    const drop = createEvent.drop(dialog, {
      dataTransfer: { files: [], types: ["Files"] },
    });
    fireEvent(dialog, drop);
    expect(drop.defaultPrevented).toBe(true);

    await user.click(
      within(dialog).getByRole("button", { name: "Choose another file" }),
    );
    expect(within(dialog).queryByText("layer_height")).not.toBeInTheDocument();
    expect(within(dialog).queryByText(/doesn't match/)).not.toBeInTheDocument();
    expect(
      within(dialog).queryByRole("list", { name: "Chosen files" }),
    ).not.toBeInTheDocument();
    const input = dialog.querySelector<HTMLInputElement>('input[type="file"]')!;
    await user.upload(input, new File(["y"], "other.gcode.3mf"));
    await user.click(within(dialog).getByRole("button", { name: "Upload" }));
    await waitFor(() => expect(sent).toHaveLength(2));
    expect(sent[1]).not.toContain("force");
  });

  it("goes back to a checked upload when forcing fails", async () => {
    const { sent, user, dialog } = await openGcodeDialog([
      mismatch,
      { status: 400, body: { error: { message: "Not a sliced file" } } },
    ]);
    await user.click(
      await within(dialog).findByRole("button", { name: "Force Upload" }),
    );
    expect(await within(dialog).findByText("Not a sliced file")).toBeVisible();
    expect(within(dialog).queryByText("layer_height")).not.toBeInTheDocument();
    expect(
      within(dialog).getByRole("button", { name: "Upload" }),
    ).toBeEnabled();
    expect(sent[1]).toContain("?force=true");
  });

  it("doesn't offer to force an upload that failed for another reason", async () => {
    const { dialog } = await openGcodeDialog([
      { status: 400, body: { error: { message: "Not a sliced file" } } },
    ]);
    expect(await within(dialog).findByText("Not a sliced file")).toBeVisible();
    expect(
      within(dialog).getByRole("button", { name: "Upload" }),
    ).toBeEnabled();
    expect(
      within(dialog).queryByRole("button", { name: "Force Upload" }),
    ).not.toBeInTheDocument();
  });

  it.each([true, false])(
    "notes forced data in the print settings (forced: %s)",
    async (forced) => {
      const p = slicedProject();
      p.profiles[0]!.versions[0] = {
        ...p.profiles[0]!.versions[0]!,
        gcode: { ...gcode, forced },
      } as never;
      mockFetch({
        "GET /api/auth/me": anonymous,
        "GET /api/projects/p1": () => ({ status: 200, body: { project: p } }),
      });
      renderAt("/projects/p1");
      const user = userEvent.setup();
      const strip = await screen.findByRole("list", { name: "Previews" });
      const note = () =>
        within(screen.getByRole("dialog")).queryByText(/didn't fully match/);
      const open = async (index: number) => {
        await user.click(
          screen.getAllByRole("button", { name: "Print settings" })[index]!,
        );
        await screen.findByRole("dialog");
      };

      // The whole profile, from its card.
      const profiles = screen
        .getByRole("heading", { name: /^Profiles/ })
        .closest("section")!;
      await user.click(
        within(profiles).getByRole("button", { name: "Print settings" }),
      );
      await screen.findByRole("dialog");
      expect(note() !== null).toBe(forced);
      await user.keyboard("{Escape}");

      // The sliced plate, then the one with no data to qualify.
      await open(0);
      expect(note() !== null).toBe(forced);
      await user.keyboard("{Escape}");
      await user.click(
        within(strip).getByRole("button", { name: /^Fast PLA, Plate 2/ }),
      );
      await open(0);
      expect(note()).toBeNull();
    },
  );
});

describe("preview thumbnails", () => {
  it("shows a picked plate large and selects its profile", async () => {
    mockFetch({
      "GET /api/auth/me": anonymous,
      "GET /api/projects/p1": () => ({
        status: 200,
        body: { project: withProfiles() },
      }),
    });
    renderAt("/projects/p1");
    const user = userEvent.setup();
    const strip = await screen.findByRole("list", { name: "Previews" });
    // Two profiles with two plates each.
    expect(within(strip).getAllByRole("button")).toHaveLength(4);
    // The first one is selected, and labelled, from the start.
    const [first] = within(strip).getAllByRole("button");
    expect(first).toHaveAttribute("aria-pressed", "true");
    expect(screen.getByText(/ · Plate 1/)).toBeInTheDocument();
    const pick = within(strip).getByRole("button", {
      name: /^Strong PETG, Plate 2/,
    });
    await user.click(pick);
    expect(pick).toHaveAttribute("aria-pressed", "true");
    expect(screen.getByText(/^Strong PETG · Plate 2/)).toBeInTheDocument();
    expect(screen.getByRole("radio", { name: /Strong PETG/ })).toBeChecked();
  });
});

describe("documents", () => {
  const signedIn: Handler = () => ({ status: 200, body: { user: memberUser } });
  const routes = (auth: Handler, body: unknown) => ({
    "GET /api/auth/me": auth,
    "GET /api/categories": categories,
    "GET /api/projects/p1": () => ({ status: 200, body: { project: body } }),
    "GET /api/projects/p1/related": () => ({
      status: 200,
      body: { projects: [] },
    }),
  });

  it("are listed apart from the source files", async () => {
    mockFetch(routes(anonymous, withDocument()));
    renderAt("/projects/p1");

    const documents = await screen.findByRole("region", { name: "Documents" });
    expect(within(documents).getByText("Guide.pdf")).toBeVisible();
    expect(
      within(documents).getByRole("link", { name: "Download" }),
    ).toHaveAttribute("href", "/api/files/d1/download");
    expect(
      within(documents).queryByRole("button", { name: "View in 3D" }),
    ).not.toBeInTheDocument();
    const sources = screen.getByRole("region", { name: "Source files" });
    expect(within(sources).queryByText("Guide.pdf")).not.toBeInTheDocument();
  });

  it("have no section for visitors when there are none", async () => {
    mockFetch(routes(anonymous, project()));
    renderAt("/projects/p1");

    await screen.findByRole("region", { name: "Source files" });
    expect(
      screen.queryByRole("region", { name: "Documents" }),
    ).not.toBeInTheDocument();
  });

  it("are added by the owner with their own button", async () => {
    mockFetch(routes(signedIn, project()));
    renderAt("/projects/p1");
    const user = userEvent.setup();

    await user.click(
      await screen.findByRole("button", { name: "Add documents" }),
    );
    const dialog = await screen.findByRole("dialog", { name: "Add documents" });
    expect(within(dialog).getByLabelText("Files")).toHaveAttribute(
      "accept",
      ".pdf",
    );
  });

  it("don't count as the only file on the edit page", async () => {
    mockFetch(routes(signedIn, withDocument()));
    renderAt("/projects/p1/edit");
    const user = userEvent.setup();

    expect(
      await screen.findByRole("region", { name: "Documents" }),
    ).toBeVisible();
    await user.click(screen.getByRole("button", { name: "Manage Guide.pdf" }));
    expect(
      within(await screen.findByRole("menu")).getByRole("menuitem", {
        name: "Delete document",
      }),
    ).not.toHaveAttribute("aria-disabled");
    await user.keyboard("{Escape}");
    await user.click(screen.getByRole("button", { name: "Manage base.stl" }));
    expect(
      within(await screen.findByRole("menu")).getByRole("menuitem", {
        name: "Delete file (last file)",
      }),
    ).toHaveAttribute("aria-disabled", "true");
  });

  it("can't be a new project's only file", async () => {
    mockFetch({
      "GET /api/auth/me": signedIn,
      "GET /api/categories": categories,
    });
    renderAt("/projects/new");
    const user = userEvent.setup();

    await user.type(await screen.findByLabelText("Title"), "Manual");
    await user.upload(
      screen.getByLabelText("Files"),
      new File(["%PDF-"], "Guide.pdf"),
    );
    await user.click(screen.getByRole("button", { name: "Create project" }));
    expect(
      screen.getByText("Add at least one model or 3MF profile"),
    ).toBeVisible();
  });
});
