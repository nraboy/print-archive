import type { Request, RequestHandler } from "express";
import { rateLimit } from "express-rate-limit";
import type { ApiError } from "@print-archive/shared";

export interface RateLimitSettings {
  /** Failed logins per IP per window. */
  loginPerIp: number;
  /** Failed logins per username per window. */
  loginPerUsername: number;
  /** Registrations per IP per window. */
  registerPerIp: number;
  windowMs: number;
}

export const DEFAULT_RATE_LIMITS: RateLimitSettings = {
  loginPerIp: 30,
  loginPerUsername: 10,
  registerPerIp: 10,
  windowMs: 15 * 60 * 1000,
};

const tooMany: ApiError = {
  error: { message: "Too many attempts. Try again in a few minutes." },
};

function usernameFromBody(req: Request): string {
  const body = req.body as { username?: unknown } | undefined;
  return typeof body?.username === "string"
    ? body.username.trim().toLowerCase()
    : "";
}

export function loginRateLimiters(
  settings: RateLimitSettings,
): RequestHandler[] {
  return [
    rateLimit({
      windowMs: settings.windowMs,
      limit: settings.loginPerIp,
      // Only failed attempts count: a household may all share one IP.
      skipSuccessfulRequests: true,
      standardHeaders: "draft-8",
      legacyHeaders: false,
      message: tooMany,
    }),
    rateLimit({
      windowMs: settings.windowMs,
      limit: settings.loginPerUsername,
      standardHeaders: false,
      legacyHeaders: false,
      // Only failed attempts count here too.
      skipSuccessfulRequests: true,
      keyGenerator: (req) => `user:${usernameFromBody(req)}`,
      message: tooMany,
    }),
  ];
}

export function registerRateLimiter(
  settings: RateLimitSettings,
): RequestHandler {
  return rateLimit({
    windowMs: settings.windowMs,
    limit: settings.registerPerIp,
    standardHeaders: "draft-8",
    legacyHeaders: false,
    message: tooMany,
  });
}
