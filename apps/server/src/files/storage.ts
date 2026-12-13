import { randomUUID } from "node:crypto";
import { copyFile, mkdir, readdir, rename, rm } from "node:fs/promises";
import path from "node:path";

/**
 * On-disk layout of the files volume (see docs/backend.md → File Storage):
 *
 *   <files>/projects/<projectId>/sources/<fileId>/v<N>.<ext>
 *   <files>/projects/<projectId>/sources/<fileId>/v<N>.thumb.png
 *   <files>/projects/<projectId>/profiles/<profileId>/v<N>.3mf
 *   <files>/projects/<projectId>/profiles/<profileId>/v<N>.thumb.png
 *   <files>/projects/<projectId>/profiles/<profileId>/v<N>.plate<M>.png
 *   <files>/projects/<projectId>/photos/<photoId>/{large,small}.webp
 *   <files>/projects/<projectId>/profiles/<profileId>/photos/<photoId>/…
 *
 * Paths are always built from database IDs, never from user-supplied names.
 */
export type PhotoSize = "large" | "small";

/** What a photo's path is built from. */
export interface PhotoLocation {
  id: string;
  projectId: string;
  profileId: string | null;
}

/** A database backup staged for download is named `<uuid>.db`. */
const STAGED_BACKUP = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}\.db$/;

export class FileStorage {
  readonly uploadTempDir: string;
  /** Where the admin's database backup is staged while it downloads. */
  readonly backupTempDir: string;

  constructor(
    readonly filesDir: string,
    readonly cacheDir: string,
  ) {
    this.uploadTempDir = path.join(cacheDir, "uploads");
    this.backupTempDir = path.join(cacheDir, "backups");
  }

  /**
   * Creates the folders, and removes what an earlier run left in the cache:
   * temp uploads and staged database backups.
   */
  async init(): Promise<void> {
    await rm(this.uploadTempDir, { recursive: true, force: true });
    await mkdir(this.uploadTempDir, { recursive: true });
    await mkdir(path.join(this.filesDir, "projects"), { recursive: true });
    await this.removeStagedBackups();
  }

  /**
   * Only files named like a staged backup: if the cache and database folders
   * were set to the same path, `backups/` would also hold the copies made
   * before migrations and restores.
   */
  private async removeStagedBackups(): Promise<void> {
    await mkdir(this.backupTempDir, { recursive: true });
    const names = await readdir(this.backupTempDir);
    await Promise.all(
      names
        .filter((name) => STAGED_BACKUP.test(name))
        .map((name) =>
          rm(path.join(this.backupTempDir, name), { force: true }),
        ),
    );
  }

  projectDir(projectId: string): string {
    return path.join(this.filesDir, "projects", safeId(projectId));
  }

  sourceFileDir(projectId: string, fileId: string): string {
    return path.join(this.projectDir(projectId), "sources", safeId(fileId));
  }

  sourceVersionPath(
    projectId: string,
    fileId: string,
    version: number,
    kind: string,
  ): string {
    return path.join(
      this.sourceFileDir(projectId, fileId),
      `v${version}.${safeId(kind)}`,
    );
  }

  /** The browser-rendered snapshot stored next to its version. */
  sourceThumbnailPath(projectId: string, fileId: string, version: number) {
    return path.join(
      this.sourceFileDir(projectId, fileId),
      `v${version}.thumb.png`,
    );
  }

  profileDir(projectId: string, profileId: string): string {
    return path.join(this.projectDir(projectId), "profiles", safeId(profileId));
  }

  profileVersionPath(projectId: string, profileId: string, version: number) {
    return path.join(this.profileDir(projectId, profileId), `v${version}.3mf`);
  }

  profileThumbnailPath(projectId: string, profileId: string, version: number) {
    return path.join(
      this.profileDir(projectId, profileId),
      `v${version}.thumb.png`,
    );
  }

  /** A later plate's image; the first plate's is the thumbnail. */
  profilePlatePath(
    projectId: string,
    profileId: string,
    version: number,
    plate: number,
  ) {
    return path.join(
      this.profileDir(projectId, profileId),
      `v${version}.plate${plate}.png`,
    );
  }

  async removeProfile(projectId: string, profileId: string): Promise<void> {
    await rm(this.profileDir(projectId, profileId), {
      recursive: true,
      force: true,
    });
  }

  /**
   * A profile's photo lives inside the profile's folder, so removing the
   * profile removes it too.
   */
  photoDir(photo: PhotoLocation): string {
    const parent = photo.profileId
      ? this.profileDir(photo.projectId, photo.profileId)
      : this.projectDir(photo.projectId);
    return path.join(parent, "photos", safeId(photo.id));
  }

  photoPath(photo: PhotoLocation, size: PhotoSize): string {
    return path.join(this.photoDir(photo), `${size}.webp`);
  }

  async removePhoto(photo: PhotoLocation): Promise<void> {
    await rm(this.photoDir(photo), { recursive: true, force: true });
  }

  /**
   * Moves an upload into place, so that the destination only ever holds a
   * whole file. Across volumes (cache and files in Docker) rename fails, so
   * the file is copied beside the destination first and then renamed.
   */
  async moveIn(tempPath: string, destination: string): Promise<void> {
    await mkdir(path.dirname(destination), { recursive: true });
    try {
      await rename(tempPath, destination);
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== "EXDEV") throw error;
      // Unique, as two writes of one thumbnail may overlap.
      const partial = `${destination}.${randomUUID()}.partial`;
      try {
        await copyFile(tempPath, partial);
        await rename(partial, destination);
      } catch (copyError) {
        await rm(partial, { force: true });
        throw copyError;
      }
      await rm(tempPath, { force: true });
    }
  }

  async removeProject(projectId: string): Promise<void> {
    await rm(this.projectDir(projectId), { recursive: true, force: true });
  }

  async removeSourceFile(projectId: string, fileId: string): Promise<void> {
    await rm(this.sourceFileDir(projectId, fileId), {
      recursive: true,
      force: true,
    });
  }

  async removeFile(filePath: string): Promise<void> {
    await rm(filePath, { force: true });
  }
}

/** IDs are cuids; refuse anything that could escape the directory. */
function safeId(id: string): string {
  if (!/^[A-Za-z0-9_-]+$/.test(id))
    throw new Error(`Unsafe path segment: ${id}`);
  return id;
}
