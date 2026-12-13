import { Router } from "express";
import {
  loginRequestSchema,
  registerRequestSchema,
  type AuthUserResponse,
} from "@print-archive/shared";
import { clearSessionCookie, setSessionCookie } from "../auth/cookies";
import { sessionDevice } from "../auth/device";
import { authOf, requireAuth } from "../auth/middleware";
import { verifyDummyPassword, verifyPassword } from "../auth/passwords";
import { createSession, deleteSession } from "../auth/sessions";
import type { Database } from "../db";
import { HttpError } from "../middleware/error-handler";
import {
  loginRateLimiters,
  registerRateLimiter,
  type RateLimitSettings,
} from "../middleware/rate-limit";
import {
  createUser,
  findUserByUsername,
  requireUser,
  toUserDto,
} from "../services/users";

export interface AuthRouteOptions {
  db: Database;
  cookieSecure: boolean;
  rateLimits: RateLimitSettings | false;
}

export function authRouter({
  db,
  cookieSecure,
  rateLimits,
}: AuthRouteOptions): Router {
  const router = Router();
  const loginLimits = rateLimits ? loginRateLimiters(rateLimits) : [];
  const registerLimits = rateLimits ? [registerRateLimiter(rateLimits)] : [];

  router.post("/register", ...registerLimits, async (req, res) => {
    const input = registerRequestSchema.parse(req.body);
    const user = await createUser(db, input, { allowFirstAdmin: true });
    const session = await createSession(db, user.id, sessionDevice(req));
    setSessionCookie(res, session.token, cookieSecure);
    const body: AuthUserResponse = { user: toUserDto(user) };
    res.status(201).json(body);
  });

  router.post("/login", ...loginLimits, async (req, res) => {
    const input = loginRequestSchema.parse(req.body);
    const user = await findUserByUsername(db, input.username);
    const valid = user
      ? await verifyPassword(user.passwordHash, input.password)
      : (await verifyDummyPassword(input.password), false);
    if (!user || !valid) {
      throw new HttpError(401, "Invalid username or password");
    }

    const session = await createSession(db, user.id, sessionDevice(req));
    setSessionCookie(res, session.token, cookieSecure);
    const body: AuthUserResponse = { user: toUserDto(user) };
    res.json(body);
  });

  router.post("/logout", async (req, res) => {
    if (req.auth) await deleteSession(db, req.auth.sessionId);
    clearSessionCookie(res, cookieSecure);
    res.status(204).end();
  });

  router.get("/me", requireAuth, async (req, res) => {
    const user = await requireUser(db, authOf(req).userId);
    const body: AuthUserResponse = { user: toUserDto(user) };
    res.json(body);
  });

  return router;
}
