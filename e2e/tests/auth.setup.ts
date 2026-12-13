import { mkdir } from "node:fs/promises";
import path from "node:path";
import { expect, test as setup } from "./fixtures";
import { ADMIN, authFile, MEMBER } from "./helpers";

setup(
  "the first user becomes the admin; later ones are members",
  async ({ browser }) => {
    await mkdir(path.dirname(authFile("admin")), { recursive: true });
    for (const [who, account] of [
      ["admin", ADMIN],
      ["member", MEMBER],
    ] as const) {
      const context = await browser.newContext();
      const page = await context.newPage();
      await page.goto("/register");
      await page.getByLabel("Username").fill(account.username);
      await page.getByLabel("Password", { exact: true }).fill(account.password);
      await page.getByLabel("Confirm password").fill(account.password);
      await page.getByRole("button", { name: "Create account" }).click();

      // The sidebar footer greets whoever is signed in.
      await expect(page.getByText(`Welcome ${account.username}`)).toBeVisible();
      await expect(page).toHaveURL(/\/dashboard$/);
      const nav = page.getByRole("navigation", { name: "Main" });
      await expect(
        nav.getByRole("link", { name: "Collections" }),
      ).toBeVisible();
      await expect(
        nav.getByRole("link", { name: "Dashboard", exact: true }),
      ).toBeVisible();
      const dashboard = nav.getByRole("link", { name: "Admin Dashboard" });
      if (who === "admin") await expect(dashboard).toBeVisible();
      else await expect(dashboard).toHaveCount(0);

      await context.storageState({ path: authFile(who) });
      await context.close();
    }
  },
);

setup("logging out and back in", async ({ page }) => {
  await page.goto("/login");
  await page.getByLabel("Username").fill(MEMBER.username.toLowerCase());
  await page.getByLabel("Password").fill("wrong-password");
  await page.getByRole("button", { name: "Log in" }).click();
  await expect(page.getByRole("alert")).toBeVisible();
  await page.getByLabel("Password").fill(MEMBER.password);
  await page.getByRole("button", { name: "Log in" }).click();
  await expect(page).toHaveURL(/\/dashboard$/);
  // Usernames are case-insensitive; the registered capitalization is shown.
  await expect(page.getByText(`Welcome ${MEMBER.username}`)).toBeVisible();
  await page.getByRole("button", { name: "Log out" }).click();
  // Logging out leads to the public project grid.
  await expect(page.getByRole("link", { name: "Log in" })).toBeVisible();
  await expect(page).toHaveURL((url) => url.pathname === "/");
});
