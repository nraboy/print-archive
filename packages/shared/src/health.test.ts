import { describe, expect, it } from "vitest";
import { healthResponseSchema } from "./health";

describe("healthResponseSchema", () => {
  it("accepts a healthy response", () => {
    const result = healthResponseSchema.safeParse({
      status: "ok",
      database: "ok",
      version: "0.1.0",
    });
    expect(result.success).toBe(true);
  });

  it("accepts an unhealthy response", () => {
    const result = healthResponseSchema.safeParse({
      status: "error",
      database: "error",
      version: "0.1.0",
    });
    expect(result.success).toBe(true);
  });

  it("rejects unknown status values", () => {
    const result = healthResponseSchema.safeParse({
      status: "degraded",
      database: "ok",
      version: "0.1.0",
    });
    expect(result.success).toBe(false);
  });

  it("rejects missing fields", () => {
    expect(healthResponseSchema.safeParse({ status: "ok" }).success).toBe(
      false,
    );
  });
});
