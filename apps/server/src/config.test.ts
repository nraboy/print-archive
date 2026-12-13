import path from "node:path";
import { describe, expect, it } from "vitest";
import { ConfigError, loadConfig } from "./config";

const base = "/srv/print-archive";

describe("loadConfig", () => {
  it("applies defaults when nothing is set", () => {
    const config = loadConfig({}, base);
    expect(config.port).toBe(3000);
    expect(config.nodeEnv).toBe("development");
    expect(config.logLevel).toBe("info");
    expect(config.dataDirs).toEqual({
      db: path.join(base, "data/db"),
      files: path.join(base, "data/files"),
      cache: path.join(base, "data/cache"),
    });
    expect(config.databaseFile).toBe(
      path.join(base, "data/db/print-archive.db"),
    );
    expect(config.maxUploadSizeBytes).toBe(1024 * 1024 * 1024);
    expect(config.cookieSecure).toBe(false);
  });

  it("reads auth settings", () => {
    const config = loadConfig({ COOKIE_SECURE: "true" }, base);
    expect(config.cookieSecure).toBe(true);
  });

  it("trusts only a local reverse proxy unless told otherwise", () => {
    expect(loadConfig({}, base).trustProxy).toBe("loopback");
    expect(
      loadConfig({ TRUST_PROXY: "uniquelocal, 10.0.0.5, fd00::/8" }, base)
        .trustProxy,
    ).toBe("uniquelocal, 10.0.0.5, fd00::/8");
  });

  it.each(["true", "10.0.0.0/33", "proxy.local", "1"])(
    "rejects TRUST_PROXY=%s",
    (value) => {
      expect(() => loadConfig({ TRUST_PROXY: value }, base)).toThrow(
        /TRUST_PROXY/,
      );
    },
  );

  it("reads overrides and keeps absolute paths as-is", () => {
    const config = loadConfig(
      {
        PORT: "8080",
        LOG_LEVEL: "debug",
        DATA_DB_DIR: "/data/db",
        DATA_FILES_DIR: "./files",
        MAX_UPLOAD_SIZE_MB: "10",
      },
      base,
    );
    expect(config.port).toBe(8080);
    expect(config.logLevel).toBe("debug");
    expect(config.dataDirs.db).toBe("/data/db");
    expect(config.dataDirs.files).toBe(path.join(base, "files"));
    expect(config.maxUploadSizeBytes).toBe(10 * 1024 * 1024);
  });

  it("treats empty values as unset", () => {
    expect(loadConfig({ PORT: "", LOG_LEVEL: "" }, base).port).toBe(3000);
  });

  it("rejects an invalid log level", () => {
    expect(() => loadConfig({ LOG_LEVEL: "verbose" }, base)).toThrow(
      ConfigError,
    );
  });

  it("rejects an upload limit over 1024 MB", () => {
    expect(() => loadConfig({ MAX_UPLOAD_SIZE_MB: "1025" }, base)).toThrow(
      /MAX_UPLOAD_SIZE_MB: can't be more than 1024/,
    );
  });

  it("rejects a non-numeric port", () => {
    expect(() => loadConfig({ PORT: "abc" }, base)).toThrow(/PORT/);
  });
});
