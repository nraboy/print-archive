import yauzl from "yauzl";

export class ZipError extends Error {}

export interface ReadZipOptions {
  /** Which entries to decompress (by exact path inside the archive). */
  wanted: (name: string) => boolean;
  /** Stop decompressing an entry after this many bytes (zip-bomb guard). */
  maxEntryBytes: number;
  /** Per-entry overrides, e.g. read only the start of a large file. */
  truncateAt?: (name: string) => number | undefined;
  /** Upper bound on entries in the archive. */
  maxEntries?: number;
}

export interface ZipContents {
  /** Every entry name in the archive. */
  names: string[];
  /** Decompressed (possibly truncated) contents of the wanted entries. */
  files: Map<string, Buffer>;
}

function openZip(path: string): Promise<yauzl.ZipFile> {
  return new Promise((resolve, reject) => {
    yauzl.open(
      path,
      { lazyEntries: true, autoClose: true, validateEntrySizes: true },
      (error, zip) =>
        error ? reject(new ZipError(error.message)) : resolve(zip),
    );
  });
}

/** Names that could escape a folder if ever extracted. */
export function isUnsafeEntryName(name: string): boolean {
  return (
    name.startsWith("/") ||
    name.includes("\\") ||
    /^[A-Za-z]:/.test(name) ||
    name.split("/").includes("..")
  );
}

function readEntry(
  zip: yauzl.ZipFile,
  entry: yauzl.Entry,
  limit: number,
  truncate: boolean,
): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    zip.openReadStream(entry, (error, stream) => {
      if (error) return reject(new ZipError(error.message));
      const chunks: Buffer[] = [];
      let size = 0;
      let done = false;
      const finish = (result: Buffer | Error) => {
        if (done) return;
        done = true;
        if (result instanceof Error) reject(result);
        else resolve(result);
      };
      stream.on("data", (chunk: Buffer) => {
        size += chunk.length;
        if (size > limit) {
          stream.destroy();
          if (truncate) {
            chunks.push(chunk);
            finish(Buffer.concat(chunks).subarray(0, limit));
          } else {
            finish(new ZipError(`${entry.fileName} is too large`));
          }
          return;
        }
        chunks.push(chunk);
      });
      stream.on("end", () => finish(Buffer.concat(chunks)));
      stream.on("error", (err) => finish(new ZipError(err.message)));
    });
  });
}

/**
 * Reads selected entries from a ZIP without extracting anything to disk.
 * Throws ZipError for anything that isn't a sound archive.
 */
export async function readZip(
  path: string,
  options: ReadZipOptions,
): Promise<ZipContents> {
  const zip = await openZip(path);
  const maxEntries = options.maxEntries ?? 10_000;
  const names: string[] = [];
  const files = new Map<string, Buffer>();

  return new Promise<ZipContents>((resolve, reject) => {
    const fail = (error: unknown) => {
      zip.close();
      reject(error instanceof ZipError ? error : new ZipError(String(error)));
    };
    zip.on("error", fail);
    zip.on("end", () => resolve({ names, files }));
    zip.on("entry", (entry: yauzl.Entry) => {
      const name = entry.fileName;
      if (isUnsafeEntryName(name))
        return fail(new ZipError(`Unsafe entry ${name}`));
      names.push(name);
      if (names.length > maxEntries)
        return fail(new ZipError("Too many entries"));
      if (name.endsWith("/") || !options.wanted(name)) return zip.readEntry();

      const truncateAt = options.truncateAt?.(name);
      const limit = truncateAt ?? options.maxEntryBytes;
      readEntry(zip, entry, limit, truncateAt !== undefined)
        .then((data) => {
          files.set(name, data);
          zip.readEntry();
        })
        .catch(fail);
    });
    zip.readEntry();
  });
}
