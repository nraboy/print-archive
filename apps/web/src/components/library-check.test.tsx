import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { LibraryCheck } from "@print-archive/shared";
import { LibraryCheckSection } from "@/components/library-check";
import { mockFetch } from "@/test/fetch-mock";

function show() {
  render(
    <QueryClientProvider client={new QueryClient()}>
      <MemoryRouter>
        <LibraryCheckSection />
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

afterEach(() => vi.unstubAllGlobals());

describe("library check", () => {
  it("lists what it found and deletes the partial files", async () => {
    let result: LibraryCheck = {
      missing: [
        {
          project: { id: "p1", title: "Vase", trashed: false },
          item: "vase.stl v1",
        },
      ],
      untracked: [{ path: "projects/gone", folder: true, bytes: 10 }],
      partials: [{ path: "projects/p1/a.partial", bytes: 4 }],
    };
    mockFetch({
      "GET /api/admin/library-check": () => ({ status: 200, body: result }),
      "DELETE /api/admin/library-check/partials": () => {
        result = { ...result, partials: [] };
        return { status: 200, body: { deleted: 1 } };
      },
    });
    show();
    const user = userEvent.setup();

    await user.click(
      screen.getByRole("button", { name: "Check for problems" }),
    );
    expect(await screen.findByRole("link", { name: "Vase" })).toHaveAttribute(
      "href",
      "/projects/p1",
    );
    expect(screen.getByText("projects/gone/")).toBeInTheDocument();
    expect(screen.getByText("projects/p1/a.partial")).toBeInTheDocument();

    await user.click(
      screen.getByRole("button", { name: "Delete partial files" }),
    );
    expect(
      await screen.findByText("Deleted 1 partial file."),
    ).toBeInTheDocument();
    await vi.waitFor(() =>
      expect(screen.queryByText("projects/p1/a.partial")).toBeNull(),
    );
    expect(
      screen.queryByRole("button", { name: "Delete partial files" }),
    ).toBeNull();
  });
});
