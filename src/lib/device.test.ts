import { describe, expect, it } from "vitest";
import { detectDeviceType } from "@/lib/device";

describe("Device detection (phone vs laptop)", () => {
  it("detects mobile phones from Android/iPhone User-Agent", () => {
    expect(
      detectDeviceType({
        userAgent:
          "Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 Mobile/15E148",
        width: 390,
        isCoarsePointer: true,
        maxTouchPoints: 5,
      })
    ).toBe("phone");

    expect(
      detectDeviceType({
        userAgent:
          "Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 Chrome/126.0 Mobile Safari/537.36",
        width: 844,
        isCoarsePointer: true,
        maxTouchPoints: 5,
      })
    ).toBe("phone");
  });

  it("detects narrow viewports as phone even without mobile UA", () => {
    expect(
      detectDeviceType({
        userAgent: "Mozilla/5.0 (X11; Linux x86_64)",
        width: 375,
        isCoarsePointer: false,
        maxTouchPoints: 0,
      })
    ).toBe("phone");
  });

  it("detects laptops/desktops accurately", () => {
    expect(
      detectDeviceType({
        userAgent:
          "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 Chrome/126.0.0.0 Safari/537.36",
        width: 1280,
        isCoarsePointer: false,
        maxTouchPoints: 0,
      })
    ).toBe("laptop");

    expect(
      detectDeviceType({
        userAgent:
          "Mozilla/5.0 (Macintosh; Intel Mac OS X 14_5) AppleWebKit/537.36",
        width: 1024,
        isCoarsePointer: false,
        maxTouchPoints: 0,
      })
    ).toBe("laptop");
  });
});
