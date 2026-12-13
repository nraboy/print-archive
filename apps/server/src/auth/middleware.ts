import type { RequestHandler } from "express";
import type { Database } from "../db";
import { HttpError } from "../middleware/error-handler";
import { toRole } from "../services/users";
import {
  clearSessionCookie,
  SESSION_COOKIE,
  setSessionCookie,
} from "./cookies";
import { sessionDevice } from "./device";
import { findSession, renewSession } from "./sessions";

/**
 * Populates `req.auth` from the session cookie. The session and user are read
 * on every request, so logouts, password resets and deleted users take effect
 * immediately. Anonymous requests pass through; a dead cookie is cleared.
 */
export function authenticate(
  db: Database,
  { cookieSecure }: { cookieSecure: boolean },
): RequestHandler {
  return async (req, res, next) => {
    const cookies = req.cookies as Record<string, string | undefined>;
    const token = cookies[SESSION_COOKIE];
    if (!token) return next();

    const session = await findSession(db, token);
    if (!session) {
      clearSessionCookie(res, cookieSecure);
      return next();
    }
    if (await renewSession(db, session, sessionDevice(req))) {
      setSessionCookie(res, token, cookieSecure);
    }

    req.auth = {
      userId: session.user.id,
      sessionId: session.id,
      username: session.user.username,
      role: toRole(session.user.role),
    };
    next();
  };
}

export const requireAuth: RequestHandler = (req, _res, next) => {
  if (!req.auth) throw new HttpError(401, "Authentication required");
  next();
};

export const requireAdmin: RequestHandler = (req, _res, next) => {
  if (!req.auth) throw new HttpError(401, "Authentication required");
  if (req.auth.role !== "admin") throw new HttpError(403, "Admins only");
  next();
};

/** Narrows `req.auth` inside handlers mounted behind requireAuth. */
export function authOf(req: { auth?: Express.Request["auth"] }) {
  if (!req.auth) throw new HttpError(401, "Authentication required");
  return req.auth;
}
