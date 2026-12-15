import { existsSync } from "node:fs";
import path from "node:path";
import cookieParser from "cookie-parser";
import express, { type Express } from "express";
import { authenticate } from "./auth/middleware";
import type { Database } from "./db";
import type { FileStorage } from "./files/storage";
import { removeUploadsOnError } from "./files/uploads";
import type { Logger } from "./logger";
import { apiNotFound, errorHandler } from "./middleware/error-handler";
import {
  DEFAULT_RATE_LIMITS,
  type RateLimitSettings,
} from "./middleware/rate-limit";
import { requireClientHeader } from "./middleware/require-client-header";
import { requestLogger } from "./middleware/request-logger";
import { securityHeaders } from "./middleware/security-headers";
import { accountRouter } from "./routes/account";
import { adminUsersRouter } from "./routes/admin-users";
import { adminRouter } from "./routes/admin";
import { collectionsRouter } from "./routes/collections";
import { dashboardRouter } from "./routes/dashboard";
import { authRouter } from "./routes/auth";
import { adminCategoriesRouter, categoriesRouter } from "./routes/categories";
import { healthRouter } from "./routes/health";
import { adminTagsRouter } from "./routes/tags";
import { adminTrashRouter, trashRouter } from "./routes/trash";
import { photosRouter } from "./routes/photos";
import { filesRouter, ownersRouter, projectsRouter } from "./routes/projects";

export interface AppOptions {
  db: Database;
  logger: Logger;
  storage: FileStorage;
  maxUploadSizeBytes: number;
  auth: {
    cookieSecure: boolean;
  };
  /** Reverse proxies whose X-Forwarded-For is believed. */
  trustProxy?: string;
  /** Login/registration throttling; `false` disables it (tests). */
  rateLimits?: RateLimitSettings | false;
  /** Directory of the built web app to serve. Omit to serve only the API. */
  webDistDir?: string | undefined;
}

/** Default location of the built SPA, relative to this module (src/ or dist/). */
export const DEFAULT_WEB_DIST_DIR = path.resolve(
  import.meta.dirname,
  "../../web/dist",
);

export function createApp({
  db,
  logger,
  storage,
  maxUploadSizeBytes,
  auth,
  trustProxy = "loopback",
  rateLimits = DEFAULT_RATE_LIMITS,
  webDistDir,
}: AppOptions): Express {
  const app = express();
  app.disable("x-powered-by");
  // Client IPs (for rate limits) come from X-Forwarded-For only when a trusted
  // proxy sent it; anyone else on the network could make one up.
  app.set("trust proxy", trustProxy);

  app.use(requestLogger(logger));
  app.use(securityHeaders);
  app.use(
    "/api",
    // Before anything reads the body or the session.
    requireClientHeader,
    express.json(),
    cookieParser(),
    authenticate(db, auth),
  );

  app.use("/api/health", healthRouter(db, logger));
  app.use(
    "/api/auth",
    authRouter({
      db,
      cookieSecure: auth.cookieSecure,
      rateLimits,
    }),
  );
  app.use("/api/account", accountRouter(db));
  app.use("/api/admin/users", adminUsersRouter(db, storage));
  app.use("/api/admin", adminRouter(db, storage, logger));
  app.use("/api/admin/categories", adminCategoriesRouter(db));
  app.use("/api/admin/tags", adminTagsRouter(db));
  app.use("/api/admin/trash", adminTrashRouter(db, storage));
  app.use("/api/trash", trashRouter(db, storage));
  app.use("/api/categories", categoriesRouter(db));
  app.use("/api/projects", projectsRouter({ db, storage, maxUploadSizeBytes }));
  app.use("/api/files", filesRouter({ db, storage }));
  app.use("/api/photos", photosRouter({ db, storage }));
  app.use("/api/owners", ownersRouter(db));
  app.use("/api/collections", collectionsRouter(db));
  app.use("/api/dashboard", dashboardRouter(db));
  app.use("/api", apiNotFound);

  if (webDistDir) {
    const indexHtml = path.join(webDistDir, "index.html");
    if (existsSync(indexHtml)) {
      // Vite names these after their contents, so a URL's file never changes.
      app.use(
        "/assets",
        express.static(path.join(webDistDir, "assets"), {
          index: false,
          immutable: true,
          maxAge: "1y",
        }),
      );
      app.use(express.static(webDistDir, { index: false }));
      // A script or style that isn't there (an old tab after an upgrade) is
      // missing, not a page of the app.
      app.use("/assets", (_req, res) => {
        res.sendStatus(404);
      });
      // SPA fallback: any other GET renders the app shell.
      app.get(/.*/, (_req, res) => {
        // Allow an install inside a dot directory (e.g. ~/.apps).
        res.sendFile(indexHtml, { dotfiles: "allow" });
      });
    } else {
      logger.warn("web build not found; serving API only", {
        dir: webDistDir,
      });
    }
  }

  app.use(removeUploadsOnError);
  app.use(errorHandler(logger));
  return app;
}
