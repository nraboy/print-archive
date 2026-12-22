import type { Database } from "../db";
import type { FileStorage } from "../files/storage";
import { readPlateImages } from "./plate-images";
import { projectDownloadFilename } from "./projects";

/** A stored file version of either kind, as the files routes need it. */
export interface StoredVersion {
  kind: "source" | "profile";
  id: string;
  projectId: string;
  ownerId: string;
  /** The project is in the trash. */
  trashed: boolean;
  /** STL and 3MF versions can have thumbnails; other kinds can't. */
  viewable: boolean;
  thumbnailUpdatedAt: Date | null;
  filePath: string;
  thumbnailPath: string;
  /** A later plate's image from the 3MF; null if there is none. */
  plateImagePath: (plate: number) => string | null;
  downloadFilename: string;
}

/**
 * Version IDs are unique across source files and profiles, so file URLs
 * (/api/files/<versionId>/...) don't need to say which kind they are.
 */
export async function findStoredVersion(
  db: Database,
  storage: FileStorage,
  id: string,
): Promise<StoredVersion | null> {
  const source = await db.sourceFileVersion.findUnique({
    where: { id },
    include: {
      sourceFile: {
        include: {
          project: {
            select: { ownerId: true, trashedAt: true, title: true },
          },
        },
      },
    },
  });
  if (source) {
    const file = source.sourceFile;
    return {
      kind: "source",
      id,
      projectId: file.projectId,
      ownerId: file.project.ownerId,
      trashed: file.project.trashedAt !== null,
      viewable: file.kind === "stl",
      thumbnailUpdatedAt: source.thumbnailUpdatedAt,
      filePath: storage.sourceVersionPath(
        file.projectId,
        file.id,
        source.version,
        file.kind,
      ),
      thumbnailPath: storage.sourceThumbnailPath(
        file.projectId,
        file.id,
        source.version,
      ),
      plateImagePath: () => null,
      downloadFilename: projectDownloadFilename(
        file.project.title,
        file.label,
        source.version,
      ),
    };
  }

  const profileVersion = await db.profileVersion.findUnique({
    where: { id },
    include: {
      profile: {
        include: {
          project: {
            select: { ownerId: true, trashedAt: true, title: true },
          },
        },
      },
    },
  });
  if (profileVersion) {
    const profile = profileVersion.profile;
    return {
      kind: "profile",
      id,
      projectId: profile.projectId,
      ownerId: profile.project.ownerId,
      trashed: profile.project.trashedAt !== null,
      viewable: true,
      thumbnailUpdatedAt: profileVersion.thumbnailUpdatedAt,
      filePath: storage.profileVersionPath(
        profile.projectId,
        profile.id,
        profileVersion.version,
      ),
      thumbnailPath: storage.profileThumbnailPath(
        profile.projectId,
        profile.id,
        profileVersion.version,
      ),
      plateImagePath: (plate) =>
        readPlateImages(profileVersion.plateImages).includes(plate)
          ? storage.profilePlatePath(
              profile.projectId,
              profile.id,
              profileVersion.version,
              plate,
            )
          : null,
      downloadFilename: projectDownloadFilename(
        profile.project.title,
        `${profile.name}.3mf`,
        profileVersion.version,
      ),
    };
  }
  return null;
}

/** Records a new snapshot; false when the version was deleted meanwhile. */
export async function touchThumbnail(
  db: Database,
  version: Pick<StoredVersion, "kind" | "id">,
): Promise<boolean> {
  const data = { thumbnailUpdatedAt: new Date() };
  const where = { id: version.id };
  const result =
    version.kind === "source"
      ? await db.sourceFileVersion.updateMany({ where, data })
      : await db.profileVersion.updateMany({ where, data });
  return result.count > 0;
}
