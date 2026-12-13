/** Client-side check that mirrors the server's accepted source types. */
export function unsupportedSourceFiles(files: File[]): string[] {
  return files
    .filter((f) => !/\.(stl|fcstd|blend|step|stp)$/i.test(f.name))
    .map((f) => f.name);
}

/** A 3MF that becomes a profile (gcode.3mf files never do). */
export function isProfileFile(file: File): boolean {
  return /\.3mf$/i.test(file.name) && !/\.gcode\.3mf$/i.test(file.name);
}

/** For project creation, where 3MFs are allowed too (as profiles). */
export function unsupportedProjectFiles(files: File[]): string[] {
  return files
    .filter(
      (f) =>
        !isProfileFile(f) && !/\.(stl|fcstd|blend|step|stp)$/i.test(f.name),
    )
    .map((f) => f.name);
}

/** Case-insensitive duplicate names in one batch. */
export function duplicateNames(
  files: File[],
  existing: string[] = [],
): string[] {
  const seen = new Set(existing.map((n) => n.toLowerCase()));
  const dups: string[] = [];
  for (const file of files) {
    const key = file.name.toLowerCase();
    if (seen.has(key)) dups.push(file.name);
    seen.add(key);
  }
  return dups;
}
