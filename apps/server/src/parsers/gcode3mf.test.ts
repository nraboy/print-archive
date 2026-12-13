import { existsSync } from "node:fs";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  BAMBU_SETTINGS,
  bambuThreeMf,
  plainThreeMf,
  slicedThreeMf,
  zipBombThreeMf,
} from "../../test/fixtures";
import {
  compareFingerprints,
  InvalidGcodeThreeMfError,
  parseGcodeThreeMf,
  threeMfFingerprint,
} from "./gcode3mf";

let dir: string;
let n = 0;
async function write(content: Buffer | Promise<Buffer>): Promise<string> {
  const file = path.join(dir, `f${n++}.3mf`);
  await writeFile(file, await content);
  return file;
}

beforeAll(async () => {
  dir = await mkdtemp(path.join(tmpdir(), "gcode3mf-"));
});
afterAll(async () => {
  await rm(dir, { recursive: true, force: true });
});

const twoPlates = {
  plates: [
    { name: "Tubes", objects: [{ name: "tube.stl" }, { name: "lid.stl" }] },
    { name: "Extras", objects: [{ name: "clip.stl" }] },
  ],
};
const twoSlicedPlates = [
  {
    name: "Tubes",
    objects: ["lid.stl", "tube.stl"],
    seconds: 3600,
    grams: 40.25,
    meters: 13.1,
  },
  {
    name: "Extras",
    objects: ["clip.stl"],
    seconds: 600.5,
    grams: 5,
    meters: 1.66,
  },
];

async function compare(threeMf: Promise<Buffer>, gcode: Promise<Buffer>) {
  const profile = await threeMfFingerprint(await write(threeMf));
  const parsed = await parseGcodeThreeMf(await write(gcode));
  return compareFingerprints(profile!, parsed.fingerprint);
}

describe("parseGcodeThreeMf", () => {
  it("reads per-plate time, weight and filament for the sliced plates", async () => {
    const { plates } = await parseGcodeThreeMf(
      await write(slicedThreeMf({ plates: twoSlicedPlates })),
    );
    expect(plates).toEqual([
      {
        index: 1,
        name: "Tubes",
        printSeconds: 3600,
        grams: 40.25,
        meters: 13.1,
        filaments: [
          { type: "PLA", color: "#9D432C", grams: 40.25, meters: 13.1 },
        ],
      },
      expect.objectContaining({
        index: 2,
        name: "Extras",
        printSeconds: 600.5,
      }),
    ]);
  });

  it("lists only plates that have gcode (partial slices)", async () => {
    const { plates } = await parseGcodeThreeMf(
      await write(slicedThreeMf({ plates: twoSlicedPlates, sliced: [2] })),
    );
    expect(plates.map((p) => p.index)).toEqual([2]);
  });

  it("rejects files that aren't sliced projects", async () => {
    await expect(
      parseGcodeThreeMf(await write(bambuThreeMf())),
    ).rejects.toThrow(InvalidGcodeThreeMfError);
    await expect(
      parseGcodeThreeMf(await write(slicedThreeMf({ sliceInfo: false }))),
    ).rejects.toThrow(/Not a sliced/);
    await expect(
      parseGcodeThreeMf(await write(slicedThreeMf({ sliced: [] }))),
    ).rejects.toThrow(/no sliced plates/);
    await expect(
      parseGcodeThreeMf(await write(Buffer.from("not a zip"))),
    ).rejects.toThrow(InvalidGcodeThreeMfError);
    await expect(
      parseGcodeThreeMf(await write(zipBombThreeMf(40))),
    ).rejects.toThrow(InvalidGcodeThreeMfError);
  });
});

describe("compareFingerprints", () => {
  it("matches the 3MF it was sliced from, ignoring the slicer build", async () => {
    const result = await compare(
      bambuThreeMf(twoPlates),
      slicedThreeMf({ plates: twoSlicedPlates }),
    );
    expect(result.mismatches).toEqual([]);
    expect(result.matches).toBe(true);
    expect(result.compared).toBeGreaterThan(10);
  });

  it("matches a partial slice", async () => {
    const result = await compare(
      bambuThreeMf(twoPlates),
      slicedThreeMf({ plates: twoSlicedPlates, sliced: [1] }),
    );
    expect(result.matches).toBe(true);
  });

  it("lists every field that differs", async () => {
    const result = await compare(
      bambuThreeMf(twoPlates),
      slicedThreeMf({
        plates: [
          { ...twoSlicedPlates[0]!, objects: ["tube.stl"] },
          { ...twoSlicedPlates[1]!, name: "Spares" },
        ],
        settings: { ...BAMBU_SETTINGS, layer_height: "0.16", wall_loops: "3" },
      }),
    );
    expect(result.matches).toBe(false);
    expect(result.mismatches).toEqual([
      { field: "layer_height", profile: "0.2", gcode: "0.16" },
      {
        field: "plate 1 objects",
        profile: "lid.stl, tube.stl",
        gcode: "tube.stl",
      },
      { field: "plate 2 plater_name", profile: "Extras", gcode: "Spares" },
      { field: "wall_loops", profile: "2", gcode: "3" },
    ]);
  });

  it("only compares fields present in both files", async () => {
    const result = await compare(
      bambuThreeMf(twoPlates),
      slicedThreeMf({
        plates: twoSlicedPlates,
        settings: { ...BAMBU_SETTINGS, only_in_gcode: "1" },
      }),
    );
    expect(result.matches).toBe(true);
  });

  it("returns null for a 3MF without slicer settings", async () => {
    const plain = await write(plainThreeMf());
    expect(await threeMfFingerprint(plain)).toBeNull();
  });
});

const samples = path.join(import.meta.dirname, "../../../../samples");
describe.skipIf(!existsSync(path.join(samples, "1")))("real samples", () => {
  const tube = path.join(samples, "1/Coin Storage Tube V1");

  it("matches the coin tube with its gcode.3mf", async () => {
    const gcode = await parseGcodeThreeMf(`${tube}.gcode.3mf`);
    expect(gcode.plates).toHaveLength(7);
    expect(gcode.plates[0]).toMatchObject({
      index: 1,
      name: "US Dollar - 20 Count",
      printSeconds: 2359,
      grams: 17.16,
    });
    const profile = await threeMfFingerprint(`${tube}.3mf`);
    const result = compareFingerprints(profile!, gcode.fingerprint);
    expect(result.mismatches).toEqual([]);
    expect(result.compared).toBeGreaterThan(600);
  });

  it("rejects the coin tube gcode for other projects", async () => {
    const gcode = await parseGcodeThreeMf(`${tube}.gcode.3mf`);
    const other = await threeMfFingerprint(
      path.join(samples, "3/PottyLock_V4.3mf"),
    );
    const result = compareFingerprints(other!, gcode.fingerprint);
    expect(result.matches).toBe(false);
    expect(result.mismatches.length).toBeGreaterThan(10);
  });
});
