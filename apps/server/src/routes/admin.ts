import { createReadStream } from "node:fs";
import { mkdir, readdir, rm, stat } from "node:fs/promises";
import path from "node:path";
import { randomUUID } from "node:crypto";
import { Router } from "express";
import {
  LARGEST_PROJECTS_LIMIT,
  type AdminStats,
  type LibraryCheck,
} from "@print-archive/shared";
import { requireAdmin } from "../auth/middleware";
import type { Database } from "../db";
import type { FileStorage } from "../files/storage";
import type { Logger } from "../logger";
import { exportLibrary } from "../services/export";
import { checkLibrary, deletePartials } from "../services/library-check";
import { largestProjects, trashBytes } from "../services/stats";
import { LIVE } from "../services/projects";

/** Total size of every file under a folder (0 if it doesn't exist). */
async function folderBytes(dir: string): Promise<number> {
  let entries;
  try {
    entries = await readdir(dir, { withFileTypes: true, recursive: true });
  } catch {
    return 0;
  }
  let total = 0;
  // Stat in batches so huge libraries don't open thousands of handles at once.
  const files = entries.filter((e) => e.isFile());
  for (let i = 0; i < files.length; i += 256) {
    const sizes = await Promise.all(
      files.slice(i, i + 256).map((e) =>
        stat(path.join(e.parentPath, e.name)).then(
          (s) => s.size,
          () => 0,
        ),
      ),
    );
    total += sizes.reduce((a, b) => a + b, 0);
  }
  return total;
}

function timestamp(date: Date): string {
  return date
    .toISOString()
    .replace(/[:.]/g, "-")
    .replace(/-\d{3}Z$/, "Z");
}

/** Mounted at /api/admin (stats, database backup, library check and export). Admin only. */
export function adminRouter(
  db: Database,
  storage: FileStorage,
  logger: Logger,
): Router {
  const router = Router();
  router.use(requireAdmin);

  router.get("/stats", async (_req, res) => {
    const [
      projects,
      users,
      sourceFiles,
      profiles,
      sourceVersions,
      profileVersions,
      trashedProjects,
    ] = await Promise.all([
      db.project.count({ where: LIVE }),
      db.user.count(),
      db.sourceFile.count({ where: { project: LIVE } }),
      db.profile.count({ where: { project: LIVE } }),
      db.sourceFileVersion.count({ where: { sourceFile: { project: LIVE } } }),
      db.profileVersion.count({ where: { profile: { project: LIVE } } }),
      db.project.count({ where: { trashedAt: { not: null } } }),
    ]);
    const body: AdminStats = {
      projects,
      users,
      files: sourceFiles + profiles,
      fileVersions: sourceVersions + profileVersions,
      storageBytes: await folderBytes(path.join(storage.filesDir, "projects")),
      largestProjects: await largestProjects(db, {
        limit: LARGEST_PROJECTS_LIMIT,
      }),
      trash: { projects: trashedProjects, bytes: await trashBytes(db) },
    };
    res.json(body);
  });

  /**
   * Downloads a consistent copy of the database (no model files), made with
   * VACUUM INTO in the cache volume and deleted once sent.
   */
  router.get("/backup", async (_req, res) => {
    await mkdir(storage.backupTempDir, { recursive: true });
    const file = path.join(storage.backupTempDir, `${randomUUID()}.db`);
    // The path is ours (a UUID in the cache folder), never user input.
    await db.$executeRawUnsafe(`VACUUM INTO '${file.replace(/'/g, "''")}'`);
    const { size } = await stat(file);
    res.setHeader("Content-Type", "application/vnd.sqlite3");
    res.setHeader("Content-Length", String(size));
    res.setHeader(
      "Content-Disposition",
      `attachment; filename="print-archive-${timestamp(new Date())}.db"`,
    );
    res.setHeader("Cache-Control", "no-store");
    const stream = createReadStream(file);
    const cleanup = () => {
      rm(file, { force: true }).catch((error: unknown) =>
        logger.warn("couldn't remove backup copy", { file, error }),
      );
    };
    res.on("close", cleanup);
    stream.on("error", (error) => {
      logger.error("backup download failed", { error });
      res.destroy();
    });
    stream.pipe(res);
  });

  router.get("/library-check", async (_req, res) => {
    const body: LibraryCheck = await checkLibrary(db, storage);
    res.json(body);
  });

  router.delete("/library-check/partials", async (_req, res) => {
    const deleted = await deletePartials(storage);
    logger.info("removed partial files", { deleted });
    res.json({ deleted });
  });

  // Every model file with readable names, streamed (see services/export.ts).
  router.get("/export", async (_req, res) => {
    const library = await exportLibrary(db, storage, logger);
    if (res.closed) return library.abort();
    res.attachment(`print-archive-export-${timestamp(new Date())}.zip`);
    res.type("application/zip");
    res.setHeader("Content-Length", String(library.size));
    res.setHeader("Cache-Control", "no-store");
    // Cutting the connection makes the browser report a failed download.
    library.onError((error) => {
      logger.error("library export failed", { error });
      res.destroy();
    });
    res.on("close", library.abort);
    library.stream.pipe(res);
  });

  return router;
}
