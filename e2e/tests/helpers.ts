import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { expect, type Page } from "@playwright/test";
import { bambuThreeMf, binaryStl, pdf } from "../../apps/server/test/fixtures";

export const ADMIN = { username: "Admin", password: "e2e-admin-pass" };
export const MEMBER = { username: "Member", password: "e2e-member-pass" };

export const authFile = (who: "admin" | "member") =>
  path.join(import.meta.dirname, "..", ".auth", `${who}.json`);

const fixturesDir = path.join(import.meta.dirname, "..", ".data-fixtures");

/** Writes the model files the tests upload, returning their paths. */
export async function modelFiles(): Promise<{
  stl: string;
  threeMf: string;
  pdf: string;
}> {
  await mkdir(fixturesDir, { recursive: true });
  const stl = path.join(fixturesDir, "organizer_base.stl");
  const threeMf = path.join(fixturesDir, "Organizer.3mf");
  await writeFile(stl, binaryStl(12));
  await writeFile(
    threeMf,
    await bambuThreeMf({
      profileTitle: "0.2mm PLA",
      plates: [
        { name: "Base", objects: [{ name: "base.stl" }] },
        { name: "Lid", objects: [{ name: "lid.stl" }] },
      ],
    }),
  );
  const guide = path.join(fixturesDir, "Assembly guide.pdf");
  await writeFile(guide, pdf());
  return { stl, threeMf, pdf: guide };
}

/** A unique project title, so specs never collide in the shared database. */
export function uniqueTitle(base: string): string {
  return `${base} ${Date.now().toString(36)}`;
}

/** Creates a project through the form and waits for its page. */
export async function createProject(
  page: Page,
  title: string,
  files: string[],
  tags: string[] = [],
  designer?: string,
): Promise<string> {
  await page.goto("/projects/new");
  await page.getByLabel("Title").fill(title);
  for (const tag of tags) {
    await page.getByLabel("Tags", { exact: true }).fill(tag);
    await page.getByLabel("Tags", { exact: true }).press("Enter");
  }
  if (designer) await page.getByLabel("Original designer").fill(designer);
  await page.getByLabel("Files", { exact: true }).setInputFiles(files);
  for (const file of files.filter((f) => f.endsWith(".3mf"))) {
    // The browser pre-fills each profile name from its 3MF.
    await expect(
      page.getByLabel(path.basename(file), { exact: true }),
    ).not.toHaveValue("");
  }
  await page.getByRole("button", { name: "Create project" }).click();
  await page.waitForURL((url) =>
    /^\/projects\/(?!new)[^/]+$/.test(url.pathname),
  );
  await expect(
    page.getByRole("heading", { level: 1, name: title }),
  ).toBeVisible();
  return new URL(page.url()).pathname;
}
