/**
 * Minimal ZIP reader over a Blob (a picked File or a downloaded 3MF). Reads
 * only the central directory and the entries asked for, so large files are
 * never loaded whole. Supports stored and deflated entries, and ZIP64.
 */
export interface ZipEntry {
  name: string;
  method: number;
  compressedSize: number;
  size: number;
  localHeaderOffset: number;
}

const EOCD = 0x06054b50;
const ZIP64_LOCATOR = 0x07064b50;
const ZIP64_EOCD = 0x06064b50;
const CENTRAL = 0x02014b50;
const LOCAL = 0x04034b50;

async function bytes(
  blob: Blob,
  start: number,
  end: number,
): Promise<DataView> {
  return new DataView(await blob.slice(start, end).arrayBuffer());
}

const u64 = (view: DataView, at: number) => Number(view.getBigUint64(at, true));

/** Blob.stream() where available (browsers); a buffered stream otherwise. */
async function streamOf(
  blob: Blob,
): Promise<ReadableStream<Uint8Array<ArrayBuffer>>> {
  if (typeof blob.stream === "function") {
    return blob.stream();
  }
  const data = new Uint8Array(await blob.arrayBuffer());
  return new ReadableStream({
    start(controller) {
      controller.enqueue(data);
      controller.close();
    },
  });
}

export class ZipReader {
  private constructor(
    private readonly blob: Blob,
    readonly entries: Map<string, ZipEntry>,
  ) {}

  static async open(blob: Blob): Promise<ZipReader> {
    const tailStart = Math.max(0, blob.size - (65_535 + 22 + 20));
    const tail = await bytes(blob, tailStart, blob.size);
    let eocd = -1;
    for (let i = tail.byteLength - 22; i >= 0; i--) {
      if (tail.getUint32(i, true) === EOCD) {
        eocd = i;
        break;
      }
    }
    if (eocd === -1) throw new Error("Not a ZIP archive");

    let count = tail.getUint16(eocd + 10, true);
    let cdSize = tail.getUint32(eocd + 12, true);
    let cdOffset = tail.getUint32(eocd + 16, true);
    const locator = eocd - 20;
    if (locator >= 0 && tail.getUint32(locator, true) === ZIP64_LOCATOR) {
      const z64Offset = u64(tail, locator + 8);
      const z64 = await bytes(blob, z64Offset, z64Offset + 56);
      if (z64.getUint32(0, true) !== ZIP64_EOCD)
        throw new Error("Bad ZIP64 record");
      count = u64(z64, 32);
      cdSize = u64(z64, 40);
      cdOffset = u64(z64, 48);
    }

    const cd = await bytes(blob, cdOffset, cdOffset + cdSize);
    const decoder = new TextDecoder();
    const entries = new Map<string, ZipEntry>();
    let p = 0;
    for (let i = 0; i < count; i++) {
      if (cd.getUint32(p, true) !== CENTRAL)
        throw new Error("Bad central directory");
      const method = cd.getUint16(p + 10, true);
      let compressedSize = cd.getUint32(p + 20, true);
      let size = cd.getUint32(p + 24, true);
      const nameLength = cd.getUint16(p + 28, true);
      const extraLength = cd.getUint16(p + 30, true);
      const commentLength = cd.getUint16(p + 32, true);
      let localHeaderOffset = cd.getUint32(p + 42, true);
      const name = decoder.decode(
        new Uint8Array(cd.buffer, cd.byteOffset + p + 46, nameLength),
      );
      // ZIP64 extra field: values that overflowed 32 bits, in this order.
      let q = p + 46 + nameLength;
      const extraEnd = q + extraLength;
      while (q + 4 <= extraEnd) {
        const id = cd.getUint16(q, true);
        const length = cd.getUint16(q + 2, true);
        if (id === 0x0001) {
          let r = q + 4;
          if (size === 0xffffffff) {
            size = u64(cd, r);
            r += 8;
          }
          if (compressedSize === 0xffffffff) {
            compressedSize = u64(cd, r);
            r += 8;
          }
          if (localHeaderOffset === 0xffffffff) {
            localHeaderOffset = u64(cd, r);
          }
        }
        q += 4 + length;
      }
      entries.set(name, {
        name,
        method,
        compressedSize,
        size,
        localHeaderOffset,
      });
      p = extraEnd + commentLength;
    }
    return new ZipReader(blob, entries);
  }

  /** Case-insensitive lookup; 3MF paths may differ in case. */
  find(name: string): ZipEntry | undefined {
    const exact = this.entries.get(name);
    if (exact) return exact;
    const lower = name.toLowerCase();
    for (const entry of this.entries.values()) {
      if (entry.name.toLowerCase() === lower) return entry;
    }
    return undefined;
  }

  /**
   * Decompressed bytes of an entry. With `limit`, stops after that many
   * bytes (for reading just the start of a large file).
   */
  async read(entry: ZipEntry, limit = Infinity): Promise<Uint8Array> {
    const header = await bytes(
      this.blob,
      entry.localHeaderOffset,
      entry.localHeaderOffset + 30,
    );
    if (header.getUint32(0, true) !== LOCAL)
      throw new Error("Bad local header");
    const start =
      entry.localHeaderOffset +
      30 +
      header.getUint16(26, true) +
      header.getUint16(28, true);
    const compressed = this.blob.slice(start, start + entry.compressedSize);

    if (entry.method !== 0 && entry.method !== 8) {
      throw new Error(`Unsupported compression in ${entry.name}`);
    }
    const raw = await streamOf(compressed);
    const stream: ReadableStream<Uint8Array> =
      entry.method === 8
        ? raw.pipeThrough(new DecompressionStream("deflate-raw"))
        : raw;

    const max = Math.min(limit, entry.size || Infinity);
    const chunks: Uint8Array[] = [];
    let total = 0;
    const reader = stream.getReader();
    while (total < max) {
      const { done, value } = await reader.read();
      if (done) break;
      chunks.push(value);
      total += value.length;
    }
    await reader.cancel().catch(() => {});
    const size = Math.min(total, max);
    const out = new Uint8Array(size);
    let offset = 0;
    for (const chunk of chunks) {
      const part = chunk.subarray(0, size - offset);
      out.set(part, offset);
      offset += part.length;
      if (offset >= size) break;
    }
    return out;
  }

  async text(name: string, limit?: number): Promise<string | null> {
    const entry = this.find(name);
    if (!entry) return null;
    return new TextDecoder().decode(await this.read(entry, limit));
  }
}
