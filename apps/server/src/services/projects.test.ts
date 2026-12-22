import { describe, expect, it } from "vitest";
import { projectDownloadFilename, truncateBytes } from "./projects";

const bytes = (s: string) => Buffer.byteLength(s);

describe("projectDownloadFilename", () => {
  it("prefixes the project title", () => {
    expect(projectDownloadFilename("Desk Organizer", "0.4mm PLA.3mf", 2)).toBe(
      "Desk Organizer_0.4mm PLA_v2.3mf",
    );
  });

  it("leaves the prefix out when the title has nothing usable", () => {
    expect(projectDownloadFilename("???", "base.stl", 1)).toBe("base_v1.stl");
    expect(projectDownloadFilename(" <>. ", "base.stl", 1)).toBe("base_v1.stl");
  });

  it("cuts the project part to 50 bytes without splitting characters", () => {
    const name = projectDownloadFilename("収".repeat(30), "a.stl", 1);
    expect(name.split("_")[0]).toBe("収".repeat(16)); // 16 × 3 = 48 bytes
    const emoji = projectDownloadFilename(`${"a".repeat(45)}👨‍👩‍👧`, "a.stl", 1);
    expect(emoji).toBe(`${"a".repeat(45)}_a_v1.stl`); // the 18-byte emoji doesn't fit
  });

  it("trims a dot or space the cut leaves at the end", () => {
    expect(projectDownloadFilename(`${"a".repeat(49)} b`, "a.stl", 1)).toBe(
      `${"a".repeat(49)}_a_v1.stl`,
    );
  });

  it("cuts a long label so the name fits 240 bytes, keeping version and extension", () => {
    const name = projectDownloadFilename(
      "A".repeat(80),
      `${"b".repeat(200)}.blend`,
      12,
    );
    expect(bytes(name)).toBeLessThanOrEqual(240);
    expect(name.startsWith(`${"A".repeat(50)}_b`)).toBe(true);
    expect(name.endsWith("b_v12.blend")).toBe(true);
  });
});

describe("truncateBytes", () => {
  it("keeps text that fits and cuts between graphemes", () => {
    expect(truncateBytes("abc", 3)).toBe("abc");
    expect(truncateBytes("\u00e9e", 2)).toBe("\u00e9"); // precomposed é = 2 bytes
    expect(truncateBytes("e\u0301x", 2)).toBe(""); // e + combining accent = 3 bytes
  });
});
