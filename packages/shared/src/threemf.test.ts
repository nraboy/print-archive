import { describe, expect, it } from "vitest";
import { DESCRIPTION_MAX } from "./limits";
import { descriptionSchema, versionNotesSchema } from "./projects";
import { prefilledProfileName, profileTextFromMetadata } from "./threemf";

const described = (description: string) =>
  profileTextFromMetadata(new Map([["ProfileDescription", description]]))
    .description;

describe("a 3MF's description", () => {
  it("is kept whole up to the limit", () => {
    for (const length of [10, DESCRIPTION_MAX]) {
      expect(described("a".repeat(length))).toBe("a".repeat(length));
    }
  });

  it("is shortened to the limit beyond it", () => {
    const text = described("a".repeat(DESCRIPTION_MAX + 1))!;
    expect(text).toHaveLength(DESCRIPTION_MAX);
    expect(text.endsWith("a…")).toBe(true);
    expect(descriptionSchema.safeParse(text).success).toBe(true);
  });

  it("is never cut through the middle of a character", () => {
    // The emoji takes two UTF-16 units, straddling where the cut would fall.
    const text = described(
      "a".repeat(DESCRIPTION_MAX - 2) + "😀" + "b".repeat(10),
    )!;
    expect(text).toBe("a".repeat(DESCRIPTION_MAX - 2) + "…");
  });
});

describe("text from a multipart form", () => {
  // Forms send newlines as CRLF, which would count twice against the limit.
  const lines = "a\r\n".repeat(DESCRIPTION_MAX / 2);

  it("has its newlines normalized before the length check", () => {
    const normalized = "a\n".repeat(DESCRIPTION_MAX / 2);
    expect(descriptionSchema.parse(lines)).toBe(normalized);
    expect(versionNotesSchema.parse(lines)).toBe(normalized.trim());
  });

  it("is still limited", () => {
    expect(descriptionSchema.safeParse(lines + "a").success).toBe(false);
  });
});

describe("a new profile's name", () => {
  it("is the 3MF's title, else the filename without its extension", () => {
    expect(prefilledProfileName("Fine", "cube.3mf")).toBe("Fine");
    expect(prefilledProfileName(null, "cube.3mf")).toBe("cube");
  });

  it("is never empty", () => {
    expect(prefilledProfileName(null, ".3mf")).toBe("Profile");
  });

  it("is cut to 100 characters, without a trailing space", () => {
    const title = `${"a".repeat(99)} ${"b".repeat(50)}`;
    expect(prefilledProfileName(title, "cube.3mf")).toBe("a".repeat(99));
  });
});
