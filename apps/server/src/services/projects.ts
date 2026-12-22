import path from "node:path";
import {
  INVALID_FILENAME_CHARACTERS,
  isDocumentKind,
  licenseIdSchema,
  type Project as ProjectDto,
  type ProjectData,
  type ProjectSummary,
  splitFilename,
  type SourceFileKind,
  type StlStats,
} from "@print-archive/shared";
import type { Database } from "../db";
import { Prisma } from "../generated/prisma/client";
import type { FileStorage } from "../files/storage";
import type { UploadedFile } from "../files/uploads";
import {
  inspectSourceFile,
  labelKey,
  sourceKindFor,
} from "../files/validation";
import { HttpError } from "../middleware/error-handler";
import { photoUrl, projectPhotosQuery, toPhotoDto } from "./photos";
import { profileInclude, toProfileDtos } from "./profiles";

export type Requester = Express.Request["auth"];

/** Projects that aren't in the trash, for Prisma queries. */
export const LIVE = { trashedAt: null } satisfies Prisma.ProjectWhereInput;
/** The same for raw SQL, which must name the Project table `p`. */
export const LIVE_SQL = Prisma.sql`p."trashedAt" IS NULL`;

export const projectInclude = {
  owner: { select: { id: true, username: true } },
  category: { select: { id: true, name: true } },
  tags: { select: { name: true }, orderBy: { name: "asc" } },
  sourceFiles: {
    orderBy: { createdAt: "asc" },
    include: { versions: { orderBy: { version: "desc" } } },
  },
  profiles: profileInclude,
  photos: projectPhotosQuery,
} satisfies Prisma.ProjectInclude;

export type ProjectWithRelations = Prisma.ProjectGetPayload<{
  include: typeof projectInclude;
}>;

export function canEdit(
  project: { ownerId: string },
  requester: Requester,
): boolean {
  return (
    !!requester &&
    (requester.userId === project.ownerId || requester.role === "admin")
  );
}

// Characters Windows, macOS or Linux refuse in filenames. The shared pattern
// has no "g" flag (`test` would keep state), so this one adds it.
const INVALID_FILENAME_CHARS = new RegExp(
  INVALID_FILENAME_CHARACTERS.source,
  "g",
);

/** `name` without characters filenames refuse, or trailing dots and spaces; may be "". */
function cleanFilenamePart(name: string): string {
  return name
    .replace(INVALID_FILENAME_CHARS, "")
    .trim()
    .replace(/[. ]+$/, "");
}

export function safeFilenamePart(name: string): string {
  return cleanFilenamePart(name) || "file";
}

/** The project part of a single download's name, in UTF-8 bytes. */
const DOWNLOAD_PROJECT_MAX_BYTES = 50;
/**
 * A whole single download's name, in UTF-8 bytes. Filesystems allow 255; the
 * room left over is for a browser's " (1)" when the name is already taken.
 */
const DOWNLOAD_NAME_MAX_BYTES = 240;

const graphemes = new Intl.Segmenter(undefined, { granularity: "grapheme" });

/**
 * The longest start of `text` that fits in `maxBytes` of UTF-8, cut only
 * between graphemes so an emoji or accented letter is never split.
 */
export function truncateBytes(text: string, maxBytes: number): string {
  if (Buffer.byteLength(text) <= maxBytes) return text;
  let result = "";
  let bytes = 0;
  for (const { segment } of graphemes.segment(text)) {
    const size = Buffer.byteLength(segment);
    if (bytes + size > maxBytes) break;
    result += segment;
    bytes += size;
  }
  return result;
}

/**
 * `<project>_<label>_v<N>.<ext>`, for single downloads and "Open in slicer"
 * links, where no project folder around the file identifies it.
 * "Download all" and the library export use `versionDownloadFilename`.
 *
 * The project part is cut to DOWNLOAD_PROJECT_MAX_BYTES, and left out when the
 * title has no characters a filename can use. The label is then cut so the
 * whole name fits DOWNLOAD_NAME_MAX_BYTES; `_v<N>.<ext>` is always kept.
 */
export function projectDownloadFilename(
  projectTitle: string,
  label: string,
  version: number,
): string {
  const project = cleanFilenamePart(
    truncateBytes(cleanFilenamePart(projectTitle), DOWNLOAD_PROJECT_MAX_BYTES),
  );
  const prefix = project ? `${project}_` : "";
  const { stem, extension } = splitFilename(label);
  const suffix = `_v${version}${extension}`;
  const room = DOWNLOAD_NAME_MAX_BYTES - Buffer.byteLength(prefix + suffix);
  const name = safeFilenamePart(
    truncateBytes(cleanFilenamePart(stem), Math.max(room, 0)),
  );
  return `${prefix}${name}${suffix}`;
}

/** `<label>_v<N>.<ext>`, keeping the label's own extension. */
export function versionDownloadFilename(
  label: string,
  version: number,
): string {
  const { stem, extension } = splitFilename(label);
  return `${safeFilenamePart(stem)}_v${version}${extension}`;
}

/**
 * The label a rename gives: the new name plus the current label's extension,
 * which never changes. A name typed with that extension doesn't get it twice.
 */
export function renamedLabel(currentLabel: string, name: string): string {
  const { extension } = splitFilename(currentLabel);
  const typedExtension =
    extension !== "" &&
    name.length > extension.length &&
    name.toLowerCase().endsWith(extension.toLowerCase());
  const stem = typedExtension
    ? name.slice(0, -extension.length).trimEnd()
    : name;
  return `${stem}${extension}`;
}

/**
 * `name`, numbered ("a (2).stl") if it's already in `taken`, which it's then
 * added to. Ignores case, as Windows and macOS do when extracting.
 */
export function uniqueFilename(name: string, taken: Set<string>): string {
  const ext = path.extname(name);
  const stem = name.slice(0, name.length - ext.length);
  let unique = name;
  for (let n = 2; taken.has(unique.toLowerCase()); n++) {
    unique = `${stem} (${n})${ext}`;
  }
  taken.add(unique.toLowerCase());
  return unique;
}

/** Cache-busted: a regenerated snapshot gets a new URL. */
export function thumbnailUrl(version: {
  id: string;
  thumbnailUpdatedAt: Date | null;
}): string | null {
  return version.thumbnailUpdatedAt
    ? `/api/files/${version.id}/thumb.png?t=${version.thumbnailUpdatedAt.getTime()}`
    : null;
}

function statsOf(version: {
  triangleCount: number | null;
  sizeX: number | null;
  sizeY: number | null;
  sizeZ: number | null;
}): StlStats | null {
  const { triangleCount, sizeX, sizeY, sizeZ } = version;
  if (
    triangleCount === null ||
    sizeX === null ||
    sizeY === null ||
    sizeZ === null
  ) {
    return null;
  }
  return { triangleCount, sizeX, sizeY, sizeZ };
}

/** What the project thumbnail rule needs from each source file. */
export const thumbnailSourcesSelect = {
  where: { kind: "stl" },
  orderBy: [{ createdAt: "asc" }, { id: "asc" }],
  select: {
    versions: {
      orderBy: { version: "desc" },
      take: 1,
      select: { id: true, thumbnailUpdatedAt: true },
    },
  },
} satisfies Prisma.Project$sourceFilesArgs;

const photoRef = { id: true } as const;

/** The cover photo, for the project image rule. */
export const coverPhotoSelect = {
  where: { profileId: null },
  orderBy: projectPhotosQuery.orderBy,
  take: 1,
  select: photoRef,
} satisfies Prisma.Project$photosArgs;

/** The default profile's photo and latest version, for the same rule. */
export const defaultProfileThumbnailSelect = {
  where: { isDefault: true },
  select: {
    photo: { select: photoRef },
    versions: {
      orderBy: { version: "desc" },
      take: 1,
      select: { id: true, thumbnailUpdatedAt: true },
    },
  },
} satisfies Prisma.Project$profilesArgs;

type ThumbnailCandidate = {
  versions: { id: string; thumbnailUpdatedAt: Date | null }[];
};

type PhotoCandidate = { id: string };

/**
 * The project image, computed (never stored), the first available of: the
 * cover photo, the default profile's photo, the default profile's latest
 * render, the oldest STL's latest render, else a placeholder (null). A model
 * without a render yet is skipped in favour of the next one.
 */
export function projectThumbnailUrl({
  coverPhotos,
  defaultProfiles,
  stlFilesOldestFirst,
}: {
  coverPhotos: PhotoCandidate[];
  defaultProfiles: (ThumbnailCandidate & { photo: PhotoCandidate | null })[];
  stlFilesOldestFirst: ThumbnailCandidate[];
}): string | null {
  const photo = coverPhotos[0] ?? defaultProfiles[0]?.photo;
  if (photo) return photoUrl(photo.id, "small");
  for (const candidate of [...defaultProfiles, ...stlFilesOldestFirst]) {
    const latest = candidate.versions[0];
    if (latest?.thumbnailUpdatedAt) return thumbnailUrl(latest);
  }
  return null;
}

/** Models and profiles: a project must always keep one. Documents don't count. */
export function fileCount(project: {
  sourceFiles: { kind: string }[];
  profiles: unknown[];
}): number {
  return (
    project.sourceFiles.filter((f) => !isDocumentKind(f.kind)).length +
    project.profiles.length
  );
}

export function toProjectDto(project: ProjectWithRelations): ProjectDto {
  return {
    id: project.id,
    title: project.title,
    description: project.description,
    category: project.category,
    tags: project.tags.map((t) => t.name),
    sourceUrl: project.sourceUrl,
    designer: project.designer,
    license: licenseIdSchema.catch("none").parse(project.license),
    owner: project.owner,
    createdAt: project.createdAt.toISOString(),
    updatedAt: project.updatedAt.toISOString(),
    thumbnailUrl: projectThumbnailUrl({
      coverPhotos: project.photos,
      defaultProfiles: project.profiles.filter((p) => p.isDefault),
      stlFilesOldestFirst: project.sourceFiles.filter((f) => f.kind === "stl"),
    }),
    photos: project.photos.map(toPhotoDto),
    profiles: toProfileDtos(project.profiles, {
      downloadFilename: (label, version) =>
        projectDownloadFilename(project.title, label, version),
      thumbnailUrl,
    }),
    sourceFiles: project.sourceFiles.map((file) => ({
      id: file.id,
      label: file.label,
      kind: file.kind as SourceFileKind,
      createdAt: file.createdAt.toISOString(),
      versions: file.versions.map((v) => ({
        id: v.id,
        version: v.version,
        originalFilename: v.originalFilename,
        sizeBytes: v.sizeBytes,
        notes: v.notes,
        createdAt: v.createdAt.toISOString(),
        downloadUrl: `/api/files/${v.id}/download`,
        downloadFilename: projectDownloadFilename(
          project.title,
          file.label,
          v.version,
        ),
        stats: statsOf(v),
        thumbnailUrl: thumbnailUrl(v),
      })),
    })),
  };
}

export const projectSummarySelect = {
  id: true,
  title: true,
  designer: true,
  createdAt: true,
  owner: { select: { id: true, username: true } },
  sourceFiles: thumbnailSourcesSelect,
  profiles: defaultProfileThumbnailSelect,
  photos: coverPhotoSelect,
} satisfies Prisma.ProjectSelect;

export function toProjectSummary(
  project: Prisma.ProjectGetPayload<{ select: typeof projectSummarySelect }>,
): ProjectSummary {
  return {
    id: project.id,
    title: project.title,
    designer: project.designer,
    owner: project.owner,
    createdAt: project.createdAt.toISOString(),
    thumbnailUrl: projectThumbnailUrl({
      coverPhotos: project.photos,
      defaultProfiles: project.profiles,
      stlFilesOldestFirst: project.sourceFiles,
    }),
  };
}

export async function loadProject(
  db: Database,
  id: string,
): Promise<ProjectWithRelations> {
  const project = await db.project.findFirst({
    where: { id, ...LIVE },
    include: projectInclude,
  });
  if (!project) throw new HttpError(404, "Project not found");
  return project;
}

/** Loads a project the requester may edit: 404 if missing, 403 if not theirs. */
export async function loadEditableProject(
  db: Database,
  id: string,
  requester: Requester,
): Promise<ProjectWithRelations> {
  const project = await loadProject(db, id);
  if (!canEdit(project, requester)) {
    throw new HttpError(
      403,
      "Only the owner or the admin can change this project",
    );
  }
  return project;
}

export async function requireCategory(
  db: Database,
  categoryId: string,
): Promise<void> {
  const exists = await db.category.findUnique({ where: { id: categoryId } });
  if (!exists) throw new HttpError(400, "That category doesn't exist");
}

/** Prisma nested write that sets a project's tags, creating new ones. */
export function tagsWrite(tags: string[]) {
  return tags.map((name) => ({ where: { name }, create: { name } }));
}

export function projectDataFields(data: ProjectData) {
  return {
    title: data.title,
    description: data.description,
    categoryId: data.categoryId,
    sourceUrl: data.sourceUrl,
    designer: data.designer,
    license: data.license,
  };
}

export interface CheckedUpload extends UploadedFile {
  kind: SourceFileKind;
  stats: StlStats | null;
  label: string;
  labelKey: string;
}

/**
 * Validates new source files: supported type, real contents, and names that
 * are unique (case-insensitively) within the batch and the project.
 */
export async function checkNewSourceFiles(
  files: UploadedFile[],
  existingLabelKeys: Set<string>,
): Promise<CheckedUpload[]> {
  const seen = new Set(existingLabelKeys);
  const checked: CheckedUpload[] = [];

  for (const file of files) {
    const name = file.originalFilename;
    if (!name) throw new HttpError(400, "Every file needs a name");
    const kind = sourceKindFor(name);
    if (!kind) {
      throw new HttpError(
        400,
        `${name}: only STL, FCStd, Blender, STEP, PDF and 3MF files can be added`,
      );
    }
    const key = labelKey(name);
    if (seen.has(key)) {
      throw new HttpError(
        409,
        `${name}: this project already has a file with that name`,
      );
    }
    seen.add(key);
    const inspected = await inspectSourceFile(file.tempPath, kind, file.size);
    if (!inspected) {
      throw new HttpError(
        400,
        `${name}: not a valid ${kind.toUpperCase()} file`,
      );
    }
    checked.push({
      ...file,
      kind,
      stats: inspected.stats,
      label: name,
      labelKey: key,
    });
  }
  return checked;
}

/**
 * Creates source files (each at v1) for a project and moves the uploads into
 * place. If moving fails, the new rows and files are removed again.
 */
export async function addSourceFiles(
  db: Database,
  storage: FileStorage,
  projectId: string,
  uploads: CheckedUpload[],
): Promise<void> {
  const created: { id: string; upload: CheckedUpload }[] = [];
  try {
    await db.$transaction(async (tx) => {
      for (const upload of uploads) {
        const file = await tx.sourceFile.create({
          data: {
            projectId,
            label: upload.label,
            labelKey: upload.labelKey,
            kind: upload.kind,
            versions: {
              create: {
                version: 1,
                originalFilename: upload.originalFilename,
                sizeBytes: upload.size,
                ...upload.stats,
              },
            },
          },
        });
        created.push({ id: file.id, upload });
      }
    });
  } catch (error) {
    if (isUniqueViolation(error)) {
      throw new HttpError(
        409,
        "This project already has a file with that name",
      );
    }
    throw error;
  }

  try {
    for (const { id, upload } of created) {
      await storage.moveIn(
        upload.tempPath,
        storage.sourceVersionPath(projectId, id, 1, upload.kind),
      );
    }
  } catch (error) {
    await db.sourceFile.deleteMany({
      where: { id: { in: created.map((c) => c.id) } },
    });
    await Promise.all(
      created.map((c) => storage.removeSourceFile(projectId, c.id)),
    );
    throw error;
  }
}

export function isUniqueViolation(error: unknown): boolean {
  return (
    typeof error === "object" &&
    error !== null &&
    "code" in error &&
    error.code === "P2002"
  );
}

/** Prisma's "record to update or delete not found". */
export function isNotFound(error: unknown): boolean {
  return (
    typeof error === "object" &&
    error !== null &&
    "code" in error &&
    error.code === "P2025"
  );
}

/**
 * Deletes a project for good, without the trash: its rows (cascading to
 * files/versions) and its folder.
 */
export async function deleteProject(
  db: Database,
  storage: FileStorage,
  projectId: string,
): Promise<void> {
  await db.project.delete({ where: { id: projectId } });
  await storage.removeProject(projectId);
}
