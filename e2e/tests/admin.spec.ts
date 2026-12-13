import { expect, test } from "./fixtures";
import { authFile, uniqueTitle } from "./helpers";

test.use({ storageState: authFile("admin") });

test("dashboard shows stats and downloads the backup and export", async ({
  page,
}) => {
  await page.goto("/admin");
  await expect(
    page.getByRole("heading", { name: "Admin dashboard" }),
  ).toBeVisible();
  await expect(page.getByText("Largest projects")).toBeVisible();
  await page.getByRole("button", { name: "Check for problems" }).click();
  // Other specs share the data, so only that a result comes back.
  await expect(
    page.getByText(/No problems found|Files without a record|Missing files/),
  ).not.toHaveCount(0);
  const download = page.waitForEvent("download");
  await page.getByRole("button", { name: "Download database backup" }).click();
  expect((await download).suggestedFilename()).toMatch(
    /^print-archive-.*\.db$/,
  );
  const exported = page.waitForEvent("download");
  await page.getByRole("button", { name: "Export library" }).click();
  expect((await exported).suggestedFilename()).toMatch(
    /^print-archive-export-.*\.zip$/,
  );
});

test("creates a user and a category", async ({ page }) => {
  const username = `kid${Date.now().toString(36).slice(-6)}`;
  await page.goto("/admin/users");
  await page.getByRole("button", { name: "Add user" }).click();
  const dialog = page.getByRole("dialog");
  await dialog.getByLabel("Username").fill(username);
  await dialog.getByLabel("Password").fill("kid-password");
  await dialog.getByRole("button", { name: "Add user" }).click();
  await expect(dialog).toHaveCount(0);
  await expect(page.getByText(username, { exact: true })).toBeVisible();

  const category = uniqueTitle("Garden");
  await page.goto("/admin/categories");
  await page.getByRole("button", { name: "Add category" }).click();
  await page.getByRole("dialog").getByLabel("Name").fill(category);
  await page
    .getByRole("dialog")
    .getByRole("button", { name: "Add category" })
    .click();
  await expect(page.getByText(category, { exact: true })).toBeVisible();
});

test("members can't open admin pages", async ({ browser }) => {
  const member = await browser.newContext({ storageState: authFile("member") });
  const page = await member.newPage();
  await page.goto("/admin");
  await expect(
    page.getByRole("heading", { name: "Page not found" }),
  ).toBeVisible();
  await member.close();
});
