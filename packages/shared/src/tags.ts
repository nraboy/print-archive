import { z } from "zod";
import { tagSchema } from "./projects";

/** Most tags one merge accepts (keeps the SQL `IN` list bounded). */
export const TAG_MERGE_MAX = 100;

export const adminTagSchema = z.object({
  id: z.string(),
  name: z.string(),
  /** Projects not in the trash. */
  projectCount: z.number().int(),
  /** Trashed projects; they still count as using the tag. */
  trashedCount: z.number().int(),
});
export type AdminTag = z.infer<typeof adminTagSchema>;

export const adminTagListResponseSchema = z.object({
  tags: z.array(adminTagSchema),
});
export type AdminTagListResponse = z.infer<typeof adminTagListResponseSchema>;

export const adminTagResponseSchema = z.object({ tag: adminTagSchema });
export type AdminTagResponse = z.infer<typeof adminTagResponseSchema>;

/** Same rules as tagging a project: lowercased, spaces collapsed. */
export const tagRenameInputSchema = z.object({ name: tagSchema });
export type TagRenameInput = z.infer<typeof tagRenameInputSchema>;

export const tagMergeInputSchema = z
  .object({
    sourceIds: z
      .array(z.string().min(1))
      .min(1, "Choose tags to merge")
      .max(TAG_MERGE_MAX, `At most ${TAG_MERGE_MAX} tags at once`)
      .transform((ids) => [...new Set(ids)]),
    targetId: z.string().min(1),
  })
  .refine((input) => !input.sourceIds.includes(input.targetId), {
    message: "A tag can't be merged into itself",
    path: ["targetId"],
  });
export type TagMergeInput = z.infer<typeof tagMergeInputSchema>;

export const tagCleanupResponseSchema = z.object({ deleted: z.number().int() });
export type TagCleanupResponse = z.infer<typeof tagCleanupResponseSchema>;
