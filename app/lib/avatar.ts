// Procedural avatar config — a tiny "recipe" we own end to end. Stored as JSON
// (no external model host). Rendered by app/components/Avatar3D.tsx from pure
// three.js geometry, so there are no asset files and nothing to go offline.

export const HAIR_STYLES = [
  "none",
  "short",
  "buzz",
  "long",
  "ponytail",
  "spiky",
  "mohawk",
  "afro",
  "bun",
] as const;
export type HairStyle = (typeof HAIR_STYLES)[number];

export const FACIAL_HAIR = ["none", "stubble", "mustache", "beard"] as const;
export type FacialHair = (typeof FACIAL_HAIR)[number];

export const EXPRESSIONS = ["neutral", "smile", "frown"] as const;
export type Expression = (typeof EXPRESSIONS)[number];

export const ACCESSORIES = [
  "none",
  "glasses",
  "hat",
  "headphones",
  "earrings",
] as const;
export type Accessory = (typeof ACCESSORIES)[number];

export type AvatarConfig = {
  skin: string;
  hair: HairStyle;
  hairColor: string;
  facialHair: FacialHair;
  eyes: string;
  outfit: string;
  accessory: Accessory;
  expression: Expression;
};

// Palette presets for the editor swatches.
export const SKIN_TONES = [
  "#f8d5c2", "#f1c27d", "#e0ac69", "#c68642", "#8d5524", "#5c3a21",
];
export const HAIR_COLORS = [
  "#2c1b10", "#4a2f1b", "#7a4a1e", "#b06b2c", "#d9a441", "#e8e3d3",
  "#9aa0a6", "#e24a4a", "#6c5ce7", "#2d9cdb",
];
export const EYE_COLORS = ["#4a3728", "#2d6a4f", "#2d6cb0", "#6b7280", "#111111"];
export const OUTFIT_COLORS = [
  "#5b7cfa", "#8a5bfa", "#e24a6b", "#3fb950", "#f0a500", "#26272b", "#e8e8ea",
];

export const DEFAULT_AVATAR: AvatarConfig = {
  skin: "#f1c27d",
  hair: "short",
  hairColor: "#2c1b10",
  facialHair: "none",
  eyes: "#4a3728",
  outfit: "#5b7cfa",
  accessory: "none",
  expression: "neutral",
};

const HEX = /^#([0-9a-fA-F]{3}|[0-9a-fA-F]{6})$/;

function color(v: unknown, fallback: string): string {
  return typeof v === "string" && HEX.test(v.trim()) ? v.trim().toLowerCase() : fallback;
}
function oneOf<T extends readonly string[]>(
  v: unknown,
  allowed: T,
  fallback: T[number]
): T[number] {
  return typeof v === "string" && (allowed as readonly string[]).includes(v)
    ? (v as T[number])
    : fallback;
}

/**
 * Coerce arbitrary input into a valid AvatarConfig. Accepts an object or a JSON
 * string. Every field falls back to a default, so the result is always safe to
 * render and store. Returns null only when the input isn't an object/JSON.
 */
export function sanitizeConfig(input: unknown): AvatarConfig | null {
  let o: unknown = input;
  if (typeof input === "string") {
    try {
      o = JSON.parse(input);
    } catch {
      return null;
    }
  }
  if (!o || typeof o !== "object") return null;
  const c = o as Record<string, unknown>;
  return {
    skin: color(c.skin, DEFAULT_AVATAR.skin),
    hair: oneOf(c.hair, HAIR_STYLES, DEFAULT_AVATAR.hair),
    hairColor: color(c.hairColor, DEFAULT_AVATAR.hairColor),
    facialHair: oneOf(c.facialHair, FACIAL_HAIR, DEFAULT_AVATAR.facialHair),
    eyes: color(c.eyes, DEFAULT_AVATAR.eyes),
    outfit: color(c.outfit, DEFAULT_AVATAR.outfit),
    accessory: oneOf(c.accessory, ACCESSORIES, DEFAULT_AVATAR.accessory),
    expression: oneOf(c.expression, EXPRESSIONS, DEFAULT_AVATAR.expression),
  };
}

function pick<T>(arr: readonly T[]): T {
  return arr[Math.floor(Math.random() * arr.length)];
}

export function randomConfig(): AvatarConfig {
  return {
    skin: pick(SKIN_TONES),
    hair: pick(HAIR_STYLES),
    hairColor: pick(HAIR_COLORS),
    facialHair: pick(FACIAL_HAIR),
    eyes: pick(EYE_COLORS),
    outfit: pick(OUTFIT_COLORS),
    accessory: pick(ACCESSORIES),
    expression: pick(EXPRESSIONS),
  };
}
