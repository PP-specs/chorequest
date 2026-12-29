export type BankSkinId = "classic" | "gold" | "crystal" | "jade" | "cyber";

export interface BankSkinDefinition {
  id: BankSkinId;
  name: string;
  swatchHex: string;
  trimHex: string;
  glassColor: number;
  glassEmissive: number;
  glassEmissiveIntensity: number;
  glassOpacity: number;
  assemblyEmissive: number;
  steelColor: number;
  steelDarkColor: number;
  steelMetalness: number;
  steelRoughness: number;
  rimLightColor: number;
  fallbackGradient: string;
}

export const DEFAULT_BANK_SKIN_ID: BankSkinId = "classic";

export const BANK_SKINS: BankSkinDefinition[] = [
  {
    id: "classic",
    name: "Classic",
    swatchHex: "#64748b",
    trimHex: "#facc15",
    glassColor: 0xe0f2fe,
    glassEmissive: 0x3b82f6,
    glassEmissiveIntensity: 0.08,
    glassOpacity: 0.27,
    assemblyEmissive: 0x38bdf8,
    steelColor: 0x334155,
    steelDarkColor: 0x0f172a,
    steelMetalness: 0.78,
    steelRoughness: 0.26,
    rimLightColor: 0x93c5fd,
    fallbackGradient: "from-slate-600/35 to-indigo-500/25",
  },
  {
    id: "gold",
    name: "Obsidian Gold",
    swatchHex: "#eab308",
    trimHex: "#fef08a",
    glassColor: 0xfef08a,
    glassEmissive: 0xca8a04,
    glassEmissiveIntensity: 0.14,
    glassOpacity: 0.30,
    assemblyEmissive: 0xfacc15,
    steelColor: 0x1c1917,
    steelDarkColor: 0x0a0908,
    steelMetalness: 0.90,
    steelRoughness: 0.20,
    rimLightColor: 0xfde047,
    fallbackGradient: "from-amber-500/35 to-yellow-700/25",
  },
  {
    id: "crystal",
    name: "Crystal Ice",
    swatchHex: "#38bdf8",
    trimHex: "#e0f2fe",
    glassColor: 0xbae6fd,
    glassEmissive: 0x0ea5e9,
    glassEmissiveIntensity: 0.18,
    glassOpacity: 0.34,
    assemblyEmissive: 0x7dd3fc,
    steelColor: 0x0c4a6e,
    steelDarkColor: 0x082f49,
    steelMetalness: 0.85,
    steelRoughness: 0.18,
    rimLightColor: 0x7dd3fc,
    fallbackGradient: "from-sky-400/35 to-cyan-600/25",
  },
  {
    id: "jade",
    name: "Emerald Jade",
    swatchHex: "#10b981",
    trimHex: "#6ee7b7",
    glassColor: 0xa7f3d0,
    glassEmissive: 0x059669,
    glassEmissiveIntensity: 0.16,
    glassOpacity: 0.31,
    assemblyEmissive: 0x34d399,
    steelColor: 0x064e3b,
    steelDarkColor: 0x022c22,
    steelMetalness: 0.82,
    steelRoughness: 0.22,
    rimLightColor: 0x6ee7b7,
    fallbackGradient: "from-emerald-500/35 to-teal-700/25",
  },
  {
    id: "cyber",
    name: "Cyber Neon",
    swatchHex: "#d946ef",
    trimHex: "#22d3ee",
    glassColor: 0xf5d0fe,
    glassEmissive: 0xc026d3,
    glassEmissiveIntensity: 0.22,
    glassOpacity: 0.30,
    assemblyEmissive: 0xe879f9,
    steelColor: 0x1e1b4b,
    steelDarkColor: 0x0f0b29,
    steelMetalness: 0.86,
    steelRoughness: 0.20,
    rimLightColor: 0x22d3ee,
    fallbackGradient: "from-fuchsia-500/35 to-cyan-500/25",
  },
];

const SKIN_MAP = new Map<BankSkinId, BankSkinDefinition>(
  BANK_SKINS.map((s) => [s.id, s])
);

export function resolveBankSkinId(raw: string | null | undefined): BankSkinId {
  if (typeof raw !== "string") return DEFAULT_BANK_SKIN_ID;
  const cleaned = raw.trim().toLowerCase();
  if (SKIN_MAP.has(cleaned as BankSkinId)) return cleaned as BankSkinId;
  return DEFAULT_BANK_SKIN_ID;
}

export function getBankSkinDefinition(id: BankSkinId): BankSkinDefinition {
  return SKIN_MAP.get(id) ?? BANK_SKINS[0];
}
