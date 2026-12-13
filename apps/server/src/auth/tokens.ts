import { createHash, randomBytes } from "node:crypto";

/** How long a session lasts without being used. */
export const SESSION_TTL_MS = 365 * 24 * 60 * 60 * 1000;
/** A session in use has its expiry pushed back at most this often. */
export const SESSION_RENEW_AFTER_MS = 24 * 60 * 60 * 1000;

/** Opaque random token handed to the browser. */
export function generateSessionToken(): string {
  return randomBytes(32).toString("base64url");
}

/** Only this hash is stored, so a leaked database can't be replayed. */
export function hashSessionToken(token: string): string {
  return createHash("sha256").update(token).digest("hex");
}
