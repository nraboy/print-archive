import {
  MODEL_HEAD_BYTES,
  prefilledProfileName,
  profileTextFromMetadata,
  readModelMetadata,
} from "@print-archive/shared";
import { ZipReader } from "./zip";

/**
 * The name and description a new profile starts with, read in the browser
 * from just the start of the 3MF's main model (no matter how big the file).
 * Falls back to the filename when the 3MF can't be read.
 */
export async function readProfilePrefill(
  file: File,
): Promise<{ name: string; description: string }> {
  try {
    const zip = await ZipReader.open(file);
    const head = await zip.text("3D/3dmodel.model", MODEL_HEAD_BYTES);
    if (head !== null) {
      const text = profileTextFromMetadata(readModelMetadata(head));
      return {
        name: prefilledProfileName(text.title, file.name),
        description: text.description ?? "",
      };
    }
  } catch {
    // Not readable here; the server decides whether it's a valid 3MF.
  }
  return { name: prefilledProfileName(null, file.name), description: "" };
}
