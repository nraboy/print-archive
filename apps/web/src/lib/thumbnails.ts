import { projectResponseSchema, type Project } from "@print-archive/shared";
import { api } from "./api";

/** Where the model comes from: the file just uploaded, or its download URL. */
export type ModelSource = Blob | string;

export type ModelFormat = "stl" | "3mf";

async function readModel(source: ModelSource): Promise<Blob> {
  if (typeof source !== "string") return source;
  const res = await fetch(source, { credentials: "same-origin" });
  if (!res.ok) throw new Error(`Couldn't load the model (${res.status})`);
  return res.blob();
}

async function renderModel(blob: Blob, format: ModelFormat): Promise<Blob> {
  if (format === "stl") {
    const { renderStlInWorker } = await import("./viewer/render-stl");
    const png = await renderStlInWorker(blob);
    if (png) return png;
  }
  const [{ parseStl, renderSnapshot }, { ThreeMfModel }] = await Promise.all([
    import("./viewer/scene"),
    import("./viewer/threemf"),
  ]);
  if (format === "stl") {
    return renderSnapshot(parseStl(await blob.arrayBuffer()));
  }
  const model = await ThreeMfModel.open(blob);
  return renderSnapshot(await model.plateGeometry(model.plates[0]?.index ?? 1));
}

/**
 * Renders a model in this browser (an STL, or a 3MF's first plate) and
 * stores the snapshot as the version's thumbnail. Returns the updated project.
 */
export async function generateThumbnail(
  versionId: string,
  source: ModelSource,
  format: ModelFormat = "stl",
): Promise<Project> {
  const png = await renderModel(await readModel(source), format);
  return (
    await api.putBlob(
      `/api/files/${versionId}/thumbnail`,
      png,
      projectResponseSchema,
    )
  ).project;
}

/**
 * Bigger models aren't rendered unasked: it can freeze or crash the tab. The
 * owner can still ask for it with "Generate thumbnail".
 */
export const AUTO_RENDER_MAX_BYTES: Record<ModelFormat, number> = {
  "3mf": 25 * 1024 * 1024,
  stl: 100 * 1024 * 1024,
};

/**
 * After an upload: the latest versions without a thumbnail, paired with
 * the local file the user just picked (matched by name), so nothing has to be
 * downloaded again.
 */
export interface ThumbnailJob {
  versionId: string;
  source: ModelSource;
  format: ModelFormat;
}

export function pendingThumbnails(
  project: Project,
  localFiles: File[],
): ThumbnailJob[] {
  const byName = new Map(localFiles.map((f) => [f.name.toLowerCase(), f]));
  const job = (
    latest:
      | {
          id: string;
          originalFilename: string;
          sizeBytes: number;
          thumbnailUrl: string | null;
        }
      | undefined,
    format: ModelFormat,
  ): ThumbnailJob[] => {
    if (!latest || latest.thumbnailUrl) return [];
    if (latest.sizeBytes > AUTO_RENDER_MAX_BYTES[format]) return [];
    const local = byName.get(latest.originalFilename.toLowerCase());
    return local ? [{ versionId: latest.id, source: local, format }] : [];
  };
  return [
    ...project.profiles.flatMap((profile) => job(profile.versions[0], "3mf")),
    ...project.sourceFiles.flatMap((file) =>
      file.kind === "stl" ? job(file.versions[0], "stl") : [],
    ),
  ];
}

// --- Background generation, with progress visible to any component ---

const inProgress = new Set<string>();
const failed = new Set<string>();
const listeners = new Set<() => void>();
let snapshot = { inProgress: new Set<string>(), failed: new Set<string>() };

function publish() {
  snapshot = { inProgress: new Set(inProgress), failed: new Set(failed) };
  for (const listener of listeners) listener();
}

export function subscribeThumbnailJobs(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function thumbnailJobs() {
  return snapshot;
}

/**
 * Renders thumbnails one at a time (they're memory-hungry) and hands each
 * updated project to onDone. Keeps going if the user navigates away.
 */
export async function generateThumbnails(
  jobs: ThumbnailJob[],
  onDone: (project: Project) => void,
): Promise<void> {
  for (const job of jobs) {
    inProgress.add(job.versionId);
    failed.delete(job.versionId);
    publish();
    try {
      onDone(await generateThumbnail(job.versionId, job.source, job.format));
    } catch (error) {
      console.warn("Thumbnail generation failed", error);
      failed.add(job.versionId);
    } finally {
      inProgress.delete(job.versionId);
      publish();
    }
  }
}
