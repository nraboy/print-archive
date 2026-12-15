import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router";
import { afterEach, describe, expect, it, vi } from "vitest";
import { AppRoutes } from "@/App";
import { ThemeProvider } from "@/components/theme-provider";
import {
  adminUser,
  memberUser,
  mockFetch,
  withProjectCount,
  type Handler,
} from "@/test/fetch-mock";

const me: Handler = () => ({ status: 200, body: { user: adminUser } });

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

const tag = (n: number) => ({
  id: `t${n}`,
  name: `tag ${n}`,
  projectCount: 1,
  trashedCount: 0,
});

/** A delete that fails the first time and then works. */
function failingOnce(): Handler {
  let tries = 0;
  return () =>
    tries++ === 0
      ? { status: 409, body: { error: { message: "Nope" } } }
      : { status: 204 };
}

/** Opens the row's delete dialog, fails once, then succeeds. */
async function deleteTwice(name: string, confirm: string) {
  const user = userEvent.setup();
  await user.click(
    await screen.findByRole("button", { name: `Delete ${name}` }),
  );
  await user.click(await screen.findByRole("button", { name: confirm }));

  expect(await screen.findByRole("alert")).toHaveTextContent("Nope");
  expect(screen.getByRole("alertdialog")).toBeVisible();

  await user.click(screen.getByRole("button", { name: confirm }));
  await waitFor(() =>
    expect(screen.queryByRole("alertdialog")).not.toBeInTheDocument(),
  );
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("a failed admin delete", () => {
  it("is shown for a tag", async () => {
    mockFetch({
      "GET /api/auth/me": me,
      "GET /api/admin/tags": () => ({ status: 200, body: { tags: [tag(1)] } }),
      "DELETE /api/admin/tags/t1": failingOnce(),
    });
    renderAt("/admin/tags");
    await deleteTwice("tag 1", "Delete tag");
  });

  it("is shown for a category", async () => {
    mockFetch({
      "GET /api/auth/me": me,
      "GET /api/categories": () => ({
        status: 200,
        body: {
          categories: [
            { id: "c1", name: "Toys", builtIn: false, projectCount: 0 },
          ],
        },
      }),
      "DELETE /api/admin/categories/c1": failingOnce(),
    });
    renderAt("/admin/categories");
    await deleteTwice("Toys", "Delete category");
  });

  it("is shown for a user", async () => {
    mockFetch({
      "GET /api/auth/me": me,
      "GET /api/admin/users": () => ({
        status: 200,
        body: {
          users: [withProjectCount(adminUser), withProjectCount(memberUser)],
        },
      }),
      "DELETE /api/admin/users/u2": failingOnce(),
    });
    renderAt("/admin/users");
    await deleteTwice("partner", "Delete user");
  });
});

describe("merging tags", () => {
  it("isn't offered for more than one request can take", async () => {
    const tags = Array.from({ length: 102 }, (_, n) => tag(n));
    mockFetch({
      "GET /api/auth/me": me,
      "GET /api/admin/tags": () => ({ status: 200, body: { tags } }),
    });
    renderAt("/admin/tags");
    await screen.findByRole("checkbox", { name: "Select tag 0" });

    // All at once: userEvent is slow for this many clicks.
    const boxes = screen.getAllByRole("checkbox");
    for (const box of boxes) fireEvent.click(box);

    expect(
      screen.getByText("Merge at most 101 tags at a time"),
    ).toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: /^Merge \d+ tags$/ }),
    ).not.toBeInTheDocument();

    fireEvent.click(boxes[0]!);
    expect(
      screen.getByRole("button", { name: "Merge 101 tags" }),
    ).toBeInTheDocument();
  }, 20_000);
});
