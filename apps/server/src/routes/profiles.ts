import { Router } from "express";
import {
  gcodeUploadQuerySchema,
  isGcodeThreeMfFilename,
  isProfileFilename,
  newProfileFieldsSchema,
  profileInputSchema,
  versionNotesSchema,
  type ProjectResponse,
} from "@print-archive/shared";
import { requireAuth } from "../auth/middleware";
import type { Database } from "../db";
import type { FileStorage } from "../files/storage";
import { uploadedFiles, uploadFiles } from "../files/uploads";
import { HttpError } from "../middleware/error-handler";
import { requireProjectEditor } from "../middleware/require-project-editor";
import { attachGcode } from "../services/gcode";
import {
  readPlateImages,
  tryExtractPlateImages,
} from "../services/plate-images";
import {
  addProfiles,
  checkNewProfiles,
  ensureDefaultProfile,
  inspectThreeMf,
  profileNameKey,
  setDefaultProfile,
} from "../services/profiles";
import {
  fileCount,
  isUniqueViolation,
  loadEditableProject,
  loadProject,
  toProjectDto,
  type ProjectWithRelations,
} from "../services/projects";

interface ProfileRouteOptions {
  db: Database;
  storage: FileStorage;
  maxUploadSizeBytes: number;
}

type Params = { id: string; profileId?: string; versionId?: string };

/** Mounted at /api/projects/:id/profiles. Every route needs owner or admin. */
export function profilesRouter({
  db,
  storage,
  maxUploadSizeBytes,
}: ProfileRouteOptions): Router {
  const router = Router({ mergeParams: true });
  const canUpload = requireProjectEditor(db);
  const uploadOne = uploadFiles(storage, maxUploadSizeBytes, {
    field: "file",
    maxCount: 1,
  });

  async function respond(
    res: Parameters<Parameters<Router["get"]>[1]>[1],
    projectId: string,
    status = 200,
  ) {
    const body: ProjectResponse = {
      project: toProjectDto(await loadProject(db, projectId)),
    };
    res.status(status).json(body);
  }

  function findProfile(
    project: ProjectWithRelations,
    profileId: string | undefined,
  ) {
    const profile = project.profiles.find((p) => p.id === profileId);
    if (!profile) throw new HttpError(404, "Profile not found");
    return profile;
  }

  /** Text fields arrive as strings in multipart; empty means "use the 3MF's". */
  function multipartText(value: unknown): string | undefined {
    return typeof value === "string" && value.trim() !== "" ? value : undefined;
  }

  // Add a profile from one 3MF. Name/description default to the 3MF's.
  router.post("/", requireAuth, canUpload, uploadOne, async (req, res) => {
    const { id } = req.params as Params;
    const project = await loadEditableProject(db, id, req.auth);
    const [file] = uploadedFiles(req);
    if (!file) throw new HttpError(400, "Choose a 3MF file");
    if (!isProfileFilename(file.originalFilename)) {
      throw new HttpError(400, "Profiles must be 3MF files");
    }
    const body = req.body as Record<string, unknown>;
    const fields = newProfileFieldsSchema.parse({
      name: multipartText(body.name),
      // An empty description is a choice (erased the prefill), not "unset".
      description:
        typeof body.description === "string" ? body.description : undefined,
    });
    const checked = await checkNewProfiles(
      [{ file, ...fields }],
      new Set(project.profiles.map((p) => p.nameKey)),
    );
    try {
      await addProfiles(db, storage, project.id, checked);
    } catch (error) {
      if (isUniqueViolation(error)) {
        throw new HttpError(
          409,
          "A profile with that name already exists in this project",
        );
      }
      throw error;
    }
    await respond(res, project.id, 201);
  });

  // Change the displayed name/description. Parsed data is never touched.
  router.patch("/:profileId", requireAuth, async (req, res) => {
    const { id, profileId } = req.params as Params;
    const project = await loadEditableProject(db, id, req.auth);
    const profile = findProfile(project, profileId);
    const data = profileInputSchema.parse(req.body);
    const nameKey = profileNameKey(data.name);
    if (
      project.profiles.some((p) => p.id !== profile.id && p.nameKey === nameKey)
    ) {
      throw new HttpError(
        409,
        `A profile named "${data.name}" already exists in this project`,
      );
    }
    await db.profile.update({
      where: { id: profile.id },
      data: { name: data.name, nameKey, description: data.description },
    });
    await respond(res, project.id);
  });

  router.post("/:profileId/default", requireAuth, async (req, res) => {
    const { id, profileId } = req.params as Params;
    const project = await loadEditableProject(db, id, req.auth);
    const profile = findProfile(project, profileId);
    await setDefaultProfile(db, project.id, profile.id);
    await respond(res, project.id);
  });

  router.delete("/:profileId", requireAuth, async (req, res) => {
    const { id, profileId } = req.params as Params;
    const project = await loadEditableProject(db, id, req.auth);
    const profile = findProfile(project, profileId);
    if (fileCount(project) <= 1) {
      throw new HttpError(
        400,
        "A project needs at least one file. Delete the project instead.",
      );
    }
    await db.profile.delete({ where: { id: profile.id } });
    await storage.removeProfile(project.id, profile.id);
    await ensureDefaultProfile(db, project.id);
    res.status(204).end();
  });

  // New version: must be a 3MF. Name and description stay as they are.
  router.post(
    "/:profileId/versions",
    requireAuth,
    canUpload,
    uploadOne,
    async (req, res) => {
      const { id, profileId } = req.params as Params;
      const project = await loadEditableProject(db, id, req.auth);
      const profile = findProfile(project, profileId);
      const [file] = uploadedFiles(req);
      if (!file) throw new HttpError(400, "Choose a file to upload");
      const notes = versionNotesSchema.parse(
        (req.body as { notes?: unknown }).notes ?? undefined,
      );
      if (!isProfileFilename(file.originalFilename)) {
        throw new HttpError(
          400,
          "A new version must be the same file type (3MF)",
        );
      }
      const info = await inspectThreeMf(file);

      const nextVersion = (profile.versions[0]?.version ?? 0) + 1;
      let versionId: string;
      try {
        versionId = (
          await db.profileVersion.create({
            data: {
              profileId: profile.id,
              version: nextVersion,
              originalFilename: file.originalFilename,
              sizeBytes: file.size,
              notes,
              info: JSON.stringify(info),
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
          file.tempPath,
          storage.profileVersionPath(project.id, profile.id, nextVersion),
        );
      } catch (error) {
        await db.profileVersion.delete({ where: { id: versionId } });
        throw error;
      }
      await tryExtractPlateImages(db, storage, versionId);
      await respond(res, project.id, 201);
    },
  );

  // Only the latest version can be deleted, so version numbers never have gaps.
  router.delete(
    "/:profileId/versions/:versionId",
    requireAuth,
    async (req, res) => {
      const { id, profileId, versionId } = req.params as Params;
      const project = await loadEditableProject(db, id, req.auth);
      const profile = findProfile(project, profileId);
      const version = profile.versions.find((v) => v.id === versionId);
      if (!version) throw new HttpError(404, "Version not found");
      if (version.version !== profile.versions[0]?.version) {
        throw new HttpError(400, "Only the latest version can be deleted");
      }

      if (profile.versions.length === 1) {
        // Deleting the only version removes the profile itself.
        if (fileCount(project) <= 1) {
          throw new HttpError(
            400,
            "A project needs at least one file. Delete the project instead.",
          );
        }
        await db.profile.delete({ where: { id: profile.id } });
        await storage.removeProfile(project.id, profile.id);
        await ensureDefaultProfile(db, project.id);
      } else {
        await db.profileVersion.delete({ where: { id: version.id } });
        // The number is reused by the next upload, so its files must go too.
        await storage.removeFile(
          storage.profileVersionPath(project.id, profile.id, version.version),
        );
        await storage.removeFile(
          storage.profileThumbnailPath(project.id, profile.id, version.version),
        );
        for (const plate of readPlateImages(version.plateImages)) {
          await storage.removeFile(
            storage.profilePlatePath(
              project.id,
              profile.id,
              version.version,
              plate,
            ),
          );
        }
      }
      res.status(204).end();
    },
  );

  function findVersion(
    profile: ReturnType<typeof findProfile>,
    versionId: string | undefined,
  ) {
    const version = profile.versions.find((v) => v.id === versionId);
    if (!version) throw new HttpError(404, "Version not found");
    return version;
  }

  // Attach (or replace) a version's gcode.3mf data. Any version, not just
  // the latest. The gcode.3mf is parsed from the cache and never stored.
  router.put(
    "/:profileId/versions/:versionId/gcode",
    requireAuth,
    canUpload,
    uploadOne,
    async (req, res) => {
      const { id, profileId, versionId } = req.params as Params;
      const project = await loadEditableProject(db, id, req.auth);
      const profile = findProfile(project, profileId);
      const version = findVersion(profile, versionId);
      const [file] = uploadedFiles(req);
      if (!file) throw new HttpError(400, "Choose a gcode.3mf file");
      if (!isGcodeThreeMfFilename(file.originalFilename)) {
        throw new HttpError(
          400,
          "Upload a .gcode.3mf file (sliced and exported from Bambu Studio or OrcaSlicer)",
        );
      }
      const { force } = gcodeUploadQuerySchema.parse(req.query);
      await attachGcode(
        db,
        version,
        storage.profileVersionPath(project.id, profile.id, version.version),
        file,
        { force },
      );
      await respond(res, project.id);
    },
  );

  // Remove a version's gcode data, back to basic info.
  router.delete(
    "/:profileId/versions/:versionId/gcode",
    requireAuth,
    async (req, res) => {
      const { id, profileId, versionId } = req.params as Params;
      const project = await loadEditableProject(db, id, req.auth);
      const version = findVersion(findProfile(project, profileId), versionId);
      await db.profileVersion.update({
        where: { id: version.id },
        data: { gcode: null, gcodeAddedAt: null },
      });
      await respond(res, project.id);
    },
  );

  return router;
}
