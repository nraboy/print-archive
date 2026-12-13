import { HttpError } from "../middleware/error-handler";

/** Multipart requests carry the JSON metadata in a `data` field. */
export function multipartJson(body: unknown, field = "data"): unknown {
  const raw = (body as Record<string, unknown> | undefined)?.[field];
  if (typeof raw !== "string") return {};
  try {
    return JSON.parse(raw) as unknown;
  } catch {
    throw new HttpError(400, "Malformed data");
  }
}
