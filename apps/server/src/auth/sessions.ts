import type { Database } from "../db";
import type { Session, User } from "../generated/prisma/client";
import {
  generateSessionToken,
  hashSessionToken,
  SESSION_RENEW_AFTER_MS,
  SESSION_TTL_MS,
} from "./tokens";
import type { SessionDevice } from "./device";

export async function createSession(
  db: Database,
  userId: string,
  device: SessionDevice = {},
): Promise<{ sessionId: string; token: string }> {
  const token = generateSessionToken();
  const session = await db.session.create({
    data: {
      userId,
      ...device,
      tokenHash: hashSessionToken(token),
      expiresAt: new Date(Date.now() + SESSION_TTL_MS),
    },
  });
  return { sessionId: session.id, token };
}

/** The live session for a token, with its user. Deletes it if it has expired. */
export async function findSession(
  db: Database,
  token: string,
): Promise<(Session & { user: User }) | null> {
  const session = await db.session.findUnique({
    where: { tokenHash: hashSessionToken(token) },
    include: { user: true },
  });
  if (!session) return null;
  if (session.expiresAt.getTime() <= Date.now()) {
    await deleteSession(db, session.id);
    return null;
  }
  return session;
}

/**
 * Pushes back the expiry of a session in use, at most once a day so that most
 * requests write nothing. True when it did, and the cookie should be re-sent.
 * The device is refreshed too, as browsers update and addresses change.
 */
export async function renewSession(
  db: Database,
  session: Session,
  device: SessionDevice,
): Promise<boolean> {
  const now = Date.now();
  if (now - session.lastUsedAt.getTime() < SESSION_RENEW_AFTER_MS) {
    return false;
  }
  // Conditional, so that of several concurrent requests only one renews.
  const { count } = await db.session.updateMany({
    where: { id: session.id, lastUsedAt: session.lastUsedAt },
    data: {
      ...device,
      lastUsedAt: new Date(now),
      expiresAt: new Date(now + SESSION_TTL_MS),
    },
  });
  return count > 0;
}

/** A user's live sessions, most recently used first. */
export function listUserSessions(
  db: Database,
  userId: string,
): Promise<Session[]> {
  return db.session.findMany({
    where: { userId, expiresAt: { gt: new Date() } },
    orderBy: [{ lastUsedAt: "desc" }, { createdAt: "desc" }],
  });
}

/** False when the user has no such session. */
export async function revokeUserSession(
  db: Database,
  userId: string,
  sessionId: string,
): Promise<boolean> {
  const { count } = await db.session.deleteMany({
    where: { id: sessionId, userId },
  });
  return count > 0;
}

export async function deleteSession(
  db: Database,
  sessionId: string,
): Promise<void> {
  await db.session.deleteMany({ where: { id: sessionId } });
}

export async function deleteExpiredSessions(db: Database): Promise<void> {
  await db.session.deleteMany({ where: { expiresAt: { lte: new Date() } } });
}

/** Revokes everyone's sessions but one (the admin's, asking for this). */
export async function revokeAllSessions(
  db: Database,
  { exceptSessionId }: { exceptSessionId: string },
): Promise<void> {
  await db.session.deleteMany({ where: { id: { not: exceptSessionId } } });
}

/** Revokes every session for a user, optionally keeping one (the caller's). */
export async function revokeUserSessions(
  db: Database,
  userId: string,
  options: { exceptSessionId?: string } = {},
): Promise<void> {
  await db.session.deleteMany({
    where: {
      userId,
      ...(options.exceptSessionId && { id: { not: options.exceptSessionId } }),
    },
  });
}
