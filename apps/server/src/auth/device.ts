import type { DeviceType } from "@print-archive/shared";
import Bowser from "bowser";
import type { Request } from "express";

const USER_AGENT_MAX = 512;

/** What is stored about where a login is used from. */
export interface SessionDevice {
  userAgent?: string | null;
  ipAddress?: string | null;
}

export function sessionDevice(req: Request): SessionDevice {
  return {
    userAgent: req.get("user-agent")?.slice(0, USER_AGENT_MAX) || null,
    // IPv4 clients of an IPv6 socket arrive as "::ffff:192.168.1.5".
    ipAddress: req.ip?.replace(/^::ffff:(?=\d+\.)/, "") ?? null,
  };
}

const DEVICE_TYPES: Record<string, DeviceType> = {
  desktop: "desktop",
  mobile: "phone",
  tablet: "tablet",
};

/**
 * A readable description of a user agent, worked out when shown. Browsers
 * blur versions and models (an iPad often claims to be a Mac), so only the
 * broad parts are used.
 */
export function describeDevice(userAgent: string | null): {
  browser: string | null;
  platform: string | null;
  deviceType: DeviceType | null;
} {
  if (!userAgent) return { browser: null, platform: null, deviceType: null };
  const parsed = Bowser.parse(userAgent);
  const { model, type } = parsed.platform;
  return {
    browser: parsed.browser.name || null,
    platform:
      (model === "iPhone" || model === "iPad" ? model : parsed.os.name) || null,
    deviceType: DEVICE_TYPES[type ?? ""] ?? null,
  };
}
