import { createReadStream, type ReadStream } from "node:fs";
import { open, stat } from "node:fs/promises";
import yazl from "yazl";
import {
  isDocumentKind,
  licenseIdSchema,
  licenseLabel,
} from "@print-archive/shared";
import type { Database } from "../db";
import type { FileStorage } from "../files/storage";
import type { Logger } from "../logger";
import {
  LIVE,
  safeFilenamePart,
  uniqueFilename,
  versionDownloadFilename,
} from "./projects";

/** Projects read from the database at a time. */
const BATCH_SIZE = 200;

// Device names Windows won't use for a file or folder, with any extension.
const RESERVED_NAMES = /^(con|prn|aux|nul|com\d|lpt\d)(\..*)?$/i;

/** A title or category name as a folder name, numbered if already `taken`. */
function folderName(name: string, taken: Set<string>): string {
  // No leading dots: the folder would be hidden on macOS and Linux.
  let base = safeFilenamePart(name).replace(/^[. ]+/, "") || "file";
  if (RESERVED_NAMES.test(base)) base = `_${base}`;
  // Not uniqueFilename: "Part v1.5" has no extension to number before.
  let unique = base;
  for (let n = 2; taken.has(unique.toLowerCase()); n++) {
    unique = `${base} (${n})`;
  }
  taken.add(unique.toLowerCase());
  return unique;
}

function loadBatch(db: Database, after: string | undefined) {
  return db.project.findMany({
    where: LIVE,
    // Oldest first, so a new project never renumbers an existing folder.
    orderBy: [{ createdAt: "asc" }, { id: "asc" }],
    take: BATCH_SIZE,
    ...(after !== undefined && { cursor: { id: after }, skip: 1 }),
    include: {
      owner: { select: { username: true } },
      category: { select: { name: true } },
      tags: { select: { name: true }, orderBy: { name: "asc" } },
      sourceFiles: {
        orderBy: { createdAt: "asc" },
        include: { versions: { orderBy: { version: "asc" } } },
      },
      profiles: {
        orderBy: [{ isDefault: "desc" }, { nameKey: "asc" }],
        include: { versions: { orderBy: { version: "asc" } } },
      },
      photos: {
        orderBy: [{ position: "asc" }, { id: "asc" }],
        include: { profile: { select: { name: true } } },
      },
    },
  });
}

type ExportProject = Awaited<ReturnType<typeof loadBatch>>[number];

interface ExportFile {
  /** Path inside the project's folder. */
  name: string;
  diskPath: string;
  notes: string | null;
  createdAt: Date;
  /** Null when the file is missing from disk. */
  size: number | null;
}

/** A source file or profile with its versions. */
interface ExportItem {
  title: string;
  description: string;
  files: ExportFile[];
}

async function sizeOf(file: string): Promise<number | null> {
  try {
    return (await stat(file)).size;
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return null;
    throw error;
  }
}

async function projectItems(storage: FileStorage, project: ExportProject) {
  // Different labels can sanitize to the same filename.
  const taken = new Set<string>();
  const file = async (
    folder: string,
    label: string,
    diskPath: string,
    v: { version: number; notes: string | null; createdAt: Date },
  ): Promise<ExportFile> => ({
    name: uniqueFilename(
      `${folder}/${versionDownloadFilename(label, v.version)}`,
      taken,
    ),
    diskPath,
    notes: v.notes,
    createdAt: v.createdAt,
    size: await sizeOf(diskPath),
  });

  const sources: ExportItem[] = [];
  const documents: ExportItem[] = [];
  for (const source of project.sourceFiles) {
    const isDocument = isDocumentKind(source.kind);
    const files: ExportFile[] = [];
    for (const v of source.versions) {
      const diskPath = storage.sourceVersionPath(
        project.id,
        source.id,
        v.version,
        source.kind,
      );
      const folder = isDocument ? "documents" : "sources";
      files.push(await file(folder, source.label, diskPath, v));
    }
    (isDocument ? documents : sources).push({
      title: source.label,
      description: "",
      files,
    });
  }

  const profiles: ExportItem[] = [];
  for (const profile of project.profiles) {
    const files: ExportFile[] = [];
    for (const v of profile.versions) {
      const diskPath = storage.profileVersionPath(
        project.id,
        profile.id,
        v.version,
      );
      files.push(await file("profiles", `${profile.name}.3mf`, diskPath, v));
    }
    profiles.push({
      title: profile.isDefault ? `${profile.name} (default)` : profile.name,
      description: profile.description,
      files,
    });
  }

  // The whole photos; thumbnails are left out, as renders are.
  const photos: ExportFile[] = [];
  for (const photo of project.photos) {
    const name = photo.profile
      ? safeFilenamePart(photo.profile.name)
      : `photo-${photo.position + 1}`;
    const diskPath = storage.photoPath(photo, "large");
    photos.push({
      name: uniqueFilename(`photos/${name}.webp`, taken),
      diskPath,
      notes: null,
      createdAt: photo.createdAt,
      size: await sizeOf(diskPath),
    });
  }

  return { sources, profiles, documents, photos };
}

const day = (date: Date) => date.toISOString().slice(0, 10);

function itemSection(heading: string, items: ExportItem[]): string[] {
  if (items.length === 0) return [];
  const lines = [`## ${heading}`, ""];
  for (const item of items) {
    lines.push(`### ${item.title}`, "");
    if (item.description) lines.push(item.description, "");
    for (const f of item.files) {
      lines.push(`- \`${f.name}\` (${day(f.createdAt)})${missingNote(f)}`);
      if (f.notes) lines.push("", ...f.notes.split("\n").map((l) => `  ${l}`));
    }
    lines.push("");
  }
  return lines;
}

const missingNote = (f: ExportFile) =>
  f.size === null ? " **Missing from the server.**" : "";

function photoSection(photos: ExportFile[]): string[] {
  if (photos.length === 0) return [];
  const lines = photos.map((f) => `- \`${f.name}\`${missingNote(f)}`);
  return ["## Photos", "", ...lines, ""];
}

/** Everything about a project that only the database otherwise holds. */
function readme(
  project: ExportProject,
  {
    sources,
    profiles,
    documents,
    photos,
  }: {
    sources: ExportItem[];
    profiles: ExportItem[];
    documents: ExportItem[];
    photos: ExportFile[];
  },
): Buffer {
  const license = licenseIdSchema.catch("none").parse(project.license);
  const details = [
    ["Owner", project.owner.username],
    ["Category", project.category.name],
    ["Tags", project.tags.map((t) => t.name).join(", ")],
    ["Original designer", project.designer],
    ["Source", project.sourceUrl],
    ["License", licenseLabel(license)],
    ["Added", day(project.createdAt)],
  ];
  const lines = [
    `# ${project.title}`,
    "",
    ...details.flatMap(([label, value]) =>
      value ? [`- ${label}: ${value}`] : [],
    ),
    "",
    ...(project.description ? [project.description, ""] : []),
    ...itemSection("Source files", sources),
    ...itemSection("Profiles", profiles),
    ...itemSection("Documents", documents),
    ...photoSection(photos),
  ];
  return Buffer.from(lines.join("\n"));
}

export interface LibraryExport {
  /** The exact length of the ZIP. */
  size: number;
  stream: NodeJS.ReadableStream;
  /** Fires if a file can't be read; the stream is then incomplete. */
  onError: (listener: (error: Error) => void) => void;
  /** Stops reading and closes the open file (e.g. the download was aborted). */
  abort: () => void;
}

/**
 * Every version of every file as a ZIP with readable names:
 * `<Category>/<Project title>/{README.md,sources/…,profiles/…,documents/…,photos/…}`. It's built as
 * it's read, so nothing is written to disk, and only one file is open at once.
 * Entries are stored uncompressed, which makes the length known up front.
 */
export async function exportLibrary(
  db: Database,
  storage: FileStorage,
  logger: Logger,
): Promise<LibraryExport> {
  const zip = new yazl.ZipFile();
  let current: ReadStream | undefined;
  let aborted = false;

  const addFile = (name: string, file: ExportFile, size: number) => {
    zip.addReadStreamLazy(
      name,
      { size, compress: false, mtime: file.createdAt },
      (callback) => {
        if (aborted) return;
        // Open first, so a file deleted meanwhile is reported as an error.
        open(file.diskPath).then(
          (handle) => {
            if (aborted) return void handle.close();
            current = createReadStream(file.diskPath, { fd: handle });
            current.on("error", (error) => zip.emit("error", error));
            callback(null, current);
          },
          (error: unknown) => zip.emit("error", error),
        );
      },
    );
  };

  // Added to the ZIP only once everything has been read: yazl starts opening
  // files as soon as it has them, and errors need a listener by then.
  const entries: (() => void)[] = [];
  const categories = new Set<string>();
  const folders = new Map<string, { name: string; projects: Set<string> }>();
  let after: string | undefined;
  for (;;) {
    const batch = await loadBatch(db, after);
    for (const project of batch) {
      let category = folders.get(project.categoryId);
      if (!category) {
        category = {
          name: folderName(project.category.name, categories),
          projects: new Set(),
        };
        folders.set(project.categoryId, category);
      }
      const root = `${category.name}/${folderName(project.title, category.projects)}`;

      const items = await projectItems(storage, project);
      const text = readme(project, items);
      entries.push(() =>
        zip.addBuffer(text, `${root}/README.md`, {
          compress: false,
          mtime: project.updatedAt,
        }),
      );
      const files = [
        ...items.sources,
        ...items.profiles,
        ...items.documents,
      ].flatMap((item) => item.files);
      for (const file of [...files, ...items.photos]) {
        const { size } = file;
        if (size === null) {
          logger.warn("file missing, left out of the export", {
            file: file.diskPath,
          });
          continue;
        }
        entries.push(() => addFile(`${root}/${file.name}`, file, size));
      }
    }
    if (batch.length < BATCH_SIZE) break;
    after = batch.at(-1)!.id;
  }

  for (const add of entries) add();

  let size = -1;
  // ZIP64 is forced because yazl otherwise predicts a length 76 bytes too long
  // once the central directory passes 64 KB.
  zip.end({ forceZip64Format: true, comment: "" }, (total?: number) => {
    size = total ?? -1;
  });
  // Every entry has a known size, so yazl answers during end().
  if (size < 0) throw new Error("couldn't work out the export's size");

  return {
    size,
    stream: zip.outputStream,
    onError: (listener) => void zip.on("error", listener),
    abort: () => {
      aborted = true;
      current?.destroy();
    },
  };
}
