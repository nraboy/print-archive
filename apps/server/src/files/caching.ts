/**
 * `sendFile` options for a URL whose content never changes. They apply only
 * when the file is found, so an error response isn't cached.
 */
export const IMMUTABLE_FILE = { maxAge: "1y", immutable: true } as const;
