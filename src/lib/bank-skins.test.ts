import { describe, expect, it } from "vitest";
import {
  BANK_SKINS,
  DEFAULT_BANK_SKIN_ID,
  getBankSkinDefinition,
  resolveBankSkinId,
} from "./bank-skins";

describe("bank-skins", () => {
  it("exposes 5 distinct 3D skins", () => {
    expect(BANK_SKINS).toHaveLength(5);
    expect(new Set(BANK_SKINS.map((s) => s.id)).size).toBe(5);
  });

  it("resolves valid skin IDs case-insensitively and falls back to classic", () => {
    expect(resolveBankSkinId("gold")).toBe("gold");
    expect(resolveBankSkinId("  CYBER ")).toBe("cyber");
    expect(resolveBankSkinId("unknown")).toBe(DEFAULT_BANK_SKIN_ID);
    expect(resolveBankSkinId(null)).toBe(DEFAULT_BANK_SKIN_ID);
  });

  it("returns matching skin definition", () => {
    const jade = getBankSkinDefinition("jade");
    expect(jade.name).toBe("Emerald Jade");
    expect(jade.glassOpacity).toBeGreaterThan(0);
    expect(jade.glassOpacity).toBeLessThan(1);
  });
});
