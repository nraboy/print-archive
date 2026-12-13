import { Router } from "express";
import { z } from "zod";
import {
  PHOTO_MAX_BYTES,
  photoOrderSchema,
  photoUploadSchema,
  type ProjectResponse,
} from "@print-archive/shared";
import { requireAuth } from "../auth/middleware";
import type { Database } from "../db";
import { IMMUTABLE_FILE } from "../files/caching";
import type { FileStorage } from "../files/storage";
import { uploadedFiles, uploadFiles } from "../files/uploads";
import { HttpError } from "../middleware/error-handler";
import { requireProjectEditor } from "../middleware/require-project-editor";
import {
  addPhoto,
  deletePhoto,
  photoSelect,
  reorderPhotos,
} from "../services/photos";
import {
  isUniqueViolation,
  loadEditableProject,
  loadProject,
  toProjectDto,
} from "../services/projects";
import { multipartJson } from "./multipart";

interface PhotoRouteOptions {
  db: Database;
  storage: FileStorage;
}

type Params = { id: string; photoId: string };

/** Mounted at /api/projects/:id/photos. Every route needs owner or admin. */
export function projectPhotosRouter({
  db,
  storage,
}: PhotoRouteOptions): Router {
  const router = Router({ mergeParams: true });
  const canUpload = requireProjectEditor(db);
  const uploadPhoto = uploadFiles(storage, PHOTO_MAX_BYTES, {
    field: "file",
    maxCount: 1,
  });

  const projectBody = async (projectId: string): Promise<ProjectResponse> => ({
    project: toProjectDto(await loadProject(db, projectId)),
  });

  /** A photo of this project, whether its own or a profile's. */
  async function findPhoto(projectId: string, photoId: string) {
    const photo = await db.photo.findFirst({
      where: { id: photoId, projectId },
      select: photoSelect,
    });
    if (!photo) throw new HttpError(404, "Photo not found");
    return photo;
  }

  router.post("/", requireAuth, canUpload, uploadPhoto, async (req, res) => {
    const { id } = req.params as Params;
    const project = await loadEditableProject(db, id, req.auth);
    const input = photoUploadSchema.parse(multipartJson(req.body));
    const [file] = uploadedFiles(req);
    if (!file) throw new HttpError(400, "Choose a photo to upload");
    try {
      await addPhoto(db, storage, project, file, input);
    } catch (error) {
      if (isUniqueViolation(error)) {
        throw new HttpError(409, "Another photo was just uploaded. Try again.");
      }
      throw error;
    }
    res.status(201).json(await projectBody(project.id));
  });

  router.put("/order", requireAuth, async (req, res) => {
    const { id } = req.params as Params;
    const project = await loadEditableProject(db, id, req.auth);
    const { photoIds } = photoOrderSchema.parse(req.body);
    await reorderPhotos(db, project, photoIds);
    res.json(await projectBody(project.id));
  });

  router.delete("/:photoId", requireAuth, async (req, res) => {
    const { id, photoId } = req.params as Params;
    const project = await loadEditableProject(db, id, req.auth);
    const photo = await findPhoto(project.id, photoId);
    await deletePhoto(db, storage, photo);
    res.json(await projectBody(project.id));
  });

  return router;
}

const sizeSchema = z.enum(["small", "large"]);

/** Mounted at /api/photos. Photos are public, like renders. */
export function photosRouter({ db, storage }: PhotoRouteOptions): Router {
  const router = Router();

  router.get("/:photoId/:file", async (req, res, next) => {
    const size = sizeSchema.safeParse(req.params.file.replace(/\.webp$/, ""));
    if (!size.success) throw new HttpError(404, "Photo not found");
    const photo = await db.photo.findUnique({
      where: { id: req.params.photoId },
      select: { id: true, projectId: true, profileId: true },
    });
    if (!photo) throw new HttpError(404, "Photo not found");

    // `dotfiles` so a data folder inside a dot directory is still served.
    res.sendFile(
      storage.photoPath(photo, size.data),
      // Set here, not with setHeader, so a missing file's 404 isn't cached.
      { dotfiles: "allow", ...IMMUTABLE_FILE },
      (error) => {
        if (error && !res.headersSent) {
          next(new HttpError(404, "Photo not found"));
        }
      },
    );
  });

  return router;
}
