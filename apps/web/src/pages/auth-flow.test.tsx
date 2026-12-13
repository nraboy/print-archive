import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router";
import { afterEach, describe, expect, it, vi } from "vitest";
import { AppRoutes } from "@/App";
import { version } from "../../../../package.json";
import { ThemeProvider } from "@/components/theme-provider";
import {
  adminUser,
  calls,
  memberUser,
  mockFetch,
  withProjectCount,
  type Handler,
} from "@/test/fetch-mock";

const anonymous: Handler = () => ({
  status: 401,
  body: { error: { message: "Authentication required" } },
});
const health: Handler = () => ({
  status: 200,
  body: { status: "ok", database: "ok", version: "0.1.0" },
});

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

describe("auth flow", () => {
  it("shows Log in and Register to anonymous visitors", async () => {
    mockFetch({
      "GET /api/auth/me": anonymous,
      "GET /api/health": health,
    });
    renderAt("/");
    expect(await screen.findByRole("link", { name: "Log in" })).toBeVisible();
    expect(screen.getByRole("link", { name: "Register" })).toBeVisible();
  });

  it("redirects anonymous visitors from protected pages to login, then back", async () => {
    let loggedIn = false;
    mockFetch({
      "GET /api/auth/me": () =>
        loggedIn
          ? { status: 200, body: { user: memberUser } }
          : anonymous(undefined),
      "POST /api/auth/login": () => {
        loggedIn = true;
        return { status: 200, body: { user: memberUser } };
      },
    });
    renderAt("/account");

    const user = userEvent.setup();
    await user.type(await screen.findByLabelText("Username"), "partner");
    await user.type(screen.getByLabelText("Password"), "password1");
    await user.click(screen.getByRole("button", { name: "Log in" }));

    expect(
      await screen.findByRole("heading", { name: "Security" }),
    ).toBeVisible();
  });

  it("validates the login form before calling the API", async () => {
    const fetchMock = mockFetch({
      "GET /api/auth/me": anonymous,
    });
    renderAt("/login");
    const user = userEvent.setup();
    await user.click(await screen.findByRole("button", { name: "Log in" }));

    expect(screen.getByText("Username is required")).toBeVisible();
    expect(screen.getByText("Password is required")).toBeVisible();
    expect(calls(fetchMock)).not.toContain("POST /api/auth/login");
  });

  it("shows the server's message for wrong credentials", async () => {
    mockFetch({
      "GET /api/auth/me": anonymous,
      "POST /api/auth/login": () => ({
        status: 401,
        body: { error: { message: "Invalid username or password" } },
      }),
    });
    renderAt("/login");
    const user = userEvent.setup();
    await user.type(await screen.findByLabelText("Username"), "nic");
    await user.type(screen.getByLabelText("Password"), "wrong");
    await user.click(screen.getByRole("button", { name: "Log in" }));
    expect(
      await screen.findByText("Invalid username or password"),
    ).toBeVisible();
  });

  it("validates registration, including matching passwords", async () => {
    mockFetch({
      "GET /api/auth/me": anonymous,
    });
    renderAt("/register");
    const user = userEvent.setup();
    await user.type(await screen.findByLabelText("Username"), "a b");
    await user.type(screen.getByLabelText("Password"), "secret1");
    await user.type(screen.getByLabelText("Confirm password"), "secret2");
    await user.click(screen.getByRole("button", { name: "Create account" }));

    expect(
      screen.getByText("Username may only contain letters and numbers"),
    ).toBeVisible();
    expect(screen.getByText("Passwords don't match")).toBeVisible();
  });

  it("shows server-side field errors such as a taken username", async () => {
    mockFetch({
      "GET /api/auth/me": anonymous,
      "POST /api/auth/register": () => ({
        status: 409,
        body: { error: { message: "That username is taken" } },
      }),
    });
    renderAt("/register");
    const user = userEvent.setup();
    await user.type(await screen.findByLabelText("Username"), "nic");
    await user.type(screen.getByLabelText("Password"), "secret1");
    await user.type(screen.getByLabelText("Confirm password"), "secret1");
    await user.click(screen.getByRole("button", { name: "Create account" }));
    expect(await screen.findByText("That username is taken")).toBeVisible();
  });

  it("hides the admin page from standard users", async () => {
    mockFetch({
      "GET /api/auth/me": () => ({ status: 200, body: { user: memberUser } }),
    });
    renderAt("/admin/users");
    expect(
      await screen.findByRole("heading", { name: "Page not found" }),
    ).toBeVisible();
  });

  it("shows the user list to the admin", async () => {
    mockFetch({
      "GET /api/auth/me": () => ({ status: 200, body: { user: adminUser } }),
      "GET /api/admin/users": () => ({
        status: 200,
        body: {
          users: [withProjectCount(adminUser), withProjectCount(memberUser)],
        },
      }),
    });
    renderAt("/admin/users");
    expect(await screen.findByRole("cell", { name: "partner" })).toBeVisible();
    // The admin row has no destructive actions.
    expect(
      screen.queryByRole("button", { name: "Delete Nic" }),
    ).not.toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: "Delete partner" }),
    ).toBeVisible();
  });

  it("greets the user, links to the account and logs out from the sidebar", async () => {
    let loggedIn = true;
    const fetchMock = mockFetch({
      "GET /api/auth/me": () =>
        loggedIn
          ? { status: 200, body: { user: memberUser } }
          : anonymous(undefined),
      "POST /api/auth/logout": () => {
        loggedIn = false;
        return { status: 204 };
      },
      "GET /api/health": health,
    });
    renderAt("/");
    const user = userEvent.setup();
    expect(await screen.findByText("Welcome partner")).toBeVisible();
    await user.click(screen.getByText(`VER ${version}`));
    expect(
      screen.getByRole("heading", { name: "About Print Archive" }),
    ).toBeVisible();
    expect(screen.getByRole("link", { name: "Security" })).toHaveAttribute(
      "href",
      "/account",
    );
    expect(screen.getByRole("button", { name: "Change theme" })).toBeVisible();
    await user.click(screen.getByRole("button", { name: "Log out" }));

    await waitFor(() =>
      expect(screen.getByRole("link", { name: "Log in" })).toBeVisible(),
    );
    expect(calls(fetchMock)).toContain("POST /api/auth/logout");
  });

  it("logs out other devices only after confirming", async () => {
    const fetchMock = mockFetch({
      "GET /api/auth/me": () => ({ status: 200, body: { user: memberUser } }),
      "POST /api/account/sessions/revoke-others": () => ({ status: 204 }),
    });
    renderAt("/account");
    const user = userEvent.setup();
    const sent = () =>
      calls(fetchMock).filter((call) => call.includes("revoke-others"));

    await user.click(
      await screen.findByRole("button", { name: "Log out other devices" }),
    );
    expect(sent()).toEqual([]);
    await user.click(
      await screen.findByRole("button", { name: "Log them out" }),
    );

    expect(
      await screen.findByText("Your other devices are logged out."),
    ).toBeVisible();
    expect(sent()).toHaveLength(1);
  });

  it("lists sessions and logs out one device after confirming", async () => {
    const session = {
      current: false,
      browser: "Safari",
      platform: "iPhone",
      deviceType: "phone",
      ipAddress: "192.168.1.20",
      createdAt: "2026-12-11T00:00:00.000Z",
      lastUsedAt: "2026-12-12T00:00:00.000Z",
    };
    let sessions = [
      { ...session, id: "s1", current: true, platform: "macOS" },
      { ...session, id: "s2" },
    ];
    const fetchMock = mockFetch({
      "GET /api/auth/me": () => ({ status: 200, body: { user: memberUser } }),
      "GET /api/account/sessions": () => ({
        status: 200,
        body: { sessions },
      }),
      "DELETE /api/account/sessions/s2": () => {
        sessions = sessions.filter((s) => s.id !== "s2");
        return { status: 204 };
      },
    });
    renderAt("/account");
    const user = userEvent.setup();

    expect(await screen.findByText("This device")).toBeVisible();
    // Only the other device can be logged out from the list.
    expect(
      screen.queryByRole("button", { name: "Log out Safari on macOS" }),
    ).toBeNull();
    await user.click(
      screen.getByRole("button", { name: "Log out Safari on iPhone" }),
    );
    expect(calls(fetchMock)).not.toContain("DELETE /api/account/sessions/s2");
    await user.click(await screen.findByRole("button", { name: "Log it out" }));

    await waitFor(() =>
      expect(screen.queryByText("Safari on iPhone")).toBeNull(),
    );
    expect(screen.getByText("Safari on macOS")).toBeVisible();
  });

  it("lets the admin log out all users, after confirming", async () => {
    const fetchMock = mockFetch({
      "GET /api/auth/me": () => ({ status: 200, body: { user: adminUser } }),
      "GET /api/admin/users": () => ({
        status: 200,
        body: { users: [withProjectCount(adminUser)] },
      }),
      "POST /api/admin/users/sessions/revoke-all": () => ({ status: 204 }),
    });
    renderAt("/admin/users");
    const user = userEvent.setup();
    const sent = () =>
      calls(fetchMock).filter((call) => call.includes("revoke-all"));

    await user.click(
      await screen.findByRole("button", { name: "Log out all users" }),
    );
    expect(sent()).toEqual([]);
    await user.click(
      await screen.findByRole("button", { name: "Log everyone out" }),
    );

    expect(
      await screen.findByText("Everyone else is logged out."),
    ).toBeVisible();
    expect(sent()).toHaveLength(1);
  });
});
