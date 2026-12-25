import type { GcodeStats } from "@print-archive/shared";
import type { Database } from "../db";
import type { UploadedFile } from "../files/uploads";
import { HttpError } from "../middleware/error-handler";
import {
  compareFingerprints,
  InvalidGcodeThreeMfError,
  parseGcodeThreeMf,
  threeMfFingerprint,
} from "../parsers/gcode3mf";

/** Mismatches listed in the error message; the response carries them all. */
const MESSAGE_MISMATCHES = 5;

const sum = (values: number[]) =>
  Math.round(values.reduce((a, b) => a + b, 0) * 100) / 100;

/**
 * Parses an uploaded gcode.3mf, checks it against the profile version's
 * stored 3MF, and saves its stats on the version (replacing any earlier
 * ones). `force` accepts a mismatch and marks the stats as forced; every
 * other check still applies. The upload itself is left for the upload
 * middleware to delete.
 */
export async function attachGcode(
  db: Database,
  version: { id: string; version: number },
  threeMfPath: string,
  file: UploadedFile,
  { force }: { force: boolean },
): Promise<void> {
  let gcode;
  try {
    gcode = await parseGcodeThreeMf(file.tempPath);
  } catch (error) {
    if (error instanceof InvalidGcodeThreeMfError) {
      throw new HttpError(400, `${file.originalFilename}: ${error.message}`);
    }
    throw error;
  }

  const profile = await threeMfFingerprint(threeMfPath);
  if (!profile) {
    throw new HttpError(
      400,
      `v${version.version} of this profile has no slicer settings, so a gcode.3mf can't be matched to it`,
    );
  }
  const result = compareFingerprints(profile, gcode.fingerprint);
  if (!result.matches && !force) {
    const shown = result.mismatches
      .slice(0, MESSAGE_MISMATCHES)
      .map((m) => `${m.field}: ${m.profile} vs ${m.gcode}`)
      .join("; ");
    const more = result.mismatches.length - MESSAGE_MISMATCHES;
    throw new HttpError(
      422,
      `This gcode.3mf doesn't match v${version.version} of the profile. ` +
        `Save the 3MF in the same state it was sliced in. Differences ` +
        `(profile vs gcode): ${shown}${more > 0 ? `; and ${more} more` : ""}`,
      { mismatches: result.mismatches },
    );
  }

  const stats: Omit<GcodeStats, "addedAt"> = {
    printSeconds: sum(gcode.plates.map((p) => p.printSeconds)),
    grams: sum(gcode.plates.map((p) => p.grams)),
    meters: sum(gcode.plates.map((p) => p.meters)),
    plates: gcode.plates,
    forced: !result.matches,
  };
  await db.profileVersion.update({
    where: { id: version.id },
    data: { gcode: JSON.stringify(stats), gcodeAddedAt: new Date() },
  });
}
