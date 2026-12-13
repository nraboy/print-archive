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

const trashed = (id: string, title: string, bytes: number) => ({
  id,
  title,
  owner: { id: "u2", username: "partner" },
  designer: null,
  createdAt: "2026-12-11T00:00:00.000Z",
  trashedAt: "2026-12-13T12:00:00.000Z",
  thumbnailUrl: null,
  bytes,
});

/** An in-memory trash behind both the user's and the admin's endpoints. */
function trashApi(user: typeof adminUser | typeof memberUser) {
  let store = [
    trashed("p1", "Desk Organizer", 1024),
    trashed("p2", "Cable Clip", 2048),
  ];
  const list: Handler = () => ({
    status: 200,
    body: {
      projects: store,
      totalBytes: store.reduce((total, p) => total + p.bytes, 0),
    },
  });
  const remove =
    (id?: string): Handler =>
    () => {
      store = id ? store.filter((p) => p.id !== id) : [];
      return { status: 204 };
    };
  return mockFetch({
    "GET /api/auth/me": () => ({ status: 200, body: { user } }),
    "GET /api/trash": list,
    "GET /api/admin/trash": list,
    "DELETE /api/trash": remove(),
    "DELETE /api/admin/trash": remove(),
    "DELETE /api/trash/p1": remove("p1"),
    "POST /api/trash/p1/restore": remove("p1"),
  });
}

function renderAt(path: string) {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  render(
    <ThemeProvider>
      <QueryClientProvider client={queryClient}>
        <MemoryRouter initialEntries={[path]}>
          <AppRoutes />
        </MemoryRouter>
      </QueryClientProvider>
    </ThemeProvider>,
  );
}

const rows = async () =>
  within(
    await screen.findByRole("list", { name: "Trashed projects" }),
  ).getAllByRole("listitem");

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("trash page", () => {
  it("lists your trashed projects with their sizes and the total", async () => {
    trashApi(memberUser);
    renderAt("/trash");

    const [first] = await rows();
    expect(first).toHaveTextContent("Desk Organizer");
    expect(first).toHaveTextContent("1 KB");
    // Your own trash doesn't say whose each one is.
    expect(first).not.toHaveTextContent("partner");
    expect(screen.getByText("2 projects, 3 KB")).toBeVisible();
  });

  it("restores a project", async () => {
    const fetchMock = trashApi(memberUser);
    renderAt("/trash");
    const user = userEvent.setup();

    await user.click(
      await screen.findByRole("button", { name: "Restore Desk Organizer" }),
    );
    await waitFor(async () => expect(await rows()).toHaveLength(1));
    expect(calls(fetchMock)).toContain("POST /api/trash/p1/restore");
  });

  it("asks before deleting one permanently", async () => {
    const fetchMock = trashApi(memberUser);
    renderAt("/trash");
    const user = userEvent.setup();

    await user.click(
      await screen.findByRole("button", {
        name: "Delete permanently Desk Organizer",
      }),
    );
    expect(calls(fetchMock)).not.toContain("DELETE /api/trash/p1");
    await user.click(
      within(screen.getByRole("alertdialog")).getByRole("button", {
        name: "Delete permanently",
      }),
    );
    await waitFor(async () => expect(await rows()).toHaveLength(1));
    expect(calls(fetchMock)).toContain("DELETE /api/trash/p1");
  });

  it("empties your own trash after confirming", async () => {
    const fetchMock = trashApi(memberUser);
    renderAt("/trash");
    const user = userEvent.setup();

    await user.click(
      await screen.findByRole("button", { name: "Empty trash" }),
    );
    const dialog = screen.getByRole("alertdialog");
    expect(dialog).toHaveTextContent("2 projects");
    await user.click(
      within(dialog).getByRole("button", { name: "Delete permanently" }),
    );
    expect(await screen.findByText("Nothing in the trash.")).toBeVisible();
    expect(calls(fetchMock)).toContain("DELETE /api/trash");
    expect(calls(fetchMock)).not.toContain("DELETE /api/admin/trash");
  });
});

describe("all trash page", () => {
  it("shows owners and empties everyone's trash", async () => {
    const fetchMock = trashApi(adminUser);
    renderAt("/admin/trash");
    const user = userEvent.setup();

    expect((await rows())[0]).toHaveTextContent("partner");
    await user.click(screen.getByRole("button", { name: "Empty trash" }));
    const dialog = screen.getByRole("alertdialog", {
      name: "Empty everyone's trash?",
    });
    await user.click(
      within(dialog).getByRole("button", { name: "Delete permanently" }),
    );
    expect(await screen.findByText("Nothing in the trash.")).toBeVisible();
    expect(calls(fetchMock)).toContain("DELETE /api/admin/trash");
  });

  it("isn't there for anyone but the admin", async () => {
    trashApi(memberUser);
    renderAt("/admin/trash");
    expect(await screen.findByText("Page not found")).toBeVisible();
  });
});
