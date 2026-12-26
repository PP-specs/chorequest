export type ThemeId =
  | "indigo"
  | "gold"
  | "emerald"
  | "sunset"
  | "cyber"
  | "ocean"
  | "amethyst"
  | "crimson";

export type ParticleChoice = "sync" | ThemeId | "off";

export interface ThemeDefinition {
  id: ThemeId;
  name: string;
  tagline: string;
  bgHex: string;
  chromeHex: string;
  cardHex: string;
  insetHex: string;
  accentHex: string;
  accentSoftHex: string;
  particleDotHex: string;
  particleStops: [string, string, string];
  swatchGradient: string;
}

export const DEFAULT_THEME_ID: ThemeId = "indigo";
export const THEME_STORAGE_KEY = "chorequest_active_theme";
export const PARTICLE_STORAGE_KEY = "chorequest_active_particle";
export const DEVICE_THEME_LOCK_KEY = "chorequest_theme_device_lock";
export const THEME_CHANGE_EVENT = "chorequest:theme-change";

export const THEMES: ThemeDefinition[] = [
  {
    id: "indigo",
    name: "Cosmic Gold",
    tagline: "Midnight navy & gold",
    bgHex: "#060914",
    chromeHex: "#070b18",
    cardHex: "#0f172a",
    insetHex: "#020617",
    accentHex: "#6366f1",
    accentSoftHex: "#818cf8",
    particleDotHex: "#facc15",
    particleStops: [
      "rgba(254, 249, 195, 1)",
      "rgba(250, 204, 21, 0.85)",
      "rgba(234, 179, 8, 0.28)",
    ],
    swatchGradient: "linear-gradient(135deg, #060914 0%, #1e1b4b 58%, #312e81 100%)",
  },
  {
    id: "gold",
    name: "Black & Gold",
    tagline: "Pure obsidian & 24K gold",
    bgHex: "#030303",
    chromeHex: "#060605",
    cardHex: "#110f0a",
    insetHex: "#070604",
    accentHex: "#eab308",
    accentSoftHex: "#facc15",
    particleDotHex: "#fde047",
    particleStops: [
      "rgba(255, 251, 224, 1)",
      "rgba(250, 204, 21, 0.90)",
      "rgba(202, 138, 4, 0.30)",
    ],
    swatchGradient: "linear-gradient(135deg, #020202 0%, #1a1506 58%, #713f12 100%)",
  },
  {
    id: "emerald",
    name: "Emerald Vault",
    tagline: "Obsidian & gleaming mint",
    bgHex: "#040f0b",
    chromeHex: "#05140f",
    cardHex: "#082018",
    insetHex: "#030b08",
    accentHex: "#10b981",
    accentSoftHex: "#34d399",
    particleDotHex: "#6ee7b7",
    particleStops: [
      "rgba(236, 253, 245, 1)",
      "rgba(52, 211, 153, 0.86)",
      "rgba(16, 185, 129, 0.28)",
    ],
    swatchGradient: "linear-gradient(135deg, #040f0b 0%, #064e3b 60%, #047857 100%)",
  },
  {
    id: "sunset",
    name: "Sunset Arcade",
    tagline: "Plum dusk & coral glow",
    bgHex: "#120710",
    chromeHex: "#170a15",
    cardHex: "#231020",
    insetHex: "#0c040b",
    accentHex: "#f97316",
    accentSoftHex: "#fb923c",
    particleDotHex: "#fdba74",
    particleStops: [
      "rgba(255, 247, 237, 1)",
      "rgba(251, 146, 60, 0.88)",
      "rgba(244, 63, 94, 0.28)",
    ],
    swatchGradient: "linear-gradient(135deg, #120710 0%, #581c3a 55%, #c2410c 100%)",
  },
  {
    id: "cyber",
    name: "Cyber Neon",
    tagline: "Void black & neon cyan",
    bgHex: "#070514",
    chromeHex: "#0b081f",
    cardHex: "#140e2d",
    insetHex: "#05030e",
    accentHex: "#d946ef",
    accentSoftHex: "#e879f9",
    particleDotHex: "#22d3ee",
    particleStops: [
      "rgba(236, 254, 255, 1)",
      "rgba(34, 211, 238, 0.88)",
      "rgba(217, 70, 239, 0.28)",
    ],
    swatchGradient: "linear-gradient(135deg, #070514 0%, #3b0764 55%, #a21caf 100%)",
  },
  {
    id: "ocean",
    name: "Ocean Lagoon",
    tagline: "Deep teal & aqua spark",
    bgHex: "#040d14",
    chromeHex: "#06131c",
    cardHex: "#0a2030",
    insetHex: "#02080d",
    accentHex: "#06b6d4",
    accentSoftHex: "#22d3ee",
    particleDotHex: "#67e8f9",
    particleStops: [
      "rgba(224, 242, 254, 1)",
      "rgba(34, 211, 238, 0.85)",
      "rgba(14, 165, 233, 0.28)",
    ],
    swatchGradient: "linear-gradient(135deg, #040d14 0%, #0c4a6e 55%, #0891b2 100%)",
  },
  {
    id: "amethyst",
    name: "Royal Amethyst",
    tagline: "Velvet violet & stardust",
    bgHex: "#0c0618",
    chromeHex: "#110922",
    cardHex: "#1b1033",
    insetHex: "#070310",
    accentHex: "#a855f7",
    accentSoftHex: "#c084fc",
    particleDotHex: "#f0abfc",
    particleStops: [
      "rgba(250, 245, 255, 1)",
      "rgba(216, 180, 254, 0.86)",
      "rgba(168, 85, 247, 0.30)",
    ],
    swatchGradient: "linear-gradient(135deg, #0c0618 0%, #3b0764 55%, #7e22ce 100%)",
  },
  {
    id: "crimson",
    name: "Volcanic Ember",
    tagline: "Obsidian & ruby sparks",
    bgHex: "#120608",
    chromeHex: "#18080b",
    cardHex: "#250d13",
    insetHex: "#0b0305",
    accentHex: "#f43f5e",
    accentSoftHex: "#fb7185",
    particleDotHex: "#fb7185",
    particleStops: [
      "rgba(255, 241, 242, 1)",
      "rgba(251, 113, 133, 0.86)",
      "rgba(249, 115, 22, 0.30)",
    ],
    swatchGradient: "linear-gradient(135deg, #120608 0%, #4c0519 55%, #be123c 100%)",
  },
];

const THEME_MAP = new Map<ThemeId, ThemeDefinition>(
  THEMES.map((t) => [t.id, t])
);

export function isValidThemeId(raw: string | null | undefined): raw is ThemeId {
  if (!raw) return false;
  return THEME_MAP.has(raw as ThemeId);
}

export function resolveThemeId(raw: string | null | undefined): ThemeId {
  if (typeof raw !== "string") return DEFAULT_THEME_ID;
  const cleaned = raw.trim().toLowerCase();
  if (THEME_MAP.has(cleaned as ThemeId)) {
    return cleaned as ThemeId;
  }
  return DEFAULT_THEME_ID;
}

export function resolveParticleChoice(
  raw: string | null | undefined
): ParticleChoice {
  if (typeof raw !== "string") return "sync";
  const cleaned = raw.trim().toLowerCase();
  if (!cleaned || cleaned === "sync") return "sync";
  if (cleaned === "off") return "off";
  if (THEME_MAP.has(cleaned as ThemeId)) return cleaned as ThemeId;
  return "sync";
}

export function getThemeDefinition(themeId: ThemeId): ThemeDefinition {
  return THEME_MAP.get(themeId) ?? THEMES[0];
}

export function getEffectiveParticleThemeId(
  themeId: ThemeId,
  particleChoice: ParticleChoice
): ThemeId | null {
  if (particleChoice === "off") return null;
  if (particleChoice === "sync") return themeId;
  return particleChoice;
}

export function readDeviceThemePreference(): {
  themeId: ThemeId;
  particleChoice: ParticleChoice;
} | null {
  if (typeof window === "undefined") return null;
  try {
    if (window.localStorage.getItem(DEVICE_THEME_LOCK_KEY) !== "1") return null;
    const rawTheme = window.localStorage.getItem(THEME_STORAGE_KEY);
    if (!rawTheme) return null;
    return {
      themeId: resolveThemeId(rawTheme),
      particleChoice: resolveParticleChoice(
        window.localStorage.getItem(PARTICLE_STORAGE_KEY)
      ),
    };
  } catch {
    return null;
  }
}

export function applyThemeToDocument(
  themeId: ThemeId,
  particleChoice: ParticleChoice = "sync",
  persist: boolean = true
): void {
  if (typeof document === "undefined") return;
  const def = getThemeDefinition(themeId);
  const root = document.documentElement;
  root.dataset.theme = def.id;
  root.dataset.particle = particleChoice;

  const meta = document.querySelector('meta[name="theme-color"]');
  if (meta) {
    meta.setAttribute("content", def.chromeHex);
  }

  if (persist) {
    try {
      window.localStorage.setItem(THEME_STORAGE_KEY, def.id);
      window.localStorage.setItem(PARTICLE_STORAGE_KEY, particleChoice);
      window.localStorage.setItem(DEVICE_THEME_LOCK_KEY, "1");
    } catch {
      // ignore storage errors
    }
  }

  if (typeof window !== "undefined") {
    window.dispatchEvent(
      new CustomEvent(THEME_CHANGE_EVENT, {
        detail: { themeId: def.id, particleChoice },
      })
    );
  }
}

/**
 * Applies the device's explicitly chosen theme (so every profile viewed on
 * this device renders in the user's selected theme), falling back to the
 * signed-in profile's DB theme only on a fresh device with no local choice.
 */
export function applyPreferredTheme(
  fallbackTheme: string | null | undefined,
  fallbackParticle: string | null | undefined
): { themeId: ThemeId; particleChoice: ParticleChoice } {
  const devicePref = readDeviceThemePreference();
  if (devicePref) {
    applyThemeToDocument(devicePref.themeId, devicePref.particleChoice, false);
    return devicePref;
  }
  const themeId = resolveThemeId(fallbackTheme);
  const particleChoice = resolveParticleChoice(fallbackParticle);
  applyThemeToDocument(themeId, particleChoice, false);
  return { themeId, particleChoice };
}
