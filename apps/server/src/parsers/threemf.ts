import { XMLParser } from "fast-xml-parser";
import { z } from "zod";
import {
  MODEL_HEAD_BYTES,
  profileTextFromMetadata,
  readModelMetadata,
  type Setting,
  type ThreeMfInfo,
} from "@print-archive/shared";
import { readZip, ZipError } from "../files/zip";

export const MAIN_MODEL = "3D/3dmodel.model";
export const MODEL_SETTINGS = "Metadata/model_settings.config";
export const PROJECT_SETTINGS = "Metadata/project_settings.config";

/** Settings files are tens of KB; anything far bigger is suspicious. */
export const MAX_CONFIG_BYTES = 16 * 1024 * 1024;

export class InvalidThreeMfError extends Error {}

const projectSettingsSchema = z.record(z.string(), z.unknown());

function scalar(value: unknown): string | null {
  if (typeof value === "string") return value === "" ? null : value;
  if (typeof value === "number" || typeof value === "boolean") {
    return String(value);
  }
  return null;
}

function asList(value: unknown): string[] {
  const values = Array.isArray(value) ? (value as unknown[]) : [value];
  return values.flatMap((v) => {
    const s = scalar(v);
    return s === null ? [] : [s];
  });
}

function first(value: unknown): string | null {
  return asList(value)[0] ?? null;
}

/** Slicer settings shown in the extended info, in display order. */
const SETTINGS: {
  key: string;
  label: string;
  format?: (v: unknown, all: Record<string, unknown>) => string | null;
}[] = [
  { key: "printer_settings_id", label: "Printer profile" },
  { key: "print_settings_id", label: "Process profile" },
  {
    key: "filament_settings_id",
    label: "Filament profiles",
    format: (v) => asList(v).join(", ") || null,
  },
  { key: "curr_bed_type", label: "Bed type" },
  {
    key: "layer_height",
    label: "Layer height",
    format: (v) => withUnit(v, "mm"),
  },
  {
    key: "initial_layer_print_height",
    label: "First layer height",
    format: (v) => withUnit(v, "mm"),
  },
  { key: "wall_loops", label: "Wall loops" },
  { key: "top_shell_layers", label: "Top shell layers" },
  { key: "bottom_shell_layers", label: "Bottom shell layers" },
  { key: "sparse_infill_density", label: "Infill density" },
  { key: "sparse_infill_pattern", label: "Infill pattern" },
  {
    key: "enable_support",
    label: "Supports",
    format: (v, all) =>
      first(v) === "1" ? (first(all.support_type) ?? "On") : "Off",
  },
  { key: "brim_type", label: "Brim" },
  { key: "seam_position", label: "Seam position" },
  { key: "ironing_type", label: "Ironing" },
  { key: "enable_prime_tower", label: "Prime tower", format: (v) => onOff(v) },
  { key: "spiral_mode", label: "Spiral vase", format: (v) => onOff(v) },
  { key: "print_sequence", label: "Print sequence" },
  {
    key: "nozzle_temperature",
    label: "Nozzle temperature",
    format: (v) => withUnit(v, "°C"),
  },
  {
    key: "nozzle_temperature_initial_layer",
    label: "Nozzle temperature (first layer)",
    format: (v) => withUnit(v, "°C"),
  },
];

function withUnit(value: unknown, unit: string): string | null {
  const v = first(value);
  return v === null ? null : `${v} ${unit}`;
}

function onOff(value: unknown): string | null {
  const v = first(value);
  return v === null ? null : v === "1" || v === "true" ? "On" : "Off";
}

function readSettings(all: Record<string, unknown>): Setting[] {
  return SETTINGS.flatMap(({ key, label, format }) => {
    if (!(key in all)) return [];
    const raw = format ? format(all[key], all) : first(all[key]);
    // Slicer enum values like "auto_brim" read better as "auto brim".
    const value = raw?.replace(/_/g, " ") ?? null;
    return value ? [{ key, label, value }] : [];
  });
}

export const xml = new XMLParser({
  ignoreAttributes: false,
  attributeNamePrefix: "",
  isArray: (name) =>
    [
      "object",
      "plate",
      "metadata",
      "model_instance",
      "part",
      "filament",
    ].includes(name),
  processEntities: true,
  htmlEntities: true,
});

export interface XmlMetadata {
  key?: string;
  value?: string;
}
export interface XmlObject {
  id?: string;
  metadata?: XmlMetadata[];
}
export interface XmlPlate {
  metadata?: XmlMetadata[];
  model_instance?: { metadata?: XmlMetadata[] }[];
}

/** model_settings.config as parsed by `xml`. */
export interface XmlModelSettings {
  config?: { object?: XmlObject[]; plate?: XmlPlate[] };
}

/** Object metadata keys that describe the object rather than override settings. */
const OBJECT_KEYS = new Set(["name", "extruder"]);

export function metadataValue(
  list: XmlMetadata[] | undefined,
  key: string,
): string | null {
  const value = list?.find((m) => m.key === key)?.value;
  return value === undefined ? null : String(value);
}

function readPlates(modelSettings: string | undefined): ThreeMfInfo["plates"] {
  if (!modelSettings) return [];
  const parsed = xml.parse(modelSettings) as XmlModelSettings;
  const objects = new Map(
    (parsed.config?.object ?? []).map((o) => [
      String(o.id),
      {
        name: metadataValue(o.metadata, "name") ?? `Object ${String(o.id)}`,
        overrides: (o.metadata ?? []).flatMap((m) =>
          m.key && !OBJECT_KEYS.has(m.key) && m.value !== undefined
            ? [{ key: m.key, value: String(m.value) }]
            : [],
        ),
      },
    ]),
  );
  return (parsed.config?.plate ?? []).map((plate, i) => {
    const index = Number(metadataValue(plate.metadata, "plater_id")) || i + 1;
    const name = metadataValue(plate.metadata, "plater_name");
    return {
      index,
      name: name?.trim() ? name.trim() : null,
      objects: (plate.model_instance ?? []).flatMap((instance) => {
        const object = objects.get(
          metadataValue(instance.metadata, "object_id") ?? "",
        );
        return object ? [object] : [];
      }),
    };
  });
}

/**
 * Reads a 3MF's metadata without decompressing its meshes. Throws
 * InvalidThreeMfError when the file isn't a usable 3MF.
 */
export async function parseThreeMf(filePath: string): Promise<ThreeMfInfo> {
  let contents;
  try {
    contents = await readZip(filePath, {
      wanted: (name) =>
        [MAIN_MODEL, MODEL_SETTINGS, PROJECT_SETTINGS].includes(name),
      maxEntryBytes: MAX_CONFIG_BYTES,
      truncateAt: (name) =>
        name === MAIN_MODEL ? MODEL_HEAD_BYTES : undefined,
    });
  } catch (error) {
    if (error instanceof ZipError) throw new InvalidThreeMfError(error.message);
    throw error;
  }
  const head = contents.files.get(MAIN_MODEL);
  if (!head || !/<model[\s>]/.test(head.toString("utf8", 0, 4096))) {
    throw new InvalidThreeMfError("Missing 3D/3dmodel.model");
  }
  const metadata = readModelMetadata(head.toString("utf8"));

  let settings: Record<string, unknown> = {};
  const projectSettings = contents.files.get(PROJECT_SETTINGS);
  if (projectSettings) {
    try {
      settings = projectSettingsSchema.parse(
        JSON.parse(projectSettings.toString("utf8")),
      );
    } catch {
      settings = {};
    }
  }

  let plates: ThreeMfInfo["plates"];
  try {
    plates = readPlates(contents.files.get(MODEL_SETTINGS)?.toString("utf8"));
  } catch {
    plates = [];
  }

  const types = asList(settings.filament_type);
  const colors = asList(settings.filament_colour);
  const vendors = asList(settings.filament_vendor);
  const profiles = asList(settings.filament_settings_id);
  const filamentCount = Math.max(types.length, colors.length, profiles.length);

  const text = profileTextFromMetadata(metadata);
  return {
    application: metadata.get("Application")?.trim() || null,
    title: text.title,
    description: text.description,
    printer:
      first(settings.printer_model) ?? first(settings.printer_settings_id),
    nozzleDiameters: asList(settings.nozzle_diameter)
      .map(Number)
      .filter((n) => Number.isFinite(n) && n > 0),
    filaments: Array.from({ length: filamentCount }, (_, i) => ({
      type: types[i] ?? null,
      color: colors[i] ?? null,
      vendor: vendors[i] ?? null,
      profile: profiles[i] ?? null,
    })),
    plates,
    settings: readSettings(settings),
  };
}
