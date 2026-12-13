import { describe, expect, it } from "vitest";
import { describeDevice } from "./device";

const webkit = "AppleWebKit/605.1.15 (KHTML, like Gecko)";
const blink = "AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0";

describe("describeDevice", () => {
  it.each([
    [
      `Mozilla/5.0 (iPhone; CPU iPhone OS 18_6 like Mac OS X) ${webkit} Version/18.6 Mobile/15E148 Safari/604.1`,
      { browser: "Safari", platform: "iPhone", deviceType: "phone" },
    ],
    [
      `Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) ${webkit} Version/18.6 Safari/605.1.15`,
      { browser: "Safari", platform: "macOS", deviceType: "desktop" },
    ],
    [
      `Mozilla/5.0 (Windows NT 10.0; Win64; x64) ${blink} Safari/537.36`,
      { browser: "Chrome", platform: "Windows", deviceType: "desktop" },
    ],
    [
      `Mozilla/5.0 (Linux; Android 10; K) ${blink} Mobile Safari/537.36`,
      { browser: "Chrome", platform: "Android", deviceType: "phone" },
    ],
    [
      "Mozilla/5.0 (X11; Linux x86_64; rv:143.0) Gecko/20100101 Firefox/143.0",
      { browser: "Firefox", platform: "Linux", deviceType: "desktop" },
    ],
  ])("reads %s", (userAgent, device) => {
    expect(describeDevice(userAgent)).toEqual(device);
  });

  it("leaves what it can't tell as null", () => {
    const unknown = { browser: null, platform: null, deviceType: null };
    expect(describeDevice(null)).toEqual(unknown);
    expect(describeDevice("???")).toEqual(unknown);
  });
});
