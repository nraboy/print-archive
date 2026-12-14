import { describe, expect, it } from "vitest";
import {
  duplicateNames,
  unsupportedDocumentFiles,
  unsupportedProjectFiles,
  unsupportedSourceFiles,
} from "./files";

const file = (name: string) => new File(["x"], name);

describe("unsupportedSourceFiles", () => {
  it("accepts STL, FCStd, Blender and STEP in any case and lists the rest", () => {
    expect(
      unsupportedSourceFiles([
        file("a.stl"),
        file("B.STL"),
        file("c.FCStd"),
        file("f.Blend"),
        file("h.step"),
        file("i.STP"),
        file("g.blend1"),
        file("d.3mf"),
        file("e.obj"),
        file("x.pdf"),
      ]),
    ).toEqual(["g.blend1", "d.3mf", "e.obj", "x.pdf"]);
  });
});

describe("unsupportedDocumentFiles", () => {
  it("accepts only PDFs", () => {
    expect(
      unsupportedDocumentFiles([
        file("a.pdf"),
        file("B.PDF"),
        file("c.stl"),
        file("d.pdf.zip"),
      ]),
    ).toEqual(["c.stl", "d.pdf.zip"]);
  });
});

describe("unsupportedProjectFiles", () => {
  it("accepts models, profiles and PDFs", () => {
    expect(
      unsupportedProjectFiles([
        file("a.stl"),
        file("b.3mf"),
        file("c.pdf"),
        file("d.obj"),
      ]),
    ).toEqual(["d.obj"]);
  });
});

describe("duplicateNames", () => {
  it("finds case-insensitive duplicates in the batch and against existing names", () => {
    expect(
      duplicateNames(
        [file("base.stl"), file("BASE.stl"), file("lid.stl")],
        ["Lid.STL"],
      ),
    ).toEqual(["BASE.stl", "lid.stl"]);
  });
});
