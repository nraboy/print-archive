import { createHash } from "node:crypto";
import { z } from "zod";
import type { GcodeMismatch, GcodePlate } from "@print-archive/shared";
import { readZip, ZipError } from "../files/zip";
import {
  MAX_CONFIG_BYTES,
  MODEL_SETTINGS,
  metadataValue,
  PROJECT_SETTINGS,
  xml,
  type XmlMetadata,
  type XmlModelSettings,
  type XmlPlate,
} from "./threemf";

const SLICE_INFO = "Metadata/slice_info.config";

export class InvalidGcodeThreeMfError extends Error {}

/**
 * Fields that change without user action between saving a 3MF and slicing
 * it, settled from real Bambu Studio sample files: the slicer build in the
 * print settings, and file paths in the plate metadata (`*_file` keys, plus
 * `gcode_file`, which only sliced files have).
 */
const IGNORED_SETTINGS = new Set(["version"]);
const isIgnoredPlateKey = (key: string) =>
  key === "plater_id" || key.endsWith("_file");

/**
 * What both files are compared on: a flat map of field name to value.
 * Print settings use their slicer key (`layer_height`); plate fields read
 * `plate 2 plater_name` and `plate 2 objects`.
 */
export type SliceFingerprint = Map<string, unknown>;

const settingsSchema = z.record(z.string(), z.unknown());

function parseSettings(
  buffer: Buffer | undefined,
): Record<string, unknown> | null {
  if (!buffer) return null;
  try {
    return settingsSchema.parse(JSON.parse(buffer.toString("utf8")));
  } catch {
    return null;
  }
}

function plateIndex(plate: XmlPlate, i: number): number {
  return Number(metadataValue(plate.metadata, "plater_id")) || i + 1;
}

function parseModelSettings(buffer: Buffer | undefined): XmlModelSettings {
  if (!buffer) return {};
  try {
    return xml.parse(buffer.toString("utf8")) as XmlModelSettings;
  } catch {
    return {};
  }
}

function addSettings(
  fingerprint: SliceFingerprint,
  settings: Record<string, unknown>,
) {
  for (const [key, value] of Object.entries(settings)) {
    if (!IGNORED_SETTINGS.has(key)) fingerprint.set(key, value);
  }
}

function addPlateMetadata(
  fingerprint: SliceFingerprint,
  modelSettings: XmlModelSettings,
) {
  (modelSettings.config?.plate ?? []).forEach((plate, i) => {
    const index = plateIndex(plate, i);
    for (const { key, value } of plate.metadata ?? []) {
      if (key && value !== undefined && !isIgnoredPlateKey(key)) {
        fingerprint.set(`plate ${index} ${key}`, String(value));
      }
    }
  });
}

async function readConfigs(filePath: string, wantSliceInfo: boolean) {
  const wanted = [PROJECT_SETTINGS, MODEL_SETTINGS];
  if (wantSliceInfo) wanted.push(SLICE_INFO);
  // Gcode entries are listed but never decompressed.
  return readZip(filePath, {
    wanted: (name) => wanted.includes(name),
    maxEntryBytes: MAX_CONFIG_BYTES,
  });
}

/** The fingerprint of a profile's stored 3MF. */
export async function threeMfFingerprint(
  filePath: string,
): Promise<SliceFingerprint | null> {
  const contents = await readConfigs(filePath, false);
  const settings = parseSettings(contents.files.get(PROJECT_SETTINGS));
  if (!settings) return null;
  const fingerprint: SliceFingerprint = new Map();
  addSettings(fingerprint, settings);
  const modelSettings = parseModelSettings(contents.files.get(MODEL_SETTINGS));
  addPlateMetadata(fingerprint, modelSettings);

  const objectNames = new Map(
    (modelSettings.config?.object ?? []).map((o) => [
      String(o.id),
      metadataValue(o.metadata, "name") ?? `Object ${String(o.id)}`,
    ]),
  );
  (modelSettings.config?.plate ?? []).forEach((plate, i) => {
    const names = (plate.model_instance ?? []).flatMap((instance) => {
      const name = objectNames.get(
        metadataValue(instance.metadata, "object_id") ?? "",
      );
      return name ? [name] : [];
    });
    fingerprint.set(`plate ${plateIndex(plate, i)} objects`, names.sort());
  });
  return fingerprint;
}

interface XmlSliceFilament {
  type?: string;
  color?: string;
  used_m?: string;
  used_g?: string;
}
interface XmlSlicePlate {
  metadata?: XmlMetadata[];
  object?: { name?: string }[];
  filament?: XmlSliceFilament[];
}

const toNumber = (value: unknown) => {
  const n = Number(value);
  return Number.isFinite(n) ? n : 0;
};
const round = (n: number, places: number) =>
  Math.round(n * 10 ** places) / 10 ** places;

export interface GcodeThreeMf {
  fingerprint: SliceFingerprint;
  /** Sliced plates only, in plate order. */
  plates: GcodePlate[];
}

/**
 * Reads a gcode.3mf's slice results and the fields used for matching. The
 * gcode itself is never decompressed. Throws InvalidGcodeThreeMfError when
 * the file isn't a sliced Bambu Studio / OrcaSlicer project.
 */
export async function parseGcodeThreeMf(
  filePath: string,
): Promise<GcodeThreeMf> {
  let contents;
  try {
    contents = await readConfigs(filePath, true);
  } catch (error) {
    if (error instanceof ZipError) {
      throw new InvalidGcodeThreeMfError(error.message);
    }
    throw error;
  }
  const settings = parseSettings(contents.files.get(PROJECT_SETTINGS));
  const sliceInfo = contents.files.get(SLICE_INFO);
  if (!settings || !sliceInfo) {
    throw new InvalidGcodeThreeMfError(
      "Not a sliced Bambu Studio or OrcaSlicer file (no slicer settings or slice results)",
    );
  }

  let slicePlates: XmlSlicePlate[];
  try {
    const parsed = xml.parse(sliceInfo.toString("utf8")) as {
      config?: { plate?: XmlSlicePlate[] };
    };
    slicePlates = parsed.config?.plate ?? [];
  } catch {
    throw new InvalidGcodeThreeMfError("Unreadable slice results");
  }

  const modelSettings = parseModelSettings(contents.files.get(MODEL_SETTINGS));
  const plateNames = new Map(
    (modelSettings.config?.plate ?? []).map((plate, i) => [
      plateIndex(plate, i),
      metadataValue(plate.metadata, "plater_name")?.trim() || null,
    ]),
  );
  const entryNames = new Set(contents.names);

  const fingerprint: SliceFingerprint = new Map();
  addSettings(fingerprint, settings);
  addPlateMetadata(fingerprint, modelSettings);

  const plates: GcodePlate[] = [];
  slicePlates.forEach((plate, i) => {
    const index = Number(metadataValue(plate.metadata, "index")) || i + 1;
    // A plate counts as sliced when its gcode is in the file.
    if (!entryNames.has(`Metadata/plate_${index}.gcode`)) return;
    fingerprint.set(
      `plate ${index} objects`,
      (plate.object ?? []).map((o) => String(o.name ?? "")).sort(),
    );
    const filaments = (plate.filament ?? []).map((f) => ({
      type: f.type ? String(f.type) : null,
      color: f.color ? String(f.color) : null,
      grams: toNumber(f.used_g),
      meters: toNumber(f.used_m),
    }));
    const weight = metadataValue(plate.metadata, "weight");
    plates.push({
      index,
      name: plateNames.get(index) ?? null,
      printSeconds: toNumber(metadataValue(plate.metadata, "prediction")),
      grams: round(
        weight !== null
          ? toNumber(weight)
          : filaments.reduce((sum, f) => sum + f.grams, 0),
        2,
      ),
      meters: round(
        filaments.reduce((sum, f) => sum + f.meters, 0),
        2,
      ),
      filaments,
    });
  });
  if (plates.length === 0) {
    throw new InvalidGcodeThreeMfError("This file has no sliced plates");
  }
  plates.sort((a, b) => a.index - b.index);
  return { fingerprint, plates };
}

/** Sorted-key JSON, so equal data always serializes the same way. */
function canonical(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(canonical).join(",")}]`;
  if (value && typeof value === "object") {
    const entries = Object.entries(value as Record<string, unknown>).sort(
      ([a], [b]) => (a < b ? -1 : a > b ? 1 : 0),
    );
    return `{${entries.map(([k, v]) => `${JSON.stringify(k)}:${canonical(v)}`).join(",")}}`;
  }
  return JSON.stringify(value) ?? "null";
}

function display(value: unknown): string {
  const text = Array.isArray(value)
    ? value.map((v) => (typeof v === "string" ? v : canonical(v))).join(", ")
    : typeof value === "string"
      ? value
      : canonical(value);
  const oneLine = text.replace(/\s+/g, " ").trim();
  const shown = oneLine.length > 80 ? `${oneLine.slice(0, 79)}…` : oneLine;
  return shown === "" ? "(empty)" : shown;
}

export interface MatchResult {
  matches: boolean;
  /** Fields both files have, compared. */
  compared: number;
  mismatches: GcodeMismatch[];
}

/**
 * Compares only the fields present in both files: each side becomes a
 * sorted-key object, hashed; on a hash mismatch the objects are diffed.
 */
export function compareFingerprints(
  profile: SliceFingerprint,
  gcode: SliceFingerprint,
): MatchResult {
  const shared = [...profile.keys()].filter((key) => gcode.has(key)).sort();
  const pick = (fingerprint: SliceFingerprint) =>
    Object.fromEntries(shared.map((key) => [key, fingerprint.get(key)]));
  const a = pick(profile);
  const b = pick(gcode);
  const hash = (o: object) =>
    createHash("sha256").update(canonical(o)).digest("hex");
  if (hash(a) === hash(b)) {
    return { matches: true, compared: shared.length, mismatches: [] };
  }
  const mismatches = shared.flatMap((field) =>
    canonical(a[field]) === canonical(b[field])
      ? []
      : [{ field, profile: display(a[field]), gcode: display(b[field]) }],
  );
  return { matches: false, compared: shared.length, mismatches };
}
