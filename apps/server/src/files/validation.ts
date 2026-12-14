import { createReadStream } from "node:fs";
import { open } from "node:fs/promises";
import path from "node:path";
import { pipeline } from "node:stream";
import { createGunzip, createZstdDecompress } from "node:zlib";
import {
  SOURCE_FILE_EXTENSIONS,
  type SourceFileKind,
  type StlStats,
} from "@print-archive/shared";
import { parseStl, type StlInfo } from "../parsers/stl";

/** Strips any path parts and control characters from a client filename. */
export function sanitizeFilename(name: string): string {
  const base = name.split(/[\\/]/).pop() ?? "";
  // eslint-disable-next-line no-control-regex
  const cleaned = base.replace(/[\u0000-\u001f\u007f]/g, "").trim();
  return cleaned.slice(0, 255);
}

export function sourceKindFor(filename: string): SourceFileKind | null {
  return SOURCE_FILE_EXTENSIONS[path.extname(filename).toLowerCase()] ?? null;
}

/** Lowercased name used for case-insensitive uniqueness within a project. */
export function labelKey(label: string): string {
  return label.toLowerCase();
}

async function readStart(filePath: string, length: number): Promise<Buffer> {
  const handle = await open(filePath, "r");
  try {
    const start = Buffer.alloc(length);
    const { bytesRead } = await handle.read(start, 0, length, 0);
    return start.subarray(0, bytesRead);
  } finally {
    await handle.close();
  }
}

const ZIP_MAGIC = Buffer.from([0x50, 0x4b, 0x03, 0x04]);
const GZIP_MAGIC = Buffer.from([0x1f, 0x8b]);
const ZSTD_MAGIC = Buffer.from([0x28, 0xb5, 0x2f, 0xfd]);
const BLEND_MAGIC = Buffer.from("BLENDER");

/**
 * A .blend starts with "BLENDER", either as is or inside the compression
 * Blender offers: gzip before 3.0, Zstandard since. Only the start is read.
 */
async function isBlend(filePath: string): Promise<boolean> {
  const start = await readStart(filePath, BLEND_MAGIC.length);
  if (start.equals(BLEND_MAGIC)) return true;

  const decompressor = start.subarray(0, 2).equals(GZIP_MAGIC)
    ? createGunzip()
    : start.subarray(0, 4).equals(ZSTD_MAGIC)
      ? createZstdDecompress()
      : null;
  if (!decompressor) return false;

  // pipeline closes the file when the loop stops early; errors surface there.
  const output = pipeline(
    createReadStream(filePath),
    decompressor,
    () => undefined,
  );
  let head = Buffer.alloc(0);
  try {
    for await (const chunk of output) {
      head = Buffer.concat([head, chunk as Buffer]);
      if (head.length >= BLEND_MAGIC.length) break;
    }
  } catch {
    return false;
  }
  return head.subarray(0, BLEND_MAGIC.length).equals(BLEND_MAGIC);
}

/** A STEP file opens with this line, possibly after a byte order mark. */
async function isStep(filePath: string): Promise<boolean> {
  const start = await readStart(filePath, 256);
  return start.toString("utf8").trimStart().startsWith("ISO-10303-21;");
}

export interface InspectedFile {
  /** STL geometry; null for other kinds. */
  stats: StlStats | null;
}

/**
 * Checks the file contents match its claimed type and extracts what can be
 * read from it. Returns null when the file isn't valid.
 */
export async function inspectSourceFile(
  filePath: string,
  kind: SourceFileKind,
  size: number,
): Promise<InspectedFile | null> {
  if (size === 0) return null;
  switch (kind) {
    case "stl": {
      const info = await parseStl(filePath, size);
      return info ? { stats: toStlStats(info) } : null;
    }
    case "fcstd":
      // FreeCAD documents are ZIP archives.
      return (await readStart(filePath, 4)).equals(ZIP_MAGIC)
        ? { stats: null }
        : null;
    case "blend":
      return (await isBlend(filePath)) ? { stats: null } : null;
    case "step":
      return (await isStep(filePath)) ? { stats: null } : null;
    case "pdf":
      // The header may follow a little junk; readers look in the first 1 KB.
      return (await readStart(filePath, 1024)).includes("%PDF-")
        ? { stats: null }
        : null;
  }
}

export function toStlStats(info: StlInfo): StlStats {
  return {
    triangleCount: info.triangleCount,
    sizeX: info.size.x,
    sizeY: info.size.y,
    sizeZ: info.size.z,
  };
}
