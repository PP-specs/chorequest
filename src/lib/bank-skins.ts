import type { ThemeId } from "@/lib/themes";

export type BankSkinId =
  | "none"
  | "classic"
  | "gold"
  | "jade"
  | "sunset"
  | "cyber"
  | "crystal"
  | "amethyst"
  | "crimson"
  | "rainbow"
  | "aurora"
  | "plasma"
  | "holo";

export type BankSkinAnimation = "none" | "rainbow" | "aurora" | "plasma" | "holo";
export type BankMotionId = "none" | "dance" | "float" | "pulse" | "spin";
export type BankGlowId = "none" | "aura" | "rays";

export interface BankMotionOption {
  id: BankMotionId;
  name: string;
  desc: string;
}

export interface BankGlowOption {
  id: BankGlowId;
  name: string;
  desc: string;
}

export const DEFAULT_BANK_SKIN_ID: BankSkinId = "none";
export const DEFAULT_BANK_MOTION_ID: BankMotionId = "none";
export const DEFAULT_BANK_GLOW_ID: BankGlowId = "none";

export const BANK_MOTIONS: BankMotionOption[] = [
  { id: "none", name: "None", desc: "Classic subtle sway" },
  { id: "dance", name: "Dance", desc: "Figure-8 wobble & bounce" },
  { id: "float", name: "Float", desc: "Dreamy levitation & drift" },
  { id: "pulse", name: "Pulse", desc: "Energetic hop & surge" },
  { id: "spin", name: "Spin", desc: "Showcase spin & wave" },
];

export const BANK_GLOWS: BankGlowOption[] = [
  { id: "none", name: "None", desc: "No backdrop glow" },
  { id: "aura", name: "Aura", desc: "Soft pulsing glow" },
  { id: "rays", name: "Rays", desc: "Spinning light rays + glow" },
];

export interface BankSkinDefinition {
  id: BankSkinId;
  name: string;
  shortName: string;
  matchesTheme?: ThemeId;
  animation: BankSkinAnimation;
  swatchHex: string;
  trimHex: string;
  swatchCss: string;
  glassColor: number;
  glassEmissive: number;
  glassEmissiveIntensity: number;
  glassOpacity: number;
  assemblyEmissive: number;
  steelColor: number;
  steelDarkColor: number;
  steelMetalness: number;
  steelRoughness: number;
  doorColor: number;
  doorEmissive: number;
  doorEmissiveIntensity: number;
  trimColor: number;
  trimEmissive: number;
  trimEmissiveIntensity: number;
  accentGlowColor: number;
  rimLightColor: number;
  fallbackGradient: string;
}

export const BANK_SKINS: BankSkinDefinition[] = [
  // === ORIGINAL CLASSIC (NONE) ===
  {
    id: "none",
    name: "None (Classic)",
    shortName: "None",
    animation: "none",
    swatchHex: "#64748b",
    trimHex: "#facc15",
    swatchCss: "radial-gradient(circle at 30% 30%, #facc15, #64748b 58%, #0f172a)",
    glassColor: 0xe0f2fe,
    glassEmissive: 0x3b82f6,
    glassEmissiveIntensity: 0.08,
    glassOpacity: 0.27,
    assemblyEmissive: 0x38bdf8,
    steelColor: 0x334155,
    steelDarkColor: 0x0f172a,
    steelMetalness: 0.78,
    steelRoughness: 0.26,
    doorColor: 0x334155,
    doorEmissive: 0x000000,
    doorEmissiveIntensity: 0,
    trimColor: 0xfacc15,
    trimEmissive: 0xd97706,
    trimEmissiveIntensity: 0.22,
    accentGlowColor: 0x93c5fd,
    rimLightColor: 0x93c5fd,
    fallbackGradient: "from-slate-600/35 to-indigo-500/25",
  },

  // === 8 THEME-MATCHED SKINS (one for every UI theme) ===
  {
    id: "classic",
    name: "Cosmic Gold",
    shortName: "Cosmic",
    matchesTheme: "indigo",
    animation: "none",
    swatchHex: "#4f46e5",
    trimHex: "#facc15",
    swatchCss: "radial-gradient(circle at 30% 30%, #facc15, #4f46e5 65%, #1e1b4b)",
    glassColor: 0xc7d2fe,
    glassEmissive: 0x4f46e5,
    glassEmissiveIntensity: 0.14,
    glassOpacity: 0.28,
    assemblyEmissive: 0x818cf8,
    steelColor: 0x1e293b,
    steelDarkColor: 0x090d1f,
    steelMetalness: 0.78,
    steelRoughness: 0.26,
    doorColor: 0x4338ca,
    doorEmissive: 0x3730a3,
    doorEmissiveIntensity: 0.34,
    trimColor: 0xfacc15,
    trimEmissive: 0xd97706,
    trimEmissiveIntensity: 0.30,
    accentGlowColor: 0x818cf8,
    rimLightColor: 0x93c5fd,
    fallbackGradient: "from-indigo-600/40 to-amber-500/25",
  },
  {
    id: "gold",
    name: "Black & Gold",
    shortName: "Gold",
    matchesTheme: "gold",
    animation: "none",
    swatchHex: "#eab308",
    trimHex: "#fef08a",
    swatchCss: "radial-gradient(circle at 30% 30%, #fef9c3, #eab308 55%, #1c1917)",
    glassColor: 0xfef08a,
    glassEmissive: 0xca8a04,
    glassEmissiveIntensity: 0.18,
    glassOpacity: 0.31,
    assemblyEmissive: 0xfacc15,
    steelColor: 0x181512,
    steelDarkColor: 0x080705,
    steelMetalness: 0.90,
    steelRoughness: 0.20,
    doorColor: 0xeab308,
    doorEmissive: 0xca8a04,
    doorEmissiveIntensity: 0.36,
    trimColor: 0xfef08a,
    trimEmissive: 0xd97706,
    trimEmissiveIntensity: 0.42,
    accentGlowColor: 0xfde047,
    rimLightColor: 0xfde047,
    fallbackGradient: "from-amber-500/40 to-yellow-700/25",
  },
  {
    id: "jade",
    name: "Emerald Vault",
    shortName: "Emerald",
    matchesTheme: "emerald",
    animation: "none",
    swatchHex: "#10b981",
    trimHex: "#a7f3d0",
    swatchCss: "radial-gradient(circle at 30% 30%, #a7f3d0, #10b981 60%, #064e3b)",
    glassColor: 0xa7f3d0,
    glassEmissive: 0x059669,
    glassEmissiveIntensity: 0.20,
    glassOpacity: 0.31,
    assemblyEmissive: 0x34d399,
    steelColor: 0x064e3b,
    steelDarkColor: 0x022c22,
    steelMetalness: 0.82,
    steelRoughness: 0.22,
    doorColor: 0x10b981,
    doorEmissive: 0x059669,
    doorEmissiveIntensity: 0.38,
    trimColor: 0x6ee7b7,
    trimEmissive: 0x10b981,
    trimEmissiveIntensity: 0.35,
    accentGlowColor: 0x34d399,
    rimLightColor: 0x6ee7b7,
    fallbackGradient: "from-emerald-500/40 to-teal-700/25",
  },
  {
    id: "sunset",
    name: "Sunset Arcade",
    shortName: "Sunset",
    matchesTheme: "sunset",
    animation: "none",
    swatchHex: "#f97316",
    trimHex: "#fed7aa",
    swatchCss: "radial-gradient(circle at 30% 30%, #fed7aa, #f97316 55%, #831843)",
    glassColor: 0xfdba74,
    glassEmissive: 0xea580c,
    glassEmissiveIntensity: 0.22,
    glassOpacity: 0.31,
    assemblyEmissive: 0xfb7185,
    steelColor: 0x4a1d35,
    steelDarkColor: 0x220a18,
    steelMetalness: 0.80,
    steelRoughness: 0.24,
    doorColor: 0xf97316,
    doorEmissive: 0xe11d48,
    doorEmissiveIntensity: 0.38,
    trimColor: 0xfdba74,
    trimEmissive: 0xf97316,
    trimEmissiveIntensity: 0.36,
    accentGlowColor: 0xfb923c,
    rimLightColor: 0xfb923c,
    fallbackGradient: "from-orange-500/40 to-rose-700/25",
  },
  {
    id: "cyber",
    name: "Cyber Neon",
    shortName: "Cyber",
    matchesTheme: "cyber",
    animation: "none",
    swatchHex: "#d946ef",
    trimHex: "#22d3ee",
    swatchCss: "radial-gradient(circle at 30% 30%, #22d3ee, #d946ef 60%, #1e1b4b)",
    glassColor: 0xf5d0fe,
    glassEmissive: 0xc026d3,
    glassEmissiveIntensity: 0.24,
    glassOpacity: 0.30,
    assemblyEmissive: 0xe879f9,
    steelColor: 0x1e1b4b,
    steelDarkColor: 0x0f0b29,
    steelMetalness: 0.86,
    steelRoughness: 0.20,
    doorColor: 0xc026d3,
    doorEmissive: 0xa21caf,
    doorEmissiveIntensity: 0.44,
    trimColor: 0x22d3ee,
    trimEmissive: 0x06b6d4,
    trimEmissiveIntensity: 0.45,
    accentGlowColor: 0x22d3ee,
    rimLightColor: 0x22d3ee,
    fallbackGradient: "from-fuchsia-500/40 to-cyan-500/25",
  },
  {
    id: "crystal",
    name: "Ocean Lagoon",
    shortName: "Ocean",
    matchesTheme: "ocean",
    animation: "none",
    swatchHex: "#06b6d4",
    trimHex: "#cffafe",
    swatchCss: "radial-gradient(circle at 30% 30%, #cffafe, #06b6d4 58%, #082f49)",
    glassColor: 0xbae6fd,
    glassEmissive: 0x0284c7,
    glassEmissiveIntensity: 0.20,
    glassOpacity: 0.34,
    assemblyEmissive: 0x7dd3fc,
    steelColor: 0x0c4a6e,
    steelDarkColor: 0x082f49,
    steelMetalness: 0.84,
    steelRoughness: 0.18,
    doorColor: 0x0ea5e9,
    doorEmissive: 0x06b6d4,
    doorEmissiveIntensity: 0.40,
    trimColor: 0x67e8f9,
    trimEmissive: 0x0284c7,
    trimEmissiveIntensity: 0.36,
    accentGlowColor: 0x67e8f9,
    rimLightColor: 0x7dd3fc,
    fallbackGradient: "from-sky-400/40 to-cyan-700/25",
  },
  {
    id: "amethyst",
    name: "Royal Amethyst",
    shortName: "Amethyst",
    matchesTheme: "amethyst",
    animation: "none",
    swatchHex: "#a855f7",
    trimHex: "#f5d0fe",
    swatchCss: "radial-gradient(circle at 30% 30%, #f5d0fe, #a855f7 58%, #2e1065)",
    glassColor: 0xe9d5ff,
    glassEmissive: 0x9333ea,
    glassEmissiveIntensity: 0.22,
    glassOpacity: 0.31,
    assemblyEmissive: 0xc084fc,
    steelColor: 0x2e1065,
    steelDarkColor: 0x160730,
    steelMetalness: 0.84,
    steelRoughness: 0.22,
    doorColor: 0x9333ea,
    doorEmissive: 0x7e22ce,
    doorEmissiveIntensity: 0.42,
    trimColor: 0xf0abfc,
    trimEmissive: 0xa855f7,
    trimEmissiveIntensity: 0.36,
    accentGlowColor: 0xe879f9,
    rimLightColor: 0xd8b4fe,
    fallbackGradient: "from-purple-500/40 to-fuchsia-800/25",
  },
  {
    id: "crimson",
    name: "Volcanic Ember",
    shortName: "Ember",
    matchesTheme: "crimson",
    animation: "none",
    swatchHex: "#f43f5e",
    trimHex: "#fda4af",
    swatchCss: "radial-gradient(circle at 30% 30%, #fecdd3, #e11d48 58%, #2b0710)",
    glassColor: 0xfecdd3,
    glassEmissive: 0xe11d48,
    glassEmissiveIntensity: 0.22,
    glassOpacity: 0.31,
    assemblyEmissive: 0xfb7185,
    steelColor: 0x3b0a17,
    steelDarkColor: 0x19040a,
    steelMetalness: 0.85,
    steelRoughness: 0.22,
    doorColor: 0xe11d48,
    doorEmissive: 0xbe123c,
    doorEmissiveIntensity: 0.44,
    trimColor: 0xfb923c,
    trimEmissive: 0xf43f5e,
    trimEmissiveIntensity: 0.38,
    accentGlowColor: 0xfb7185,
    rimLightColor: 0xfb7185,
    fallbackGradient: "from-rose-600/40 to-orange-700/25",
  },

  // === 4 COLOR-SHIFTING SHIMMER SKINS ===
  {
    id: "rainbow",
    name: "Prism Rainbow",
    shortName: "Prism",
    animation: "rainbow",
    swatchHex: "#ec4899",
    trimHex: "#fde047",
    swatchCss:
      "conic-gradient(from 0deg, #f43f5e, #f59e0b, #10b981, #06b6d4, #6366f1, #d946ef, #f43f5e)",
    glassColor: 0xffffff,
    glassEmissive: 0xec4899,
    glassEmissiveIntensity: 0.28,
    glassOpacity: 0.33,
    assemblyEmissive: 0x38bdf8,
    steelColor: 0x1e293b,
    steelDarkColor: 0x090b14,
    steelMetalness: 0.88,
    steelRoughness: 0.16,
    doorColor: 0xec4899,
    doorEmissive: 0x8b5cf6,
    doorEmissiveIntensity: 0.50,
    trimColor: 0xfde047,
    trimEmissive: 0xf472b6,
    trimEmissiveIntensity: 0.48,
    accentGlowColor: 0x38bdf8,
    rimLightColor: 0x67e8f9,
    fallbackGradient: "from-fuchsia-500/40 via-amber-400/30 to-cyan-400/30",
  },
  {
    id: "aurora",
    name: "Aurora Wave",
    shortName: "Aurora",
    animation: "aurora",
    swatchHex: "#2dd4bf",
    trimHex: "#a78bfa",
    swatchCss: "linear-gradient(135deg, #10b981 0%, #06b6d4 50%, #8b5cf6 100%)",
    glassColor: 0xa7f3d0,
    glassEmissive: 0x06b6d4,
    glassEmissiveIntensity: 0.26,
    glassOpacity: 0.34,
    assemblyEmissive: 0x2dd4bf,
    steelColor: 0x082f49,
    steelDarkColor: 0x04121f,
    steelMetalness: 0.84,
    steelRoughness: 0.18,
    doorColor: 0x14b8a6,
    doorEmissive: 0x6366f1,
    doorEmissiveIntensity: 0.48,
    trimColor: 0x5eead4,
    trimEmissive: 0x8b5cf6,
    trimEmissiveIntensity: 0.45,
    accentGlowColor: 0x34d399,
    rimLightColor: 0x67e8f9,
    fallbackGradient: "from-emerald-400/40 via-cyan-500/30 to-violet-500/30",
  },
  {
    id: "plasma",
    name: "Solar Plasma",
    shortName: "Plasma",
    animation: "plasma",
    swatchHex: "#f97316",
    trimHex: "#fde047",
    swatchCss: "linear-gradient(135deg, #fde047 0%, #f97316 45%, #e11d48 100%)",
    glassColor: 0xfef08a,
    glassEmissive: 0xf97316,
    glassEmissiveIntensity: 0.30,
    glassOpacity: 0.33,
    assemblyEmissive: 0xfbbf24,
    steelColor: 0x2c0e0c,
    steelDarkColor: 0x120404,
    steelMetalness: 0.86,
    steelRoughness: 0.18,
    doorColor: 0xf97316,
    doorEmissive: 0xe11d48,
    doorEmissiveIntensity: 0.55,
    trimColor: 0xfde047,
    trimEmissive: 0xf97316,
    trimEmissiveIntensity: 0.55,
    accentGlowColor: 0xfef08a,
    rimLightColor: 0xfb923c,
    fallbackGradient: "from-yellow-400/40 via-orange-500/35 to-rose-600/30",
  },
  {
    id: "holo",
    name: "Holo Shimmer",
    shortName: "Holo",
    animation: "holo",
    swatchHex: "#38bdf8",
    trimHex: "#f5d0fe",
    swatchCss: "linear-gradient(135deg, #67e8f9 0%, #e879f9 50%, #fde68a 100%)",
    glassColor: 0xf0f9ff,
    glassEmissive: 0x38bdf8,
    glassEmissiveIntensity: 0.25,
    glassOpacity: 0.35,
    assemblyEmissive: 0xf0abfc,
    steelColor: 0x334155,
    steelDarkColor: 0x0f172a,
    steelMetalness: 0.94,
    steelRoughness: 0.12,
    doorColor: 0x7dd3fc,
    doorEmissive: 0xc084fc,
    doorEmissiveIntensity: 0.48,
    trimColor: 0xf5d0fe,
    trimEmissive: 0x38bdf8,
    trimEmissiveIntensity: 0.45,
    accentGlowColor: 0xfef08a,
    rimLightColor: 0xf0abfc,
    fallbackGradient: "from-sky-300/40 via-fuchsia-400/30 to-amber-200/30",
  },
];

const SKIN_MAP = new Map<BankSkinId, BankSkinDefinition>(
  BANK_SKINS.map((s) => [s.id, s])
);
const MOTION_IDS = new Set<BankMotionId>(BANK_MOTIONS.map((m) => m.id));
const GLOW_IDS = new Set<BankGlowId>(BANK_GLOWS.map((g) => g.id));

const THEME_TO_SKIN_MAP = new Map<ThemeId, BankSkinId>();
for (const s of BANK_SKINS) {
  if (s.matchesTheme) THEME_TO_SKIN_MAP.set(s.matchesTheme, s.id);
}

export function resolveBankSkinId(raw: string | null | undefined): BankSkinId {
  if (typeof raw !== "string") return DEFAULT_BANK_SKIN_ID;
  const cleaned = raw.trim().toLowerCase();
  if (SKIN_MAP.has(cleaned as BankSkinId)) return cleaned as BankSkinId;
  return DEFAULT_BANK_SKIN_ID;
}

export function resolveBankMotionId(raw: string | null | undefined): BankMotionId {
  if (typeof raw !== "string") return DEFAULT_BANK_MOTION_ID;
  const cleaned = raw.trim().toLowerCase();
  if (MOTION_IDS.has(cleaned as BankMotionId)) return cleaned as BankMotionId;
  return DEFAULT_BANK_MOTION_ID;
}

export function resolveBankGlowId(raw: string | null | undefined): BankGlowId {
  if (typeof raw !== "string") return DEFAULT_BANK_GLOW_ID;
  const cleaned = raw.trim().toLowerCase();
  if (GLOW_IDS.has(cleaned as BankGlowId)) return cleaned as BankGlowId;
  return DEFAULT_BANK_GLOW_ID;
}

export function getBankSkinDefinition(id: BankSkinId): BankSkinDefinition {
  return SKIN_MAP.get(id) ?? BANK_SKINS[0];
}

export function getSkinIdForTheme(themeId: ThemeId): BankSkinId {
  return THEME_TO_SKIN_MAP.get(themeId) ?? "classic";
}
