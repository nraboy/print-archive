/**
 * The plate images slicers save inside a 3MF (Metadata/plate_<N>.png). Copying
 * them out costs the same however complex the model is, so no browser has to
 * draw those plates. The first plate's image is the version's thumbnail.
 */
import sharp from "sharp";
import type { Database } from "../db";
import type { FileStorage } from "../files/storage";
import { storeBuffer } from "../files/store";
import { readZip } from "../files/zip";
import type { Logger } from "../logger";
import { readInfo } from "./profiles";

const MAX_IMAGE_BYTES = 8 * 1024 * 1024;
const MAX_IMAGE_PIXELS = 4096 * 4096;
const CLEAR = { r: 0, g: 0, b: 0, alpha: 0 };

const entryName = (plate: number) => `Metadata/plate_${plate}.png`;

/** The plate numbers of a 3MF, in order; one without plate data has plate 1. */
export function plateNumbers(info: string): number[] {
  const plates = readInfo(info).plates.map((plate) => plate.index);
  return plates.length > 0 ? plates : [1];
}

/** The plates recorded as having an image. */
export function readPlateImages(json: string | null): number[] {
  if (!json) return [];
  try {
    const value: unknown = JSON.parse(json);
    return Array.isArray(value)
      ? value.filter((n): n is number => Number.isInteger(n))
      : [];
  } catch {
    return [];
  }
}

/**
 * Slicer images are square with wide margins. Trimmed and centred in the 4:3
 * shape of a thumbnail, so they match the browser's renders and aren't cut off.
 */
async function toThumbnail(image: Buffer): Promise<Buffer | null> {
  try {
    const trimmed = await sharp(image, { limitInputPixels: MAX_IMAGE_PIXELS })
      .ensureAlpha()
      .trim()
      .toBuffer();
    return await sharp(trimmed)
      .resize(580, 436, { fit: "contain", background: CLEAR })
      .extend({ top: 22, bottom: 22, left: 30, right: 30, background: CLEAR })
      .png()
      .toBuffer();
  } catch {
    // Not an image after all: that plate goes without.
    return null;
  }
}

/** Copies a profile version's plate images out of its stored 3MF. */
export async function extractPlateImages(
  db: Database,
  storage: FileStorage,
  versionId: string,
): Promise<void> {
  const version = await db.profileVersion.findUnique({
    where: { id: versionId },
    include: { profile: { select: { projectId: true } } },
  });
  if (!version) return;
  const { profileId, version: number } = version;
  const { projectId } = version.profile;
  const plates = plateNumbers(version.info);
  const wanted = new Set(plates.map(entryName));
  const { files } = await readZip(
    storage.profileVersionPath(projectId, profileId, number),
    { wanted: (name) => wanted.has(name), maxEntryBytes: MAX_IMAGE_BYTES },
  );

  const found: number[] = [];
  const written: string[] = [];
  let thumbnail = false;
  for (const [i, plate] of plates.entries()) {
    const source = files.get(entryName(plate));
    const image = source && (await toThumbnail(source));
    if (!image) continue;
    const path =
      i === 0
        ? storage.profileThumbnailPath(projectId, profileId, number)
        : storage.profilePlatePath(projectId, profileId, number, plate);
    await storeBuffer(storage, path, image);
    written.push(path);
    found.push(plate);
    thumbnail ||= i === 0;
  }

  const { count } = await db.profileVersion.updateMany({
    where: { id: versionId },
    data: {
      plateImages: JSON.stringify(found),
      ...(thumbnail && { thumbnailUpdatedAt: new Date() }),
    },
  });
  // Deleted meanwhile; don't leave the images behind.
  if (count === 0) {
    for (const path of written) await storage.removeFile(path);
  }
}

/**
 * After an upload. A failure doesn't fail the upload: the version is left to
 * be tried again, and logged, at the next start.
 */
export async function tryExtractPlateImages(
  db: Database,
  storage: FileStorage,
  versionId: string,
): Promise<void> {
  try {
    await extractPlateImages(db, storage, versionId);
  } catch {
    // Retried by backfillPlateImages.
  }
}

/** At startup: versions whose plate images haven't been copied out yet. */
export async function backfillPlateImages(
  db: Database,
  storage: FileStorage,
  logger: Logger,
): Promise<void> {
  const versions = await db.profileVersion.findMany({
    where: { plateImages: null },
    select: { id: true },
  });
  if (versions.length === 0) return;
  logger.info("copying plate images from 3MFs", { versions: versions.length });
  for (const { id } of versions) {
    try {
      await extractPlateImages(db, storage, id);
    } catch (error) {
      logger.warn("couldn't copy plate images", { versionId: id, error });
    }
  }
  logger.info("plate images copied");
}
