import { z } from "zod";

export const PROJECT_PHOTOS_MAX = 8;
export const PHOTO_MAX_BYTES = 50 * 1024 * 1024;
export const PHOTO_MAX_PIXELS = 100_000_000;
export const PHOTO_ACCEPT = "image/jpeg,image/png,image/webp";

/** Multipart `data` field of POST /api/projects/:id/photos. */
export const photoUploadSchema = z.object({
  /** Set to make it that profile's photo (replacing any existing one). */
  profileId: z.string().min(1).optional(),
});
export type PhotoUpload = z.infer<typeof photoUploadSchema>;

/** Every project photo ID in its new order (profile photos excluded). */
export const photoOrderSchema = z.object({
  photoIds: z.array(z.string()).max(PROJECT_PHOTOS_MAX + 1),
});

export const photoSchema = z.object({
  id: z.string(),
  /** Thumbnail, center-cropped to 4:3. */
  smallUrl: z.string(),
  /** The whole photo. */
  largeUrl: z.string(),
});
export type Photo = z.infer<typeof photoSchema>;
