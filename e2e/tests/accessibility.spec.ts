import AxeBuilder from "@axe-core/playwright";
import { type Page } from "@playwright/test";
import { expect, test } from "./fixtures";
import { authFile, createProject, modelFiles, uniqueTitle } from "./helpers";

/** Every axe violation at WCAG 2.1 A/AA, listed readably on failure. */
async function expectNoViolations(page: Page, label: string) {
  const results = await new AxeBuilder({ page })
    .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"])
    .analyze();
  const summary = results.violations.map(
    (v) =>
      `${v.id} (${v.impact}): ${v.help}\n    ${v.nodes
        .slice(0, 3)
        .map((n) => n.target.join(" "))
        .join("\n    ")}`,
  );
  expect(summary, `${label}\n${summary.join("\n")}`).toEqual([]);
}

async function setTheme(page: Page, theme: "light" | "dark") {
  await page.evaluate(
    (t) => localStorage.setItem("print-archive-theme", t),
    theme,
  );
}

for (const theme of ["light", "dark"] as const) {
  test.describe(`${theme} theme`, () => {
    test("public pages", async ({ browser }) => {
      const member = await browser.newContext({
        storageState: authFile("member"),
      });
      const files = await modelFiles();
      const url = await createProject(
        await member.newPage(),
        uniqueTitle("A11y"),
        [files.stl, files.threeMf, files.pdf],
      );
      // The owner's view has controls visitors don't see (edit, delete).
      const owner = await member.newPage();
      await owner.goto(url);
      await setTheme(owner, theme);
      await owner.reload();
      await owner.waitForLoadState("networkidle");
      await expectNoViolations(owner, `${theme} ${url} (owner)`);
      await owner.goto(`${url}/edit`);
      await owner.waitForLoadState("networkidle");
      await expectNoViolations(owner, `${theme} ${url}/edit`);
      await member.close();

      const context = await browser.newContext();
      const page = await context.newPage();
      await page.goto("/");
      await setTheme(page, theme);
      for (const path of [
        "/",
        "/?designer=Someone",
        url,
        "/about",
        "/login",
        "/register",
        "/nope",
      ]) {
        await page.goto(path);
        await page.waitForLoadState("networkidle");
        await expectNoViolations(page, `${theme} ${path}`);
      }
      await context.close();
    });

    test("signed-in pages", async ({ browser }) => {
      const context = await browser.newContext({
        storageState: authFile("admin"),
      });
      const page = await context.newPage();
      const files = await modelFiles();
      await createProject(page, uniqueTitle("Binned"), [files.stl]);
      await page.getByRole("button", { name: "Delete" }).click();
      await page.getByRole("button", { name: "Move to trash" }).click();
      await expect(page).toHaveURL(/\/$/);
      await page.goto("/");
      await setTheme(page, theme);
      for (const path of [
        "/dashboard",
        "/projects/new",
        "/collections",
        "/trash",
        "/account",
        "/admin",
        "/admin/users",
        "/admin/categories",
        "/admin/tags",
        "/admin/trash",
      ]) {
        await page.goto(path);
        await page.waitForLoadState("networkidle");
        await expectNoViolations(page, `${theme} ${path}`);
      }
      await context.close();
    });
  });
}

test("the grid and a project are reachable by keyboard", async ({ page }) => {
  await page.goto("/");
  const firstCard = page
    .getByRole("list", { name: "Projects" })
    .getByRole("link")
    .first();
  await expect(firstCard).toBeVisible();
  for (let i = 0; i < 30; i++) {
    await page.keyboard.press("Tab");
    if (await firstCard.evaluate((el) => el === document.activeElement)) break;
  }
  await expect(firstCard).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(page).toHaveURL(/\/projects\//);
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
});
