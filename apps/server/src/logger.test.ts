import { describe, expect, it } from "vitest";
import { createLogger } from "./logger";

describe("createLogger", () => {
  it("writes plain-text lines with fields", () => {
    const lines: string[] = [];
    const logger = createLogger("info", (line) => lines.push(line));
    logger.info("request", { method: "GET", path: "/api/health", status: 200 });
    expect(lines).toHaveLength(1);
    expect(lines[0]).toMatch(
      /^\d{4}-\d{2}-\d{2}T\S+ INFO {2}request method=GET path=\/api\/health status=200$/,
    );
  });

  it("drops entries below the configured level", () => {
    const lines: string[] = [];
    const logger = createLogger("warn", (line) => lines.push(line));
    logger.debug("hidden");
    logger.info("hidden");
    logger.warn("shown");
    logger.error("shown");
    expect(lines).toHaveLength(2);
  });

  it("quotes values containing spaces", () => {
    const lines: string[] = [];
    createLogger("info", (line) => lines.push(line)).info("x", {
      name: "Desk Organizer",
    });
    expect(lines[0]).toContain('name="Desk Organizer"');
  });
});
