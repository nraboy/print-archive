import { z } from "zod";

/** Filament used on one plate, from the slicer's own estimate. */
export const gcodeFilamentSchema = z.object({
  type: z.string().nullable(),
  color: z.string().nullable(),
  grams: z.number(),
  meters: z.number(),
});

export const gcodePlateSchema = z.object({
  index: z.number().int(),
  name: z.string().nullable(),
  printSeconds: z.number(),
  grams: z.number(),
  meters: z.number(),
  filaments: z.array(gcodeFilamentSchema),
});
export type GcodePlate = z.infer<typeof gcodePlateSchema>;

/**
 * Extended data from a gcode.3mf attached to one profile version. Only the
 * plates that were sliced are listed; totals cover those plates.
 */
export const gcodeStatsSchema = z.object({
  printSeconds: z.number(),
  grams: z.number(),
  meters: z.number(),
  plates: z.array(gcodePlateSchema),
  /**
   * The gcode.3mf didn't match the version's 3MF and was uploaded anyway.
   * Defaulted because stats stored before this field existed lack it.
   */
  forced: z.boolean().default(false),
  addedAt: z.iso.datetime(),
});
export type GcodeStats = z.infer<typeof gcodeStatsSchema>;

/** Query of a gcode.3mf upload. `?force=true` accepts one that doesn't match. */
export const gcodeUploadQuerySchema = z.object({
  force: z.stringbool().default(false),
});

/** One field that differs between a profile's 3MF and a gcode.3mf. */
export const gcodeMismatchSchema = z.object({
  field: z.string(),
  profile: z.string(),
  gcode: z.string(),
});
export type GcodeMismatch = z.infer<typeof gcodeMismatchSchema>;

/** "2h 05m", "45m", "under a minute". */
export function formatDuration(seconds: number): string {
  const minutes = Math.round(seconds / 60);
  if (minutes < 1) return "under a minute";
  const hours = Math.floor(minutes / 60);
  const rest = minutes % 60;
  if (hours === 0) return `${rest}m`;
  return `${hours}h ${String(rest).padStart(2, "0")}m`;
}

/** "152.4 g" (one decimal below 1 kg, whole grams above). */
export function formatGrams(grams: number): string {
  return grams >= 1000 ? `${Math.round(grams)} g` : `${grams.toFixed(1)} g`;
}
