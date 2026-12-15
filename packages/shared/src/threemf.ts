import { z } from "zod";
import { DESCRIPTION_MAX } from "./limits";

/** One filament slot configured in the 3MF. */
export const filamentSchema = z.object({
  type: z.string().nullable(),
  color: z.string().nullable(),
  vendor: z.string().nullable(),
  profile: z.string().nullable(),
});

export const settingSchema = z.object({
  key: z.string(),
  label: z.string(),
  value: z.string(),
});
export type Setting = z.infer<typeof settingSchema>;

export const plateSchema = z.object({
  /** 1-based plate number as the slicer shows it. */
  index: z.number().int(),
  name: z.string().nullable(),
  objects: z.array(
    z.object({
      name: z.string(),
      /** Per-object overrides of the print settings (e.g. layer_height). */
      overrides: z.array(z.object({ key: z.string(), value: z.string() })),
    }),
  ),
});
export type Plate = z.infer<typeof plateSchema>;

/**
 * Everything read from a 3MF at upload. Fields the file doesn't provide
 * (e.g. 3MFs from other slicers) are null or empty.
 */
export const threeMfInfoSchema = z.object({
  /** e.g. "BambuStudio-02.09.02.65" */
  application: z.string().nullable(),
  /** Pre-fill for the profile name / description. */
  title: z.string().nullable(),
  description: z.string().nullable(),
  printer: z.string().nullable(),
  nozzleDiameters: z.array(z.number()),
  filaments: z.array(filamentSchema),
  plates: z.array(plateSchema),
  settings: z.array(settingSchema),
});
export type ThreeMfInfo = z.infer<typeof threeMfInfoSchema>;

const unique = <T>(values: T[]) => [...new Set(values)];

/** "0.4mm" (or "0.4mm / 0.6mm" for mixed nozzles); null if unknown. */
export function nozzleLabel(info: ThreeMfInfo): string | null {
  const sizes = unique(info.nozzleDiameters);
  return sizes.length ? sizes.map((d) => `${d}mm`).join(" / ") : null;
}

/** "PLA" or "PLA + PETG"; null if unknown. */
export function filamentLabel(info: ThreeMfInfo): string | null {
  const types = unique(info.filaments.flatMap((f) => (f.type ? [f.type] : [])));
  return types.length ? types.join(" + ") : null;
}

// --- Reading the main model's metadata (server and browser share this) ---

const XML_ENTITIES: Record<string, string> = {
  amp: "&",
  lt: "<",
  gt: ">",
  quot: '"',
  apos: "'",
  nbsp: " ",
};

export function decodeEntities(text: string): string {
  return text.replace(
    /&(#x[0-9a-f]+|#\d+|[a-z]+);/gi,
    (match, code: string) => {
      if (code[1] === "x" || code[1] === "X") {
        return String.fromCodePoint(parseInt(code.slice(2), 16));
      }
      if (code.startsWith("#")) {
        return String.fromCodePoint(Number(code.slice(1)));
      }
      return XML_ENTITIES[code.toLowerCase()] ?? match;
    },
  );
}

/**
 * Bambu Studio stores descriptions as HTML, escaped once more inside the XML.
 * Keeps paragraphs, line breaks and list items; drops every tag.
 */
export function htmlToText(html: string): string {
  const decoded = decodeEntities(html);
  return decodeEntities(
    decoded
      .replace(/<br\s*\/?>/gi, "\n")
      .replace(/<\/(p|div|h[1-6]|li)>/gi, "\n\n")
      .replace(/<li[^>]*>/gi, "- ")
      .replace(/<[^>]*>/g, ""),
  )
    .replace(/[ \t]+\n/g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

/** How much of 3D/3dmodel.model to read: metadata comes before meshes. */
export const MODEL_HEAD_BYTES = 1024 * 1024;

/** `<metadata name="...">` values before `<resources>`, entity-decoded. */
export function readModelMetadata(head: string): Map<string, string> {
  const metadata = new Map<string, string>();
  const end = head.search(/<resources[\s>]/);
  const section = end === -1 ? head : head.slice(0, end);
  for (const match of section.matchAll(
    /<metadata\s+name="([^"]+)"\s*>([\s\S]*?)<\/metadata>/g,
  )) {
    metadata.set(decodeEntities(match[1]!), decodeEntities(match[2]!));
  }
  return metadata;
}

function nonEmpty(value: string | undefined): string | null {
  const trimmed = value?.trim();
  return trimmed ? trimmed : null;
}

/** Cuts text to `max` UTF-16 units, ending it in "…" if anything was lost. */
function shorten(text: string, max: number): string {
  if (text.length <= max) return text;
  // Don't leave half of a surrogate pair behind.
  const cut = text.slice(0, max - 1).replace(/[\uD800-\uDBFF]$/, "");
  return `${cut.trimEnd()}…`;
}

/** Profile name and description as the 3MF gives them (null if absent). */
export function profileTextFromMetadata(metadata: Map<string, string>): {
  title: string | null;
  description: string | null;
} {
  const description = nonEmpty(metadata.get("ProfileDescription"));
  return {
    title:
      nonEmpty(metadata.get("ProfileTitle")) ?? nonEmpty(metadata.get("Title")),
    // Shortened rather than refused: the upload has no field to edit it in.
    description: description
      ? shorten(htmlToText(description), DESCRIPTION_MAX) || null
      : null,
  };
}

/**
 * The name a new profile gets: the 3MF's, else the filename without ".3mf",
 * else "Profile" (a file named just ".3mf").
 */
export function prefilledProfileName(
  title: string | null,
  filename: string,
): string {
  const name = (title ?? filename.replace(/\.[^.]*$/, ""))
    .trim()
    .slice(0, 100)
    .trim();
  return name || "Profile";
}
