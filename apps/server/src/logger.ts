import { LOG_LEVELS, type LogLevel } from "./config";

export type LogFields = Record<string, unknown>;

export interface Logger {
  debug(message: string, fields?: LogFields): void;
  info(message: string, fields?: LogFields): void;
  warn(message: string, fields?: LogFields): void;
  error(message: string, fields?: LogFields): void;
}

type Writer = (line: string) => void;

function formatValue(value: unknown): string {
  if (value instanceof Error) {
    return JSON.stringify(value.stack ?? value.message);
  }
  if (typeof value === "string") {
    return /[\s="]/.test(value) ? JSON.stringify(value) : value;
  }
  return JSON.stringify(value) ?? String(value);
}

/**
 * Plain-text leveled logger. One line per entry:
 * `2026-12-11T10:00:00.000Z INFO  message key=value`
 */
export function createLogger(
  level: LogLevel,
  write: Writer = (line) => process.stdout.write(`${line}\n`),
): Logger {
  const threshold = LOG_LEVELS.indexOf(level);

  const log = (entryLevel: LogLevel, message: string, fields?: LogFields) => {
    if (LOG_LEVELS.indexOf(entryLevel) < threshold) return;
    const parts = [
      new Date().toISOString(),
      entryLevel.toUpperCase().padEnd(5),
      message,
    ];
    for (const [key, value] of Object.entries(fields ?? {})) {
      if (value !== undefined) parts.push(`${key}=${formatValue(value)}`);
    }
    write(parts.join(" "));
  };

  return {
    debug: (message, fields) => log("debug", message, fields),
    info: (message, fields) => log("info", message, fields),
    warn: (message, fields) => log("warn", message, fields),
    error: (message, fields) => log("error", message, fields),
  };
}

/** Logger that discards everything; handy in tests. */
export const silentLogger: Logger = createLogger("error", () => {});
