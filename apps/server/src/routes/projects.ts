import { stat } from "node:fs/promises";
import express, { Router } from "express";
import yazl from "yazl";
import { z } from "zod";
import {
  isDocumentKind,
  THUMBNAIL_MAX_BYTES,
  THUMBNAIL_MAX_DIMENSION,
  ownerListResponseSchema,
  createProjectSchema,
  GCODE_3MF_EXTENSION,
  isProfileFilename,
  projectInputSchema,
  projectListQuerySchema,
  sourceFileRenameSchema,
  versionNotesSchema,
  type OwnerListResponse,
  type ProjectResponse,
  type RelatedProjectsResponse,
} from "@print-archive/shared";
import { authOf, requireAuth } from "../auth/middleware";
import type { Database } from "../db";
import { IMMUTABLE_FILE } from "../files/caching";
import type { FileStorage } from "../files/storage";
import { storeBuffer } from "../files/store";
import { isAcceptablePng } from "../files/thumbnails";
import {
  uploadedFiles,
  uploadFiles,
  type UploadedFile,
} from "../files/uploads";
import {
  inspectSourceFile,
  labelKey,
  sourceKindFor,
} from "../files/validation";
import { HttpError } from "../middleware/error-handler";
import { requireProjectEditor } from "../middleware/require-project-editor";
import { listProjects, relatedProjects } from "../services/browse";
import { addProfiles, checkNewProfiles } from "../services/profiles";
import {
  findStoredVersion,
  touchThumbnail,
  type StoredVersion,
} from "../services/versions";
import { trashProject } from "../services/trash";
import { multipartJson } from "./multipart";
import { projectPhotosRouter } from "./photos";
import { profilesRouter } from "./profiles";
import {
  addSourceFiles,
  canEdit,
  checkNewSourceFiles,
  deleteProject,
  fileCount,
  isUniqueViolation,
  LIVE,
  loadEditableProject,
  loadProject,
  projectDataFields,
  renamedLabel,
  requireCategory,
  safeFilenamePart,
  uniqueFilename,
  tagsWrite,
  toProjectDto,
  versionDownloadFilename,
} from "../services/projects";

export interface ProjectRouteOptions {
  db: Database;
  storage: FileStorage;
  maxUploadSizeBytes: number;
}

/** 3MFs become profiles; gcode.3mf files only attach to an existing profile version. */
function splitUploads(files: UploadedFile[]) {
  const sources: UploadedFile[] = [];
  const profiles: UploadedFile[] = [];
  for (const file of files) {
    const name = file.originalFilename.toLowerCase();
    if (name.endsWith(GCODE_3MF_EXTENSION)) {
      throw new HttpError(
        400,
        `${file.originalFilename}: gcode.3mf files can only be added to an existing profile`,
      );
    }
    (isProfileFilename(name) ? profiles : sources).push(file);
  }
  return { sources, profiles };
}

async function isFile(path: string): Promise<boolean> {
  try {
    return (await stat(path)).isFile();
  } catch {
    return false;
  }
}

export function projectsRouter({
  db,
  storage,
  maxUploadSizeBytes,
}: ProjectRouteOptions): Router {
  const router = Router();
  const uploadMany = uploadFiles(storage, maxUploadSizeBytes);
  const canUpload = requireProjectEditor(db);
  const uploadOne = uploadFiles(storage, maxUploadSizeBytes, {
    field: "file",
    maxCount: 1,
  });

  // Newest first, with search, category/owner filters and cursor paging.
  router.get("/", async (req, res) => {
    const query = projectListQuerySchema.parse(req.query);
    res.json(await listProjects(db, query));
  });

  router.post("/", requireAuth, uploadMany, async (req, res) => {
    const auth = authOf(req);
    const data = createProjectSchema.parse(multipartJson(req.body));
    await requireCategory(db, data.categoryId);

    const files = uploadedFiles(req);
    if (files.length === 0) {
      throw new HttpError(400, "Add at least one file");
    }
    const { sources, profiles } = splitUploads(files);
    const checked = await checkNewSourceFiles(sources, new Set());
    const checkedProfiles = await checkNewProfiles(
      profiles.map((file) => {
        const fields = data.profiles.find(
          (p) =>
            p.filename.toLowerCase() === file.originalFilename.toLowerCase(),
        );
        return { file, name: fields?.name, description: fields?.description };
      }),
      new Set(),
    );
    if (
      checkedProfiles.length === 0 &&
      checked.every((f) => isDocumentKind(f.kind))
    ) {
      throw new HttpError(400, "Add at least one model or 3MF profile");
    }

    const project = await db.project.create({
      data: {
        ...projectDataFields(data),
        ownerId: auth.userId,
        tags: { connectOrCreate: tagsWrite(data.tags) },
      },
    });
    try {
      await addSourceFiles(db, storage, project.id, checked);
      await addProfiles(db, storage, project.id, checkedProfiles);
    } catch (error) {
      await deleteProject(db, storage, project.id);
      throw error;
    }

    const body: ProjectResponse = {
      project: toProjectDto(await loadProject(db, project.id)),
    };
    res.status(201).json(body);
  });

  router.get("/:id", async (req, res) => {
    const project = await loadProject(db, req.params.id);
    const body: ProjectResponse = { project: toProjectDto(project) };
    res.json(body);
  });

  router.use(
    "/:id/profiles",
    profilesRouter({ db, storage, maxUploadSizeBytes }),
  );

  router.use("/:id/photos", projectPhotosRouter({ db, storage }));

  router.get("/:id/related", async (req, res) => {
    const project = await db.project.findFirst({
      where: { id: req.params.id, ...LIVE },
      select: { id: true, categoryId: true },
    });
    if (!project) throw new HttpError(404, "Project not found");
    const body: RelatedProjectsResponse = {
      projects: await relatedProjects(db, project),
    };
    res.json(body);
  });

  router.patch("/:id", requireAuth, async (req, res) => {
    const project = await loadEditableProject(db, req.params.id, req.auth);
    const data = projectInputSchema.parse(req.body);
    await requireCategory(db, data.categoryId);

    await db.project.update({
      where: { id: project.id },
      data: {
        ...projectDataFields(data),
        tags: { set: [], connectOrCreate: tagsWrite(data.tags) },
      },
    });
    const body: ProjectResponse = {
      project: toProjectDto(await loadProject(db, project.id)),
    };
    res.json(body);
  });

  router.delete("/:id", requireAuth, async (req, res) => {
    const project = await loadEditableProject(db, req.params.id, req.auth);
    await trashProject(db, project.id);
    res.status(204).end();
  });

  // Add new source files to an existing project.
  router.post(
    "/:id/sources",
    requireAuth,
    canUpload,
    uploadMany,
    async (req, res) => {
      const project = await loadEditableProject(db, req.params.id, req.auth);
      const files = uploadedFiles(req);
      if (files.length === 0) throw new HttpError(400, "Add at least one file");

      const existing = new Set(project.sourceFiles.map((f) => f.labelKey));
      const { sources, profiles } = splitUploads(files);
      if (profiles.length > 0) {
        throw new HttpError(400, "Add 3MF files as profiles");
      }
      const checked = await checkNewSourceFiles(sources, existing);
      await addSourceFiles(db, storage, project.id, checked);

      const body: ProjectResponse = {
        project: toProjectDto(await loadProject(db, project.id)),
      };
      res.status(201).json(body);
    },
  );

  // Rename a source file or document. Every version downloads under the new
  // name; each keeps the filename it was uploaded with.
  router.patch("/:id/sources/:fileId", requireAuth, async (req, res) => {
    const project = await loadEditableProject(db, req.params.id, req.auth);
    const file = project.sourceFiles.find((f) => f.id === req.params.fileId);
    if (!file) throw new HttpError(404, "File not found");

    const { name } = sourceFileRenameSchema.parse(req.body);
    const label = renamedLabel(file.label, name);
    const key = labelKey(label);
    const taken = `This project already has a file named "${label}"`;
    if (
      project.sourceFiles.some((f) => f.id !== file.id && f.labelKey === key)
    ) {
      throw new HttpError(409, taken);
    }
    try {
      await db.sourceFile.update({
        where: { id: file.id },
        data: { label, labelKey: key },
      });
    } catch (error) {
      // Another request took the name between the check and the update.
      if (isUniqueViolation(error)) throw new HttpError(409, taken);
      throw error;
    }

    const body: ProjectResponse = {
      project: toProjectDto(await loadProject(db, project.id)),
    };
    res.json(body);
  });

  router.delete("/:id/sources/:fileId", requireAuth, async (req, res) => {
    const project = await loadEditableProject(db, req.params.id, req.auth);
    const file = project.sourceFiles.find((f) => f.id === req.params.fileId);
    if (!file) throw new HttpError(404, "File not found");
    if (!isDocumentKind(file.kind) && fileCount(project) <= 1) {
      throw new HttpError(
        400,
        "A project needs at least one file. Delete the project instead.",
      );
    }
    await db.sourceFile.delete({ where: { id: file.id } });
    await storage.removeSourceFile(project.id, file.id);
    res.status(204).end();
  });

  // Upload a new version of a source file.
  router.post(
    "/:id/sources/:fileId/versions",
    requireAuth,
    canUpload,
    uploadOne,
    async (req, res) => {
      const project = await loadEditableProject(db, req.params.id, req.auth);
      const file = project.sourceFiles.find((f) => f.id === req.params.fileId);
      if (!file) throw new HttpError(404, "File not found");

      const [upload] = uploadedFiles(req);
      if (!upload) throw new HttpError(400, "Choose a file to upload");
      const notes = versionNotesSchema.parse(
        (req.body as { notes?: unknown }).notes ?? undefined,
      );

      const kind = sourceKindFor(upload.originalFilename);
      if (!kind || kind !== file.kind) {
        throw new HttpError(
          400,
          `A new version must be the same file type (${file.kind.toUpperCase()})`,
        );
      }
      const inspected = await inspectSourceFile(
        upload.tempPath,
        kind,
        upload.size,
      );
      if (!inspected) {
        throw new HttpError(
          400,
          `${upload.originalFilename}: not a valid ${file.kind.toUpperCase()} file`,
        );
      }

      const latest = file.versions[0]?.version ?? 0;
      const nextVersion = latest + 1;
      let versionId: string;
      try {
        versionId = (
          await db.sourceFileVersion.create({
            data: {
              sourceFileId: file.id,
              version: nextVersion,
              originalFilename: upload.originalFilename,
              sizeBytes: upload.size,
              notes,
              ...inspected.stats,
            },
          })
        ).id;
      } catch (error) {
        if (isUniqueViolation(error)) {
          throw new HttpError(
            409,
            "Another version was just uploaded. Try again.",
          );
        }
        throw error;
      }

      try {
        await storage.moveIn(
          upload.tempPath,
          storage.sourceVersionPath(
            project.id,
            file.id,
            nextVersion,
            file.kind,
          ),
        );
      } catch (error) {
        await db.sourceFileVersion.delete({ where: { id: versionId } });
        throw error;
      }

      const body: ProjectResponse = {
        project: toProjectDto(await loadProject(db, project.id)),
      };
      res.status(201).json(body);
    },
  );

  // Only the latest version can be deleted, so version numbers never have gaps.
  router.delete(
    "/:id/sources/:fileId/versions/:versionId",
    requireAuth,
    async (req, res) => {
      const project = await loadEditableProject(db, req.params.id, req.auth);
      const file = project.sourceFiles.find((f) => f.id === req.params.fileId);
      const version = file?.versions.find((v) => v.id === req.params.versionId);
      if (!file || !version) throw new HttpError(404, "Version not found");
      if (version.version !== file.versions[0]?.version) {
        throw new HttpError(400, "Only the latest version can be deleted");
      }

      if (file.versions.length === 1) {
        // Deleting the only version removes the file itself.
        if (!isDocumentKind(file.kind) && fileCount(project) <= 1) {
          throw new HttpError(
            400,
            "A project needs at least one file. Delete the project instead.",
          );
        }
        await db.sourceFile.delete({ where: { id: file.id } });
        await storage.removeSourceFile(project.id, file.id);
      } else {
        await db.sourceFileVersion.delete({ where: { id: version.id } });
        // The number is reused by the next upload, so its thumbnail must go too.
        await storage.removeFile(
          storage.sourceVersionPath(
            project.id,
            file.id,
            version.version,
            file.kind,
          ),
        );
        await storage.removeFile(
          storage.sourceThumbnailPath(project.id, file.id, version.version),
        );
      }
      res.status(204).end();
    },
  );

  // Latest version of every file, streamed as a ZIP.
  router.get("/:id/download", async (req, res) => {
    const project = await loadProject(db, req.params.id);
    const zip = new yazl.ZipFile();
    // Different labels can sanitize to the same filename.
    const taken = new Set<string>();
    const entries: {
      path: string;
      name: string;
      label: string;
      compress: boolean;
    }[] = [];
    const addEntry = (
      path: string,
      folder: string,
      label: string,
      version: number,
      compress = true,
    ) =>
      entries.push({
        path,
        name: uniqueFilename(
          `${folder}/${versionDownloadFilename(label, version)}`,
          taken,
        ),
        label: `${label} v${version}`,
        compress,
      });
    for (const file of project.sourceFiles) {
      const latest = file.versions[0];
      if (!latest) continue;
      addEntry(
        storage.sourceVersionPath(
          project.id,
          file.id,
          latest.version,
          file.kind,
        ),
        isDocumentKind(file.kind) ? "documents" : "sources",
        file.label,
        latest.version,
      );
    }
    for (const profile of project.profiles) {
      const latest = profile.versions[0];
      if (!latest) continue;
      addEntry(
        storage.profileVersionPath(project.id, profile.id, latest.version),
        "profiles",
        `${profile.name}.3mf`,
        latest.version,
        // A 3MF is a ZIP already.
        false,
      );
    }

    // Checked before anything is sent, so the client gets a real error.
    for (const entry of entries) {
      if (!(await isFile(entry.path))) {
        throw new HttpError(
          500,
          `${entry.label} is missing from the server. If it was just uploaded, try again in a moment.`,
        );
      }
    }

    // A file can still vanish or be unreadable while streaming. yazl reports
    // that on the ZipFile, and unhandled it would take the server down.
    zip.on("error", (error: Error) => res.destroy(error));
    for (const entry of entries) {
      zip.addFile(entry.path, entry.name, { compress: entry.compress });
    }
    zip.end();

    res.attachment(`${safeFilenamePart(project.title)}.zip`);
    res.type("application/zip");
    zip.outputStream.pipe(res);
  });

  return router;
}

export function filesRouter({
  db,
  storage,
}: Pick<ProjectRouteOptions, "db" | "storage">): Router {
  const router = Router();

  async function requireVersion(id: unknown): Promise<StoredVersion> {
    const versionId = z.string().min(1).parse(id);
    const version = await findStoredVersion(db, storage, versionId);
    if (!version) throw new HttpError(404, "File not found");
    return version;
  }

  // Paths are built from database IDs, never user input, so a data folder
  // inside a dot directory (e.g. ~/.print-archive) must still be served.
  const sendOptions = { dotfiles: "allow" } as const;

  // The optional trailing filename is ignored. It exists for "Open in
  // slicer" links: slicers name the downloaded file after the URL's last
  // path segment, so the URL has to end in "<name>.3mf".
  router.get("/:versionId/download{/:filename}", async (req, res, next) => {
    const version = await requireVersion(req.params.versionId);
    // Images of a trashed project are still served (the trash page shows
    // them); its models are not.
    if (version.trashed) throw new HttpError(404, "File not found");
    res.download(
      version.filePath,
      version.downloadFilename,
      sendOptions,
      (error) => {
        if (error && !res.headersSent)
          next(new HttpError(404, "File not found"));
      },
    );
  });

  // Thumbnail URLs carry ?t=<updatedAt>, so a given URL never changes.
  router.get("/:versionId/thumb.png", async (req, res, next) => {
    const version = await requireVersion(req.params.versionId);
    if (!version.thumbnailUpdatedAt) {
      throw new HttpError(404, "Thumbnail not found");
    }
    // Set through sendFile, not setHeader, so a missing file's 404 isn't cached.
    const caching = req.query.t
      ? IMMUTABLE_FILE
      : { headers: { "Cache-Control": "no-cache" } };
    const options = { ...sendOptions, ...caching };
    res.sendFile(version.thumbnailPath, options, (error) => {
      if (error && !res.headersSent)
        next(new HttpError(404, "Thumbnail not found"));
    });
  });

  // Copied from the 3MF once per version ID, so a URL never changes.
  router.get("/:versionId/plates/:plate.png", async (req, res, next) => {
    const version = await requireVersion(req.params.versionId);
    const path = version.plateImagePath(Number(req.params.plate));
    if (!path) throw new HttpError(404, "Image not found");
    res.sendFile(path, { ...sendOptions, ...IMMUTABLE_FILE }, (error) => {
      if (error && !res.headersSent)
        next(new HttpError(404, "Image not found"));
    });
  });

  // The uploader's browser renders the snapshot and stores it here. The owner
  // or admin can also regenerate it later. Anonymous visitors never write.
  router.put(
    "/:versionId/thumbnail",
    requireAuth,
    express.raw({ type: "image/png", limit: THUMBNAIL_MAX_BYTES }),
    async (req, res) => {
      const version = await requireVersion(req.params.versionId);
      if (version.trashed) throw new HttpError(404, "File not found");
      if (!canEdit(version, req.auth)) {
        throw new HttpError(
          403,
          "Only the owner or the admin can change this project",
        );
      }
      if (!version.viewable) {
        throw new HttpError(400, "Only STL and 3MF files have thumbnails");
      }
      const data: unknown = req.body;
      if (!Buffer.isBuffer(data) || !isAcceptablePng(data)) {
        throw new HttpError(
          400,
          `Thumbnails must be PNG images up to ${THUMBNAIL_MAX_DIMENSION}px`,
        );
      }

      await storeBuffer(storage, version.thumbnailPath, data);
      if (!(await touchThumbnail(db, version))) {
        // The version was deleted meanwhile; don't leave the image behind.
        await storage.removeFile(version.thumbnailPath);
        throw new HttpError(404, "File not found");
      }

      const body: ProjectResponse = {
        project: toProjectDto(await loadProject(db, version.projectId)),
      };
      res.json(body);
    },
  );

  return router;
}

/** Users who own at least one project (for the owner filter). Public. */
export function ownersRouter(db: Database): Router {
  const router = Router();
  router.get("/", async (_req, res) => {
    const owners = await db.user.findMany({
      where: { projects: { some: LIVE } },
      orderBy: { usernameKey: "asc" },
      select: {
        id: true,
        username: true,
        _count: { select: { projects: { where: LIVE } } },
      },
    });
    const body: OwnerListResponse = ownerListResponseSchema.parse({
      owners: owners.map((o) => ({
        id: o.id,
        username: o.username,
        projectCount: o._count.projects,
      })),
    });
    res.json(body);
  });
  return router;
}
