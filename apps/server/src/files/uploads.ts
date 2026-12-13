import { randomUUID } from "node:crypto";
import { rm } from "node:fs/promises";
import type { ErrorRequestHandler, RequestHandler } from "express";
import multer from "multer";
import { MAX_FILES_PER_UPLOAD } from "@print-archive/shared";
import { HttpError } from "../middleware/error-handler";
import type { FileStorage } from "./storage";
import { sanitizeFilename } from "./validation";

export interface UploadedFile {
  tempPath: string;
  originalFilename: string;
  size: number;
}

/**
 * Multipart parser that streams uploads into the cache volume. Temp files are
 * always removed when the response finishes; handlers move the ones they keep.
 */
export function uploadFiles(
  storage: FileStorage,
  maxFileSizeBytes: number,
  options: { field: string; maxCount: number } = {
    field: "files",
    maxCount: MAX_FILES_PER_UPLOAD,
  },
): RequestHandler {
  const parser = multer({
    storage: multer.diskStorage({
      destination: storage.uploadTempDir,
      filename: (_req, _file, cb) => cb(null, `${randomUUID()}.upload`),
    }),
    limits: {
      fileSize: maxFileSizeBytes,
      files: options.maxCount,
      fields: 20,
      // A new project sends every profile's description in one field.
      fieldSize: 512 * 1024,
    },
  }).array(options.field, options.maxCount);

  return (req, res, next) => {
    // Backstop for anything a handler didn't move into place.
    res.on("close", () => void removeTempUploads(req));

    parser(req, res, (error: unknown) => {
      if (!error) return next();
      if (error instanceof multer.MulterError) {
        const megabytes = Math.round(maxFileSizeBytes / 1024 / 1024);
        const messages: Partial<Record<multer.ErrorCode, [number, string]>> = {
          LIMIT_FILE_SIZE: [413, `Files must be at most ${megabytes} MB`],
          LIMIT_FILE_COUNT: [
            400,
            `Upload at most ${options.maxCount} file${options.maxCount === 1 ? "" : "s"} at a time`,
          ],
          LIMIT_UNEXPECTED_FILE: [
            400,
            `Upload at most ${options.maxCount} file${options.maxCount === 1 ? "" : "s"} at a time`,
          ],
        };
        const [status, message] = messages[error.code] ?? [400, error.message];
        return next(new HttpError(status, message));
      }
      // Disk errors name the system call that failed. Anything else means the
      // request itself is broken or was cut off.
      if (error instanceof Error && !("syscall" in error)) {
        return next(new HttpError(400, "The upload couldn't be read"));
      }
      next(error);
    });
  };
}

/**
 * Never rejects: it runs from a "close" listener, where a rejection would
 * crash the server. An aborted upload leaves multer placeholders without a
 * path in req.files (its partial file is removed at the next startup).
 */
async function removeTempUploads(req: Express.Request): Promise<void> {
  const files: Partial<Express.Multer.File>[] = Array.isArray(req.files)
    ? req.files
    : [];
  const paths = files.flatMap((file) =>
    typeof file.path === "string" ? [file.path] : [],
  );
  await Promise.all(
    paths.map((p) => rm(p, { force: true }).catch(() => undefined)),
  );
}

/**
 * Deletes a failed request's temp uploads before the error response goes
 * out, so nothing is left behind once the client hears back.
 */
export const removeUploadsOnError: ErrorRequestHandler = (
  err,
  req,
  _res,
  next,
) => {
  void removeTempUploads(req).finally(() => next(err));
};

/** Files from the parsed request, with browser filenames decoded as UTF-8. */
export function uploadedFiles(req: Express.Request): UploadedFile[] {
  const files = (req.files as Express.Multer.File[] | undefined) ?? [];
  return files.map((file) => ({
    tempPath: file.path,
    // Busboy decodes multipart filenames as latin1; browsers send UTF-8.
    originalFilename: sanitizeFilename(
      Buffer.from(file.originalname, "latin1").toString("utf8"),
    ),
    size: file.size,
  }));
}
