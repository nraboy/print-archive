import sharp from "sharp";
import { PHOTO_MAX_PIXELS } from "@print-archive/shared";
import { HttpError } from "../middleware/error-handler";

// Uploads are occasional; don't keep decoded images in memory between them.
sharp.cache(false);

/** Longest side of the display copy. */
const LARGE_MAX = 2400;
/** The thumbnail: the shape of a grid card. */
const SMALL = { width: 640, height: 480 } as const;
const ACCEPTED = new Set(["jpeg", "png", "webp"]);
const readOptions = {
  limitInputPixels: PHOTO_MAX_PIXELS,
  failOn: "error",
} as const;

export interface ProcessedPhoto {
  /** The whole photo, resized. */
  large: Buffer;
  /** Center-cropped to fill the thumbnail. */
  small: Buffer;
}

/**
 * Validates an upload by its contents and makes the two images that are kept:
 * upright, no larger than needed, and without EXIF data (which can hold GPS
 * coordinates). sharp drops metadata unless asked to keep it.
 */
export async function processPhoto(file: string): Promise<ProcessedPhoto> {
  const notAnImage = new HttpError(
    400,
    "Photos must be JPG, PNG or WebP images",
  );
  let format: string | undefined;
  try {
    // Only reads the header, so the pixel limit is applied when decoding.
    ({ format } = await sharp(file, { limitInputPixels: false }).metadata());
  } catch {
    throw notAnImage;
  }
  if (!format || !ACCEPTED.has(format)) throw notAnImage;

  try {
    const large = await sharp(file, readOptions)
      .autoOrient()
      .resize(LARGE_MAX, LARGE_MAX, {
        fit: "inside",
        withoutEnlargement: true,
      })
      .webp({ quality: 85 })
      .toBuffer();
    const small = await sharp(large)
      .resize(SMALL.width, SMALL.height, { fit: "cover", position: "centre" })
      .webp({ quality: 82 })
      .toBuffer();
    return { large, small };
  } catch {
    throw new HttpError(
      400,
      "That photo couldn't be read, or is larger than 100 megapixels",
    );
  }
}
