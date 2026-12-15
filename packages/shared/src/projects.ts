import { z } from "zod";
import { licenseIdSchema } from "./licenses";
import { gcodeStatsSchema } from "./gcode";
import { DESCRIPTION_MAX } from "./limits";
import { photoSchema } from "./photos";
import { threeMfInfoSchema } from "./threemf";

export const TITLE_MAX = 100;
export const DESIGNER_MAX = 100;
export const TAG_MAX_LENGTH = 25;
export const TAGS_PER_PROJECT = 5;
export const MAX_FILES_PER_UPLOAD = 5;

/** Files at the project level: models and CAD sources, plus PDF documents. */
export const SOURCE_FILE_KINDS = [
  "stl",
  "fcstd",
  "blend",
  "step",
  "pdf",
] as const;
export type SourceFileKind = (typeof SOURCE_FILE_KINDS)[number];
export const SOURCE_FILE_EXTENSIONS: Record<string, SourceFileKind> = {
  ".stl": "stl",
  ".fcstd": "fcstd",
  ".blend": "blend",
  ".step": "step",
  ".stp": "step",
  ".pdf": "pdf",
};

/** Listed as documents, not models; never a project's required file. */
export function isDocumentKind(kind: string): boolean {
  return kind === "pdf";
}

/** Every extension of a kind, comma-separated as a file input's `accept`. */
export function sourceExtensionsFor(kind: SourceFileKind): string {
  return Object.entries(SOURCE_FILE_EXTENSIONS)
    .filter(([, value]) => value === kind)
    .map(([extension]) => extension)
    .join(",");
}

/** Characters Windows, macOS or Linux refuse in filenames. */
// eslint-disable-next-line no-control-regex
export const INVALID_FILENAME_CHARACTERS = /[<>:"/\\|?*\u0000-\u001f]/;

/** Longest name (without extension) a source file can be renamed to. */
export const FILE_NAME_MAX = 200;

/**
 * Splits a label into its name and extension ("base.stl" → "base", ".stl").
 * Not path.extname: it must behave the same in the browser, and a profile
 * name may contain slashes.
 */
export function splitFilename(label: string): {
  stem: string;
  extension: string;
} {
  const extension = /\.[^./\\]+$/.exec(label)?.[0] ?? "";
  return { stem: label.slice(0, label.length - extension.length), extension };
}

/** Renaming a source file or document: the name only, as its extension never changes. */
export const sourceFileRenameSchema = z.object({
  name: z
    .string()
    .trim()
    .min(1, "Name is required")
    .max(FILE_NAME_MAX, `Name must be at most ${FILE_NAME_MAX} characters`)
    .refine(
      (name) => !INVALID_FILENAME_CHARACTERS.test(name),
      "Names can't contain < > : \" / \\ | ? *",
    ),
});
export type SourceFileRename = z.input<typeof sourceFileRenameSchema>;

/** Letters, numbers and spaces; stored lowercase with single spaces. */
export const tagSchema = z
  .string()
  .trim()
  .min(1, "Tags can't be empty")
  .max(TAG_MAX_LENGTH, `Tags must be at most ${TAG_MAX_LENGTH} characters`)
  .regex(/^[A-Za-z0-9 ]+$/, "Tags may only contain letters, numbers and spaces")
  .transform((tag) => tag.toLowerCase().replace(/\s+/g, " "));

export const tagsSchema = z
  .array(tagSchema)
  .transform((tags) => [...new Set(tags)])
  .pipe(
    z
      .array(z.string())
      .max(TAGS_PER_PROJECT, `At most ${TAGS_PER_PROJECT} tags per project`),
  );

export const titleSchema = z
  .string()
  .trim()
  .min(1, "Title is required")
  .max(TITLE_MAX, `Title must be at most ${TITLE_MAX} characters`);

/** Multipart forms send newlines as CRLF, which would count twice. */
const multilineText = z
  .string()
  .overwrite((value) => value.replace(/\r\n/g, "\n"));

export const descriptionSchema = multilineText.max(
  DESCRIPTION_MAX,
  `Description must be at most ${DESCRIPTION_MAX.toLocaleString("en-US")} characters`,
);

/** Empty input becomes null so optional fields can be cleared. */
function optionalText(schema: z.ZodType<string, string>) {
  return z
    .string()
    .trim()
    .nullish()
    .transform((value) => (value ? value : null))
    .pipe(schema.nullable());
}

export const projectInputSchema = z.object({
  title: titleSchema,
  description: descriptionSchema.default(""),
  categoryId: z.string().min(1, "Category is required"),
  tags: tagsSchema.default([]),
  sourceUrl: optionalText(
    z.url({
      protocol: /^https?$/,
      error: "Source URL must start with http:// or https://",
    }),
  ),
  designer: optionalText(
    z
      .string()
      .max(DESIGNER_MAX, `Designer must be at most ${DESIGNER_MAX} characters`),
  ),
  license: licenseIdSchema.default("none"),
});
export type ProjectInput = z.input<typeof projectInputSchema>;
export type ProjectData = z.output<typeof projectInputSchema>;

export const PROFILE_EXTENSION = ".3mf";
/** Metadata-only uploads; never stored, never a profile. */
export const GCODE_3MF_EXTENSION = ".gcode.3mf";

export function isGcodeThreeMfFilename(name: string): boolean {
  return name.toLowerCase().endsWith(GCODE_3MF_EXTENSION);
}

export function isProfileFilename(name: string): boolean {
  const lower = name.toLowerCase();
  return (
    lower.endsWith(PROFILE_EXTENSION) && !lower.endsWith(GCODE_3MF_EXTENSION)
  );
}

export const profileNameSchema = z
  .string()
  .trim()
  .min(1, "Profile name is required")
  .max(TITLE_MAX, `Profile name must be at most ${TITLE_MAX} characters`);

/** Editing a profile's displayed name and description. */
export const profileInputSchema = z.object({
  name: profileNameSchema,
  description: descriptionSchema.default(""),
});
export type ProfileInput = z.input<typeof profileInputSchema>;

/**
 * Name/description chosen in the browser for a new profile. Omitted fields
 * fall back to what the 3MF says.
 */
export const newProfileFieldsSchema = z.object({
  name: profileNameSchema.optional(),
  description: descriptionSchema.optional(),
});

/** Creating a project: metadata plus names for any 3MFs (matched by filename). */
export const createProjectSchema = projectInputSchema.extend({
  profiles: z
    .array(newProfileFieldsSchema.extend({ filename: z.string() }))
    .max(MAX_FILES_PER_UPLOAD)
    .default([]),
});
export type CreateProjectInput = z.input<typeof createProjectSchema>;

export const versionNotesSchema = multilineText
  .max(DESCRIPTION_MAX, "Notes are too long")
  .optional()
  .transform((notes) => (notes?.trim() ? notes.trim() : null));

/** Geometry parsed from an STL at upload. Sizes are in millimetres. */
export const stlStatsSchema = z.object({
  triangleCount: z.number().int(),
  sizeX: z.number(),
  sizeY: z.number(),
  sizeZ: z.number(),
});
export type StlStats = z.infer<typeof stlStatsSchema>;

/** Largest accepted thumbnail upload, and its maximum width/height. */
export const THUMBNAIL_MAX_BYTES = 2 * 1024 * 1024;
export const THUMBNAIL_MAX_DIMENSION = 2048;

export const sourceFileVersionSchema = z.object({
  id: z.string(),
  version: z.number().int(),
  originalFilename: z.string(),
  sizeBytes: z.number().int(),
  notes: z.string().nullable(),
  createdAt: z.iso.datetime(),
  downloadUrl: z.string(),
  /** Filename the browser saves: `<label>_v<N>.<ext>`. */
  downloadFilename: z.string(),
  /** STL only; null for other kinds. */
  stats: stlStatsSchema.nullable(),
  /** Cache-busted snapshot URL, or null when there's no thumbnail yet. */
  thumbnailUrl: z.string().nullable(),
});
export type SourceFileVersion = z.infer<typeof sourceFileVersionSchema>;

export const sourceFileSchema = z.object({
  id: z.string(),
  /** The file's name: its v1 filename until renamed; the same across versions. */
  label: z.string(),
  kind: z.enum(SOURCE_FILE_KINDS),
  createdAt: z.iso.datetime(),
  /** Newest first; the first entry is the latest version. */
  versions: z.array(sourceFileVersionSchema),
});
export type SourceFile = z.infer<typeof sourceFileSchema>;

export const profileVersionSchema = z.object({
  id: z.string(),
  version: z.number().int(),
  originalFilename: z.string(),
  sizeBytes: z.number().int(),
  notes: z.string().nullable(),
  createdAt: z.iso.datetime(),
  downloadUrl: z.string(),
  /** `<profile name>_v<N>.3mf` */
  downloadFilename: z.string(),
  /** The first plate's image, from the 3MF or rendered. */
  thumbnailUrl: z.string().nullable(),
  /** The thumbnail is the 3MF's own image, so there's nothing to render. */
  thumbnailFromFile: z.boolean(),
  /** The 3MF's images of the later plates; some or all may be missing. */
  plateImages: z.array(z.object({ plate: z.number().int(), url: z.string() })),
  /** As parsed at upload; never changed by edits. */
  info: threeMfInfoSchema,
  /** From a matching gcode.3mf, if one was uploaded for this version. */
  gcode: gcodeStatsSchema.nullable(),
});
export type ProfileVersion = z.infer<typeof profileVersionSchema>;

export const profileSchema = z.object({
  id: z.string(),
  name: z.string(),
  description: z.string(),
  isDefault: z.boolean(),
  createdAt: z.iso.datetime(),
  /** Shown instead of the render in the profile list. */
  photo: photoSchema.nullable(),
  /** Newest first; the first entry is the latest version. */
  versions: z.array(profileVersionSchema),
});
export type Profile = z.infer<typeof profileSchema>;

export const projectOwnerSchema = z.object({
  id: z.string(),
  username: z.string(),
});

export const projectSchema = z.object({
  id: z.string(),
  title: z.string(),
  description: z.string(),
  category: z.object({ id: z.string(), name: z.string() }),
  tags: z.array(z.string()),
  sourceUrl: z.string().nullable(),
  designer: z.string().nullable(),
  license: licenseIdSchema,
  owner: projectOwnerSchema,
  createdAt: z.iso.datetime(),
  updatedAt: z.iso.datetime(),
  sourceFiles: z.array(sourceFileSchema),
  /** Default profile first, then alphabetical by name. */
  profiles: z.array(profileSchema),
  /** The project's own photos, cover first. */
  photos: z.array(photoSchema),
  /** Computed project image, a photo or a render (see docs/frontend.md → 3D Viewing and Thumbnails); null = placeholder. */
  thumbnailUrl: z.string().nullable(),
});
export type Project = z.infer<typeof projectSchema>;

export const projectResponseSchema = z.object({ project: projectSchema });
export type ProjectResponse = z.infer<typeof projectResponseSchema>;

export const projectSummarySchema = z.object({
  id: z.string(),
  title: z.string(),
  designer: z.string().nullable(),
  owner: projectOwnerSchema,
  createdAt: z.iso.datetime(),
  thumbnailUrl: z.string().nullable(),
});
export type ProjectSummary = z.infer<typeof projectSummarySchema>;

export const PROJECTS_PAGE_SIZE = 24;
export const RELATED_PROJECTS_LIMIT = 8;
export const SEARCH_MAX_LENGTH = 100;

/** Query string for GET /api/projects. Empty values mean "no filter". */
export const projectListQuerySchema = z.object({
  q: z
    .string()
    .trim()
    .max(SEARCH_MAX_LENGTH, "Search is too long")
    .optional()
    .transform((q) => q || undefined),
  category: z
    .string()
    .trim()
    .optional()
    .transform((c) => c || undefined),
  /** Owner's username (case-insensitive). */
  owner: z
    .string()
    .trim()
    .optional()
    .transform((o) => o || undefined),
  /** Original designer, matched exactly (case-insensitive). */
  designer: z
    .string()
    .trim()
    .max(DESIGNER_MAX, "Designer is too long")
    .optional()
    .transform((d) => d || undefined),
  cursor: z.string().optional(),
  limit: z.coerce.number().int().min(1).max(100).default(PROJECTS_PAGE_SIZE),
});
export type ProjectListQuery = z.input<typeof projectListQuerySchema>;

export const projectListResponseSchema = z.object({
  projects: z.array(projectSummarySchema),
  /** Pass back as `cursor` for the next page; null on the last page. */
  nextCursor: z.string().nullable(),
});
export type ProjectListResponse = z.infer<typeof projectListResponseSchema>;

export const relatedProjectsResponseSchema = z.object({
  projects: z.array(projectSummarySchema),
});
export type RelatedProjectsResponse = z.infer<
  typeof relatedProjectsResponseSchema
>;

/** Users who own at least one project, for the owner filter. */
export const ownerListResponseSchema = z.object({
  owners: z.array(
    z.object({
      id: z.string(),
      username: z.string(),
      projectCount: z.number().int(),
    }),
  ),
});
export type OwnerListResponse = z.infer<typeof ownerListResponseSchema>;

/** What happens to a deleted user's projects. */
export const deleteUserProjectsSchema = z.enum(["absorb", "delete"]);
export type DeleteUserProjects = z.infer<typeof deleteUserProjectsSchema>;
