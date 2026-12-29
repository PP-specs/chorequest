import { describe, expect, it } from "vitest";
import { THEMES } from "./themes";
import {
  BANK_SKINS,
  DEFAULT_BANK_SKIN_ID,
  getBankSkinDefinition,
  getSkinIdForTheme,
  resolveBankSkinId,
} from "./bank-skins";

describe("bank-skins", () => {
  it("exposes 12 distinct skins (8 theme-matched + 4 animated)", () => {
    expect(BANK_SKINS).toHaveLength(12);
    expect(new Set(BANK_SKINS.map((s) => s.id)).size).toBe(12);
    expect(BANK_SKINS.filter((s) => s.animation !== "none")).toHaveLength(4);
    expect(BANK_SKINS.filter((s) => s.animation === "none")).toHaveLength(8);
  });

  it("includes one matching skin for every UI theme", () => {
    for (const theme of THEMES) {
      const matchedSkinId = getSkinIdForTheme(theme.id);
      const skin = getBankSkinDefinition(matchedSkinId);
      expect(skin.matchesTheme).toBe(theme.id);
      expect(skin.doorColor).not.toBe(skin.steelColor);
    }
  });

  it("resolves valid skin IDs case-insensitively and falls back to classic", () => {
    expect(resolveBankSkinId("gold")).toBe("gold");
    expect(resolveBankSkinId("  RAINBOW ")).toBe("rainbow");
    expect(resolveBankSkinId("  AMETHYST ")).toBe("amethyst");
    expect(resolveBankSkinId("unknown")).toBe(DEFAULT_BANK_SKIN_ID);
    expect(resolveBankSkinId(null)).toBe(DEFAULT_BANK_SKIN_ID);
  });

  it("returns distinct vault door and trim colors", () => {
    const jade = getBankSkinDefinition("jade");
    expect(jade.name).toBe("Emerald Vault");
    expect(jade.doorColor).not.toBe(jade.steelColor);
    expect(jade.glassOpacity).toBeGreaterThan(0);
    expect(jade.glassOpacity).toBeLessThan(1);
  });
});
