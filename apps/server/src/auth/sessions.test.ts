import { afterEach, beforeEach, expect, it } from "vitest";
import {
  createTestContext,
  registerAgent,
  type TestContext,
} from "../../test/helpers";
import { createSession, deleteExpiredSessions } from "./sessions";

let ctx: TestContext;

beforeEach(async () => {
  ctx = await createTestContext();
});

afterEach(async () => {
  await ctx.cleanup();
});

it("deletes expired sessions and keeps live ones", async () => {
  const { user } = await registerAgent(ctx.app, "Nic");
  const stale = await createSession(ctx.db, user.user.id);
  await ctx.db.session.update({
    where: { id: stale.sessionId },
    data: { expiresAt: new Date(Date.now() - 1000) },
  });

  await deleteExpiredSessions(ctx.db);

  const left = await ctx.db.session.findMany();
  expect(left.map((session) => session.id)).not.toContain(stale.sessionId);
  expect(left).toHaveLength(1);
});
