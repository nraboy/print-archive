import type { StlWorkerReply } from "./stl-worker";

/**
 * A worker per model, ended afterwards so its memory goes with it. Resolves to
 * null where the browser can't draw in a worker.
 */
export function renderStlInWorker(model: Blob): Promise<Blob | null> {
  if (typeof Worker === "undefined" || typeof OffscreenCanvas === "undefined") {
    return Promise.resolve(null);
  }
  const worker = new Worker(new URL("./stl-worker.ts", import.meta.url), {
    type: "module",
  });
  return new Promise<Blob | null>((resolve, reject) => {
    worker.onmessage = ({ data }: MessageEvent<StlWorkerReply>) => {
      if ("error" in data) reject(new Error(data.error));
      else resolve("png" in data ? data.png : null);
    };
    worker.onerror = (event) =>
      reject(new Error(event.message || "Couldn't draw the model"));
    worker.postMessage(model);
  }).finally(() => worker.terminate());
}
