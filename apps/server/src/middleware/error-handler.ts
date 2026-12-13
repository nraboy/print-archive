import type { ErrorRequestHandler, RequestHandler } from "express";
import { ZodError } from "zod";
import type { ApiError, GcodeMismatch } from "@print-archive/shared";
import type { Logger } from "../logger";

/** Error with an HTTP status, thrown from route handlers. */
export class HttpError extends Error {
  constructor(
    public readonly status: number,
    message: string,
    /** Extra machine-readable detail sent alongside the message. */
    public readonly details: { mismatches?: GcodeMismatch[] } = {},
  ) {
    super(message);
    this.name = "HttpError";
  }
}

/** JSON 404 for any unmatched /api route. */
export const apiNotFound: RequestHandler = (req, res) => {
  const body: ApiError = {
    error: { message: `Not found: ${req.method} ${req.originalUrl}` },
  };
  res.status(404).json(body);
};

/**
 * The 4xx status Express and its body parsers put on a request they can't
 * read (a badly encoded URL, an unknown charset), else null.
 */
function clientStatus(err: unknown): number | null {
  if (typeof err !== "object" || err === null || !("status" in err))
    return null;
  const { status } = err;
  return typeof status === "number" && status >= 400 && status < 500
    ? status
    : null;
}

export function errorHandler(logger: Logger): ErrorRequestHandler {
  // Express identifies error handlers by their four parameters.
  return (err: unknown, req, res, _next) => {
    let status = 500;
    let body: ApiError = { error: { message: "Internal server error" } };

    if (err instanceof ZodError) {
      status = 400;
      body = {
        error: {
          message: "Invalid request",
          issues: err.issues.map((issue) => ({
            path: issue.path.join("."),
            message: issue.message,
          })),
        },
      };
    } else if (err instanceof HttpError) {
      status = err.status;
      body = { error: { message: err.message, ...err.details } };
    } else if (
      typeof err === "object" &&
      err !== null &&
      "type" in err &&
      err.type === "entity.parse.failed"
    ) {
      status = 400;
      body = { error: { message: "Malformed JSON body" } };
    } else if (
      typeof err === "object" &&
      err !== null &&
      "type" in err &&
      err.type === "entity.too.large"
    ) {
      status = 413;
      body = { error: { message: "Request body is too large" } };
    } else {
      const client = clientStatus(err);
      if (client !== null) {
        status = client;
        body = { error: { message: "The request couldn't be read" } };
      }
    }

    if (status >= 500) {
      logger.error("unhandled error", {
        method: req.method,
        path: req.originalUrl,
        error: err,
      });
    }
    res.status(status).json(body);
  };
}
