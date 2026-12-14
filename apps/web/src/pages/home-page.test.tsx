import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter, useLocation } from "react-router";
import { afterEach, describe, expect, it, vi } from "vitest";
import { AppRoutes } from "@/App";
import { ThemeProvider } from "@/components/theme-provider";
import { calls, mockFetch, type Handler } from "@/test/fetch-mock";

const anonymous: Handler = () => ({
  status: 401,
  body: { error: { message: "Authentication required" } },
});

const summary = (n: number, owner = "Nic") => ({
  id: `p${n}`,
  title: `Project ${n}`,
  createdAt: "2026-12-11T00:00:00.000Z",
  owner: { id: owner, username: owner },
  designer: null,
  thumbnailUrl: n === 3 ? "/api/files/v3/thumb.png?t=1" : null,
});

const page =
  (numbers: number[], nextCursor: string | null = null): Handler =>
  () => ({
    status: 200,
    body: { projects: numbers.map((n) => summary(n)), nextCursor },
  });

const baseRoutes: Record<string, Handler> = {
  "GET /api/auth/me": anonymous,
  "GET /api/categories": () => ({
    status: 200,
    body: {
      categories: [
        {
          id: "uncategorized",
          name: "Uncategorized",
          builtIn: true,
          projectCount: 1,
        },
        { id: "c-kitchen", name: "Kitchen", builtIn: false, projectCount: 1 },
      ],
    },
  }),
  "GET /api/owners": () => ({
    status: 200,
    body: {
      owners: [
        { id: "u1", username: "Nic", projectCount: 2 },
        { id: "u2", username: "partner", projectCount: 1 },
      ],
    },
  }),
};

function Location() {
  const location = useLocation();
  return (
    <output data-testid="location">
      {location.pathname + location.search}
    </output>
  );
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
          <Location />
        </MemoryRouter>
      </QueryClientProvider>
    </ThemeProvider>,
  );
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("home page", () => {
  it("names a card's designer in place of its owner", async () => {
    mockFetch({
      ...baseRoutes,
      "GET /api/projects": () => ({
        status: 200,
        body: {
          projects: [{ ...summary(1), designer: "LayeredKingdom" }],
          nextCursor: null,
        },
      }),
    });
    renderAt("/");

    const card = await screen.findByRole("link", { name: /Project 1/ });
    expect(card).toHaveTextContent("layeredkingdom");
    expect(card).not.toHaveTextContent("Nic");
  });

  it("shows cards with title and owner, and loads more pages", async () => {
    mockFetch({
      ...baseRoutes,
      "GET /api/projects": page([3, 2], "cursor-1"),
      "GET /api/projects?cursor=cursor-1": page([1]),
    });
    renderAt("/");
    const user = userEvent.setup();

    const grid = await screen.findByRole("list", { name: "Projects" });
    const first = within(grid).getByRole("link", { name: /Project 3/ });
    expect(first).toHaveAttribute("href", "/projects/p3");
    expect(first).toHaveTextContent("Nic");
    expect(
      within(first).getByRole("img", { name: "Project 3" }),
    ).toHaveAttribute("src", "/api/files/v3/thumb.png?t=1");
    // No thumbnail yet: a placeholder, not a broken image.
    expect(
      within(within(grid).getByRole("link", { name: /Project 2/ })).queryByRole(
        "img",
      ),
    ).not.toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Load more" }));
    expect(
      await within(grid).findByRole("link", { name: /Project 1/ }),
    ).toBeVisible();
    expect(within(grid).getAllByRole("listitem")).toHaveLength(3);
    expect(
      screen.queryByRole("button", { name: "Load more" }),
    ).not.toBeInTheDocument();
  });

  it("searches as you type and keeps the query in the URL", async () => {
    const fetchMock = mockFetch({
      ...baseRoutes,
      "GET /api/projects": page([3, 2, 1]),
      "GET /api/projects?q=hook": page([2]),
    });
    renderAt("/");
    const user = userEvent.setup();
    await screen.findByRole("link", { name: /Project 3/ });

    await user.type(
      screen.getByRole("searchbox", { name: "Search projects" }),
      "hook",
    );
    await waitFor(() =>
      expect(screen.getByTestId("location")).toHaveTextContent("/?q=hook"),
    );
    await waitFor(() =>
      expect(screen.queryByText("Project 3")).not.toBeInTheDocument(),
    );
    expect(screen.getByText("Project 2")).toBeVisible();
    // Debounced: one request for the whole word, not one per letter.
    expect(calls(fetchMock).filter((c) => c.includes("q="))).toEqual([
      "GET /api/projects?q=hook",
    ]);
  });

  it("keeps the old results on screen while a search loads", async () => {
    let respond = () => {};
    const fetchMock = mockFetch({
      ...baseRoutes,
      "GET /api/projects": page([3, 2, 1]),
      "GET /api/projects?q=hook": () =>
        new Promise((resolve) => {
          respond = () =>
            resolve({
              status: 200,
              body: { projects: [summary(2)], nextCursor: null },
            });
        }),
    });
    renderAt("/");
    const user = userEvent.setup();
    await screen.findByRole("link", { name: /Project 3/ });

    await user.type(
      screen.getByRole("searchbox", { name: "Search projects" }),
      "hook",
    );
    // The URL changes before the request goes out, so wait for the request
    // itself; until then there is nothing for respond() to answer.
    await waitFor(() =>
      expect(calls(fetchMock)).toContain("GET /api/projects?q=hook"),
    );
    expect(screen.getByTestId("location")).toHaveTextContent("/?q=hook");
    expect(screen.getByText("Project 3")).toBeVisible();
    expect(screen.queryByText("Loading projects…")).not.toBeInTheDocument();

    respond();
    await waitFor(() =>
      expect(screen.queryByText("Project 3")).not.toBeInTheDocument(),
    );
  });

  it("doesn't delete a trailing space after pausing", async () => {
    mockFetch({
      ...baseRoutes,
      "GET /api/projects": page([1]),
      "GET /api/projects?q=desk": page([1]),
    });
    renderAt("/");
    const user = userEvent.setup();
    const box = await screen.findByRole("searchbox", {
      name: "Search projects",
    });

    await user.type(box, "desk ");
    await waitFor(() =>
      expect(screen.getByTestId("location")).toHaveTextContent("/?q=desk"),
    );
    expect(box).toHaveValue("desk ");
  });

  it("applies filters from the URL and can clear them", async () => {
    mockFetch({
      ...baseRoutes,
      "GET /api/projects": page([3, 2, 1]),
      "GET /api/projects?category=c-kitchen&owner=partner&designer=MakerJoe":
        () => ({
          status: 200,
          body: { projects: [], nextCursor: null },
        }),
    });
    renderAt("/?category=c-kitchen&owner=partner&designer=MakerJoe");
    const user = userEvent.setup();

    expect(
      await screen.findByText("No projects match these filters."),
    ).toBeVisible();
    const categories = screen.getByRole("navigation", { name: "Categories" });
    expect(
      within(categories).getByRole("link", { name: "Kitchen 1" }),
    ).toHaveAttribute("aria-current", "true");
    expect(screen.getByRole("combobox", { name: "Owner" })).toHaveTextContent(
      "partner",
    );

    await user.click(screen.getByRole("button", { name: "Clear filters" }));
    expect(await screen.findByText("Project 3")).toBeVisible();
    expect(screen.getByTestId("location")).toHaveTextContent(/^\/$/);
  });

  it("names the designer in the heading while filtering by one", async () => {
    mockFetch({
      ...baseRoutes,
      "GET /api/projects": page([3, 2, 1]),
      "GET /api/projects?designer=MakerJoe": () => ({
        status: 200,
        body: { projects: [], nextCursor: null },
      }),
    });
    renderAt("/?designer=MakerJoe");
    const user = userEvent.setup();

    expect(
      await screen.findByText("No projects match these filters."),
    ).toBeVisible();
    expect(
      screen.getByRole("heading", {
        level: 1,
        name: "Projects Designed by makerjoe",
      }),
    ).toBeVisible();
    await user.click(screen.getByRole("button", { name: "Clear filters" }));
    expect(await screen.findByText("Project 3")).toBeVisible();
    expect(
      screen.getByRole("heading", { level: 1, name: "Projects" }),
    ).toBeVisible();
    expect(screen.getByTestId("location")).toHaveTextContent(/^\/$/);
  });

  it("filters by category in one click, keeping the other filters", async () => {
    mockFetch({
      ...baseRoutes,
      "GET /api/projects?owner=partner": page([3]),
      "GET /api/projects?category=c-kitchen&owner=partner": page([2]),
    });
    renderAt("/?owner=partner");
    const user = userEvent.setup();
    const categories = await screen.findByRole("navigation", {
      name: "Categories",
    });
    // "Uncategorized" is listed after the other categories.
    expect(
      within(categories)
        .getAllByRole("link")
        .map((link) => link.textContent),
    ).toEqual(["All 2", "Kitchen 1", "Uncategorized 1"]);

    await user.click(
      within(categories).getByRole("link", { name: "Kitchen 1" }),
    );
    expect(await screen.findByText("Project 2")).toBeVisible();
    expect(screen.getByTestId("location")).toHaveTextContent(
      "/?owner=partner&category=c-kitchen",
    );
    await user.click(within(categories).getByRole("link", { name: "All 2" }));
    expect(screen.getByTestId("location")).toHaveTextContent(
      /^\/\?owner=partner$/,
    );
  });

  it("moves the smaller categories into a More menu", async () => {
    const category = (name: string, projectCount: number) => ({
      id: name === "Uncategorized" ? "uncategorized" : `c-${name}`,
      name,
      builtIn: false,
      projectCount,
    });
    mockFetch({
      ...baseRoutes,
      "GET /api/categories": () => ({
        status: 200,
        body: {
          categories: [
            category("Art", 1),
            category("Boats", 9),
            category("Cars", 8),
            category("Dice", 7),
            category("Eggs", 6),
            category("Empty", 0),
            category("Forks", 5),
            category("Gears", 4),
            category("Hats", 3),
            category("Uncategorized", 50),
          ],
        },
      }),
      "GET /api/projects": page([1]),
      "GET /api/projects?category=c-Art": page([2]),
    });
    renderAt("/");
    const user = userEvent.setup();
    const categories = await screen.findByRole("navigation", {
      name: "Categories",
    });
    const pills = () =>
      within(categories)
        .getAllByRole("link")
        .map((link) => link.textContent);
    const biggest = [
      "All 93",
      "Boats 9",
      "Cars 8",
      "Dice 7",
      "Eggs 6",
      "Forks 5",
      "Gears 4",
    ];
    expect(pills()).toEqual(biggest);

    await user.click(within(categories).getByRole("button", { name: "More" }));
    expect(
      screen.getAllByRole("menuitem").map((item) => item.textContent),
    ).toEqual(["Art 1", "Hats 3", "Uncategorized 50"]);

    // The chosen category gets a pill of its own after the others.
    await user.click(screen.getByRole("menuitem", { name: "Art 1" }));
    expect(await screen.findByText("Project 2")).toBeVisible();
    expect(screen.getByTestId("location")).toHaveTextContent(
      "/?category=c-Art",
    );
    expect(pills()).toEqual([...biggest, "Art 1"]);
    expect(
      within(categories).getByRole("link", { name: "Art 1" }),
    ).toHaveAttribute("aria-current", "true");
  });

  it("explains an empty library to visitors", async () => {
    mockFetch({
      ...baseRoutes,
      "GET /api/projects": page([]),
    });
    renderAt("/");
    expect(
      await screen.findByText("No projects yet. Log in to add one."),
    ).toBeVisible();
  });
});
