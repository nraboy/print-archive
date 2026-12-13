import type { RequestHandler } from "express";

/**
 * What the built web app may load. A new kind of resource (another origin, a
 * worker, WebAssembly) is blocked until listed here, and only in the built
 * app: `pnpm dev` serves the pages without this.
 */
const CONTENT_SECURITY_POLICY = [
  "default-src 'self'",
  "script-src 'self'",
  // Dialogs and menus add <style> elements while open.
  "style-src 'self' 'unsafe-inline'",
  // blob: for previews of picked photos and plates, data: for inlined assets.
  "img-src 'self' blob: data:",
  "font-src 'self' data:",
  "connect-src 'self'",
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'self'",
  "frame-ancestors 'self'",
].join("; ");

// No HSTS or upgrade-insecure-requests: plain HTTP at home has to keep working.
export const securityHeaders: RequestHandler = (_req, res, next) => {
  res.set({
    "Content-Security-Policy": CONTENT_SECURITY_POLICY,
    "X-Content-Type-Options": "nosniff",
    "Referrer-Policy": "same-origin",
  });
  next();
};
