import { expect, test } from "./fixtures";
import { authFile, createProject, modelFiles, uniqueTitle } from "./helpers";

test.use({ storageState: authFile("member") });

test("adds a project to a new collection and removes it again", async ({
  page,
}) => {
  const files = await modelFiles();
  const title = uniqueTitle("Bookmarked");
  await createProject(page, title, [files.stl]);
  const name = uniqueTitle("Favorites");

  await page.getByRole("button", { name: "Add to collection" }).click();
  await page.getByRole("menuitem", { name: "New collection…" }).click();
  await page.getByRole("dialog").getByLabel("Name").fill(name);
  await page
    .getByRole("dialog")
    .getByRole("button", { name: "Create and add" })
    .click();
  await expect(page.getByRole("dialog")).toHaveCount(0);

  await page.getByRole("button", { name: "Add to collection" }).click();
  await expect(page.getByRole("menuitemcheckbox", { name })).toBeChecked();
  await page.keyboard.press("Escape");

  await page
    .getByRole("navigation", { name: "Main" })
    .getByRole("link", { name: "Collections" })
    .click();
  const card = page.getByRole("link", { name: new RegExp(name) });
  await expect(card).toContainText("1 project");
  await card.click();
  await expect(page.getByRole("heading", { level: 1, name })).toBeVisible();
  await page
    .getByRole("button", { name: `Remove ${title} from ${name}` })
    .click();
  await expect(page.getByText(/Nothing here yet/)).toBeVisible();
});

test("collections are private", async ({ browser }) => {
  const member = await browser.newContext({ storageState: authFile("member") });
  const page = await member.newPage();
  await page.goto("/collections");
  await page.getByRole("button", { name: "New collection" }).click();
  await page.getByRole("dialog").getByLabel("Name").fill("Secret list");
  await page
    .getByRole("dialog")
    .getByRole("button", { name: "Create" })
    .click();
  await expect(
    page.getByRole("heading", { level: 1, name: "Secret list" }),
  ).toBeVisible();
  const url = new URL(page.url()).pathname;
  await member.close();

  const admin = await browser.newContext({ storageState: authFile("admin") });
  const adminPage = await admin.newPage();
  await adminPage.goto(url);
  await expect(
    adminPage.getByRole("heading", { name: "Page not found" }),
  ).toBeVisible();
  await admin.close();
});

test("the dashboard shows my projects and links to all of them", async ({
  browser,
}) => {
  const context = await browser.newContext({
    storageState: authFile("member"),
  });
  const page = await context.newPage();
  const title = uniqueTitle("Dash");
  await createProject(page, title, [(await modelFiles()).stl]);
  await page
    .getByRole("navigation", { name: "Main" })
    .getByRole("link", { name: "Dashboard", exact: true })
    .click();
  await expect(
    page
      .getByRole("list", { name: "Your newest projects" })
      .getByRole("link", { name: title }),
  ).toBeVisible();
  await expect(
    page
      .getByRole("region", { name: "Latest uploads" })
      .getByRole("link", { name: title }),
  ).toBeVisible();
  await page.getByRole("link", { name: "View all your projects" }).click();
  await expect(page).toHaveURL(/owner=/);
  await context.close();
});
