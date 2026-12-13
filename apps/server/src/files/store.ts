import { randomUUID } from "node:crypto";
import { writeFile } from "node:fs/promises";
import path from "node:path";
import type { FileStorage } from "./storage";

/** Writes via the cache volume and renames, so readers never see half a file. */
export async function storeBuffer(
  storage: FileStorage,
  destination: string,
  data: Buffer,
): Promise<void> {
  const temp = path.join(
    storage.uploadTempDir,
    `store-${randomUUID()}${path.extname(destination)}`,
  );
  await writeFile(temp, data);
  try {
    await storage.moveIn(temp, destination);
  } catch (error) {
    await storage.removeFile(temp);
    throw error;
  }
}
