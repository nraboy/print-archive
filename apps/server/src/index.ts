import { mkdirSync } from "node:fs";
import { createApp, DEFAULT_WEB_DIST_DIR } from "./app";
import { deleteExpiredSessions } from "./auth/sessions";
import { ConfigError, loadConfig, type Config } from "./config";
import { createDatabase } from "./db";
import { FileStorage } from "./files/storage";
import { createLogger } from "./logger";
import { backfillPlateImages } from "./services/plate-images";
import { APP_VERSION } from "./version";

function readConfig(): Config {
  try {
    return loadConfig();
  } catch (error) {
    if (error instanceof ConfigError) {
      process.stderr.write(`${error.message}\n`);
      process.exit(1);
    }
    throw error;
  }
}

async function main(): Promise<void> {
  const config = readConfig();
  const logger = createLogger(config.logLevel);

  for (const [name, dir] of Object.entries(config.dataDirs)) {
    try {
      mkdirSync(dir, { recursive: true });
    } catch (error) {
      logger.error("cannot create data directory", { name, dir, error });
      process.exit(1);
    }
  }

  const db = createDatabase(config.databaseFile);
  try {
    await db.$queryRaw`SELECT 1`;
  } catch (error) {
    logger.error("cannot open database", { file: config.databaseFile, error });
    process.exit(1);
  }

  await deleteExpiredSessions(db);

  const storage = new FileStorage(config.dataDirs.files, config.dataDirs.cache);
  await storage.init();

  const app = createApp({
    db,
    logger,
    storage,
    maxUploadSizeBytes: config.maxUploadSizeBytes,
    auth: { cookieSecure: config.cookieSecure },
    trustProxy: config.trustProxy,
    webDistDir:
      config.nodeEnv === "production" ? DEFAULT_WEB_DIST_DIR : undefined,
  });

  const server = app.listen(config.port, () => {
    logger.info("Print Archive started", {
      version: APP_VERSION,
      port: config.port,
      env: config.nodeEnv,
      database: config.databaseFile,
      files: config.dataDirs.files,
      cache: config.dataDirs.cache,
    });
  });

  // In the background: a large library shouldn't delay the start.
  backfillPlateImages(db, storage, logger).catch((error: unknown) => {
    logger.error("couldn't copy plate images", { error });
  });

  const shutdown = (signal: string) => {
    logger.info("shutting down", { signal });
    server.close(() => {
      void db.$disconnect().finally(() => process.exit(0));
    });
    // Don't hang forever on open keep-alive connections.
    setTimeout(() => process.exit(0), 5000).unref();
  };
  process.once("SIGINT", () => shutdown("SIGINT"));
  process.once("SIGTERM", () => shutdown("SIGTERM"));
}

void main();
