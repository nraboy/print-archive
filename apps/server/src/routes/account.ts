import { Router } from "express";
import {
  changePasswordRequestSchema,
  type SessionListResponse,
} from "@print-archive/shared";
import { describeDevice } from "../auth/device";
import { authOf, requireAuth } from "../auth/middleware";
import { verifyPassword } from "../auth/passwords";
import {
  listUserSessions,
  revokeUserSession,
  revokeUserSessions,
} from "../auth/sessions";
import type { Database } from "../db";
import { HttpError } from "../middleware/error-handler";
import { requireUser, setPassword } from "../services/users";

export function accountRouter(db: Database): Router {
  const router = Router();
  router.use(requireAuth);

  router.post("/password", async (req, res) => {
    const auth = authOf(req);
    const input = changePasswordRequestSchema.parse(req.body);
    const user = await requireUser(db, auth.userId);

    if (!(await verifyPassword(user.passwordHash, input.currentPassword))) {
      throw new HttpError(400, "Current password is incorrect");
    }
    await setPassword(db, user.id, input.newPassword);
    // Log out other devices; keep this one signed in.
    await revokeUserSessions(db, user.id, { exceptSessionId: auth.sessionId });
    res.status(204).end();
  });

  router.get("/sessions", async (req, res) => {
    const auth = authOf(req);
    const sessions = await listUserSessions(db, auth.userId);
    const body: SessionListResponse = {
      sessions: sessions.map((session) => ({
        id: session.id,
        current: session.id === auth.sessionId,
        ...describeDevice(session.userAgent),
        ipAddress: session.ipAddress,
        createdAt: session.createdAt.toISOString(),
        lastUsedAt: session.lastUsedAt.toISOString(),
      })),
    };
    res.json(body);
  });

  router.delete("/sessions/:sessionId", async (req, res) => {
    const auth = authOf(req);
    const { sessionId } = req.params;
    // This one ends by logging out, which also clears its cookie.
    if (sessionId === auth.sessionId) {
      throw new HttpError(400, "Use log out to end this session");
    }
    if (!(await revokeUserSession(db, auth.userId, sessionId))) {
      throw new HttpError(404, "Session not found");
    }
    res.status(204).end();
  });

  // For a login left on a device you no longer use.
  router.post("/sessions/revoke-others", async (req, res) => {
    const auth = authOf(req);
    await revokeUserSessions(db, auth.userId, {
      exceptSessionId: auth.sessionId,
    });
    res.status(204).end();
  });

  return router;
}
