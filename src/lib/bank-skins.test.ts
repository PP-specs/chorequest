import { describe, expect, it } from "vitest";
import { THEMES } from "./themes";
import {
  BANK_GLOWS,
  BANK_MOTIONS,
  BANK_SKINS,
  DEFAULT_BANK_GLOW_ID,
  DEFAULT_BANK_MOTION_ID,
  DEFAULT_BANK_SKIN_ID,
  getBankSkinDefinition,
  getSkinIdForTheme,
  resolveBankGlowId,
  resolveBankMotionId,
  resolveBankSkinId,
} from "./bank-skins";

describe("bank-skins", () => {
  it("exposes None (Classic) + 8 theme-matched + 4 color-shifting skins", () => {
    expect(BANK_SKINS).toHaveLength(13);
    expect(new Set(BANK_SKINS.map((s) => s.id)).size).toBe(13);
    expect(BANK_SKINS[0].id).toBe("none");
    expect(BANK_SKINS.filter((s) => s.animation !== "none")).toHaveLength(4);
    expect(BANK_SKINS.filter((s) => s.matchesTheme)).toHaveLength(8);
  });

  it("includes one matching skin for every UI theme with distinct vault door colors", () => {
    for (const theme of THEMES) {
      const matchedSkinId = getSkinIdForTheme(theme.id);
      const skin = getBankSkinDefinition(matchedSkinId);
      expect(skin.matchesTheme).toBe(theme.id);
      expect(skin.doorColor).not.toBe(skin.steelColor);
    }
  });

  it("exposes independent movement and glow options with none defaults", () => {
    expect(DEFAULT_BANK_SKIN_ID).toBe("none");
    expect(DEFAULT_BANK_MOTION_ID).toBe("none");
    expect(DEFAULT_BANK_GLOW_ID).toBe("none");
    expect(BANK_MOTIONS.map((m) => m.id)).toEqual([
      "none",
      "dance",
      "float",
      "pulse",
      "spin",
    ]);
    expect(BANK_GLOWS.map((g) => g.id)).toEqual(["none", "aura", "rays"]);
    expect(resolveBankMotionId("PULSE")).toBe("pulse");
    expect(resolveBankMotionId("bad")).toBe("none");
    expect(resolveBankGlowId("RAYS")).toBe("rays");
    expect(resolveBankGlowId(null)).toBe("none");
  });

  it("resolves valid skin IDs case-insensitively and falls back to none (classic)", () => {
    expect(resolveBankSkinId("gold")).toBe("gold");
    expect(resolveBankSkinId("  RAINBOW ")).toBe("rainbow");
    expect(resolveBankSkinId("  AMETHYST ")).toBe("amethyst");
    expect(resolveBankSkinId("unknown")).toBe(DEFAULT_BANK_SKIN_ID);
    expect(resolveBankSkinId(null)).toBe(DEFAULT_BANK_SKIN_ID);
  });
});
