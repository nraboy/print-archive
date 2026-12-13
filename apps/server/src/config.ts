import { isIP } from "node:net";
import path from "node:path";
import { z } from "zod";
import { databaseFilePath } from "./paths";

export const LOG_LEVELS = ["debug", "info", "warn", "error"] as const;
export type LogLevel = (typeof LOG_LEVELS)[number];

const PROXY_KEYWORDS = new Set(["loopback", "linklocal", "uniquelocal"]);

/** One entry of Express's "trust proxy" list: a keyword, address or subnet. */
function isProxyEntry(entry: string): boolean {
  if (PROXY_KEYWORDS.has(entry)) return true;
  const [address = "", prefix, ...rest] = entry.split("/");
  const version = isIP(address);
  if (!version || rest.length > 0) return false;
  if (prefix === undefined) return true;
  return /^\d+$/.test(prefix) && Number(prefix) <= (version === 4 ? 32 : 128);
}

const envSchema = z.object({
  PORT: z.coerce.number().int().min(1).max(65535).default(3000),
  NODE_ENV: z
    .enum(["development", "production", "test"])
    .default("development"),
  LOG_LEVEL: z.enum(LOG_LEVELS).default("info"),
  DATA_DB_DIR: z.string().min(1).default("./data/db"),
  DATA_FILES_DIR: z.string().min(1).default("./data/files"),
  DATA_CACHE_DIR: z.string().min(1).default("./data/cache"),
  // File sizes are stored as 32-bit integers, which stop just short of 2048 MB.
  MAX_UPLOAD_SIZE_MB: z.coerce
    .number()
    .int()
    .positive()
    .max(1024, "can't be more than 1024")
    .default(1024),
  TRUST_PROXY: z
    .string()
    .default("loopback")
    .refine(
      (value) => value.split(",").every((entry) => isProxyEntry(entry.trim())),
      "must list loopback, linklocal, uniquelocal, IP addresses or subnets",
    ),
  COOKIE_SECURE: z
    .enum(["true", "false"])
    .default("false")
    .transform((value) => value === "true"),
});

export interface Config {
  port: number;
  nodeEnv: "development" | "production" | "test";
  logLevel: LogLevel;
  dataDirs: {
    db: string;
    files: string;
    cache: string;
  };
  databaseFile: string;
  maxUploadSizeBytes: number;
  /** Mark auth cookies `Secure` (enable behind an HTTPS reverse proxy). */
  cookieSecure: boolean;
  /** Reverse proxies whose X-Forwarded-For is believed (client IPs). */
  trustProxy: string;
}

export class ConfigError extends Error {
  constructor(public readonly problems: string[]) {
    super(`Invalid configuration:\n  ${problems.join("\n  ")}`);
    this.name = "ConfigError";
  }
}

/**
 * Validates environment variables and resolves data directories to absolute
 * paths. Relative paths resolve from `baseDir` (the repository root when the
 * server is started through the pnpm scripts).
 */
export function loadConfig(
  env: NodeJS.ProcessEnv = process.env,
  baseDir: string = process.cwd(),
): Config {
  // Treat empty strings as unset so `FOO=` in .env falls back to the default.
  const cleaned = Object.fromEntries(
    Object.entries(env).filter(([, value]) => value !== ""),
  );
  const result = envSchema.safeParse(cleaned);
  if (!result.success) {
    throw new ConfigError(
      result.error.issues.map(
        (issue) => `${issue.path.join(".")}: ${issue.message}`,
      ),
    );
  }
  const parsed = result.data;
  const dbDir = path.resolve(baseDir, parsed.DATA_DB_DIR);

  return {
    port: parsed.PORT,
    nodeEnv: parsed.NODE_ENV,
    logLevel: parsed.LOG_LEVEL,
    dataDirs: {
      db: dbDir,
      files: path.resolve(baseDir, parsed.DATA_FILES_DIR),
      cache: path.resolve(baseDir, parsed.DATA_CACHE_DIR),
    },
    databaseFile: databaseFilePath(dbDir),
    maxUploadSizeBytes: parsed.MAX_UPLOAD_SIZE_MB * 1024 * 1024,
    cookieSecure: parsed.COOKIE_SECURE,
    trustProxy: parsed.TRUST_PROXY,
  };
}
