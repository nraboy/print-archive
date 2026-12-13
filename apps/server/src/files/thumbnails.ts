import { THUMBNAIL_MAX_DIMENSION } from "@print-archive/shared";

const PNG_SIGNATURE = Buffer.from([
  0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a,
]);

/** Checks the PNG signature and that the IHDR size is sensible. */
export function isAcceptablePng(data: Buffer): boolean {
  if (data.length < 24 || !data.subarray(0, 8).equals(PNG_SIGNATURE)) {
    return false;
  }
  if (data.toString("latin1", 12, 16) !== "IHDR") return false;
  const width = data.readUInt32BE(16);
  const height = data.readUInt32BE(20);
  return (
    width > 0 &&
    height > 0 &&
    width <= THUMBNAIL_MAX_DIMENSION &&
    height <= THUMBNAIL_MAX_DIMENSION
  );
}
