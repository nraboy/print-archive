import { z } from "zod";
import { descriptionSchema, projectSummarySchema, TITLE_MAX } from "./projects";

export const collectionNameSchema = z
  .string()
  .trim()
  .min(1, "Name is required")
  .max(TITLE_MAX, `Name must be at most ${TITLE_MAX} characters`);

export const collectionInputSchema = z.object({
  name: collectionNameSchema,
  description: descriptionSchema.default(""),
});
export type CollectionInput = z.input<typeof collectionInputSchema>;

/** A collection as listed (no projects). */
export const collectionSummarySchema = z.object({
  id: z.string(),
  name: z.string(),
  description: z.string(),
  projectCount: z.number().int(),
  /** Thumbnail of a random project in the collection, if any has one. */
  coverUrl: z.string().nullable(),
  createdAt: z.iso.datetime(),
  /** Set when the list was asked about a project (GET ?projectId=). */
  containsProject: z.boolean().optional(),
});
export type CollectionSummary = z.infer<typeof collectionSummarySchema>;

export const collectionListResponseSchema = z.object({
  collections: z.array(collectionSummarySchema),
});
export type CollectionListResponse = z.infer<
  typeof collectionListResponseSchema
>;

export const collectionSchema = collectionSummarySchema.extend({
  /** Most recently added first. */
  projects: z.array(projectSummarySchema.extend({ addedAt: z.iso.datetime() })),
});
export type Collection = z.infer<typeof collectionSchema>;

export const collectionResponseSchema = z.object({
  collection: collectionSchema,
});
export type CollectionResponse = z.infer<typeof collectionResponseSchema>;
