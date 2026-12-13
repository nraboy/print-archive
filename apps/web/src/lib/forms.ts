import type { z } from "zod";
import { ApiRequestError } from "./api";

export type FieldErrors = Partial<Record<string, string>>;

/** First error message per top-level field. */
export function zodFieldErrors(error: z.ZodError): FieldErrors {
  const errors: FieldErrors = {};
  for (const issue of error.issues) {
    const key = String(issue.path[0] ?? "");
    errors[key] ??= issue.message;
  }
  return errors;
}

/** Splits a server error into per-field messages and a general message. */
export function serverErrors(error: unknown): {
  fields: FieldErrors;
  message: string | null;
} {
  if (!(error instanceof ApiRequestError)) {
    return { fields: {}, message: "Something went wrong. Please try again." };
  }
  const fields: FieldErrors = {};
  for (const issue of error.issues) {
    fields[issue.path.split(".")[0] ?? ""] ??= issue.message;
  }
  return {
    fields,
    message: error.issues.length > 0 ? null : error.message,
  };
}
