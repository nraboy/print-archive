import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen, within } from "@testing-library/react";
import { MemoryRouter } from "react-router";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { Dashboard, User } from "@print-archive/shared";
import { AppRoutes } from "@/App";
import { ThemeProvider } from "@/components/theme-provider";
import { adminUser, memberUser, mockFetch } from "@/test/fetch-mock";

const at = "2026-12-11T12:00:00.000Z";
const summary = (id: string, title: string) => ({
  id,
  title,
  owner: { id: "u2", username: "partner" },
  designer: null,
  createdAt: at,
  thumbnailUrl: null,
});
const empty: Dashboard = {
  projects: 0,
  files: 0,
  storageBytes: 0,
  collections: 0,
  newestProjects: [],
  latestUploads: [],
  largestProjects: [],
  recentlySaved: [],
};

function show(user: User, body: Dashboard) {
  mockFetch({
    "GET /api/auth/me": () => ({ status: 200, body: { user } }),
    "GET /api/dashboard": () => ({ status: 200, body }),
  });
  render(
    <ThemeProvider>
      <QueryClientProvider
        client={
          new QueryClient({ defaultOptions: { queries: { retry: false } } })
        }
      >
        <MemoryRouter initialEntries={["/dashboard"]}>
          <AppRoutes />
        </MemoryRouter>
      </QueryClientProvider>
    </ThemeProvider>,
  );
}

afterEach(() => vi.unstubAllGlobals());

describe("user dashboard", () => {
  it("shows the user's numbers, projects, uploads and saved projects", async () => {
    show(memberUser, {
      ...empty,
      projects: 1234,
      files: 2000,
      storageBytes: 5 * 1024 ** 3,
      collections: 3,
      newestProjects: [summary("p1", "Desk Organizer")],
      latestUploads: [
        {
          versionId: "v1",
          name: "0.4mm PLA",
          kind: "3mf",
          version: 2,
          createdAt: at,
          project: { id: "p2", title: "Coin Tube" },
        },
      ],
      largestProjects: [{ id: "p3", title: "Castle", bytes: 300 * 1024 ** 2 }],
      recentlySaved: [summary("p4", "Cable Clip")],
    });
    expect(await screen.findByText("1,234")).toBeVisible();
    expect(screen.getByText("5 GB")).toBeVisible();
    expect(
      screen.getByRole("link", { name: "View all your projects" }),
    ).toHaveAttribute("href", `/?owner=${memberUser.username}`);
    const uploads = screen.getByRole("region", { name: "Latest uploads" });
    expect(
      within(uploads).getByRole("link", { name: "Coin Tube" }),
    ).toHaveAttribute("href", "/projects/p2");
    expect(within(uploads).getByText("0.4mm PLA · 3MF · v2")).toBeVisible();
    expect(screen.getByText("300 MB")).toBeVisible();
    expect(
      within(
        screen.getByRole("list", { name: "Recently saved to collections" }),
      ).getByText("Cable Clip"),
    ).toBeVisible();
    expect(
      screen.queryByRole("link", { name: "Admin Dashboard" }),
    ).not.toBeInTheDocument();
  });

  it("invites a new user to add a project", async () => {
    show(memberUser, empty);
    expect(
      await screen.findByRole("link", { name: "Add your first project" }),
    ).toHaveAttribute("href", "/projects/new");
    expect(screen.queryByText("Latest uploads")).not.toBeInTheDocument();
  });

  it("gives the admin both dashboards", async () => {
    show(adminUser, empty);
    const nav = await screen.findByRole("navigation", { name: "Main" });
    expect(
      await within(nav).findByRole("link", { name: "Admin Dashboard" }),
    ).toHaveAttribute("href", "/admin");
    expect(
      within(nav).getByRole("link", { name: "Dashboard" }),
    ).toHaveAttribute("href", "/dashboard");
    expect(
      within(nav)
        .getAllByRole("link")
        .slice(0, 2)
        .map((link) => link.textContent),
    ).toEqual(["Dashboard", "Projects"]);
  });
});
