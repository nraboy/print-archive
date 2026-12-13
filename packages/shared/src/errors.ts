import { z } from "zod";
import { gcodeMismatchSchema } from "./gcode";

export const apiErrorSchema = z.object({
  error: z.object({
    message: z.string(),
    issues: z
      .array(z.object({ path: z.string(), message: z.string() }))
      .optional(),
    /** A gcode.3mf that doesn't match its profile version's 3MF. */
    mismatches: z.array(gcodeMismatchSchema).optional(),
  }),
});

export type ApiError = z.infer<typeof apiErrorSchema>;
