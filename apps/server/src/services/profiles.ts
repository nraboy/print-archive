import {
  gcodeStatsSchema,
  prefilledProfileName,
  threeMfInfoSchema,
  type GcodeStats,
  type Profile as ProfileDto,
  type ThreeMfInfo,
} from "@print-archive/shared";
import type { Database } from "../db";
import type { Prisma } from "../generated/prisma/client";
import type { FileStorage } from "../files/storage";
import type { UploadedFile } from "../files/uploads";
import { HttpError } from "../middleware/error-handler";
import { InvalidThreeMfError, parseThreeMf } from "../parsers/threemf";
import { photoSelect, toPhotoDto } from "./photos";
import {
  plateNumbers,
  readPlateImages,
  tryExtractPlateImages,
} from "./plate-images";

export const profileInclude = {
  orderBy: [{ nameKey: "asc" }, { id: "asc" }],
  include: {
    versions: { orderBy: { version: "desc" } },
    photo: { select: photoSelect },
  },
} satisfies Prisma.Project$profilesArgs;

type ProfileRow = Prisma.ProfileGetPayload<{
  include: { versions: true; photo: { select: typeof photoSelect } };
}>;

export function profileNameKey(name: string): string {
  return name.trim().toLowerCase();
}

const EMPTY_INFO: ThreeMfInfo = {
  application: null,
  title: null,
  description: null,
  printer: null,
  nozzleDiameters: [],
  filaments: [],
  plates: [],
  settings: [],
};

/** Stored JSON is ours, but never let a bad row break the project page. */
export function readInfo(json: string): ThreeMfInfo {
  try {
    return threeMfInfoSchema.parse(JSON.parse(json));
  } catch {
    return EMPTY_INFO;
  }
}

/** Stored gcode stats, or null when absent or unreadable. */
export function readGcode(
  json: string | null,
  addedAt: Date | null,
): GcodeStats | null {
  if (!json || !addedAt) return null;
  try {
    return gcodeStatsSchema.parse({
      ...(JSON.parse(json) as object),
      addedAt: addedAt.toISOString(),
    });
  } catch {
    return null;
  }
}

/** Default first, then alphabetical by name (the selector order). */
export function orderProfiles<T extends { isDefault: boolean }>(
  profiles: T[],
): T[] {
  return [
    ...profiles.filter((p) => p.isDefault),
    ...profiles.filter((p) => !p.isDefault),
  ];
}

function plateImageFields(v: {
  id: string;
  info: string;
  plateImages: string | null;
}) {
  const [first] = plateNumbers(v.info);
  const images = readPlateImages(v.plateImages);
  return {
    thumbnailFromFile: images.some((plate) => plate === first),
    plateImages: images
      .filter((plate) => plate !== first)
      .map((plate) => ({
        plate,
        url: `/api/files/${v.id}/plates/${plate}.png`,
      })),
  };
}

export function toProfileDtos(
  profiles: ProfileRow[],
  helpers: {
    downloadFilename: (label: string, version: number) => string;
    thumbnailUrl: (v: {
      id: string;
      thumbnailUpdatedAt: Date | null;
    }) => string | null;
  },
): ProfileDto[] {
  return orderProfiles(profiles).map((profile) => ({
    id: profile.id,
    name: profile.name,
    description: profile.description,
    isDefault: profile.isDefault,
    createdAt: profile.createdAt.toISOString(),
    photo: profile.photo ? toPhotoDto(profile.photo) : null,
    versions: profile.versions.map((v) => ({
      id: v.id,
      version: v.version,
      originalFilename: v.originalFilename,
      sizeBytes: v.sizeBytes,
      notes: v.notes,
      createdAt: v.createdAt.toISOString(),
      downloadUrl: `/api/files/${v.id}/download`,
      downloadFilename: helpers.downloadFilename(
        `${profile.name}.3mf`,
        v.version,
      ),
      thumbnailUrl: helpers.thumbnailUrl(v),
      ...plateImageFields(v),
      info: readInfo(v.info),
      gcode: readGcode(v.gcode, v.gcodeAddedAt),
    })),
  }));
}

/** Parses a 3MF upload or rejects it with a 400 naming the file. */
export async function inspectThreeMf(
  upload: UploadedFile,
): Promise<ThreeMfInfo> {
  try {
    return await parseThreeMf(upload.tempPath);
  } catch (error) {
    if (error instanceof InvalidThreeMfError) {
      throw new HttpError(
        400,
        `${upload.originalFilename}: not a valid 3MF file`,
      );
    }
    throw error;
  }
}

export interface CheckedProfile extends UploadedFile {
  info: ThreeMfInfo;
  name: string;
  nameKey: string;
  description: string;
}

/**
 * Parses new profile 3MFs and settles their names: the name chosen in the
 * browser, else the 3MF's. Names must be unique (case-insensitively) within
 * the batch and the project.
 */
export async function checkNewProfiles(
  uploads: {
    file: UploadedFile;
    name?: string | undefined;
    description?: string | undefined;
  }[],
  existingNameKeys: Set<string>,
): Promise<CheckedProfile[]> {
  const seen = new Set(existingNameKeys);
  const checked: CheckedProfile[] = [];
  for (const { file, name, description } of uploads) {
    const info = await inspectThreeMf(file);
    const finalName = (
      name ?? prefilledProfileName(info.title, file.originalFilename)
    ).trim();
    const key = profileNameKey(finalName);
    if (seen.has(key)) {
      throw new HttpError(
        409,
        `A profile named "${finalName}" already exists in this project. Choose another name.`,
      );
    }
    seen.add(key);
    checked.push({
      ...file,
      info,
      name: finalName,
      nameKey: key,
      description: description ?? info.description ?? "",
    });
  }
  return checked;
}

/**
 * Creates profiles (each at v1) and moves their 3MFs into place. The first
 * profile a project gets becomes its default.
 */
export async function addProfiles(
  db: Database,
  storage: FileStorage,
  projectId: string,
  profiles: CheckedProfile[],
): Promise<void> {
  const created: { id: string; profile: CheckedProfile }[] = [];
  await db.$transaction(async (tx) => {
    let hasDefault =
      (await tx.profile.count({ where: { projectId, isDefault: true } })) > 0;
    for (const profile of profiles) {
      const row = await tx.profile.create({
        data: {
          projectId,
          name: profile.name,
          nameKey: profile.nameKey,
          description: profile.description,
          isDefault: !hasDefault,
          versions: {
            create: {
              version: 1,
              originalFilename: profile.originalFilename,
              sizeBytes: profile.size,
              info: JSON.stringify(profile.info),
            },
          },
        },
      });
      hasDefault = true;
      created.push({ id: row.id, profile });
    }
  });

  try {
    for (const { id, profile } of created) {
      await storage.moveIn(
        profile.tempPath,
        storage.profileVersionPath(projectId, id, 1),
      );
    }
  } catch (error) {
    await db.profile.deleteMany({
      where: { id: { in: created.map((c) => c.id) } },
    });
    await Promise.all(
      created.map((c) => storage.removeProfile(projectId, c.id)),
    );
    await ensureDefaultProfile(db, projectId);
    throw error;
  }

  const versions = await db.profileVersion.findMany({
    where: { profileId: { in: created.map((c) => c.id) } },
    select: { id: true },
  });
  for (const { id } of versions) await tryExtractPlateImages(db, storage, id);
}

/**
 * When the default is gone, the first remaining profile alphabetically
 * becomes the default.
 */
export async function ensureDefaultProfile(
  db: Database,
  projectId: string,
): Promise<void> {
  const profiles = await db.profile.findMany({
    where: { projectId },
    orderBy: [{ nameKey: "asc" }, { id: "asc" }],
    select: { id: true, isDefault: true },
  });
  if (profiles.length === 0 || profiles.some((p) => p.isDefault)) return;
  await db.profile.update({
    where: { id: profiles[0]!.id },
    data: { isDefault: true },
  });
}

export async function setDefaultProfile(
  db: Database,
  projectId: string,
  profileId: string,
): Promise<void> {
  await db.$transaction([
    db.profile.updateMany({ where: { projectId }, data: { isDefault: false } }),
    db.profile.update({ where: { id: profileId }, data: { isDefault: true } }),
  ]);
}
