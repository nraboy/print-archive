import { randomUUID } from "node:crypto";
import {
  PROJECT_PHOTOS_MAX,
  type Photo as PhotoDto,
  type PhotoUpload,
} from "@print-archive/shared";
import type { Database } from "../db";
import type { Prisma } from "../generated/prisma/client";
import { processPhoto } from "../files/photos";
import type { FileStorage, PhotoLocation } from "../files/storage";
import { storeBuffer } from "../files/store";
import type { UploadedFile } from "../files/uploads";
import { HttpError } from "../middleware/error-handler";

export const photoSelect = {
  id: true,
  projectId: true,
  profileId: true,
  position: true,
} satisfies Prisma.PhotoSelect;

export type PhotoRow = Prisma.PhotoGetPayload<{ select: typeof photoSelect }>;

/** A project's own photos, cover first (profile photos are elsewhere). */
export const projectPhotosQuery = {
  where: { profileId: null },
  orderBy: [{ position: "asc" }, { id: "asc" }],
  select: photoSelect,
} satisfies Prisma.Project$photosArgs;

/** A photo's files never change, so its URLs need no cache-busting. */
export function photoUrl(id: string, size: "small" | "large"): string {
  return `/api/photos/${id}/${size}.webp`;
}

export function toPhotoDto(photo: { id: string }): PhotoDto {
  return {
    id: photo.id,
    smallUrl: photoUrl(photo.id, "small"),
    largeUrl: photoUrl(photo.id, "large"),
  };
}

interface Target {
  id: string;
  photos: PhotoRow[];
  profiles: { id: string; photo: PhotoRow | null }[];
}

/**
 * Stores a new photo: one of the project's, or a profile's (replacing the one
 * it had). A bad upload or a failed write leaves the old photo alone.
 */
export async function addPhoto(
  db: Database,
  storage: FileStorage,
  project: Target,
  upload: UploadedFile,
  input: PhotoUpload,
): Promise<void> {
  const profile = input.profileId
    ? project.profiles.find((p) => p.id === input.profileId)
    : undefined;
  if (input.profileId && !profile) {
    throw new HttpError(404, "Profile not found");
  }
  if (!profile && project.photos.length >= PROJECT_PHOTOS_MAX) {
    throw new HttpError(
      400,
      `A project can have at most ${PROJECT_PHOTOS_MAX} photos`,
    );
  }

  const { large, small } = await processPhoto(upload.tempPath);

  // The files are stored before the database changes, so a failure leaves the
  // old photo as it was and no row is ever without its files.
  const row = {
    id: randomUUID(),
    projectId: project.id,
    profileId: profile?.id ?? null,
  };
  const replaced = profile?.photo;
  try {
    await storeBuffer(storage, storage.photoPath(row, "large"), large);
    await storeBuffer(storage, storage.photoPath(row, "small"), small);
    await db.$transaction(async (tx) => {
      // A profile has one photo (a unique column), so the old row goes first.
      if (replaced) {
        await tx.photo.deleteMany({ where: { id: replaced.id } });
      }
      await tx.photo.create({
        data: {
          ...row,
          position: profile ? 0 : (project.photos.at(-1)?.position ?? -1) + 1,
          sizeBytes: large.length + small.length,
        },
      });
    });
  } catch (error) {
    await storage.removePhoto(row);
    throw error;
  }
  if (replaced) await storage.removePhoto(replaced);
}

function positionUpdates(db: Database, ids: string[]) {
  return ids.map((id, position) =>
    db.photo.update({ where: { id }, data: { position } }),
  );
}

/** `ids` must be exactly the project's own photos, in their new order. */
export async function reorderPhotos(
  db: Database,
  project: Target,
  ids: string[],
): Promise<void> {
  const current = new Set(project.photos.map((p) => p.id));
  const sameSet =
    ids.length === current.size &&
    new Set(ids).size === ids.length &&
    ids.every((id) => current.has(id));
  if (!sameSet) {
    throw new HttpError(409, "The photos have changed. Reload and try again.");
  }
  await db.$transaction(positionUpdates(db, ids));
}

export async function deletePhoto(
  db: Database,
  storage: FileStorage,
  photo: PhotoLocation,
): Promise<void> {
  await db.photo.delete({ where: { id: photo.id } });
  await storage.removePhoto(photo);
  if (photo.profileId === null) {
    // Close the gap, so the first photo is always position 0.
    const rest = await db.photo.findMany({
      where: { projectId: photo.projectId, profileId: null },
      orderBy: projectPhotosQuery.orderBy,
      select: { id: true },
    });
    await db.$transaction(
      positionUpdates(
        db,
        rest.map((p) => p.id),
      ),
    );
  }
}
