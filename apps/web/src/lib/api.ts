import {
  apiErrorSchema,
  CLIENT_HEADER,
  type GcodeMismatch,
} from "@print-archive/shared";
import type { z } from "zod";

export interface FieldIssue {
  path: string;
  message: string;
}

export class ApiRequestError extends Error {
  constructor(
    public readonly status: number,
    message: string,
    public readonly issues: FieldIssue[] = [],
    /** A gcode.3mf that didn't match its profile version. */
    public readonly mismatches: GcodeMismatch[] = [],
  ) {
    super(message);
    this.name = "ApiRequestError";
  }
}

export function isUnauthorized(error: unknown): boolean {
  return error instanceof ApiRequestError && error.status === 401;
}

export function isNotFound(error: unknown): boolean {
  return error instanceof ApiRequestError && error.status === 404;
}

type Method = "GET" | "POST" | "PATCH" | "PUT" | "DELETE";

interface RequestOptions {
  body?: unknown;
  /** Sent as-is instead of JSON (e.g. a PNG). */
  blob?: Blob;
  /** Non-2xx statuses whose body still matches the schema (e.g. 503 health). */
  acceptStatuses?: number[];
  signal?: AbortSignal | undefined;
}

// Endpoints where a 401 doesn't mean the session has ended.
const NOT_SESSION = new Set([
  "/api/auth/login",
  "/api/auth/register",
  "/api/auth/logout",
]);

let onSessionExpired: (() => void) | null = null;

/** Called when the server no longer accepts the session, to drop the user. */
export function setSessionExpiredHandler(handler: (() => void) | null): void {
  onSessionExpired = handler;
}

function send(method: Method, path: string, options: RequestOptions) {
  const { blob } = options;
  const hasBody = options.body !== undefined;
  return fetch(path, {
    method,
    credentials: "same-origin",
    headers: {
      Accept: "application/json",
      [CLIENT_HEADER]: "1",
      ...(blob && { "Content-Type": blob.type }),
      ...(!blob && hasBody && { "Content-Type": "application/json" }),
    },
    body: blob ?? (hasBody ? JSON.stringify(options.body) : null),
    signal: options.signal ?? null,
  });
}

async function request(
  method: Method,
  path: string,
  options: RequestOptions,
): Promise<unknown> {
  const res = await send(method, path, options);
  if (res.status === 401 && !NOT_SESSION.has(path)) onSessionExpired?.();

  if (res.status === 204) return undefined;
  const body: unknown = await res.json().catch(() => null);

  if (!res.ok && !options.acceptStatuses?.includes(res.status)) {
    const parsed = apiErrorSchema.safeParse(body);
    throw new ApiRequestError(
      res.status,
      parsed.success
        ? parsed.data.error.message
        : `Request failed (${res.status})`,
      parsed.success ? (parsed.data.error.issues ?? []) : [],
      parsed.success ? (parsed.data.error.mismatches ?? []) : [],
    );
  }
  return body;
}

export const api = {
  async get<T extends z.ZodType>(
    path: string,
    schema: T,
    options: Omit<RequestOptions, "body"> = {},
  ): Promise<z.infer<T>> {
    return schema.parse(await request("GET", path, options));
  },

  async post<T extends z.ZodType>(
    path: string,
    body: unknown,
    schema: T,
  ): Promise<z.infer<T>> {
    return schema.parse(await request("POST", path, { body }));
  },

  async put<T extends z.ZodType>(
    path: string,
    body: unknown,
    schema: T,
  ): Promise<z.infer<T>> {
    return schema.parse(await request("PUT", path, { body }));
  },

  /** Throws a 401 error when the session has ended. */
  ensureSession(): Promise<void> {
    return ensureSession();
  },

  /** POST for endpoints that return 204 No Content. */
  async postEmpty(path: string, body?: unknown): Promise<void> {
    await request("POST", path, { body });
  },

  async patch<T extends z.ZodType>(
    path: string,
    body: unknown,
    schema: T,
  ): Promise<z.infer<T>> {
    return schema.parse(await request("PATCH", path, { body }));
  },

  /** PUTs a binary body (checking the session first, as uploads do). */
  async putBlob<T extends z.ZodType>(
    path: string,
    blob: Blob,
    schema: T,
  ): Promise<z.infer<T>> {
    await ensureSession();
    return schema.parse(await request("PUT", path, { blob }));
  },

  async delete(path: string): Promise<void> {
    await request("DELETE", path, {});
  },

  /** DELETE for endpoints that answer with what's left. */
  async deleteReturning<T extends z.ZodType>(
    path: string,
    schema: T,
  ): Promise<z.infer<T>> {
    return schema.parse(await request("DELETE", path, {}));
  },

  /**
   * Multipart upload with progress (0–1). Uses XMLHttpRequest because fetch
   * can't report upload progress. A file is never sent twice: the server may
   * already have acted on it.
   */
  async upload<T extends z.ZodType>(
    path: string,
    form: FormData,
    schema: T,
    onProgress?: (fraction: number) => void,
    method: "POST" | "PUT" = "POST",
  ): Promise<z.infer<T>> {
    // The server rejects an ended session before reading the body, and a
    // proxy (Vite in dev, Caddy/nginx in production) may then reset the
    // connection mid-upload. The browser reports that as a network error, not
    // a 401, so check the session *before* sending the file.
    await ensureSession();

    const result = await xhrUpload(method, path, form, onProgress);
    if (result.status === 401) onSessionExpired?.();
    return schema.parse(toBody(result.status, result.body));
  },
};

/** Throws a 401 ApiRequestError when the session has ended. */
async function ensureSession(): Promise<void> {
  try {
    await request("GET", "/api/auth/me", {});
  } catch (error) {
    if (error instanceof ApiRequestError && error.status === 401) {
      throw new ApiRequestError(401, "Your session expired. Log in again.");
    }
    throw error;
  }
}

function toBody(status: number, body: unknown): unknown {
  if (status >= 200 && status < 300) return body;
  const parsed = apiErrorSchema.safeParse(body);
  throw new ApiRequestError(
    status,
    parsed.success
      ? parsed.data.error.message
      : status === 413
        ? "That file is too large"
        : `Upload failed (${status})`,
    parsed.success ? (parsed.data.error.issues ?? []) : [],
    parsed.success ? (parsed.data.error.mismatches ?? []) : [],
  );
}

function parseJson(text: string): unknown {
  if (!text) return null;
  try {
    return JSON.parse(text) as unknown;
  } catch {
    return null;
  }
}

function xhrUpload(
  method: "POST" | "PUT",
  path: string,
  form: FormData,
  onProgress?: (fraction: number) => void,
): Promise<{ status: number; body: unknown }> {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open(method, path);
    xhr.withCredentials = true;
    xhr.setRequestHeader("Accept", "application/json");
    xhr.setRequestHeader(CLIENT_HEADER, "1");
    xhr.upload.addEventListener("progress", (event) => {
      if (event.lengthComputable) onProgress?.(event.loaded / event.total);
    });
    xhr.addEventListener("load", () => {
      resolve({ status: xhr.status, body: parseJson(xhr.responseText) });
    });
    xhr.addEventListener("error", () =>
      reject(new ApiRequestError(0, "Upload failed. Check your connection.")),
    );
    xhr.addEventListener("abort", () =>
      reject(new ApiRequestError(0, "Upload cancelled")),
    );
    xhr.send(form);
  });
}
