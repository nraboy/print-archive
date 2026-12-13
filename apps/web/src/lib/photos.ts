import {
  PHOTO_ACCEPT,
  PHOTO_MAX_BYTES,
  projectResponseSchema,
} from "@print-archive/shared";
import { api } from "./api";

/** Rejects what the server would, before uploading. */
export function checkPhotoFile(file: File): string | null {
  if (!PHOTO_ACCEPT.split(",").includes(file.type)) {
    return `${file.name}: photos must be JPG, PNG or WebP images`;
  }
  if (file.size > PHOTO_MAX_BYTES) {
    return `${file.name}: photos must be at most 50 MB`;
  }
  return null;
}

export function uploadPhoto(
  projectId: string,
  file: File,
  data: { profileId?: string },
  onProgress?: (fraction: number) => void,
) {
  const form = new FormData();
  form.append("data", JSON.stringify(data));
  form.append("file", file);
  return api.upload(
    `/api/projects/${projectId}/photos`,
    form,
    projectResponseSchema,
    onProgress,
  );
}

const photoPath = (projectId: string, photoId: string) =>
  `/api/projects/${projectId}/photos/${photoId}`;

export function orderPhotos(projectId: string, photoIds: string[]) {
  return api.put(
    `/api/projects/${projectId}/photos/order`,
    { photoIds },
    projectResponseSchema,
  );
}

export function removePhoto(projectId: string, photoId: string) {
  return api.deleteReturning(
    photoPath(projectId, photoId),
    projectResponseSchema,
  );
}
