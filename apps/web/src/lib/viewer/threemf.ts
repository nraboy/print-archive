/**
 * Loads 3MF plates for the viewer and thumbnails. Only the objects on the
 * requested plate are decompressed and parsed. Imported lazily with three.js.
 */
import { BufferAttribute, BufferGeometry, Matrix4, Vector3 } from "three";
import { ZipReader } from "../zip";
import { prepareGeometry } from "./scene";

const MAIN_MODEL = "3D/3dmodel.model";

interface Component {
  path: string | null;
  objectId: string;
  transform: Matrix4;
}

interface ObjectDef {
  vertices: Float32Array | null;
  triangles: Uint32Array | null;
  components: Component[];
}

interface ModelFile {
  objects: Map<string, ObjectDef>;
  build: { objectId: string; transform: Matrix4 }[];
}

export interface PlateSummary {
  index: number;
  name: string | null;
}

const TAG =
  /<(\/?)(?:[A-Za-z_][\w.-]*:)?(object|vertex|triangle|component|item)\b([^>]*)>/g;
const attribute = (name: string) => new RegExp(`(?:^|\\s)${name}="([^"]*)"`);
const ATTR = {
  id: attribute("id"),
  x: attribute("x"),
  y: attribute("y"),
  z: attribute("z"),
  v1: attribute("v1"),
  v2: attribute("v2"),
  v3: attribute("v3"),
  objectid: attribute("objectid"),
  transform: attribute("transform"),
  path: attribute("[\\w.-]+:path"),
};

const read = (attrs: string, re: RegExp) => re.exec(attrs)?.[1];

/** 3MF matrices are 4×3, row-vector convention ("m00 m01 m02 m10 … m32"). */
export function parseTransform(value: string | undefined): Matrix4 {
  const m = new Matrix4();
  const n = value?.trim().split(/\s+/).map(Number);
  if (!n || n.length !== 12 || n.some((x) => !Number.isFinite(x))) return m;
  return m.set(
    n[0]!,
    n[3]!,
    n[6]!,
    n[9]!,
    n[1]!,
    n[4]!,
    n[7]!,
    n[10]!,
    n[2]!,
    n[5]!,
    n[8]!,
    n[11]!,
    0,
    0,
    0,
    1,
  );
}

/** Growable typed buffer, so millions of vertices don't become JS arrays. */
class Grow<T extends Float32Array | Uint32Array> {
  length = 0;
  constructor(private data: T) {}
  push(a: number, b: number, c: number) {
    if (this.length + 3 > this.data.length) {
      const next = new (this.data.constructor as new (n: number) => T)(
        this.data.length * 2,
      );
      next.set(this.data);
      this.data = next;
    }
    this.data[this.length++] = a;
    this.data[this.length++] = b;
    this.data[this.length++] = c;
  }
  result(): T {
    return this.data.slice(0, this.length) as T;
  }
}

/** Fast tag scan (DOMParser would choke on 100+ MB meshes). */
export function parseModelXml(text: string): ModelFile {
  const objects = new Map<string, ObjectDef>();
  const build: ModelFile["build"] = [];
  let current: {
    id: string;
    vertices: Grow<Float32Array>;
    triangles: Grow<Uint32Array>;
    components: Component[];
  } | null = null;

  for (const match of text.matchAll(TAG)) {
    const [, closing, tag, attrs = ""] = match;
    switch (tag) {
      case "object":
        if (closing) {
          if (current) {
            objects.set(current.id, {
              vertices: current.vertices.length
                ? current.vertices.result()
                : null,
              triangles: current.triangles.length
                ? current.triangles.result()
                : null,
              components: current.components,
            });
          }
          current = null;
        } else {
          current = {
            id: read(attrs, ATTR.id) ?? "",
            vertices: new Grow(new Float32Array(3 * 1024)),
            triangles: new Grow(new Uint32Array(3 * 1024)),
            components: [],
          };
          if (attrs.trimEnd().endsWith("/")) {
            objects.set(current.id, {
              vertices: null,
              triangles: null,
              components: [],
            });
            current = null;
          }
        }
        break;
      case "vertex":
        current?.vertices.push(
          Number(read(attrs, ATTR.x)),
          Number(read(attrs, ATTR.y)),
          Number(read(attrs, ATTR.z)),
        );
        break;
      case "triangle":
        current?.triangles.push(
          Number(read(attrs, ATTR.v1)),
          Number(read(attrs, ATTR.v2)),
          Number(read(attrs, ATTR.v3)),
        );
        break;
      case "component":
        current?.components.push({
          path: read(attrs, ATTR.path) ?? null,
          objectId: read(attrs, ATTR.objectid) ?? "",
          transform: parseTransform(read(attrs, ATTR.transform)),
        });
        break;
      case "item":
        if (!closing) {
          build.push({
            objectId: read(attrs, ATTR.objectid) ?? "",
            transform: parseTransform(read(attrs, ATTR.transform)),
          });
        }
        break;
    }
  }
  return { objects, build };
}

interface PlateDef extends PlateSummary {
  objectIds: Set<string>;
}

function readPlates(modelSettings: string | null): PlateDef[] {
  if (!modelSettings) return [];
  const doc = new DOMParser().parseFromString(modelSettings, "application/xml");
  return [...doc.querySelectorAll("plate")].map((plate, i) => {
    const meta = (el: Element, key: string) =>
      [...el.children]
        .find((c) => c.tagName === "metadata" && c.getAttribute("key") === key)
        ?.getAttribute("value") ?? null;
    const name = meta(plate, "plater_name")?.trim();
    return {
      index: Number(meta(plate, "plater_id")) || i + 1,
      name: name ? name : null,
      objectIds: new Set(
        [...plate.querySelectorAll("model_instance")].flatMap((instance) => {
          const id = meta(instance, "object_id");
          return id ? [id] : [];
        }),
      ),
    };
  });
}

/**
 * The one colour to draw a set of objects in: that of the filament assigned
 * to the most parts (the lowest-numbered on a tie). Null without slicer
 * settings. Colours painted onto surfaces aren't read.
 */
export function filamentColor(
  modelSettings: string | null,
  projectSettings: string | null,
  objectIds: ReadonlySet<string>,
): string | null {
  let colors: unknown;
  try {
    colors = (
      JSON.parse(projectSettings ?? "{}") as { filament_colour?: unknown }
    ).filament_colour;
  } catch {
    return null;
  }
  if (!Array.isArray(colors)) return null;

  const uses = new Map<number, number>();
  const doc = new DOMParser().parseFromString(
    modelSettings ?? "<config/>",
    "application/xml",
  );
  const extruderOf = (el: Element) =>
    Number(
      [...el.children]
        .find(
          (c) =>
            c.tagName === "metadata" && c.getAttribute("key") === "extruder",
        )
        ?.getAttribute("value"),
    ) || null;
  for (const object of doc.querySelectorAll("object")) {
    if (!objectIds.has(object.getAttribute("id") ?? "")) continue;
    const parts = [...object.children].filter((c) => c.tagName === "part");
    // Modifiers, support blockers and cut-outs aren't printed.
    const printed = parts.filter(
      (c) => (c.getAttribute("subtype") ?? "normal_part") === "normal_part",
    );
    for (const part of parts.length ? printed : [object]) {
      const extruder = extruderOf(part) ?? extruderOf(object) ?? 1;
      uses.set(extruder, (uses.get(extruder) ?? 0) + 1);
    }
  }
  const [most] = [...uses].sort((a, b) => b[1] - a[1] || a[0] - b[0]);
  const color: unknown = colors[(most?.[0] ?? 1) - 1];
  // "#RRGGBB", sometimes followed by an alpha byte.
  const rgb = typeof color === "string" && /^#[0-9a-f]{6}/i.exec(color);
  return rgb ? rgb[0] : null;
}

const normalizePath = (path: string) => path.replace(/^\//, "");

export class ThreeMfModel {
  private readonly files = new Map<string, Promise<ModelFile>>();

  private constructor(
    private readonly zip: ZipReader,
    private readonly main: ModelFile,
    private readonly plateDefs: PlateDef[],
    private readonly modelSettings: string | null,
    private readonly projectSettings: string | null,
  ) {}

  static async open(blob: Blob): Promise<ThreeMfModel> {
    const zip = await ZipReader.open(blob);
    const text = await zip.text(MAIN_MODEL);
    if (text === null) throw new Error("This 3MF has no 3D model");
    const main = parseModelXml(text);
    const modelSettings = await zip.text("Metadata/model_settings.config");
    const projectSettings = await zip.text("Metadata/project_settings.config");
    let plates = readPlates(modelSettings);
    // Other slicers: everything on one plate.
    if (plates.length === 0 || plates.every((p) => p.objectIds.size === 0)) {
      plates = [
        {
          index: 1,
          name: null,
          objectIds: new Set(main.build.map((b) => b.objectId)),
        },
      ];
    }
    return new ThreeMfModel(zip, main, plates, modelSettings, projectSettings);
  }

  get plates(): PlateSummary[] {
    return this.plateDefs.map(({ index, name }) => ({ index, name }));
  }

  private file(path: string | null): Promise<ModelFile> {
    if (path === null) return Promise.resolve(this.main);
    const key = normalizePath(path);
    let file = this.files.get(key);
    if (!file) {
      file = this.zip.text(key).then((text) => {
        if (text === null) throw new Error(`Missing ${key}`);
        return parseModelXml(text);
      });
      this.files.set(key, file);
    }
    return file;
  }

  private async collect(
    file: ModelFile,
    objectId: string,
    transform: Matrix4,
    out: Grow<Float32Array>,
    depth = 0,
  ): Promise<void> {
    if (depth > 16) return;
    const object = file.objects.get(objectId);
    if (!object) return;
    if (object.vertices && object.triangles) {
      const { vertices, triangles } = object;
      const v = new Vector3();
      for (let i = 0; i < triangles.length; i++) {
        const at = triangles[i]! * 3;
        v.set(vertices[at]!, vertices[at + 1]!, vertices[at + 2]).applyMatrix4(
          transform,
        );
        out.push(v.x, v.y, v.z);
      }
    }
    for (const component of object.components) {
      const target = component.path ? await this.file(component.path) : file;
      const combined = transform.clone().multiply(component.transform);
      await this.collect(target, component.objectId, combined, out, depth + 1);
    }
  }

  /** Every object on the plate, placed as in the slicer, as one geometry. */
  async plateGeometry(index: number): Promise<BufferGeometry> {
    const plate =
      this.plateDefs.find((p) => p.index === index) ?? this.plateDefs[0];
    const out = new Grow(new Float32Array(3 * 64 * 1024));
    for (const item of this.main.build) {
      if (plate && !plate.objectIds.has(item.objectId)) continue;
      await this.collect(this.main, item.objectId, item.transform, out);
    }
    if (out.length === 0) throw new Error("This plate has nothing to show");
    const geometry = new BufferGeometry();
    geometry.setAttribute("position", new BufferAttribute(out.result(), 3));
    geometry.userData.color = filamentColor(
      this.modelSettings,
      this.projectSettings,
      plate?.objectIds ?? new Set(),
    );
    return prepareGeometry(geometry);
  }
}
