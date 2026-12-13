import { z } from "zod";

/** Where projects go by default, and when their category is deleted. */
export const UNCATEGORIZED_ID = "uncategorized";

/**
 * The categories every install starts with (inserted by the `0_init`
 * migration). They can't be renamed or deleted.
 */
export const BUILT_IN_CATEGORY_IDS: ReadonlySet<string> = new Set([
  UNCATEGORIZED_ID,
  "toys-games",
  "household",
  "tools",
  "3d-printing",
  "miniatures",
  "fashion",
  "art",
  "education",
]);

export const categoryNameSchema = z
  .string()
  .trim()
  .min(1, "Name is required")
  .max(100, "Name must be at most 100 characters");

export const categorySchema = z.object({
  id: z.string(),
  name: z.string(),
  /** True for the starter categories, "Uncategorized" included. */
  builtIn: z.boolean(),
  projectCount: z.number().int(),
});
export type Category = z.infer<typeof categorySchema>;

export const categoryListResponseSchema = z.object({
  categories: z.array(categorySchema),
});
export type CategoryListResponse = z.infer<typeof categoryListResponseSchema>;

export const categoryInputSchema = z.object({ name: categoryNameSchema });
export type CategoryInput = z.infer<typeof categoryInputSchema>;

export const categoryResponseSchema = z.object({ category: categorySchema });
