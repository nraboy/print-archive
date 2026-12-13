import { writeFile } from "node:fs/promises";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { mkdtemp, rm, stat } from "node:fs/promises";
import os from "node:os";
import { asciiStl, binaryStl } from "../../test/fixtures";
import { parseStl } from "./stl";

const samples = path.join(import.meta.dirname, "../../test/samples");
let dir: string;

beforeEach(async () => {
  dir = await mkdtemp(path.join(os.tmpdir(), "stl-"));
});
afterEach(async () => {
  await rm(dir, { recursive: true, force: true });
});

async function parse(file: string) {
  return parseStl(file, (await stat(file)).size);
}

async function parseBuffer(content: Buffer | string) {
  const file = path.join(dir, "model.stl");
  await writeFile(file, content);
  return parse(file);
}

describe("parseStl", () => {
  it("reads a binary STL whose header starts with 'solid'", async () => {
    expect(await parse(path.join(samples, "box-binary.stl"))).toEqual({
      format: "binary",
      triangleCount: 12,
      size: { x: 20, y: 30, z: 10 },
    });
  });

  it("reads an ASCII STL with CRLF line endings", async () => {
    expect(await parse(path.join(samples, "box-ascii.stl"))).toEqual({
      format: "ascii",
      triangleCount: 12,
      size: { x: 20, y: 30, z: 10 },
    });
  });

  it("handles triangles split across read chunks", async () => {
    // 50,000 triangles = 2.5 MB, so several 1 MB chunks.
    const info = await parseBuffer(binaryStl(50_000));
    expect(info?.triangleCount).toBe(50_000);
  });

  it("accepts the test fixtures", async () => {
    expect((await parseBuffer(asciiStl()))?.format).toBe("ascii");
    expect((await parseBuffer(binaryStl(3)))?.triangleCount).toBe(3);
  });

  it("reads every solid of an ASCII STL that has several", async () => {
    const solid = (name: string, x: number) =>
      `solid ${name}\nfacet normal 0 0 1\nouter loop\nvertex ${x} 0 0\nvertex ${x + 1} 0 0\nvertex ${x} 1 0\nendloop\nendfacet\nendsolid ${name}\n`;
    expect(await parseBuffer(`${solid("a", 0)}\n${solid("b", 9)}`)).toEqual({
      format: "ascii",
      triangleCount: 2,
      size: { x: 10, y: 1, z: 0 },
    });
    // The last solid has to be finished too, and nothing else may follow.
    const open = solid("b", 9).replace("endsolid b\n", "");
    expect(await parseBuffer(solid("a", 0) + open)).toBeNull();
    expect(await parseBuffer(`${solid("a", 0)}junk\n`)).toBeNull();
  });

  it("rejects files that aren't STLs", async () => {
    expect(await parseBuffer("hello world")).toBeNull();
    expect(await parseBuffer(Buffer.alloc(200))).toBeNull();
  });

  it("rejects a truncated binary STL", async () => {
    const full = binaryStl(10);
    expect(await parseBuffer(full.subarray(0, full.length - 60))).toBeNull();
  });

  it("rejects an ASCII STL without endsolid or with bad numbers", async () => {
    expect(
      await parseBuffer(
        "solid x\nfacet normal 0 0 0\nouter loop\nvertex 0 0 0\n",
      ),
    ).toBeNull();
    expect(
      await parseBuffer(
        "solid x\nfacet normal 0 0 0\nouter loop\nvertex a 0 0\nvertex 0 0 0\nvertex 0 0 0\nendloop\nendfacet\nendsolid x\n",
      ),
    ).toBeNull();
  });

  it("rejects NaN coordinates in a binary STL", async () => {
    const buffer = binaryStl(1);
    buffer.writeFloatLE(NaN, 84 + 12);
    expect(await parseBuffer(buffer)).toBeNull();
  });
});
