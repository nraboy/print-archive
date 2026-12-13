import { z } from "zod";
import { projectSummarySchema, SOURCE_FILE_KINDS } from "./projects";

export const DASHBOARD_PROJECTS_LIMIT = 5;
export const DASHBOARD_LIST_LIMIT = 6;

/** The signed-in user's own numbers and shortcuts. */
export const dashboardSchema = z.object({
  projects: z.number().int(),
  /** Logical files: source files plus profiles. */
  files: z.number().int(),
  /** Every stored version of every file, without thumbnails. */
  storageBytes: z.number().int(),
  collections: z.number().int(),
  newestProjects: z.array(projectSummarySchema),
  /** The newest versions in the user's projects, of any file. */
  latestUploads: z.array(
    z.object({
      versionId: z.string(),
      /** The source file's label or the profile's name. */
      name: z.string(),
      kind: z.enum([...SOURCE_FILE_KINDS, "3mf"]),
      version: z.number().int(),
      createdAt: z.iso.datetime(),
      project: z.object({ id: z.string(), title: z.string() }),
    }),
  ),
  largestProjects: z.array(
    z.object({
      id: z.string(),
      title: z.string(),
      /** All versions of all of its files. */
      bytes: z.number().int(),
    }),
  ),
  /** Latest additions to any of the user's collections, each project once. */
  recentlySaved: z.array(projectSummarySchema),
});
export type Dashboard = z.infer<typeof dashboardSchema>;
