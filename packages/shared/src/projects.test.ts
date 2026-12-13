import { describe, expect, it } from "vitest";
import { projectInputSchema, tagsSchema } from "./projects";

describe("tagsSchema", () => {
  it("lowercases, collapses spaces and removes duplicates", () => {
    expect(
      tagsSchema.parse(["Kitchen", "kitchen", "  Christmas   Tree "]),
    ).toEqual(["kitchen", "christmas tree"]);
  });

  it("accepts numbers", () => {
    expect(tagsSchema.parse(["M3", "2020", "Gen 2"])).toEqual([
      "m3",
      "2020",
      "gen 2",
    ]);
  });

  it("rejects special characters, long tags and more than five tags", () => {
    for (const tag of ["v-2", "0.2mm", "a_b", "#1", "café"]) {
      expect(tagsSchema.safeParse([tag]).success).toBe(false);
    }
    expect(tagsSchema.safeParse(["a".repeat(26)]).success).toBe(false);
    expect(tagsSchema.safeParse(["a", "b", "c", "d", "e", "f"]).success).toBe(
      false,
    );
  });

  it("allows 25 characters and counts duplicates once", () => {
    expect(tagsSchema.safeParse(["a".repeat(25)]).success).toBe(true);
    expect(tagsSchema.safeParse(["a", "b", "c", "d", "e", "A"]).success).toBe(
      true,
    );
  });
});

describe("projectInputSchema", () => {
  it("applies defaults for optional fields", () => {
    expect(
      projectInputSchema.parse({ title: " Desk Organizer ", categoryId: "c1" }),
    ).toEqual({
      title: "Desk Organizer",
      description: "",
      categoryId: "c1",
      tags: [],
      sourceUrl: null,
      designer: null,
      license: "none",
    });
  });

  it("turns empty optional text into null", () => {
    const parsed = projectInputSchema.parse({
      title: "x",
      categoryId: "c1",
      sourceUrl: "  ",
      designer: "",
    });
    expect(parsed.sourceUrl).toBeNull();
    expect(parsed.designer).toBeNull();
  });

  it("requires http(s) source URLs and known licenses", () => {
    const base = { title: "x", categoryId: "c1" };
    expect(
      projectInputSchema.safeParse({
        ...base,
        sourceUrl: "https://makerworld.com/x",
      }).success,
    ).toBe(true);
    expect(
      projectInputSchema.safeParse({
        ...base,
        sourceUrl: "javascript:alert(1)",
      }).success,
    ).toBe(false);
    expect(
      projectInputSchema.safeParse({ ...base, license: "wtfpl" }).success,
    ).toBe(false);
  });

  it("enforces title and description limits", () => {
    expect(
      projectInputSchema.safeParse({ title: "", categoryId: "c1" }).success,
    ).toBe(false);
    expect(
      projectInputSchema.safeParse({ title: "x".repeat(101), categoryId: "c1" })
        .success,
    ).toBe(false);
    expect(
      projectInputSchema.safeParse({
        title: "x",
        categoryId: "c1",
        description: "x".repeat(10_001),
      }).success,
    ).toBe(false);
  });
});
