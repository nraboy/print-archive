import { z } from "zod";

/** Hardcoded license choices for projects. Order is the dropdown order. */
export const LICENSES = [
  { id: "none", label: "None / Unknown" },
  { id: "cc-by-4.0", label: "CC BY 4.0" },
  { id: "cc-by-sa-4.0", label: "CC BY-SA 4.0" },
  { id: "cc-by-nc-4.0", label: "CC BY-NC 4.0" },
  { id: "cc-by-nc-sa-4.0", label: "CC BY-NC-SA 4.0" },
  { id: "cc-by-nd-4.0", label: "CC BY-ND 4.0" },
  { id: "cc-by-nc-nd-4.0", label: "CC BY-NC-ND 4.0" },
  { id: "cc0-1.0", label: "CC0 1.0 (Public Domain)" },
  { id: "gpl-3.0", label: "GNU GPL v3" },
  { id: "mit", label: "MIT" },
  { id: "standard-digital-file", label: "Standard Digital File License" },
  { id: "all-rights-reserved", label: "All rights reserved" },
] as const;

export type LicenseId = (typeof LICENSES)[number]["id"];

const ids = LICENSES.map((l) => l.id) as [LicenseId, ...LicenseId[]];
export const licenseIdSchema = z.enum(ids);

export function licenseLabel(id: LicenseId): string {
  return LICENSES.find((l) => l.id === id)?.label ?? id;
}
