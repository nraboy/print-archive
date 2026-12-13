import { describe, expect, it } from "vitest";
import {
  changePasswordRequestSchema,
  passwordSchema,
  registerRequestSchema,
  usernameSchema,
} from "./auth";

describe("usernameSchema", () => {
  it.each(["nic", "Nic", "nraboy", "abc123", "A".repeat(20)])(
    "accepts %s",
    (value) => {
      expect(usernameSchema.safeParse(value).success).toBe(true);
    },
  );

  it.each([
    ["too short", "ab"],
    ["too long", "a".repeat(21)],
    ["spaces", "nic raboy"],
    ["symbols", "nic_r"],
    ["emoji", "nic🙂"],
    ["empty", ""],
  ])("rejects %s", (_label, value) => {
    expect(usernameSchema.safeParse(value).success).toBe(false);
  });

  it("trims surrounding whitespace", () => {
    expect(usernameSchema.parse("  nic  ")).toBe("nic");
  });
});

describe("passwordSchema", () => {
  it("accepts 6 to 50 characters including symbols", () => {
    expect(passwordSchema.safeParse("abc12!").success).toBe(true);
    expect(passwordSchema.safeParse("p@$$ w0rd!#%^&*()").success).toBe(true);
    expect(passwordSchema.safeParse("x".repeat(50)).success).toBe(true);
  });

  it("rejects passwords outside 6 to 50 characters", () => {
    expect(passwordSchema.safeParse("12345").success).toBe(false);
    expect(passwordSchema.safeParse("x".repeat(51)).success).toBe(false);
  });
});

describe("request schemas", () => {
  it("validates registration", () => {
    expect(
      registerRequestSchema.safeParse({ username: "nic", password: "secret1" })
        .success,
    ).toBe(true);
    expect(
      registerRequestSchema.safeParse({ username: "n", password: "secret1" })
        .success,
    ).toBe(false);
  });

  it("validates the new password when changing it", () => {
    expect(
      changePasswordRequestSchema.safeParse({
        currentPassword: "anything",
        newPassword: "short",
      }).success,
    ).toBe(false);
  });
});
