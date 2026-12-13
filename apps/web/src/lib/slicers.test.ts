import { describe, expect, it } from "vitest";
import {
  isMacPlatform,
  openInSlicerUrl,
  slicerFileUrl,
  slicerSafeFilename,
} from "./slicers";

describe("slicer links", () => {
  it("makes a filename-safe .3mf name for the URL", () => {
    expect(slicerSafeFilename("0.4mm PLA_v2.3mf")).toBe("0.4mm_PLA_v2.3mf");
    expect(slicerSafeFilename("Coin & Tube (fast)_v1.3MF")).toBe(
      "Coin_Tube_fast_v1.3mf",
    );
    expect(slicerSafeFilename("Ünïcode_v1.3mf")).toBe("n_code_v1.3mf");
    expect(slicerSafeFilename("../x.3mf")).toBe("x.3mf");
    expect(slicerSafeFilename("???.3mf")).toBe("model.3mf");
  });

  it("builds an absolute file URL ending in the filename", () => {
    expect(
      slicerFileUrl(
        "http://192.168.1.20:3000",
        "/api/files/abc/download",
        "0.4mm PLA_v2.3mf",
      ),
    ).toBe("http://192.168.1.20:3000/api/files/abc/download/0.4mm_PLA_v2.3mf");
  });

  it("uses each slicer's scheme, with the URL encoded", () => {
    const file = "http://nas.local:3000/api/files/abc/download/a_v1.3mf";
    const encoded =
      "http%3A%2F%2Fnas.local%3A3000%2Fapi%2Ffiles%2Fabc%2Fdownload%2Fa_v1.3mf";
    expect(openInSlicerUrl("bambu-studio", file, true)).toBe(
      `bambustudioopen://${encoded}`,
    );
    expect(openInSlicerUrl("bambu-studio", file, false)).toBe(
      `bambustudio://open?file=${encoded}`,
    );
    expect(openInSlicerUrl("orcaslicer", file, true)).toBe(
      `orcaslicer://open?file=${encoded}`,
    );
  });

  it("detects macOS from the user agent", () => {
    expect(
      isMacPlatform(
        "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36",
      ),
    ).toBe(true);
    expect(isMacPlatform("Mozilla/5.0 (Windows NT 10.0; Win64; x64)")).toBe(
      false,
    );
  });
});
