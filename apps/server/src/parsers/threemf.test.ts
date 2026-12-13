import { existsSync } from "node:fs";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { filamentLabel, htmlToText, nozzleLabel } from "@print-archive/shared";
import {
  bambuThreeMf,
  fcstd,
  plainThreeMf,
  zipBombThreeMf,
} from "../../test/fixtures";
import { InvalidThreeMfError, parseThreeMf } from "./threemf";

let dir: string;
beforeEach(async () => {
  dir = await mkdtemp(path.join(os.tmpdir(), "3mf-"));
});
afterEach(async () => {
  await rm(dir, { recursive: true, force: true });
});

async function parseBuffer(content: Buffer) {
  const file = path.join(dir, "model.3mf");
  await writeFile(file, content);
  return parseThreeMf(file);
}

describe("parseThreeMf (Bambu Studio / OrcaSlicer layout)", () => {
  it("reads name, slicer, printer, nozzle, filaments and settings", async () => {
    const info = await parseBuffer(
      await bambuThreeMf({
        title: "Coin Tube",
        profileTitle: "Fast PLA",
        profileDescriptionHtml:
          "<p>Prints in <b>2h</b> &amp; holds 20 coins.</p><p>No supports.</p>",
      }),
    );
    expect(info.application).toBe("BambuStudio-02.09.02.65");
    expect(info.title).toBe("Fast PLA");
    expect(info.description).toBe(
      "Prints in 2h & holds 20 coins.\n\nNo supports.",
    );
    expect(info.printer).toBe("Bambu Lab X2D");
    expect(nozzleLabel(info)).toBe("0.4mm");
    expect(filamentLabel(info)).toBe("PLA");
    expect(info.filaments).toEqual([
      {
        type: "PLA",
        color: "#9D432C",
        vendor: "Bambu Lab",
        profile: "Bambu PLA Basic @BBL X2D 0.4 nozzle",
      },
    ]);
    const settings = Object.fromEntries(
      info.settings.map((s) => [s.label, s.value]),
    );
    expect(settings).toMatchObject({
      "Layer height": "0.2 mm",
      "Wall loops": "2",
      "Infill density": "15%",
      Supports: "Off",
      Brim: "auto brim",
    });
  });

  it("falls back to the model title when there's no profile title", async () => {
    const info = await parseBuffer(await bambuThreeMf({ title: "Coin Tube" }));
    expect(info.title).toBe("Coin Tube");
    expect(info.description).toBeNull();
  });

  it("lists plates with names, objects and per-object overrides", async () => {
    const info = await parseBuffer(
      await bambuThreeMf({
        plates: [
          {
            name: "Dollar",
            objects: [
              { name: "tube.stl" },
              { name: "lid.stl", overrides: { layer_height: "0.16" } },
            ],
          },
          { name: "", objects: [{ name: "quarter.stl" }] },
        ],
      }),
    );
    expect(info.plates).toEqual([
      {
        index: 1,
        name: "Dollar",
        objects: [
          { name: "tube.stl", overrides: [] },
          {
            name: "lid.stl",
            overrides: [{ key: "layer_height", value: "0.16" }],
          },
        ],
      },
      {
        index: 2,
        name: null,
        objects: [{ name: "quarter.stl", overrides: [] }],
      },
    ]);
  });

  it("joins mixed nozzles and filaments", async () => {
    const info = await parseBuffer(
      await bambuThreeMf({
        settings: {
          nozzle_diameter: ["0.4", "0.6"],
          filament_type: ["PLA", "PETG", "PLA"],
        },
      }),
    );
    expect(nozzleLabel(info)).toBe("0.4mm / 0.6mm");
    expect(filamentLabel(info)).toBe("PLA + PETG");
  });

  it("accepts 3MFs from other slicers with fields left blank", async () => {
    expect(await parseBuffer(await plainThreeMf())).toEqual({
      application: null,
      title: null,
      description: null,
      printer: null,
      nozzleDiameters: [],
      filaments: [],
      plates: [],
      settings: [],
    });
  });
});

describe("parseThreeMf rejects", () => {
  it("files that aren't ZIPs", async () => {
    await expect(parseBuffer(Buffer.from("not a zip"))).rejects.toBeInstanceOf(
      InvalidThreeMfError,
    );
  });

  it("ZIPs without a 3D model", async () => {
    await expect(parseBuffer(await fcstd())).rejects.toBeInstanceOf(
      InvalidThreeMfError,
    );
  });

  it("zip bombs: settings that inflate far beyond any real file", async () => {
    await expect(parseBuffer(await zipBombThreeMf(40))).rejects.toThrow(
      /too large/,
    );
  });
});

describe("htmlToText", () => {
  it("keeps paragraphs and list items, drops tags and decodes entities", () => {
    expect(
      htmlToText(
        "&lt;p&gt;One&lt;br&gt;two&lt;/p&gt;&lt;ul&gt;&lt;li&gt;a&lt;/li&gt;&lt;/ul&gt;",
      ),
    ).toBe("One\ntwo\n\n- a");
    expect(htmlToText("<script>x</script>&#39;hi&#x21;")).toBe("x'hi!");
  });
});

// The user's real Bambu Studio exports (kept out of git). Skipped when absent.
const samples = path.resolve(import.meta.dirname, "../../../../samples");
describe.skipIf(!existsSync(samples))("real sample files", () => {
  it("reads the 7-plate coin tube project", async () => {
    const info = await parseThreeMf(
      path.join(samples, "1/Coin Storage Tube V1.3mf"),
    );
    expect(info.application).toMatch(/^BambuStudio-/);
    expect(info.plates).toHaveLength(7);
    expect(info.plates[0]?.name).toBe("US Dollar - 20 Count");
    expect(nozzleLabel(info)).toBe("0.4mm");
    expect(filamentLabel(info)).toBe("PLA");
    expect(
      info.plates[0]?.objects.some((o) =>
        o.overrides.some((x) => x.key === "layer_height"),
      ),
    ).toBe(true);
  });

  it("uses MakerWorld's profile title", async () => {
    const info = await parseThreeMf(
      path.join(samples, "2/Infinite Flip Fidget.3mf"),
    );
    expect(info.title).toBe("Flip And Twist");
    expect(info.plates).toHaveLength(1);
  });

  it("reads a PETG project", async () => {
    const info = await parseThreeMf(path.join(samples, "3/PottyLock_V4.3mf"));
    expect(filamentLabel(info)).toBe("PETG");
    expect(info.title).toBeNull();
  });
});
