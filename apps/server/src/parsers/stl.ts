import { createReadStream } from "node:fs";
import { open } from "node:fs/promises";

export interface StlInfo {
  format: "binary" | "ascii";
  triangleCount: number;
  /** Bounding box size in the file's units (millimetres by convention). */
  size: { x: number; y: number; z: number };
}

const HEADER_BYTES = 80;
const TRIANGLE_BYTES = 50;
/** Allowed trailing bytes after a binary STL's triangles (some exporters pad). */
const TRAILING_SLACK = 1024;
const CHUNK_BYTES = 1024 * 1024;

class Bounds {
  min = [Infinity, Infinity, Infinity];
  max = [-Infinity, -Infinity, -Infinity];

  /** Returns false for NaN or infinite coordinates. */
  add(x: number, y: number, z: number): boolean {
    if (!Number.isFinite(x) || !Number.isFinite(y) || !Number.isFinite(z)) {
      return false;
    }
    const point = [x, y, z];
    for (let i = 0; i < 3; i++) {
      const v = point[i]!;
      if (v < this.min[i]!) this.min[i] = v;
      if (v > this.max[i]!) this.max[i] = v;
    }
    return true;
  }

  size() {
    const d = (i: number) => round(this.max[i]! - this.min[i]!);
    return { x: d(0), y: d(1), z: d(2) };
  }
}

/** Rounds to 0.001 so float noise doesn't show up as 20.000000476837. */
function round(value: number): number {
  return Math.round(value * 1000) / 1000;
}

async function readRange(
  filePath: string,
  position: number,
  length: number,
): Promise<Buffer> {
  const handle = await open(filePath, "r");
  try {
    const buffer = Buffer.alloc(length);
    const { bytesRead } = await handle.read(buffer, 0, length, position);
    return buffer.subarray(0, bytesRead);
  } finally {
    await handle.close();
  }
}

async function parseBinary(
  filePath: string,
  count: number,
): Promise<StlInfo | null> {
  const bounds = new Bounds();
  let leftover: Buffer = Buffer.alloc(0);
  let seen = 0;
  const stream = createReadStream(filePath, {
    start: HEADER_BYTES + 4,
    end: HEADER_BYTES + 4 + count * TRIANGLE_BYTES - 1,
    highWaterMark: CHUNK_BYTES,
  });
  for await (const chunk of stream as AsyncIterable<Buffer>) {
    const data = leftover.length ? Buffer.concat([leftover, chunk]) : chunk;
    let offset = 0;
    for (; offset + TRIANGLE_BYTES <= data.length; offset += TRIANGLE_BYTES) {
      // Skip the 12-byte normal; then three vertices of three float32s.
      for (let v = 0; v < 3; v++) {
        const at = offset + 12 + v * 12;
        if (
          !bounds.add(
            data.readFloatLE(at),
            data.readFloatLE(at + 4),
            data.readFloatLE(at + 8),
          )
        ) {
          stream.destroy();
          return null;
        }
      }
      seen++;
    }
    leftover = data.subarray(offset);
  }
  if (seen !== count) return null;
  return { format: "binary", triangleCount: count, size: bounds.size() };
}

const VERTEX = /^\s*vertex\s+(\S+)\s+(\S+)\s+(\S+)/;
const SOLID = /^\s*solid\b/;
const FACET = /^\s*facet\b/;
const END_SOLID = /^\s*endsolid\b/;

async function parseAscii(filePath: string): Promise<StlInfo | null> {
  const bounds = new Bounds();
  let triangles = 0;
  let vertices = 0;
  let ended = false;
  let partial = "";
  let first = true;

  const handleLine = (line: string): boolean => {
    if (first) {
      first = false;
      return SOLID.test(line);
    }
    // After one solid, only blank lines or another solid may follow.
    if (ended) {
      if (line.trim() === "") return true;
      ended = !SOLID.test(line);
      return !ended;
    }
    const vertex = VERTEX.exec(line);
    if (vertex) {
      vertices++;
      return bounds.add(
        Number(vertex[1]),
        Number(vertex[2]),
        Number(vertex[3]),
      );
    }
    if (FACET.test(line)) triangles++;
    else if (END_SOLID.test(line)) ended = true;
    return true;
  };

  const stream = createReadStream(filePath, {
    encoding: "latin1",
    highWaterMark: CHUNK_BYTES,
  });
  for await (const chunk of stream as AsyncIterable<string>) {
    const lines = (partial + chunk).split(/\r?\n/);
    partial = lines.pop() ?? "";
    for (const line of lines) {
      if (!handleLine(line)) {
        stream.destroy();
        return null;
      }
    }
  }
  if (partial && !handleLine(partial)) return null;

  if (!ended || triangles === 0 || vertices !== triangles * 3) return null;
  return { format: "ascii", triangleCount: triangles, size: bounds.size() };
}

/**
 * Reads an STL (binary or ASCII) without loading it into memory. Returns null
 * when the file isn't a valid STL. Binary is checked first because binary
 * headers may also begin with "solid".
 */
export async function parseStl(
  filePath: string,
  sizeBytes: number,
): Promise<StlInfo | null> {
  if (sizeBytes >= HEADER_BYTES + 4) {
    const count = (await readRange(filePath, HEADER_BYTES, 4)).readUInt32LE(0);
    const expected = HEADER_BYTES + 4 + count * TRIANGLE_BYTES;
    if (
      count > 0 &&
      sizeBytes >= expected &&
      sizeBytes - expected <= TRAILING_SLACK
    ) {
      return parseBinary(filePath, count);
    }
  }
  const head = (await readRange(filePath, 0, 512)).toString("latin1");
  if (!SOLID.test(head)) return null;
  return parseAscii(filePath);
}
