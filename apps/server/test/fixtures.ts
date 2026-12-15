import sharp from "sharp";
import yazl from "yazl";
import yauzl from "yauzl";

/** Minimal valid binary STL with `triangles` facets. */
export function binaryStl(triangles = 1, header = "binary stl"): Buffer {
  const buffer = Buffer.alloc(84 + triangles * 50);
  buffer.write(header.padEnd(80, " "), 0, "latin1");
  buffer.writeUInt32LE(triangles, 80);
  for (let i = 0; i < triangles; i++) {
    const offset = 84 + i * 50;
    // normal (0,0,1), vertices (0,0,0) (1,0,0) (0,1,0)
    buffer.writeFloatLE(1, offset + 8);
    buffer.writeFloatLE(1, offset + 24);
    buffer.writeFloatLE(1, offset + 40);
  }
  return buffer;
}

export function asciiStl(name = "part"): Buffer {
  return Buffer.from(
    `solid ${name}
  facet normal 0 0 1
    outer loop
      vertex 0 0 0
      vertex 1 0 0
      vertex 0 1 0
    endloop
  endfacet
endsolid ${name}
`,
  );
}

/** A tiny ZIP, standing in for a FreeCAD document. */
export function pdf(): Buffer {
  return Buffer.from("%PDF-1.4\n1 0 obj<<>>endobj\ntrailer<<>>\n%%EOF\n");
}

export async function fcstd(): Promise<Buffer> {
  const zip = new yazl.ZipFile();
  zip.addBuffer(Buffer.from("<Document/>"), "Document.xml");
  zip.end();
  const chunks: Buffer[] = [];
  for await (const chunk of zip.outputStream) chunks.push(chunk as Buffer);
  return Buffer.concat(chunks);
}

/** Reads a ZIP buffer into a map of entry name → contents. */
export function unzip(buffer: Buffer): Promise<Map<string, Buffer>> {
  return new Promise((resolve, reject) => {
    yauzl.fromBuffer(buffer, { lazyEntries: true }, (error, zip) => {
      if (error) return reject(error);
      const entries = new Map<string, Buffer>();
      zip.on("entry", (entry: yauzl.Entry) => {
        zip.openReadStream(entry, (err, stream) => {
          if (err) return reject(err);
          const chunks: Buffer[] = [];
          stream.on("data", (c: Buffer) => chunks.push(c));
          stream.on("end", () => {
            entries.set(entry.fileName, Buffer.concat(chunks));
            zip.readEntry();
          });
        });
      });
      zip.on("end", () => resolve(entries));
      zip.on("error", reject);
      zip.readEntry();
    });
  });
}

/** Each entry's compression method: 0 stored, 8 deflated. */
export function zipMethods(buffer: Buffer): Promise<Map<string, number>> {
  return new Promise((resolve, reject) => {
    yauzl.fromBuffer(buffer, { lazyEntries: true }, (error, zip) => {
      if (error) return reject(error);
      const methods = new Map<string, number>();
      zip.on("entry", (entry: yauzl.Entry) => {
        methods.set(entry.fileName, entry.compressionMethod);
        zip.readEntry();
      });
      zip.on("end", () => resolve(methods));
      zip.on("error", reject);
      zip.readEntry();
    });
  });
}

async function zipBuffer(
  entries: Record<string, string | Buffer>,
  compress = true,
): Promise<Buffer> {
  const zip = new yazl.ZipFile();
  for (const [name, content] of Object.entries(entries)) {
    zip.addBuffer(
      Buffer.isBuffer(content) ? content : Buffer.from(content),
      name,
      { compress },
    );
  }
  zip.end();
  const chunks: Buffer[] = [];
  for await (const chunk of zip.outputStream) chunks.push(chunk as Buffer);
  return Buffer.concat(chunks);
}

const xmlEscape = (s: string) =>
  s
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");

const TETRAHEDRON = `<mesh><vertices>
<vertex x="0" y="0" z="0"/><vertex x="10" y="0" z="0"/><vertex x="0" y="10" z="0"/><vertex x="0" y="0" z="10"/>
</vertices><triangles>
<triangle v1="0" v2="2" v3="1"/><triangle v1="0" v2="1" v3="3"/><triangle v1="1" v2="2" v3="3"/><triangle v1="0" v2="3" v3="2"/>
</triangles></mesh>`;

export interface ThreeMfOptions {
  title?: string;
  profileTitle?: string;
  /** Stored like Bambu Studio does: HTML, escaped inside the XML. */
  profileDescriptionHtml?: string;
  application?: string;
  plates?: {
    name: string;
    objects: { name: string; overrides?: Record<string, string> }[];
  }[];
  settings?: Record<string, unknown>;
  /** Plate numbers that get a saved image, as slicers write them. */
  images?: number[];
}

/** A slicer's plate image: a square with a block in the middle. */
async function plateImage(): Promise<Buffer> {
  const block = await sharp({
    create: { width: 200, height: 100, channels: 4, background: "#9d432c" },
  })
    .png()
    .toBuffer();
  return sharp({
    create: {
      width: 512,
      height: 512,
      channels: 4,
      background: { r: 0, g: 0, b: 0, alpha: 0 },
    },
  })
    .composite([{ input: block }])
    .png()
    .toBuffer();
}

/** Laid out like a Bambu Studio / OrcaSlicer project 3MF (see samples). */
/** Print settings as Bambu Studio writes them (a small subset). */
export const BAMBU_SETTINGS: Record<string, unknown> = {
  printer_model: "Bambu Lab X2D",
  printer_settings_id: "Bambu Lab X2D 0.4 nozzle",
  print_settings_id: "0.20mm Standard @BBL X2D",
  nozzle_diameter: ["0.4", "0.4"],
  filament_type: ["PLA"],
  filament_colour: ["#9D432C"],
  filament_vendor: ["Bambu Lab"],
  filament_settings_id: ["Bambu PLA Basic @BBL X2D 0.4 nozzle"],
  layer_height: "0.2",
  wall_loops: "2",
  sparse_infill_density: "15%",
  enable_support: "0",
  support_type: "tree(auto)",
  brim_type: "auto_brim",
};

export async function bambuThreeMf(
  options: ThreeMfOptions = {},
): Promise<Buffer> {
  const plates = options.plates ?? [
    { name: "", objects: [{ name: "part.stl" }] },
  ];
  const meta = (name: string, value = "") =>
    ` <metadata name="${name}">${xmlEscape(value)}</metadata>\n`;
  let objectId = 1;
  const resources: string[] = [];
  const build: string[] = [];
  const objectFiles: Record<string, string> = {};
  const objectSettings: string[] = [];
  const plateSettings: string[] = [];

  plates.forEach((plate, p) => {
    const instances: string[] = [];
    plate.objects.forEach((object) => {
      const meshId = objectId++;
      const id = objectId++;
      const file = `3D/Objects/object_${meshId}.model`;
      objectFiles[file] =
        `<?xml version="1.0" encoding="UTF-8"?>\n<model unit="millimeter" xmlns="http://schemas.microsoft.com/3dmanufacturing/core/2015/02"><resources><object id="${meshId}" type="model">${TETRAHEDRON}</object></resources></model>`;
      resources.push(
        `<object id="${id}" type="model"><components><component p:path="/${file}" objectid="${meshId}" transform="1 0 0 0 1 0 0 0 1 0 0 0"/></components></object>`,
      );
      build.push(
        `<item objectid="${id}" transform="1 0 0 0 1 0 0 0 1 ${p * 300} 0 0" printable="1"/>`,
      );
      const overrides = Object.entries(object.overrides ?? {})
        .map(([k, v]) => `    <metadata key="${k}" value="${xmlEscape(v)}"/>\n`)
        .join("");
      objectSettings.push(
        `  <object id="${id}">\n    <metadata key="name" value="${xmlEscape(object.name)}"/>\n    <metadata key="extruder" value="1"/>\n${overrides}  </object>`,
      );
      instances.push(
        `    <model_instance>\n      <metadata key="object_id" value="${id}"/>\n      <metadata key="instance_id" value="0"/>\n    </model_instance>`,
      );
    });
    plateSettings.push(
      `  <plate>\n    <metadata key="plater_id" value="${p + 1}"/>\n    <metadata key="plater_name" value="${xmlEscape(plate.name)}"/>\n${instances.join("\n")}\n  </plate>`,
    );
  });

  const description = options.profileDescriptionHtml
    ? xmlEscape(xmlEscape(options.profileDescriptionHtml))
    : "";
  const model =
    `<?xml version="1.0" encoding="UTF-8"?>\n<model unit="millimeter" xml:lang="en-US" xmlns="http://schemas.microsoft.com/3dmanufacturing/core/2015/02" xmlns:p="http://schemas.microsoft.com/3dmanufacturing/production/2015/06" requiredextensions="p">\n` +
    meta("Application", options.application ?? "BambuStudio-02.09.02.65") +
    meta("Title", options.title ?? "") +
    meta("ProfileTitle", options.profileTitle ?? "") +
    ` <metadata name="ProfileDescription">${description}</metadata>\n` +
    ` <resources>\n${resources.join("\n")}\n </resources>\n <build>\n${build.join("\n")}\n </build>\n</model>\n`;

  const image = await plateImage();
  const images = Object.fromEntries(
    (options.images ?? []).map((n) => [`Metadata/plate_${n}.png`, image]),
  );

  return zipBuffer({
    ...images,
    "[Content_Types].xml": `<?xml version="1.0" encoding="UTF-8"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"/>`,
    "3D/3dmodel.model": model,
    ...objectFiles,
    "Metadata/model_settings.config": `<?xml version="1.0" encoding="UTF-8"?>\n<config>\n${objectSettings.join("\n")}\n${plateSettings.join("\n")}\n</config>\n`,
    "Metadata/project_settings.config": JSON.stringify(
      options.settings ?? BAMBU_SETTINGS,
    ),
  });
}

export interface SlicedPlate {
  name: string;
  objects: string[];
  seconds: number;
  grams: number;
  meters: number;
}

/**
 * A gcode.3mf as Bambu Studio exports it: no meshes, the print settings
 * (with its own `version`), plate metadata with file paths, slice results,
 * and gcode for the plates listed in `sliced` (all by default).
 */
export function slicedThreeMf(
  options: {
    plates?: SlicedPlate[];
    settings?: Record<string, unknown>;
    sliced?: number[];
    sliceInfo?: boolean;
  } = {},
): Promise<Buffer> {
  const plates = options.plates ?? [
    {
      name: "",
      objects: ["part.stl"],
      seconds: 3720,
      grams: 25.5,
      meters: 8.4,
    },
  ];
  const sliced = options.sliced ?? plates.map((_, i) => i + 1);
  const plateSettings = plates.map(
    (plate, i) =>
      `  <plate>\n    <metadata key="plater_id" value="${i + 1}"/>\n    <metadata key="plater_name" value="${xmlEscape(plate.name)}"/>\n    <metadata key="gcode_file" value="Metadata/plate_${i + 1}.gcode"/>\n    <metadata key="thumbnail_file" value="Metadata/plate_${i + 1}.png"/>\n  </plate>`,
  );
  const slicePlates = plates.flatMap((plate, i) =>
    sliced.includes(i + 1)
      ? [
          `  <plate>\n    <metadata key="index" value="${i + 1}"/>\n    <metadata key="prediction" value="${plate.seconds}"/>\n    <metadata key="weight" value="${plate.grams}"/>\n` +
            plate.objects
              .map(
                (name, n) =>
                  `    <object identify_id="${n}" name="${xmlEscape(name)}" skipped="false" />\n`,
              )
              .join("") +
            `    <filament id="1" type="PLA" color="#9D432C" used_m="${plate.meters}" used_g="${plate.grams}"/>\n  </plate>`,
        ]
      : [],
  );
  const gcode = Object.fromEntries(
    sliced.map((n) => [`Metadata/plate_${n}.gcode`, `; plate ${n}\nG28\n`]),
  );
  return zipBuffer({
    "[Content_Types].xml": `<?xml version="1.0" encoding="UTF-8"?><Types/>`,
    "3D/3dmodel.model": `<?xml version="1.0" encoding="UTF-8"?>\n<model unit="millimeter"><metadata name="Application">BambuStudio-02.09.03.10</metadata><resources></resources><build/></model>`,
    "Metadata/model_settings.config": `<?xml version="1.0" encoding="UTF-8"?>\n<config>\n${plateSettings.join("\n")}\n</config>\n`,
    "Metadata/project_settings.config": JSON.stringify({
      ...(options.settings ?? BAMBU_SETTINGS),
      // A different slicer build must not matter.
      version: "02.09.03.10",
    }),
    ...(options.sliceInfo === false
      ? {}
      : {
          "Metadata/slice_info.config": `<?xml version="1.0" encoding="UTF-8"?>\n<config>\n  <header/>\n${slicePlates.join("\n")}\n</config>\n`,
        }),
    ...gcode,
  });
}

/** A plain 3MF as other slicers write it: mesh inline, no Bambu metadata. */
export function plainThreeMf(): Promise<Buffer> {
  return zipBuffer({
    "[Content_Types].xml": `<?xml version="1.0" encoding="UTF-8"?><Types/>`,
    "3D/3dmodel.model": `<?xml version="1.0" encoding="UTF-8"?>\n<model unit="millimeter" xmlns="http://schemas.microsoft.com/3dmanufacturing/core/2015/02"><resources><object id="1" type="model">${TETRAHEDRON}</object></resources><build><item objectid="1"/></build></model>`,
  });
}

/** A ZIP whose settings file inflates to `megabytes` of zeros. */
export function zipBombThreeMf(megabytes: number): Promise<Buffer> {
  return zipBuffer({
    "3D/3dmodel.model": `<?xml version="1.0"?><model unit="millimeter"><resources/></model>`,
    "Metadata/project_settings.config": Buffer.alloc(megabytes * 1024 * 1024),
  });
}

/** A minimal PNG header with the given size (enough for validation). */
export function png(width = 640, height = 480, fill = 0): Buffer {
  const buffer = Buffer.alloc(64, fill);
  Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]).copy(buffer, 0);
  buffer.writeUInt32BE(13, 8);
  buffer.write("IHDR", 12, "latin1");
  buffer.writeUInt32BE(width, 16);
  buffer.writeUInt32BE(height, 20);
  return buffer;
}

/** A real image, for photo uploads. */
export function photo(
  width = 800,
  height = 600,
  format: "jpeg" | "png" | "webp" | "gif" = "jpeg",
): Promise<Buffer> {
  return sharp({
    create: { width, height, channels: 3, background: "#2a7de1" },
  })
    .toFormat(format)
    .toBuffer();
}

/** A camera-style JPEG: stored sideways, with its location. */
export function cameraPhoto(width = 800, height = 600): Promise<Buffer> {
  return sharp({
    create: { width, height, channels: 3, background: "#2a7de1" },
  })
    .jpeg()
    .withExif({
      IFD0: { Make: "Testcam" },
      IFD3: { GPSLatitudeRef: "N", GPSLatitude: "51/1 30/1 0/1" },
    })
    .withMetadata({ orientation: 6 })
    .toBuffer();
}

/** A blue picture with red bands down its left and right sides. */
export async function bandedPhoto(
  width: number,
  height: number,
  band: number,
): Promise<Buffer> {
  const red = await sharp({
    create: { width: band, height, channels: 3, background: "#ff0000" },
  })
    .png()
    .toBuffer();
  return sharp({
    create: { width, height, channels: 3, background: "#0000ff" },
  })
    .composite([
      { input: red, left: 0, top: 0 },
      { input: red, left: width - band, top: 0 },
    ])
    .jpeg()
    .toBuffer();
}
