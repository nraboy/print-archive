import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router";
import { afterEach, describe, expect, it, vi } from "vitest";
import { AppRoutes } from "@/App";
import { ThemeProvider } from "@/components/theme-provider";
import {
  adminUser,
  calls,
  memberUser,
  mockFetch,
  type Handler,
} from "@/test/fetch-mock";

const at = "2026-12-11T00:00:00.000Z";
const summary = (id: string, title: string) => ({
  id,
  title,
  owner: { id: "u1", username: "Nic" },
  designer: null,
  createdAt: at,
  thumbnailUrl: null,
});

const project = {
  ...summary("p1", "Desk Organizer"),
  description: "",
  category: { id: "uncategorized", name: "Uncategorized" },
  tags: [],
  sourceUrl: null,
  designer: null,
  license: "none",
  updatedAt: at,
  profiles: [],
  photos: [],
  sourceFiles: [],
};

interface Stored {
  id: string;
  name: string;
  description: string;
  projectIds: string[];
}

/** An in-memory collections API, enough for the pages to round-trip. */
function collectionsApi(initial: Stored[]) {
  const store = initial.map((c) => ({ ...c }));
  const projects: Record<string, string> = {
    p1: "Desk Organizer",
    p2: "Cable Clip",
  };
  const dto = (c: Stored, projectId?: string) => ({
    id: c.id,
    name: c.name,
    description: c.description,
    projectCount: c.projectIds.length,
    coverUrl: null,
    createdAt: at,
    ...(projectId && { containsProject: c.projectIds.includes(projectId) }),
    projects: c.projectIds.map((id) => ({
      ...summary(id, projects[id] ?? id),
      addedAt: at,
    })),
  });
  const list =
    (projectId?: string): Handler =>
    () => ({
      status: 200,
      body: {
        collections: store.map((c) => {
          const { projects: _p, ...rest } = dto(c, projectId);
          return rest;
        }),
      },
    });
  const routes: Record<string, Handler> = {
    "GET /api/collections": list(),
    "GET /api/collections?projectId=p1": list("p1"),
    "POST /api/collections": (init) => {
      const body = JSON.parse(init?.body as string) as {
        name: string;
        description?: string;
      };
      const created = {
        id: `c${store.length + 1}`,
        name: body.name,
        description: body.description ?? "",
        projectIds: [],
      };
      store.push(created);
      return { status: 201, body: { collection: dto(created) } };
    },
  };
  // Per-collection routes, for collections that exist now or are created later.
  const perCollection = (id: string) => {
    const find = () => store.find((c) => c.id === id);
    routes[`GET /api/collections/${id}`] = () => {
      const c = find();
      return c
        ? { status: 200, body: { collection: dto(c) } }
        : { status: 404, body: { error: { message: "Collection not found" } } };
    };
    routes[`DELETE /api/collections/${id}`] = () => {
      store.splice(
        store.findIndex((c) => c.id === id),
        1,
      );
      return { status: 204 };
    };
    for (const projectId of ["p1", "p2"]) {
      routes[`PUT /api/collections/${id}/projects/${projectId}`] = () => {
        const c = find()!;
        if (!c.projectIds.includes(projectId)) c.projectIds.unshift(projectId);
        return { status: 200, body: { collection: dto(c) } };
      };
      routes[`DELETE /api/collections/${id}/projects/${projectId}`] = () => {
        const c = find()!;
        c.projectIds = c.projectIds.filter((p) => p !== projectId);
        return { status: 200, body: { collection: dto(c) } };
      };
    }
  };
  for (const id of ["c1", "c2", "c3"]) perCollection(id);
  return { routes, store };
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

const loggedIn: Handler = () => ({ status: 200, body: { user: memberUser } });

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("add to collection", () => {
  it("ticks and unticks collections, and creates one with the project in it", async () => {
    const { routes, store } = collectionsApi([
      { id: "c1", name: "Desk", description: "", projectIds: ["p1"] },
      { id: "c2", name: "Gifts", description: "", projectIds: [] },
    ]);
    const fetchMock = mockFetch({
      ...routes,
      "GET /api/auth/me": loggedIn,
      "GET /api/projects/p1": () => ({ status: 200, body: { project } }),
      "GET /api/projects/p1/related": () => ({
        status: 200,
        body: { projects: [] },
      }),
    });
    renderAt("/projects/p1");
    const user = userEvent.setup();
    await user.click(
      await screen.findByRole("button", { name: "Add to collection" }),
    );
    expect(await screen.findByText("In 1 of your collections")).toBeVisible();
    expect(
      screen.getByRole("menuitemcheckbox", { name: "Desk" }),
    ).toBeChecked();

    await user.click(screen.getByRole("menuitemcheckbox", { name: "Gifts" }));
    await waitFor(() =>
      expect(
        screen.getByRole("menuitemcheckbox", { name: "Gifts" }),
      ).toBeChecked(),
    );
    await user.click(screen.getByRole("menuitemcheckbox", { name: "Desk" }));
    await waitFor(() =>
      expect(
        screen.getByRole("menuitemcheckbox", { name: "Desk" }),
      ).not.toBeChecked(),
    );
    expect(store.map((c) => c.projectIds)).toEqual([[], ["p1"]]);

    await user.click(screen.getByRole("menuitem", { name: /New collection/ }));
    const dialog = await screen.findByRole("dialog");
    await user.click(
      within(dialog).getByRole("button", { name: "Create and add" }),
    );
    expect(within(dialog).getByText("Name is required")).toBeVisible();
    await user.type(within(dialog).getByLabelText("Name"), "Office");
    await user.click(
      within(dialog).getByRole("button", { name: "Create and add" }),
    );
    await waitFor(() =>
      expect(screen.queryByRole("dialog")).not.toBeInTheDocument(),
    );
    expect(store.at(-1)).toMatchObject({ name: "Office", projectIds: ["p1"] });
    expect(calls(fetchMock)).toContain("PUT /api/collections/c3/projects/p1");
  });

  it("isn't offered to visitors", async () => {
    mockFetch({
      "GET /api/auth/me": () => ({
        status: 401,
        body: { error: { message: "no" } },
      }),
      "GET /api/projects/p1": () => ({ status: 200, body: { project } }),
    });
    renderAt("/projects/p1");
    expect(
      await screen.findByRole("heading", { name: "Desk Organizer" }),
    ).toBeVisible();
    expect(
      screen.queryByRole("button", { name: "Add to collection" }),
    ).not.toBeInTheDocument();
  });
});

describe("collection pages", () => {
  it("lists collections and opens one, newest project first, with remove", async () => {
    const { routes, store } = collectionsApi([
      {
        id: "c1",
        name: "Desk",
        description: "My **desk** things",
        projectIds: ["p2", "p1"],
      },
    ]);
    mockFetch({ ...routes, "GET /api/auth/me": loggedIn });
    renderAt("/collections");
    const user = userEvent.setup();
    const link = await screen.findByRole("link", { name: /Desk/ });
    expect(within(link).getByText("2 projects")).toBeVisible();
    await user.click(link);

    expect(await screen.findByRole("heading", { name: "Desk" })).toBeVisible();
    expect(screen.getByText("desk").tagName).toBe("STRONG");
    const grid = screen.getByRole("list", { name: "Projects in Desk" });
    expect(
      within(grid)
        .getAllByRole("link")
        .map((a) => a.textContent),
    ).toEqual(["Cable ClipNic", "Desk OrganizerNic"]);
    await user.click(
      screen.getByRole("button", { name: "Remove Cable Clip from Desk" }),
    );
    await waitFor(() =>
      expect(within(grid).queryByText("Cable Clip")).not.toBeInTheDocument(),
    );
    expect(store[0]!.projectIds).toEqual(["p1"]);
  });

  it("creates a collection from the list page and deletes it", async () => {
    const { routes, store } = collectionsApi([]);
    mockFetch({ ...routes, "GET /api/auth/me": loggedIn });
    renderAt("/collections");
    const user = userEvent.setup();
    expect(await screen.findByText(/No collections yet/)).toBeVisible();
    await user.click(screen.getByRole("button", { name: "New collection" }));
    const dialog = await screen.findByRole("dialog");
    await user.type(within(dialog).getByLabelText("Name"), "Garage");
    await user.click(within(dialog).getByRole("button", { name: "Create" }));
    expect(
      await screen.findByRole("heading", { name: "Garage" }),
    ).toBeVisible();

    await user.click(screen.getByRole("button", { name: "Delete" }));
    await user.click(
      await screen.findByRole("button", { name: "Delete collection" }),
    );
    expect(
      await screen.findByRole("heading", { name: "Collections" }),
    ).toBeVisible();
    expect(store).toEqual([]);
  });

  it("requires a login", async () => {
    mockFetch({
      "GET /api/auth/me": () => ({
        status: 401,
        body: { error: { message: "no" } },
      }),
    });
    renderAt("/collections");
    expect(await screen.findByRole("button", { name: "Log in" })).toBeVisible();
    expect(
      screen.queryByRole("heading", { name: "Collections" }),
    ).not.toBeInTheDocument();
  });
});

describe("admin dashboard", () => {
  it("shows stats, the largest projects and the backup button", async () => {
    mockFetch({
      "GET /api/auth/me": () => ({ status: 200, body: { user: adminUser } }),
      "GET /api/admin/stats": () => ({
        status: 200,
        body: {
          projects: 1234,
          users: 4,
          files: 3456,
          fileVersions: 5000,
          storageBytes: 5 * 1024 ** 3,
          trash: { projects: 2, bytes: 1024 },
          largestProjects: [
            {
              id: "p1",
              title: "Coin Tube",
              owner: { id: "u1", username: "Nic" },
              designer: null,
              bytes: 300 * 1024 ** 2,
            },
          ],
        },
      }),
    });
    renderAt("/admin");
    expect(await screen.findByText("1,234")).toBeVisible();
    expect(screen.getByText("5 GB")).toBeVisible();
    expect(
      screen.getByRole("link", { name: "the trash" }).parentElement,
    ).toHaveTextContent("(2 projects, 1 KB)");
    expect(screen.getByRole("link", { name: "Coin Tube" })).toHaveAttribute(
      "href",
      "/projects/p1",
    );
    expect(screen.getByText("300 MB")).toBeVisible();
    expect(
      screen.getByRole("button", { name: "Download database backup" }),
    ).toBeVisible();
    expect(
      screen.getByRole("button", { name: "Export library" }),
    ).toBeVisible();
  });

  it("is admin only", async () => {
    mockFetch({ "GET /api/auth/me": loggedIn });
    renderAt("/admin");
    await waitFor(() =>
      expect(
        screen.queryByRole("heading", { name: "Admin dashboard" }),
      ).not.toBeInTheDocument(),
    );
  });
});
