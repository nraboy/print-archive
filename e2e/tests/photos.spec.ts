import AxeBuilder from "@axe-core/playwright";
import { type Locator, type Page } from "@playwright/test";
import { expect, test } from "./fixtures";
import { authFile, createProject, modelFiles, uniqueTitle } from "./helpers";

test.use({ storageState: authFile("member") });

/** A two-colour JPEG drawn by the browser: red on top, blue below. */
async function picture(
  page: Page,
  width: number,
  height: number,
): Promise<{ name: string; mimeType: string; buffer: Buffer }> {
  const url = await page.evaluate(
    ([w, h]) => {
      const canvas = document.createElement("canvas");
      canvas.width = w;
      canvas.height = h;
      const context = canvas.getContext("2d")!;
      context.fillStyle = "#ff0000";
      context.fillRect(0, 0, w, h);
      context.fillStyle = "#0000ff";
      context.fillRect(0, h / 2, w, h / 2);
      return canvas.toDataURL("image/jpeg", 0.95);
    },
    [width, height] as const,
  );
  return {
    name: `photo-${width}x${height}.jpg`,
    mimeType: "image/jpeg",
    buffer: Buffer.from(url.split(",")[1]!, "base64"),
  };
}

/** The pixel size of a shown image. */
async function sizeOf(image: Locator) {
  const read = () =>
    image.evaluate((el: HTMLImageElement) => ({
      width: el.naturalWidth,
      height: el.naturalHeight,
    }));
  await expect.poll(async () => (await read()).width).toBeGreaterThan(0);
  return read();
}

async function newProject(page: Page, name: string) {
  const files = await modelFiles();
  return createProject(page, uniqueTitle(name), [files.threeMf, files.stl]);
}

/** On the edit page: picking is all it takes. */
async function addPhotos(
  page: Page,
  files: Awaited<ReturnType<typeof picture>>[],
) {
  const tiles = page
    .getByRole("list", { name: "Project photos" })
    .getByRole("listitem");
  const chooser = page.waitForEvent("filechooser");
  await page.getByRole("button", { name: "Add photos" }).click();
  await (await chooser).setFiles(files);
  await expect(tiles).toHaveCount(files.length);
  await expect(page.getByRole("dialog")).toBeHidden();
}

async function expectNoViolations(page: Page) {
  const results = await new AxeBuilder({ page })
    .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"])
    .analyze();
  expect(
    results.violations.flatMap((v) =>
      v.nodes.map((n) => `${v.id}: ${n.target.join(" ")}`),
    ),
  ).toEqual([]);
}

test("a tall photo is cropped for thumbnails and whole when featured", async ({
  page,
}) => {
  const url = await newProject(page, "Portrait");
  await page.goto(`${url}/edit`);
  await addPhotos(page, [await picture(page, 600, 900)]);
  const tile = page
    .getByRole("list", { name: "Project photos" })
    .getByRole("img");
  expect(await sizeOf(tile)).toEqual({ width: 640, height: 480 });

  await page.goto(url);
  const shown = page.getByRole("img", { name: /: Photo 1$/ });
  await expect(shown).toHaveAttribute("src", /\/large\.webp$/);
  expect(await sizeOf(shown)).toEqual({ width: 600, height: 900 });
  await expect(page.getByTestId("backdrop")).toBeVisible();
  await expect(
    page.getByRole("button", { name: "View in 3D" }).first(),
  ).toBeVisible();

  await page.goto("/");
  const card = page.getByRole("link", { name: /Portrait/ }).first();
  await expect(card.getByRole("img")).toHaveAttribute("src", /\/small\.webp$/);
});

test("photos can be added while creating, and to a profile", async ({
  page,
}) => {
  const files = await modelFiles();
  await page.goto("/projects/new");
  await page.getByLabel("Title").fill(uniqueTitle("With photos"));
  await page
    .getByLabel("Files", { exact: true })
    .setInputFiles([files.threeMf]);
  await expect(
    page.getByLabel("Organizer.3mf", { exact: true }),
  ).not.toHaveValue("");
  await page
    .getByLabel("Photos (optional)")
    .setInputFiles([
      await picture(page, 800, 600),
      await picture(page, 600, 900),
    ]);
  await expect(page.getByRole("img", { name: /^Photo \d/ })).toHaveCount(2);
  await page.getByRole("button", { name: "Create project" }).click();
  await page.waitForURL((url) =>
    /^\/projects\/(?!new)[^/]+$/.test(url.pathname),
  );
  const strip = page.getByRole("list", { name: "Previews" });
  await expect(strip.getByRole("button", { name: /^Photo / })).toHaveCount(2);

  await page.getByRole("link", { name: "Edit" }).click();
  await page.getByRole("button", { name: "Manage 0.2mm PLA" }).click();
  const chooser = page.waitForEvent("filechooser");
  await page.getByRole("menuitem", { name: "Add photo…" }).click();
  await (await chooser).setFiles(await picture(page, 800, 600));
  // Uploaded once the profile's entry shows it.
  await expect(
    page
      .getByRole("region", { name: "Profiles" })
      .locator('img[src*="/api/photos/"]'),
  ).toBeVisible();
  await page.getByRole("button", { name: "Manage 0.2mm PLA" }).click();
  await expect(
    page.getByRole("menuitem", { name: "Replace photo…" }),
  ).toBeVisible();
  await page.keyboard.press("Escape");
  await page.getByRole("link", { name: "Back to project" }).click();
  await expect(
    strip.getByRole("button", { name: "0.2mm PLA, Photo" }),
  ).toBeVisible();
  await expect(
    page.getByRole("radio", { name: /0\.2mm PLA/ }).locator("img"),
  ).toHaveAttribute("src", /\/api\/photos\//);

  await page.getByRole("link", { name: "Edit" }).click();
  await page.getByRole("button", { name: "Manage photo 1" }).click();
  await page.getByRole("menuitem", { name: "Remove" }).click();
  await page.getByRole("button", { name: "Remove photo" }).click();
  await expect(
    page.getByRole("list", { name: "Project photos" }).getByRole("listitem"),
  ).toHaveCount(1);
});

test("a photo can be added along with a new profile", async ({ page }) => {
  const files = await modelFiles();
  await createProject(page, uniqueTitle("New profile"), [files.stl]);
  await page.getByRole("button", { name: "Add profile" }).click();
  const form = page.getByRole("dialog", { name: "Add a profile" });
  await form.getByLabel("3MF file").setInputFiles(files.threeMf);
  await expect(form.getByLabel("Profile name")).not.toHaveValue("");

  const chooser = page.waitForEvent("filechooser");
  await form.getByRole("button", { name: "Add photo" }).click();
  await (await chooser).setFiles(await picture(page, 800, 600));
  await expect(form.getByRole("img", { name: /^Photo 1/ })).toBeVisible();

  await form.getByRole("button", { name: "Add profile" }).click();
  await expect(form).toBeHidden();
  await expect(
    page.getByRole("radio", { name: /0\.2mm PLA/ }).locator("img"),
  ).toHaveAttribute("src", /\/api\/photos\//);
  await expect(
    page.getByRole("button", { name: "0.2mm PLA, Photo" }),
  ).toHaveAttribute("aria-pressed", "true");

  // Replaced, then removed, from the profile's menu on the same page.
  const listed = page.getByRole("radio", { name: /0\.2mm PLA/ }).locator("img");
  const first = await listed.getAttribute("src");
  const edit = page.getByRole("dialog", { name: "Edit profile" });
  const openEdit = async () => {
    await page.getByRole("button", { name: "Manage 0.2mm PLA" }).click();
    await page.getByRole("menuitem", { name: "Edit details" }).click();
  };
  await openEdit();
  const replacement = page.waitForEvent("filechooser");
  await edit.getByRole("button", { name: "Replace photo" }).click();
  await (await replacement).setFiles(await picture(page, 600, 900));
  await edit.getByRole("button", { name: "Save" }).click();
  await expect(edit).toBeHidden();
  await expect(listed).toHaveAttribute("src", /\/api\/photos\//);
  await expect(listed).not.toHaveAttribute("src", first!);

  await openEdit();
  await edit.getByRole("button", { name: "Remove photo" }).click();
  await expectNoViolations(page);
  await edit.getByRole("button", { name: "Save" }).click();
  await expect(edit).toBeHidden();
  await expect(
    page.getByRole("button", { name: "0.2mm PLA, Photo" }),
  ).toHaveCount(0);
});

for (const theme of ["light", "dark"] as const) {
  test(`a featured photo is accessible (${theme})`, async ({ page }) => {
    const url = await newProject(page, `Photo a11y ${theme}`);
    await page.evaluate(
      (t) => localStorage.setItem("print-archive-theme", t),
      theme,
    );
    await page.goto(`${url}/edit`);
    await addPhotos(page, [await picture(page, 600, 900)]);
    await page.waitForLoadState("networkidle");
    await expectNoViolations(page);
    await page.goto(url);
    await expect(page.getByTestId("backdrop")).toBeVisible();
    await page.waitForLoadState("networkidle");
    await expectNoViolations(page);
  });
}
