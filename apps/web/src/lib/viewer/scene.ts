/**
 * Shared three.js setup for the interactive viewer and thumbnail snapshots,
 * so both look the same. Imported lazily: three.js is a large dependency.
 */
import {
  AmbientLight,
  Box3,
  BufferGeometry,
  Color,
  DirectionalLight,
  HemisphereLight,
  Mesh,
  MeshStandardMaterial,
  PerspectiveCamera,
  Scene,
  Sphere,
  SRGBColorSpace,
  Vector3,
  WebGLRenderer,
} from "three";
import { STLLoader } from "three/addons/loaders/STLLoader.js";

export const MODEL_COLOR = new Color("#8a9bb0");
/** Three-quarter view from the front right, slightly above. */
const VIEW_DIRECTION = new Vector3(1, -1.2, 0.9).normalize();
const FIELD_OF_VIEW = 35;

export const THUMBNAIL_WIDTH = 640;
export const THUMBNAIL_HEIGHT = 480;

export function parseStl(data: ArrayBuffer): BufferGeometry {
  return prepareGeometry(new STLLoader().parse(data));
}

/** Centres a model on the build plate and derives normals for shading. */
export function prepareGeometry(geometry: BufferGeometry): BufferGeometry {
  if (!geometry.getAttribute("position")?.count) {
    throw new Error("The model has no triangles");
  }
  geometry.computeBoundingBox();
  // Rest the model on the build plate (z = 0), centred on x/y.
  const box = geometry.boundingBox ?? new Box3();
  const center = box.getCenter(new Vector3());
  geometry.translate(-center.x, -center.y, -box.min.z);
  geometry.computeBoundingSphere();
  // Exporters often write zero or wrong normals; derive them from the
  // triangles instead (flat shading, since STL triangles aren't shared).
  geometry.deleteAttribute("normal");
  geometry.computeVertexNormals();
  return geometry;
}

export interface ModelScene {
  scene: Scene;
  camera: PerspectiveCamera;
  /** Point the camera looks at (the model's centre). */
  target: Vector3;
  dispose: () => void;
}

/**
 * A filament colour, kept off the extremes so white and black models still
 * show their shape against either theme. Gray-blue when there's none.
 */
export function modelColor(filament: unknown): Color {
  if (typeof filament !== "string") return MODEL_COLOR;
  const hsl = { h: 0, s: 0, l: 0 };
  new Color(filament).getHSL(hsl, SRGBColorSpace);
  const lightness = Math.min(Math.max(hsl.l, 0.2), 0.75);
  return new Color().setHSL(hsl.h, hsl.s, lightness, SRGBColorSpace);
}

/** STLs are Z-up (like slicers), so the camera uses Z as "up" too. */
export function createModelScene(
  geometry: BufferGeometry,
  aspect: number,
): ModelScene {
  const scene = new Scene();
  const material = new MeshStandardMaterial({
    color: modelColor(geometry.userData.color),
    roughness: 0.6,
    metalness: 0.05,
    flatShading: false,
  });
  scene.add(new Mesh(geometry, material));

  scene.add(new AmbientLight(0xffffff, 0.35));
  const sky = new HemisphereLight(0xffffff, 0x445566, 1.2);
  sky.position.set(0, 0, 1);
  scene.add(sky);
  const key = new DirectionalLight(0xffffff, 1.6);
  key.position.set(1, -1, 2);
  scene.add(key);
  const fill = new DirectionalLight(0xffffff, 0.5);
  fill.position.set(-1.5, 1, 0.5);
  scene.add(fill);

  const camera = new PerspectiveCamera(FIELD_OF_VIEW, aspect, 0.1, 10_000);
  camera.up.set(0, 0, 1);
  const sphere = geometry.boundingSphere ?? new Sphere();
  const target = sphere.center.clone();
  frameCamera(camera, sphere);

  return {
    scene,
    camera,
    target,
    dispose: () => {
      material.dispose();
      geometry.dispose();
    },
  };
}

/** Places the camera so the whole model fits, from the standard angle. */
export function frameCamera(camera: PerspectiveCamera, sphere: Sphere): void {
  const radius = Math.max(sphere.radius, 0.001);
  const verticalFov = (camera.fov * Math.PI) / 180;
  const horizontalFov =
    2 * Math.atan(Math.tan(verticalFov / 2) * camera.aspect);
  const fit = Math.min(verticalFov, horizontalFov);
  const distance = (radius / Math.sin(fit / 2)) * 1.05;
  camera.position.copy(sphere.center).addScaledVector(VIEW_DIRECTION, distance);
  camera.near = Math.max(distance / 1000, 0.01);
  camera.far = distance * 100;
  camera.lookAt(sphere.center);
  camera.updateProjectionMatrix();
}

/** The page's canvas, or in a worker (no document) an offscreen one. */
function snapshotCanvas(): HTMLCanvasElement | OffscreenCanvas {
  if (typeof document === "undefined") {
    return new OffscreenCanvas(THUMBNAIL_WIDTH, THUMBNAIL_HEIGHT);
  }
  const canvas = document.createElement("canvas");
  canvas.width = THUMBNAIL_WIDTH;
  canvas.height = THUMBNAIL_HEIGHT;
  return canvas;
}

function toPng(canvas: HTMLCanvasElement | OffscreenCanvas): Promise<Blob> {
  if ("convertToBlob" in canvas) {
    return canvas.convertToBlob({ type: "image/png" });
  }
  return new Promise<Blob>((resolve, reject) =>
    canvas.toBlob(
      (blob) =>
        blob ? resolve(blob) : reject(new Error("Couldn't capture image")),
      "image/png",
    ),
  );
}

/** Renders the standard view to a transparent PNG. */
export async function renderSnapshot(geometry: BufferGeometry): Promise<Blob> {
  const canvas = snapshotCanvas();
  const renderer = new WebGLRenderer({
    canvas,
    antialias: true,
    alpha: true,
    preserveDrawingBuffer: true,
  });
  renderer.setPixelRatio(1);
  renderer.setSize(THUMBNAIL_WIDTH, THUMBNAIL_HEIGHT, false);
  const model = createModelScene(geometry, THUMBNAIL_WIDTH / THUMBNAIL_HEIGHT);
  try {
    renderer.render(model.scene, model.camera);
    return await toPng(canvas);
  } finally {
    model.dispose();
    renderer.dispose();
    renderer.forceContextLoss();
  }
}
