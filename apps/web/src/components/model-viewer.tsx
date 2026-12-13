import { Loader2 } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { WebGLRenderer, type BufferGeometry } from "three";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";
import { PlateSwitcher } from "@/components/plate-switcher";
import type { ModelFormat } from "@/lib/thumbnails";
import { createModelScene, parseStl } from "@/lib/viewer/scene";
import { ThreeMfModel } from "@/lib/viewer/threemf";

async function download(
  url: string,
  signal: AbortSignal,
  onProgress: (fraction: number | null) => void,
): Promise<Blob> {
  const res = await fetch(url, { credentials: "same-origin", signal });
  if (!res.ok || !res.body) {
    throw new Error(`Couldn't load the model (${res.status})`);
  }
  const total = Number(res.headers.get("Content-Length")) || 0;
  const reader = res.body.getReader();
  const chunks: Uint8Array<ArrayBuffer>[] = [];
  let received = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    chunks.push(value);
    received += value.length;
    onProgress(total ? received / total : null);
  }
  return new Blob(chunks);
}

/** Draws one geometry with orbit controls; disposes everything on change. */
function useRenderer(
  container: React.RefObject<HTMLDivElement | null>,
  geometry: BufferGeometry | null,
) {
  useEffect(() => {
    const element = container.current;
    if (!element || !geometry) return;
    const width = element.clientWidth || 1;
    const height = element.clientHeight || 1;

    const renderer = new WebGLRenderer({ antialias: true, alpha: true });
    renderer.setPixelRatio(window.devicePixelRatio);
    renderer.setSize(width, height);
    renderer.domElement.className = "block size-full";
    element.appendChild(renderer.domElement);

    const model = createModelScene(geometry, width / height);
    const controls = new OrbitControls(model.camera, renderer.domElement);
    controls.target.copy(model.target);
    controls.enableDamping = true;
    controls.update();

    let frame = 0;
    const loop = () => {
      frame = requestAnimationFrame(loop);
      controls.update();
      renderer.render(model.scene, model.camera);
    };
    loop();

    const resize = new ResizeObserver(() => {
      const w = element.clientWidth || 1;
      const h = element.clientHeight || 1;
      model.camera.aspect = w / h;
      model.camera.updateProjectionMatrix();
      renderer.setSize(w, h);
    });
    resize.observe(element);

    return () => {
      cancelAnimationFrame(frame);
      resize.disconnect();
      controls.dispose();
      model.dispose();
      renderer.dispose();
      renderer.domElement.remove();
    };
  }, [container, geometry]);
}

const errorMessage = (error: unknown) =>
  error instanceof Error ? error.message : "Couldn't show the model";

interface ViewerProps {
  url: string;
  label: string;
  format: ModelFormat;
  initialPlate?: number | undefined;
}

/**
 * Interactive viewer: drag to rotate, scroll to zoom, right-drag to pan.
 * 3MFs show one plate at a time, with a control to switch plates.
 */
export default function ModelViewer(props: ViewerProps) {
  // A new file gets a fresh viewer, so no state needs resetting.
  const key = `${props.format}:${props.url}:${props.initialPlate ?? ""}`;
  return <Viewer key={key} {...props} />;
}

function Viewer({ url, label, format, initialPlate }: ViewerProps) {
  const container = useRef<HTMLDivElement>(null);
  const [progress, setProgress] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [threeMf, setThreeMf] = useState<ThreeMfModel | null>(null);
  const [plate, setPlate] = useState<number | null>(null);
  const [built, setBuilt] = useState<{
    plate: number | null;
    geometry: BufferGeometry;
  } | null>(null);
  const geometry = built && built.plate === plate ? built.geometry : null;
  useRenderer(container, geometry);

  useEffect(() => {
    const abort = new AbortController();
    download(url, abort.signal, setProgress)
      .then(async (blob) => {
        if (format === "3mf") {
          const model = await ThreeMfModel.open(blob);
          if (abort.signal.aborted) return;
          setThreeMf(model);
          const wanted = model.plates.find((p) => p.index === initialPlate);
          setPlate(wanted?.index ?? model.plates[0]?.index ?? 1);
        } else {
          const parsed = parseStl(await blob.arrayBuffer());
          if (!abort.signal.aborted)
            setBuilt({ plate: null, geometry: parsed });
        }
      })
      .catch((err: unknown) => {
        if (!abort.signal.aborted) setError(errorMessage(err));
      });
    return () => abort.abort();
  }, [url, format, initialPlate]);

  // 3MF: build the selected plate.
  useEffect(() => {
    if (!threeMf || plate === null) return;
    let cancelled = false;
    threeMf
      .plateGeometry(plate)
      .then((geometry) => {
        if (!cancelled) setBuilt({ plate, geometry });
      })
      .catch((err: unknown) => {
        if (!cancelled) setError(errorMessage(err));
      });
    return () => {
      cancelled = true;
    };
  }, [threeMf, plate]);

  const plates = threeMf?.plates ?? [];
  const loadingMessage = threeMf ? "Preparing plate" : "Loading model";

  return (
    <div className="relative size-full">
      <div
        ref={container}
        role="img"
        aria-label={`3D view of ${label}`}
        className="size-full touch-none"
      />
      {(error !== null || geometry === null) && (
        <div className="text-muted-foreground absolute inset-0 flex items-center justify-center gap-2 text-sm">
          {error !== null ? (
            <span className="text-destructive">{error}</span>
          ) : (
            <>
              <Loader2 className="size-4 animate-spin" aria-hidden />
              {loadingMessage}
              {!threeMf &&
                progress !== null &&
                ` ${Math.round(progress * 100)}%`}
              …
            </>
          )}
        </div>
      )}
      {plates.length > 1 && plate !== null && (
        <div className="absolute inset-x-2 bottom-2 flex justify-center">
          <PlateSwitcher
            plates={plates}
            selected={plate}
            onSelect={(index) => {
              setError(null);
              setPlate(index);
            }}
          />
        </div>
      )}
    </div>
  );
}
