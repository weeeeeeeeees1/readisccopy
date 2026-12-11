// 2D pixel-art avatar renderer for the Relay Village hangout. Reads the SAME
// AvatarConfig the 3D avatar uses (app/lib/avatar.ts), so a character's pixel
// sprite reflects the exact choices from the customizer: skin, hair style +
// color, facial hair, eyes, outfit, accessory, expression.
//
// Pure canvas rects on a 16x24 logical grid with a 1px dark silhouette outline.
// Supports facing "down" (front), "up" (back) and "side" (profile; flip for the
// opposite side) plus a 2-frame walk cycle.

import type { AvatarConfig } from "./avatar";

export const SPRITE_W = 16;
export const SPRITE_H = 24;

export type Facing = "down" | "up" | "side";

function shade(hex: string, amt: number): string {
  const h = hex.replace("#", "");
  const n = h.length === 3 ? h.split("").map((c) => c + c).join("") : h;
  const clamp = (v: number) => Math.max(0, Math.min(255, Math.round(v)));
  const r = clamp(parseInt(n.slice(0, 2), 16) * (1 + amt));
  const g = clamp(parseInt(n.slice(2, 4), 16) * (1 + amt));
  const b = clamp(parseInt(n.slice(4, 6), 16) * (1 + amt));
  return `rgb(${r},${g},${b})`;
}

type Rect = [number, number, number, number, string];

export function avatarRects(
  cfg: AvatarConfig,
  dir: Facing = "down",
  step = 0
): { outline: Rect[]; fill: Rect[] } {
  const skin = cfg.skin;
  const skinD = shade(cfg.skin, -0.16);
  const hair = cfg.hairColor;
  const outfit = cfg.outfit;
  const outfitD = shade(cfg.outfit, -0.22);
  const eyes = cfg.eyes;
  const shoe = "#2b2c33";
  const mouthC = "#7a3b3b";
  const fill: Rect[] = [];
  const add = (r: Rect) => fill.push(r);

  // --- legs + feet (walk frame lifts alternate legs) ---
  const lUp = step === 1 ? 1 : 0;
  const rUp = step === 2 ? 1 : 0;
  add([5, 17 - lUp, 3, 5 + lUp, outfitD]);
  add([5, 22, 3, 2, shoe]);
  add([8, 17 - rUp, 3, 5 + rUp, outfitD]);
  add([8, 22, 3, 2, shoe]);

  // --- torso ---
  add([4, 11, 8, 7, outfit]);
  add([4, 15, 8, 3, outfitD]);

  // --- arms (side view shows one forward arm) ---
  if (dir === "side") {
    add([9, 11, 3, 6, outfit]); // forward arm
    add([9, 16, 3, 1, skin]); // hand
  } else {
    add([2, 11, 2, 5, outfit]);
    add([12, 11, 2, 5, outfit]);
    if (dir === "down") {
      add([2, 16, 2, 1, skin]);
      add([12, 16, 2, 1, skin]);
    }
  }

  // --- neck + head base ---
  add([7, 10, 2, 1, skinD]);
  add([4, 3, 8, 8, skin]);
  add([4, 9, 8, 2, skinD]);

  if (dir === "down") {
    add([3, 6, 1, 2, skin]); // ears
    add([12, 6, 1, 2, skin]);
    add([6, 6, 1, 2, "#ffffff"]); // eyes
    add([9, 6, 1, 2, "#ffffff"]);
    add([6, 7, 1, 1, eyes]);
    add([9, 7, 1, 1, eyes]);
    if (cfg.expression === "smile") {
      add([6, 9, 1, 1, mouthC]);
      add([7, 10, 2, 1, mouthC]);
      add([9, 9, 1, 1, mouthC]);
    } else if (cfg.expression === "frown") {
      add([6, 10, 1, 1, mouthC]);
      add([7, 9, 2, 1, mouthC]);
      add([9, 10, 1, 1, mouthC]);
    } else {
      add([6, 9, 4, 1, mouthC]);
    }
    if (cfg.facialHair === "mustache") add([6, 8, 4, 1, hair]);
    if (cfg.facialHair === "beard") {
      add([5, 9, 6, 2, hair]);
      add([6, 8, 4, 1, hair]);
    }
    if (cfg.facialHair === "stubble") add([5, 10, 6, 1, shade(hair, -0.05)]);
  } else if (dir === "side") {
    // profile facing right: one eye forward, a nose, ear at the back
    add([4, 6, 1, 2, skin]); // back ear
    add([12, 7, 1, 1, skin]); // nose
    add([10, 6, 1, 2, "#ffffff"]);
    add([10, 7, 1, 1, eyes]);
    if (cfg.expression === "smile") {
      add([10, 9, 1, 1, mouthC]);
      add([11, 10, 1, 1, mouthC]);
    } else {
      add([10, 9, 2, 1, mouthC]);
    }
    if (cfg.facialHair === "beard") add([9, 9, 3, 2, hair]);
    if (cfg.facialHair === "mustache") add([10, 8, 2, 1, hair]);
  }
  // dir === "up": back of head, no face features

  // --- hair ---
  drawHair(cfg.hair, hair, dir, add);

  // --- accessory ---
  drawAccessory(cfg.accessory, eyes, dir, add);

  const outlineC = "#17121d";
  const outline: Rect[] = fill.map(([x, y, w, h]) => [
    x - 1,
    y - 1,
    w + 2,
    h + 2,
    outlineC,
  ]);
  return { outline, fill };
}

function drawHair(
  style: AvatarConfig["hair"],
  hair: string,
  dir: Facing,
  add: (r: Rect) => void
) {
  // for the back view, hair covers the whole skull top
  const back = dir === "up";
  switch (style) {
    case "none":
      break;
    case "buzz":
      add([4, 2, 8, back ? 5 : 1, hair]);
      break;
    case "short":
      add([4, 1, 8, back ? 7 : 2, hair]);
      if (!back) {
        add([4, 3, 1, 3, hair]);
        add([11, 3, 1, 3, hair]);
      }
      break;
    case "long":
      add([4, 1, 8, back ? 9 : 2, hair]);
      add([3, 3, 1, 9, hair]);
      add([12, 3, 1, 9, hair]);
      break;
    case "ponytail":
      add([4, 1, 8, back ? 6 : 2, hair]);
      if (!back) {
        add([4, 3, 1, 2, hair]);
        add([11, 3, 1, 2, hair]);
      }
      add([dir === "side" ? 3 : 12, 2, 2, 5, hair]);
      break;
    case "spiky":
      add([4, 1, 8, back ? 6 : 1, hair]);
      add([4, -1, 1, 2, hair]);
      add([6, -1, 1, 2, hair]);
      add([8, -1, 1, 2, hair]);
      add([10, -1, 1, 2, hair]);
      break;
    case "mohawk":
      add([7, -1, 2, back ? 8 : 4, hair]);
      break;
    case "afro":
      add([3, -1, 10, back ? 8 : 5, hair]);
      add([2, 2, 1, 4, hair]);
      add([13, 2, 1, 4, hair]);
      break;
    case "bun":
      add([4, 1, 8, back ? 7 : 2, hair]);
      add([6, -1, 4, 2, hair]);
      break;
  }
}

function drawAccessory(
  kind: AvatarConfig["accessory"],
  eyes: string,
  dir: Facing,
  add: (r: Rect) => void
) {
  switch (kind) {
    case "none":
      break;
    case "glasses":
      if (dir === "down") {
        add([5, 6, 2, 2, "#1a1b1e"]);
        add([8, 6, 2, 2, "#1a1b1e"]);
        add([6, 6, 1, 2, "#ffffff"]);
        add([9, 6, 1, 2, "#ffffff"]);
        add([6, 7, 1, 1, eyes]);
        add([9, 7, 1, 1, eyes]);
        add([7, 6, 1, 1, "#1a1b1e"]);
      } else if (dir === "side") {
        add([9, 6, 3, 2, "#1a1b1e"]);
        add([10, 6, 1, 2, "#ffffff"]);
        add([10, 7, 1, 1, eyes]);
      }
      break;
    case "hat":
      add([3, 2, 10, 1, "#26272b"]);
      add([5, 0, 6, 2, "#26272b"]);
      break;
    case "headphones":
      add([3, 1, 10, 1, "#1a1b1e"]);
      add([2, 5, 1, 3, eyes]);
      add([13, 5, 1, 3, eyes]);
      break;
    case "earrings":
      add([3, 8, 1, 1, "#d9a441"]);
      add([12, 8, 1, 1, "#d9a441"]);
      break;
  }
}

/** Draw an avatar with feet centered at cx, resting on baseline by. */
export function drawAvatar(
  ctx: CanvasRenderingContext2D,
  cfg: AvatarConfig,
  cx: number,
  by: number,
  s: number,
  dir: Facing = "down",
  step = 0,
  flip = false
) {
  const { outline, fill } = avatarRects(cfg, dir, step);
  const ox = Math.round(cx - (SPRITE_W / 2) * s);
  const oy = Math.round(by - SPRITE_H * s);
  ctx.imageSmoothingEnabled = false;
  const place = (x: number, w: number) =>
    flip ? ox + (SPRITE_W - x - w) * s : ox + x * s;
  for (const [x, y, w, h, c] of outline) {
    ctx.fillStyle = c;
    ctx.fillRect(place(x, w), oy + y * s, w * s, h * s);
  }
  for (const [x, y, w, h, c] of fill) {
    ctx.fillStyle = c;
    ctx.fillRect(place(x, w), oy + y * s, w * s, h * s);
  }
}
