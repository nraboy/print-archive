import { describe, expect, it } from "vitest";
import { storedZip } from "@/test/zip-builder";
import { readProfilePrefill } from "./threemf-prefill";
import { ZipReader } from "./zip";

const model = (meta: Record<string, string>) =>
  `<?xml version="1.0" encoding="UTF-8"?>\n<model unit="millimeter">\n${Object.entries(
    meta,
  )
    .map(([k, v]) => ` <metadata name="${k}">${v}</metadata>`)
    .join("\n")}\n <resources><object id="1"/></resources></model>`;

const file = (name: string, entries: Record<string, string>) =>
  new File([storedZip(entries)], name);

describe("ZipReader", () => {
  it("lists entries and reads them, whole or just the start", async () => {
    const zip = await ZipReader.open(
      file("a.zip", { "3D/3dmodel.model": "hello world", "Metadata/x": "y" }),
    );
    expect([...zip.entries.keys()]).toEqual(["3D/3dmodel.model", "Metadata/x"]);
    expect(await zip.text("3d/3DMODEL.model")).toBe("hello world");
    expect(await zip.text("3D/3dmodel.model", 5)).toBe("hello");
    expect(await zip.text("missing")).toBeNull();
  });

  it("rejects files that aren't ZIPs", async () => {
    await expect(ZipReader.open(new File(["nope"], "x.3mf"))).rejects.toThrow(
      /Not a ZIP/,
    );
  });
});

describe("readProfilePrefill", () => {
  it("uses the profile title and the description as text", async () => {
    const prefill = await readProfilePrefill(
      file("tube.3mf", {
        "3D/3dmodel.model": model({
          Title: "Coin Tube",
          ProfileTitle: "Fast &amp; Light",
          ProfileDescription: "&amp;lt;p&amp;gt;Two hours.&amp;lt;/p&amp;gt;",
        }),
      }),
    );
    expect(prefill).toEqual({
      name: "Fast & Light",
      description: "Two hours.",
    });
  });

  it("falls back to the title, then the filename", async () => {
    expect(
      (
        await readProfilePrefill(
          file("t.3mf", { "3D/3dmodel.model": model({ Title: "Coin Tube" }) }),
        )
      ).name,
    ).toBe("Coin Tube");
    expect(
      await readProfilePrefill(
        file("Plain Part.3mf", { "3D/3dmodel.model": model({}) }),
      ),
    ).toEqual({ name: "Plain Part", description: "" });
    expect(
      (await readProfilePrefill(new File(["junk"], "Broken.3mf"))).name,
    ).toBe("Broken");
  });
});
