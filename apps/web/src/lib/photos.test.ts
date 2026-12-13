import { describe, expect, it } from "vitest";
import { checkPhotoFile } from "./photos";

const file = (type: string, size = 1) => {
  const made = new File(["x"], "cat", { type });
  Object.defineProperty(made, "size", { value: size });
  return made;
};

describe("checkPhotoFile", () => {
  it("accepts JPG, PNG and WebP up to 50 MB", () => {
    for (const type of ["image/jpeg", "image/png", "image/webp"]) {
      expect(checkPhotoFile(file(type))).toBeNull();
    }
    expect(checkPhotoFile(file("image/gif"))).toMatch(/JPG, PNG or WebP/);
    expect(checkPhotoFile(file("image/jpeg", 51 * 1024 * 1024))).toMatch(
      /50 MB/,
    );
  });
});
