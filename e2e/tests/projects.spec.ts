import { pdf } from "../../apps/server/test/fixtures";
import { expect, test } from "./fixtures";
import { authFile, createProject, modelFiles, uniqueTitle } from "./helpers";

test.describe("as a member", () => {
  test.use({ storageState: authFile("member") });

  test("keeps the project page when the 3D viewer won't load", async ({
    page,
  }) => {
    const files = await modelFiles();
    const title = uniqueTitle("Old Tab");
    await createProject(page, title, [files.stl]);
    // As after an upgrade: the script this page knows about is gone.
    await page.route(/\/assets\/model-viewer-.*\.js$/, (route) =>
      route.fulfill({ status: 404 }),
    );

    await page.getByRole("button", { name: "View in 3D" }).first().click();

    await expect(page.getByRole("alert")).toContainText("Something went wrong");
    await expect(page.getByRole("heading", { name: title })).toBeVisible();
    await page.getByRole("button", { name: "Close 3D view" }).click();
    await expect(page.getByRole("alert")).toHaveCount(0);
  });

  test("creates a project with a source file and a profile, then views and edits it", async ({
    page,
  }) => {
    const files = await modelFiles();
    const title = uniqueTitle("Desk Organizer");
    const url = await createProject(
      page,
      title,
      [files.stl, files.threeMf],
      ["desk"],
    );

    // The profile's name came from the 3MF; basic info is near the selector.
    await expect(
      page.getByText("0.2mm PLA", { exact: true }).first(),
    ).toBeVisible();
    await expect(page.getByRole("radio", { name: /0.2mm PLA/ })).toBeChecked();
    await expect(page.getByText("0.4mm PLA · 2 plates").first()).toBeVisible();
    await expect(page.getByText("organizer_base.stl")).toBeVisible();

    // This browser rendered the snapshots; the project image appears.
    await expect(page.getByRole("img", { name: title })).toBeVisible({
      timeout: 30_000,
    });

    // 3D viewer with plate switching.
    await page.getByRole("button", { name: "View in 3D" }).first().click();
    const plates = page.getByRole("group", { name: "Plates" });
    await expect(plates).toBeVisible();
    await plates.getByRole("button", { name: "Next plate" }).click();
    await expect(plates).toContainText("2. Lid");
    await expect(page.locator("canvas")).toBeVisible();

    // Extended info ("Print settings"). The one over the large image shows
    // only the plate it's on.
    // The 3D view covers the image and its buttons.
    await page.getByRole("button", { name: "Close 3D view" }).click();
    const settings = page.getByRole("button", { name: "Print settings" });
    await expect(settings).toHaveCount(2);
    await settings.first().hover();
    await expect(page.getByRole("tooltip")).toHaveText("Print settings");
    await settings.first().click();
    const plateDialog = page.getByRole("dialog");
    await expect(
      plateDialog.getByRole("heading", { name: /Plate/ }),
    ).toBeVisible();
    await expect(plateDialog.getByText("1. Base")).toHaveCount(0);
    // A tooltip still fading out from the button over the image would take the
    // Escape press.
    await expect(page.locator('[data-slot="tooltip-content"]')).toHaveCount(0);
    await page.keyboard.press("Escape");
    await expect(plateDialog).toHaveCount(0);
    await settings.last().click();
    const dialog = page.getByRole("dialog");
    await expect(dialog.getByText("Bambu Lab X2D").first()).toBeVisible();
    await expect(dialog.getByText("1. Base")).toBeVisible();
    await expect(page.locator('[data-slot="tooltip-content"]')).toHaveCount(0);
    await page.keyboard.press("Escape");
    await expect(dialog).toHaveCount(0);

    // Owner tools are in the profile's menu; its dialogs open and save.
    await page.getByRole("button", { name: "Manage 0.2mm PLA" }).click();
    await page.getByRole("menuitem", { name: "Edit details" }).click();
    const edit = page.getByRole("dialog");
    await edit.getByLabel("Name").fill("0.2mm PLA fine");
    await edit.getByRole("button", { name: "Save" }).click();
    await expect(edit).toHaveCount(0);
    await expect(
      page.getByRole("radio", { name: /0.2mm PLA fine/ }),
    ).toBeChecked();
    // The page is still usable after the dialog closes.
    await page.getByRole("button", { name: "Manage 0.2mm PLA fine" }).click();
    await expect(
      page.getByRole("menuitem", { name: /thumbnail/ }),
    ).toBeVisible();
    await page.keyboard.press("Escape");

    // Edit the title.
    await page.getByRole("link", { name: "Edit" }).click();
    // Versions are managed here.
    await expect(
      page.getByRole("list", { name: "Versions of 0.2mm PLA fine" }),
    ).toBeVisible();
    // Rename the source file: the extension is fixed.
    await page
      .getByRole("button", { name: "Manage organizer_base.stl" })
      .click();
    await page.getByRole("menuitem", { name: "Rename…" }).click();
    const rename = page.getByRole("dialog");
    await expect(rename.getByText(".stl", { exact: true })).toBeVisible();
    await rename.getByLabel("Name").fill("Organizer base");
    await rename.getByRole("button", { name: "Rename" }).click();
    await expect(rename).toHaveCount(0);
    await expect(
      page.getByRole("list", { name: "Versions of Organizer base.stl" }),
    ).toBeVisible();

    await page.getByLabel("Title").fill(`${title} v2`);
    await page.getByRole("button", { name: "Save changes" }).click();
    await expect(
      page.getByRole("heading", { level: 1, name: `${title} v2` }),
    ).toBeVisible();
    expect(new URL(page.url()).pathname).toBe(url);
    // The project page shows the new name and where the file came from.
    await expect(page.getByText("Organizer base.stl")).toBeVisible();
    await expect(page.getByText("from organizer_base.stl")).toBeVisible();
  });

  test("adds files by dropping them on the form", async ({ page }) => {
    await page.goto("/projects/new");
    const title = uniqueTitle("Dropped");
    await page.getByLabel("Title").fill(title);
    const transfer = await page.evaluateHandle(() => {
      const data = new DataTransfer();
      data.items.add(new File(["solid a\nendsolid a"], "photo.png"));
      data.items.add(
        new File(
          [
            "solid a\nfacet normal 0 0 1\nouter loop\nvertex 0 0 0\nvertex 10 0 0\nvertex 0 10 0\nendloop\nendfacet\nendsolid a\n",
          ],
          "dropped.stl",
        ),
      );
      return data;
    });
    const zone = page.getByTestId("dropzone");
    await zone.dispatchEvent("dragover", { dataTransfer: transfer });
    await expect(zone).toContainText("Drop to add");
    await zone.dispatchEvent("drop", { dataTransfer: transfer });
    await expect(
      page.getByText("Not a supported file type: photo.png."),
    ).toBeVisible();
    await page.getByRole("button", { name: "Create project" }).click();
    await expect(
      page.getByRole("heading", { level: 1, name: title }),
    ).toBeVisible();
    await expect(page.getByText("dropped.stl")).toBeVisible();
  });

  test("finds projects by search and by tag", async ({ page }) => {
    const files = await modelFiles();
    const title = uniqueTitle("Cable Clip");
    await createProject(page, title, [files.stl], ["cables"]);

    await page.goto("/");
    await page.getByLabel("Search projects").fill(title.split(" ").at(-1)!);
    const grid = page.getByRole("list", { name: "Projects" });
    await expect(
      grid.getByRole("link", { name: new RegExp(title) }),
    ).toBeVisible();
    await expect(page).toHaveURL(/\?q=/);

    await grid.getByRole("link", { name: new RegExp(title) }).click();
    await page.getByRole("link", { name: "cables" }).click();
    await expect(page).toHaveURL(/\?q=cables/);
    await expect(
      page.getByRole("link", { name: new RegExp(title) }),
    ).toBeVisible();
  });

  test("finds projects by their designer", async ({ page }) => {
    const files = await modelFiles();
    const title = uniqueTitle("Wall Hook");
    const designer = uniqueTitle("Designer");
    await createProject(page, title, [files.stl], [], designer);

    await page
      .getByRole("link", { name: designer.toLowerCase(), exact: true })
      .click();
    await expect(page).toHaveURL(/\?designer=/);
    const grid = page.getByRole("list", { name: "Projects" });
    await expect(
      grid.getByRole("link", { name: new RegExp(title) }),
    ).toBeVisible();

    await expect(
      page.getByRole("heading", {
        level: 1,
        name: `Projects Designed by ${designer.toLowerCase()}`,
      }),
    ).toBeVisible();

    await page.getByRole("button", { name: "Clear filters" }).click();
    await expect(page).not.toHaveURL(/designer=/);
  });

  test("keeps PDF documents with a project", async ({ page }) => {
    const files = await modelFiles();
    const title = uniqueTitle("Lamp");
    await createProject(page, title, [files.stl, files.pdf]);

    const documents = page.getByRole("region", { name: "Documents" });
    await expect(documents.getByText("Assembly guide.pdf")).toBeVisible();
    const download = page.waitForEvent("download");
    await documents.getByRole("link", { name: "Download" }).click();
    expect((await download).suggestedFilename()).toBe(
      `${title}_Assembly guide_v1.pdf`,
    );

    await documents.getByRole("button", { name: "Add documents" }).click();
    const dialog = page.getByRole("dialog");
    await dialog.getByLabel("Files", { exact: true }).setInputFiles({
      name: "Hardware.pdf",
      mimeType: "application/pdf",
      buffer: pdf(),
    });
    await dialog.getByRole("button", { name: "Add documents" }).click();
    await expect(dialog).toHaveCount(0);
    await expect(documents.getByText("Hardware.pdf")).toBeVisible();
  });

  test("moves a project to the trash, restores it and deletes it for good", async ({
    page,
  }) => {
    const files = await modelFiles();
    const title = uniqueTitle("Trashed Part");
    const url = await createProject(page, title, [files.stl]);
    const moveToTrash = async () => {
      await page.getByRole("button", { name: "Delete" }).click();
      await page
        .getByRole("alertdialog")
        .getByRole("button", { name: "Move to trash" })
        .click();
      await expect(page).toHaveURL(/\/$/);
    };

    await moveToTrash();
    await page.goto(url);
    await expect(page.getByText("Page not found")).toBeVisible();

    await page.getByRole("link", { name: "Trash", exact: true }).click();
    await page.getByRole("button", { name: `Restore ${title}` }).click();
    await expect(page.getByRole("heading", { name: title })).toHaveCount(0);
    await page.goto(url);
    await expect(
      page.getByRole("heading", { level: 1, name: title }),
    ).toBeVisible();

    await moveToTrash();
    await page.goto("/trash");
    await page.getByRole("button", { name: "Empty trash" }).click();
    await page
      .getByRole("alertdialog")
      .getByRole("button", { name: "Delete permanently" })
      .click();
    await expect(page.getByText("Nothing in the trash.")).toBeVisible();
  });
});

test.describe("as a visitor", () => {
  test("browses, views and downloads without logging in, but can't edit", async ({
    browser,
  }) => {
    const member = await browser.newContext({
      storageState: authFile("member"),
    });
    const files = await modelFiles();
    const title = uniqueTitle("Public Part");
    const url = await createProject(await member.newPage(), title, [files.stl]);
    await member.close();

    const visitor = await browser.newContext();
    const page = await visitor.newPage();
    await page.goto("/");
    await page.getByRole("link", { name: new RegExp(title) }).click();
    await expect(page).toHaveURL(new RegExp(`${url}$`));
    await expect(page.getByRole("link", { name: "Edit" })).toHaveCount(0);
    await expect(
      page.getByRole("button", { name: "Add to collection" }),
    ).toHaveCount(0);

    const download = page.waitForEvent("download");
    await page.getByRole("link", { name: "Download all" }).click();
    expect((await download).suggestedFilename()).toBe(`${title}.zip`);
    await visitor.close();
  });
});
