import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  createTestContext,
  loginAgent,
  registerAgent,
  type TestContext,
} from "../../test/helpers";
import {
  generateTemporaryPassword,
  resetAdminPassword,
} from "./reset-admin-password";

let ctx: TestContext;

beforeEach(async () => {
  ctx = await createTestContext();
});

afterEach(async () => {
  await ctx.cleanup();
});

describe("resetAdminPassword", () => {
  it("returns null when there is no admin yet", async () => {
    expect(await resetAdminPassword(ctx.db)).toBeNull();
  });

  it("sets a new password and logs the admin out everywhere", async () => {
    const { agent } = await registerAgent(ctx.app, "Nic", "forgotten1");
    await registerAgent(ctx.app, "partner", "password1");

    const result = await resetAdminPassword(ctx.db);
    expect(result?.username).toBe("Nic");

    await agent.get("/api/auth/me").expect(401);
    await loginAgent(ctx.app, "nic", result!.password);
    // Other users are untouched.
    await loginAgent(ctx.app, "partner", "password1");
  });
});

describe("generateTemporaryPassword", () => {
  it("generates a valid, unambiguous 16-character password", () => {
    const password = generateTemporaryPassword();
    expect(password).toHaveLength(16);
    expect(password).toMatch(/^[a-km-zA-HJ-NP-Z2-9]+$/);
    expect(generateTemporaryPassword()).not.toBe(password);
  });
});
