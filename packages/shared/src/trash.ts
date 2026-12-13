import { z } from "zod";
import { projectSummarySchema } from "./projects";

export const trashedProjectSchema = projectSummarySchema.extend({
  trashedAt: z.iso.datetime(),
  /** Every version of every file, plus photos. */
  bytes: z.number().int(),
});
export type TrashedProject = z.infer<typeof trashedProjectSchema>;

/** One user's trash, or everyone's for the admin. Newest trashed first. */
export const trashListResponseSchema = z.object({
  projects: z.array(trashedProjectSchema),
  totalBytes: z.number().int(),
});
export type TrashList = z.infer<typeof trashListResponseSchema>;
