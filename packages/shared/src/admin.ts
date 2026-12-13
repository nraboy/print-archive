import { z } from "zod";
import { projectOwnerSchema } from "./projects";

export const LARGEST_PROJECTS_LIMIT = 10;

export const adminStatsSchema = z.object({
  projects: z.number().int(),
  users: z.number().int(),
  /** Logical files: source files plus profiles. */
  files: z.number().int(),
  /** Every stored version of every file. */
  fileVersions: z.number().int(),
  /** Bytes on the files volume (models and thumbnails). */
  storageBytes: z.number().int(),
  /** Projects in the trash, not counted above except in storageBytes. */
  trash: z.object({ projects: z.number().int(), bytes: z.number().int() }),
  largestProjects: z.array(
    z.object({
      id: z.string(),
      title: z.string(),
      owner: projectOwnerSchema,
      /** All versions of all of its files. */
      bytes: z.number().int(),
    }),
  ),
});
export type AdminStats = z.infer<typeof adminStatsSchema>;

/** What "Check library" found where the database and the files disagree. */
export const libraryCheckSchema = z.object({
  /** Records whose file is not on disk. */
  missing: z.array(
    z.object({
      project: z.object({
        id: z.string(),
        title: z.string(),
        /** In the trash, so it has no page to link to. */
        trashed: z.boolean(),
      }),
      /** E.g. "organizer.stl v2". */
      item: z.string(),
    }),
  ),
  /** Files and folders no record points to; paths are within the files volume. */
  untracked: z.array(
    z.object({
      path: z.string(),
      folder: z.boolean(),
      bytes: z.number().int(),
    }),
  ),
  /** Copies that were interrupted; safe to delete. */
  partials: z.array(z.object({ path: z.string(), bytes: z.number().int() })),
});
export type LibraryCheck = z.infer<typeof libraryCheckSchema>;

export const deletedPartialsSchema = z.object({
  deleted: z.number().int(),
});
