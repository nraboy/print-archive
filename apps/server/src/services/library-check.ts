import { readdir, rm, stat } from "node:fs/promises";
import path from "node:path";
import type { LibraryCheck } from "@print-archive/shared";
import type { Database } from "../db";
import type { FileStorage } from "../files/storage";
import { plateNumbers, readPlateImages } from "./plate-images";

/** Projects read from the database at a time. */
const BATCH_SIZE = 200;

/** The name `FileStorage.moveIn` gives a copy while it is being written. */
const PARTIAL = /\.[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}\.partial$/;

/** Written by macOS into folders opened in Finder. */
const IGNORED = new Set([".DS_Store"]);

/** A file a record points to. */
interface Expected {
  path: string;
  project: LibraryCheck["missing"][number]["project"];
  item: string;
  /** False for a thumbnail that was never stored: allowed, but not missed. */
  required: boolean;
}

/** Every file under the projects folder. Fails rather than skip a folder. */
async function filesOnDisk(storage: FileStorage): Promise<string[]> {
  const entries = await readdir(path.join(storage.filesDir, "projects"), {
    withFileTypes: true,
    recursive: true,
  });
  return entries
    .filter((entry) => !entry.isDirectory() && !IGNORED.has(entry.name))
    .map((entry) => path.join(entry.parentPath, entry.name));
}

/** 0 if it went away after being listed. */
async function sizeOf(file: string): Promise<number> {
  return (await statOrNull(file))?.size ?? 0;
}

async function statOrNull(file: string) {
  try {
    return await stat(file);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return null;
    throw error;
  }
}

function loadBatch(db: Database, after: string | undefined) {
  return db.project.findMany({
    orderBy: { id: "asc" },
    take: BATCH_SIZE,
    ...(after !== undefined && { cursor: { id: after }, skip: 1 }),
    select: {
      id: true,
      title: true,
      trashedAt: true,
      sourceFiles: { include: { versions: true } },
      profiles: { include: { versions: true } },
      photos: { include: { profile: { select: { name: true } } } },
    },
  });
}

async function expectedFiles(
  db: Database,
  storage: FileStorage,
): Promise<Expected[]> {
  const expected: Expected[] = [];
  let after: string | undefined;
  for (;;) {
    const batch = await loadBatch(db, after);
    for (const item of batch) {
      const { id, title, sourceFiles, profiles, photos } = item;
      const project = { id, title, trashed: item.trashedAt !== null };
      const add = (file: string, item: string, required = true) =>
        expected.push({ path: file, project, item, required });

      for (const source of sourceFiles) {
        for (const v of source.versions) {
          const item = `${source.label} v${v.version}`;
          add(
            storage.sourceVersionPath(id, source.id, v.version, source.kind),
            item,
          );
          add(
            storage.sourceThumbnailPath(id, source.id, v.version),
            `${item} thumbnail`,
            v.thumbnailUpdatedAt !== null,
          );
        }
      }
      for (const profile of profiles) {
        for (const v of profile.versions) {
          const item = `Profile "${profile.name}" v${v.version}`;
          add(storage.profileVersionPath(id, profile.id, v.version), item);
          add(
            storage.profileThumbnailPath(id, profile.id, v.version),
            `${item} thumbnail`,
            v.thumbnailUpdatedAt !== null,
          );
          // The first plate's image is the thumbnail, listed above.
          const [first] = plateNumbers(v.info);
          for (const plate of readPlateImages(v.plateImages)) {
            if (plate === first) continue;
            add(
              storage.profilePlatePath(id, profile.id, v.version, plate),
              `${item} plate ${plate} image`,
            );
          }
        }
      }
      for (const photo of photos) {
        const item = photo.profile
          ? `Photo of profile "${photo.profile.name}"`
          : `Photo ${photo.position + 1}`;
        add(storage.photoPath(photo, "large"), item);
        add(storage.photoPath(photo, "small"), `${item} (small)`);
      }
    }
    if (batch.length < BATCH_SIZE) return expected;
    after = batch.at(-1)!.id;
  }
}

/**
 * Compares the files volume with the database, changing nothing. The disk is
 * listed first, so an upload finishing meanwhile isn't reported as untracked.
 * One still arriving can be reported as missing.
 */
export async function checkLibrary(
  db: Database,
  storage: FileStorage,
): Promise<LibraryCheck> {
  const onDisk = await filesOnDisk(storage);
  const expected = await expectedFiles(db, storage);

  const listed = new Set(onDisk);
  const missing: LibraryCheck["missing"] = [];
  for (const file of expected) {
    // Looked at again, as it may have arrived since the folder was listed.
    if (!file.required || listed.has(file.path)) continue;
    if (await statOrNull(file.path)) continue;
    missing.push({ project: file.project, item: file.item });
  }
  missing.sort(
    (a, b) =>
      a.project.title.localeCompare(b.project.title) ||
      a.item.localeCompare(b.item),
  );

  const known = new Set(expected.map((file) => file.path));
  const knownDirs = new Set<string>();
  for (const file of known) {
    let dir = path.dirname(file);
    while (dir !== storage.filesDir && !knownDirs.has(dir)) {
      knownDirs.add(dir);
      dir = path.dirname(dir);
    }
  }

  const relative = (file: string) =>
    path.relative(storage.filesDir, file).split(path.sep).join("/");
  const partials: LibraryCheck["partials"] = [];
  const untracked = new Map<string, LibraryCheck["untracked"][number]>();
  const projectsDir = path.join(storage.filesDir, "projects");

  for (const file of onDisk.sort()) {
    if (known.has(file)) continue;
    const bytes = await sizeOf(file);
    if (PARTIAL.test(file)) {
      partials.push({ path: relative(file), bytes });
      continue;
    }
    // Report the outermost folder that holds nothing known, not its contents.
    let top = projectsDir;
    for (const part of path.relative(projectsDir, file).split(path.sep)) {
      top = path.join(top, part);
      if (!knownDirs.has(top)) break;
    }
    const entry = untracked.get(top);
    if (entry) entry.bytes += bytes;
    else {
      untracked.set(top, {
        path: relative(top),
        folder: top !== file,
        bytes,
      });
    }
  }

  return { missing, untracked: [...untracked.values()], partials };
}

/** Deletes every interrupted copy, and returns how many there were. */
export async function deletePartials(storage: FileStorage): Promise<number> {
  const partials = (await filesOnDisk(storage)).filter((file) =>
    PARTIAL.test(file),
  );
  for (const file of partials) await rm(file, { force: true });
  return partials.length;
}
