import type { RequestHandler } from "express";
import type { Logger } from "../logger";

function isHealthCheck(url: string): boolean {
  return url.split("?")[0] === "/api/health";
}

/**
 * Logs one line per completed request: method, path, status, duration.
 * Successful health checks are debug only, as Docker makes one every 30s.
 */
export function requestLogger(logger: Logger): RequestHandler {
  return (req, res, next) => {
    const start = process.hrtime.bigint();
    res.on("finish", () => {
      const ms = Number(process.hrtime.bigint() - start) / 1_000_000;
      const fields = {
        method: req.method,
        path: req.originalUrl,
        status: res.statusCode,
        ms: Math.round(ms * 10) / 10,
      };
      if (res.statusCode >= 500) logger.error("request", fields);
      else if (isHealthCheck(req.originalUrl)) logger.debug("request", fields);
      else logger.info("request", fields);
    });
    next();
  };
}
