import { existsSync, mkdtempSync, readdirSync, rmSync } from "node:fs";
import { copyFile, readFile, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { FileStorage } from "./storage";

// In Docker the cache and files folders are separate volumes, where rename
// fails with EXDEV. Here it does so for anything moved out of the cache.
vi.mock("node:fs/promises", async (importOriginal) => {
  const fs = await importOriginal<typeof import("node:fs/promises")>();
  return {
    ...fs,
    rename: vi.fn(async (from: string, to: string) => {
      if (from.includes(`${path.sep}cache${path.sep}`)) {
        throw Object.assign(new Error("cross-device link"), { code: "EXDEV" });
      }
      await fs.rename(from, to);
    }),
    copyFile: vi.fn(fs.copyFile),
  };
});

const { copyFile: realCopyFile } =
  await vi.importActual<typeof import("node:fs/promises")>("node:fs/promises");

let root: string;
let storage: FileStorage;
let upload: string;
let destination: string;

beforeEach(async () => {
  root = mkdtempSync(path.join(tmpdir(), "print-archive-storage-"));
  storage = new FileStorage(path.join(root, "files"), path.join(root, "cache"));
  await storage.init();
  upload = path.join(storage.uploadTempDir, "a.upload");
  destination = storage.sourceVersionPath("project", "file", 1, "stl");
  await writeFile(upload, "the whole model");
});

afterEach(() => {
  rmSync(root, { recursive: true, force: true });
});

it("never shows a half-copied file at the destination", async () => {
  let visibleDuringCopy: boolean | undefined;
  vi.mocked(copyFile).mockImplementationOnce(async (from, to) => {
    await writeFile(to, "the wh");
    visibleDuringCopy = existsSync(destination);
    await realCopyFile(from, to);
  });

  await storage.moveIn(upload, destination);

  expect(visibleDuringCopy).toBe(false);
  expect(await readFile(destination, "utf8")).toBe("the whole model");
  expect(readdirSync(path.dirname(destination))).toEqual(["v1.stl"]);
  expect(existsSync(upload)).toBe(false);
});

it("leaves nothing behind when the copy fails", async () => {
  vi.mocked(copyFile).mockImplementationOnce(async (_from, to) => {
    await writeFile(to, "the wh");
    throw Object.assign(new Error("disk full"), { code: "ENOSPC" });
  });

  await expect(storage.moveIn(upload, destination)).rejects.toThrow(
    "disk full",
  );

  expect(readdirSync(path.dirname(destination))).toEqual([]);
});
