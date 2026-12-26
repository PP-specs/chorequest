import { describe, expect, it } from "vitest";
import {
  DEFAULT_THEME_ID,
  THEMES,
  getEffectiveParticleThemeId,
  getThemeDefinition,
  isValidThemeId,
  resolveParticleChoice,
  resolveThemeId,
} from "@/lib/themes";

describe("Theme Registry & Particle Sync Helpers", () => {
  it("defines all 8 unique dark themes including Black & Gold with valid colors and 3 particle stops", () => {
    const ids = THEMES.map((t) => t.id);
    expect(ids).toEqual([
      "indigo",
      "gold",
      "emerald",
      "sunset",
      "cyber",
      "ocean",
      "amethyst",
      "crimson",
    ]);
    expect(new Set(ids).size).toBe(8);

    const hexRe = /^#[0-9a-fA-F]{6}$/;
    for (const theme of THEMES) {
      expect(theme.name.length).toBeGreaterThan(2);
      expect(hexRe.test(theme.bgHex)).toBe(true);
      expect(hexRe.test(theme.chromeHex)).toBe(true);
      expect(hexRe.test(theme.cardHex)).toBe(true);
      expect(hexRe.test(theme.insetHex)).toBe(true);
      expect(hexRe.test(theme.accentHex)).toBe(true);
      expect(hexRe.test(theme.accentSoftHex)).toBe(true);
      expect(hexRe.test(theme.particleDotHex)).toBe(true);
      expect(theme.particleStops).toHaveLength(3);
      for (const stop of theme.particleStops) {
        expect(stop.startsWith("rgba(")).toBe(true);
      }
    }
  });

  it("resolves theme IDs safely including legacy 'slate' and unknown strings", () => {
    expect(isValidThemeId("emerald")).toBe(true);
    expect(isValidThemeId("cyber")).toBe(true);
    expect(isValidThemeId("slate")).toBe(false);
    expect(isValidThemeId("neon-pink")).toBe(false);

    expect(resolveThemeId("emerald")).toBe("emerald");
    expect(resolveThemeId("  CYBER ")).toBe("cyber");
    expect(resolveThemeId("slate")).toBe(DEFAULT_THEME_ID);
    expect(resolveThemeId(null)).toBe(DEFAULT_THEME_ID);
    expect(resolveThemeId(undefined)).toBe(DEFAULT_THEME_ID);
    expect(resolveThemeId("unknown")).toBe(DEFAULT_THEME_ID);
    expect(getThemeDefinition("ocean").name).toBe("Ocean Lagoon");
  });

  it("resolves particle choices and syncs with active theme by default", () => {
    expect(resolveParticleChoice(null)).toBe("sync");
    expect(resolveParticleChoice("")).toBe("sync");
    expect(resolveParticleChoice("sync")).toBe("sync");
    expect(resolveParticleChoice("OFF")).toBe("off");
    expect(resolveParticleChoice("cyber")).toBe("cyber");
    expect(resolveParticleChoice("invalid")).toBe("sync");

    expect(getEffectiveParticleThemeId("emerald", "sync")).toBe("emerald");
    expect(getEffectiveParticleThemeId("sunset", "sync")).toBe("sunset");
    expect(getEffectiveParticleThemeId("emerald", "cyber")).toBe("cyber");
    expect(getEffectiveParticleThemeId("emerald", "off")).toBeNull();
  });
});
