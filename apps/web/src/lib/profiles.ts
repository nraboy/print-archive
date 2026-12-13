import {
  filamentLabel,
  formatDuration,
  formatGrams,
  nozzleLabel,
  type ProfileVersion,
} from "@print-archive/shared";

/** "0.4mm PLA · 7 plates", or what's known of it. */
export function basicInfo(version: ProfileVersion): string | null {
  const { info } = version;
  const material = [nozzleLabel(info), filamentLabel(info)]
    .filter(Boolean)
    .join(" ");
  const plates = info.plates.length;
  const parts = [
    material,
    plates > 0 ? `${plates} plate${plates === 1 ? "" : "s"}` : "",
  ].filter(Boolean);
  return parts.length ? parts.join(" · ") : null;
}

/** "2h 05m · 50.0 g", plus which plates when only some were sliced. */
export function gcodeSummary(version: ProfileVersion): string | null {
  const { gcode, info } = version;
  if (!gcode) return null;
  const total = info.plates.length;
  const partial =
    total > gcode.plates.length
      ? ` (${gcode.plates.length} of ${total} plates sliced)`
      : "";
  return `${formatDuration(gcode.printSeconds)} · ${formatGrams(gcode.grams)}${partial}`;
}
