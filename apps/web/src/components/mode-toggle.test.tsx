import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { ModeToggle } from "./mode-toggle";
import { THEME_STORAGE_KEY } from "./theme-context";
import { ThemeProvider } from "./theme-provider";

function renderToggle() {
  return render(
    <ThemeProvider>
      <ModeToggle />
    </ThemeProvider>,
  );
}

async function choose(label: string) {
  const user = userEvent.setup();
  await user.click(screen.getByRole("button", { name: "Change theme" }));
  await user.click(await screen.findByRole("menuitem", { name: label }));
}

describe("ModeToggle", () => {
  it("defaults to system and follows the OS preference", () => {
    renderToggle();
    expect(document.documentElement).toHaveClass("light");
    expect(localStorage.getItem(THEME_STORAGE_KEY)).toBeNull();
  });

  it("switches to dark and persists the choice", async () => {
    renderToggle();
    await choose("Dark");
    expect(document.documentElement).toHaveClass("dark");
    expect(document.documentElement).not.toHaveClass("light");
    expect(localStorage.getItem(THEME_STORAGE_KEY)).toBe("dark");
  });

  it("switches back to light", async () => {
    localStorage.setItem(THEME_STORAGE_KEY, "dark");
    renderToggle();
    expect(document.documentElement).toHaveClass("dark");
    await choose("Light");
    expect(document.documentElement).toHaveClass("light");
    expect(localStorage.getItem(THEME_STORAGE_KEY)).toBe("light");
  });

  it("uses the OS dark preference in system mode", async () => {
    Object.defineProperty(window, "matchMedia", {
      configurable: true,
      writable: true,
      value: vi.fn((query: string) => ({
        matches: query === "(prefers-color-scheme: dark)",
        media: query,
        addEventListener: vi.fn(),
        removeEventListener: vi.fn(),
      })),
    });
    localStorage.setItem(THEME_STORAGE_KEY, "light");
    renderToggle();
    await choose("System");
    expect(document.documentElement).toHaveClass("dark");
    expect(localStorage.getItem(THEME_STORAGE_KEY)).toBe("system");
  });
});
