/**
 * "Open in Bambu Studio / OrcaSlicer" links, checked against the slicers'
 * source code and an installed Bambu Studio 2.9 (see docs/frontend.md):
 *
 * - Bambu Studio registers `bambustudioopen://<url>` on macOS and
 *   `bambustudio://open?file=<url>` elsewhere; it URL-decodes what follows.
 *   It trusts only MakerWorld hosts and asks before opening anything else.
 * - OrcaSlicer handles `orcaslicer://open?file=<url>` from any host.
 *
 * Both name the downloaded file after the URL's last path segment, so the
 * file URL ends in a filename-safe "<name>.3mf".
 */
export type Slicer = "bambu-studio" | "orcaslicer";

export const SLICERS: { id: Slicer; name: string }[] = [
  { id: "bambu-studio", name: "Bambu Studio" },
  { id: "orcaslicer", name: "OrcaSlicer" },
];

/** Letters, digits, dot, dash and underscore only; always ends in .3mf. */
export function slicerSafeFilename(filename: string): string {
  const stem = filename.replace(/\.3mf$/i, "");
  const safe = stem
    .replace(/[^A-Za-z0-9._-]+/g, "_")
    .replace(/_{2,}/g, "_")
    .replace(/^[._]+/, "");
  return `${safe || "model"}.3mf`;
}

/** An absolute URL to the file that a slicer on this network can fetch. */
export function slicerFileUrl(
  origin: string,
  downloadUrl: string,
  downloadFilename: string,
): string {
  return `${origin}${downloadUrl}/${slicerSafeFilename(downloadFilename)}`;
}

export function isMacPlatform(userAgent: string): boolean {
  return /Macintosh|Mac OS X/.test(userAgent);
}

export function openInSlicerUrl(
  slicer: Slicer,
  fileUrl: string,
  mac: boolean,
): string {
  const encoded = encodeURIComponent(fileUrl);
  if (slicer === "orcaslicer") return `orcaslicer://open?file=${encoded}`;
  return mac
    ? `bambustudioopen://${encoded}`
    : `bambustudio://open?file=${encoded}`;
}
