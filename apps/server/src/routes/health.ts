import { Router } from "express";
import {
  healthResponseSchema,
  type HealthResponse,
} from "@print-archive/shared";
import type { Database } from "../db";
import type { Logger } from "../logger";
import { APP_VERSION } from "../version";

export function healthRouter(db: Database, logger: Logger): Router {
  const router = Router();

  router.get("/", async (_req, res) => {
    let databaseOk = true;
    try {
      await db.$queryRaw`SELECT 1`;
    } catch (error) {
      databaseOk = false;
      logger.warn("health check: database unreachable", { error });
    }

    const body: HealthResponse = healthResponseSchema.parse({
      status: databaseOk ? "ok" : "error",
      database: databaseOk ? "ok" : "error",
      version: APP_VERSION,
    });
    res.status(databaseOk ? 200 : 503).json(body);
  });

  return router;
}
