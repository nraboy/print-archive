import type { RequestHandler } from "express";
import { CLIENT_HEADER } from "@print-archive/shared";
import { HttpError } from "./error-handler";

const READ_METHODS = new Set(["GET", "HEAD", "OPTIONS"]);

/**
 * CSRF defense. `SameSite` cookies still travel between ports of one host, so
 * a page served by another app there could post forms as the visitor. It
 * can't set a custom header without a CORS preflight, which we never allow.
 */
export const requireClientHeader: RequestHandler = (req, _res, next) => {
  if (!READ_METHODS.has(req.method) && !req.get(CLIENT_HEADER)) {
    // A tab left open across an upgrade runs old code; reloading fixes it.
    throw new HttpError(
      403,
      `Missing the ${CLIENT_HEADER} header. Reload the page and try again.`,
    );
  }
  next();
};
