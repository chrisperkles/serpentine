// What a Sydney street front has and a box has not (biome.sydneyHero): windows in deep white frames with glass that
// mirrors the sky, balconies with railings, awnings over shop fronts and a brick or sandstone garden wall. Built over
// the walls that face the ridden street, on top of their plain brick or render (Buildings.ts, surface + BLANK).

import * as THREE from 'three';

/** Added to a Sydney wall's surface id: brick or render without the painted windows. */
export const BLANK = 0.4;
/** Glass that mirrors the sky (SYDNEY_GLSL). */
export const SYD_PANE = 13.8;
const TRIM = 3;

export interface FacadeBuilder {
  box(cx: number, cz: number, dir: THREE.Vector2, hu: number, hv: number, y0: number, y1: number, color: THREE.Color, s: number): void;
}

const srgb = (r: number, g: number, b: number) => new THREE.Color().setRGB(r, g, b, THREE.SRGBColorSpace);
const WHITE = srgb(0.95, 0.94, 0.9), IRON = srgb(0.16, 0.17, 0.18), GLASS = srgb(0.5, 0.6, 0.66);
const AWNINGS = [srgb(0.12, 0.32, 0.26), srgb(0.62, 0.14, 0.12), srgb(0.14, 0.2, 0.4), srgb(0.88, 0.84, 0.72), srgb(0.25, 0.26, 0.28)];
// weathered Hawkesbury sandstone, grey-gold
const STONE = [srgb(0.6, 0.53, 0.4), srgb(0.68, 0.59, 0.43), srgb(0.53, 0.48, 0.39), srgb(0.64, 0.57, 0.45)];

export interface Front {
  /** wall ends in the builder's local coordinates */
  a: THREE.Vector2;
  b: THREE.Vector2;
  /** unit normal out of the house, towards the street */
  n: THREE.Vector2;
  ground: number;
  wallTop: number;
  /** a 0..1 value per building */
  pick: number;
  shop: boolean;
  /** metres from the wall to the street's edge of free ground */
  room: number;
  wallCol: THREE.Color;
}

export function sydneyFront(out: FacadeBuilder, f: Front) {
  const { a, b, n, ground, wallTop, pick } = f;
  const len = a.distanceTo(b);
  const dir = b.clone().sub(a).divideScalar(len);
  // box() lays its second half extent along (-dir.y, dir.x): flip the edge so that is out of the house
  const side = Math.sign(-dir.y * n.x + dir.x * n.y) || 1;
  const u = dir.clone().multiplyScalar(side);
  const bays = Math.max(1, Math.floor(len / 3.1)), bw = len / bays;
  const floors = Math.max(1, Math.floor((wallTop - ground) / 2.95));
  const fh = (wallTop - ground) / floors;
  const at = (s: number, o: number) => [a.x + dir.x * s + n.x * o, a.y + dir.y * s + n.y * o] as const;
  const box = (s: number, o: number, hu: number, hv: number, y0: number, y1: number, col: THREE.Color, surf = TRIM) => {
    const [x, z] = at(s, o);
    out.box(x, z, u, hu, hv, y0, y1, col, surf);
  };
  // balconies in every other bay, or along the whole front of a third of the houses
  const gallery = pick > 0.66;
  const rail = pick < 0.4 ? IRON : WHITE;
  for (let k = 0; k < floors; k++) {
    const y = ground + k * fh;
    if (f.shop && k === 0) continue;
    for (let j = 0; j < bays; j++) {
      const s = (j + 0.5) * bw;
      const balcony = k > 0 && (gallery || (j + (pick > 0.33 ? 1 : 0)) % 2 === 0);
      const w = Math.min(bw * 0.34, 1.05);
      const lo = y + (balcony ? 0.12 : 0.85), hi = y + Math.min(2.35, fh - 0.45);
      // frame, glass, mullion, sill and hood
      box(s, 0.05, w + 0.09, 0.05, lo - 0.08, hi + 0.1, WHITE);
      box(s, 0.085, w, 0.022, lo, hi, GLASS, SYD_PANE);
      box(s, 0.115, 0.025, 0.012, lo, hi, WHITE);
      box(s, 0.13, w + 0.18, 0.11, hi + 0.1, hi + 0.2, f.wallCol);
      if (!balcony) {
        box(s, 0.14, w + 0.14, 0.12, lo - 0.16, lo - 0.08, WHITE);
        continue;
      }
      const depth = 0.95, half = gallery ? bw / 2 : bw * 0.44;
      box(s, depth / 2, half, depth / 2, y - 0.1, y + 0.07, WHITE);
      box(s, depth - 0.04, half, 0.035, y + 1.0, y + 1.08, rail);
      if (pick > 0.5 && pick < 0.66) box(s, depth - 0.05, half - 0.04, 0.012, y + 0.14, y + 0.96, GLASS, SYD_PANE);
      else for (let p = -half + 0.08; p <= half - 0.06; p += 0.24) box(s + p * side, depth - 0.05, 0.016, 0.016, y + 0.07, y + 1.0, rail);
      for (const e of [-half + 0.02, half - 0.02]) box(s + e * side, depth / 2, 0.02, depth / 2, y + 1.0, y + 1.07, rail);
    }
  }
  if (f.shop && f.room > 1.2) {
    // the footpath awning on its posts, and dark shop glass under it
    const col = AWNINGS[Math.floor(pick * AWNINGS.length)], d = Math.min(2.2, f.room - 0.3);
    box(len / 2, d / 2, len / 2 - 0.1, d / 2, ground + 2.95, ground + 3.12, col);
    box(len / 2, d, len / 2 - 0.1, 0.03, ground + 2.7, ground + 3.12, col);
    for (let j = 0; j < bays; j++) box((j + 0.5) * bw, 0.05, bw * 0.42, 0.04, ground + 0.35, ground + 2.6, GLASS, SYD_PANE);
    for (let j = 0; j <= bays; j++) box(Math.min(len - 0.15, Math.max(0.15, j * bw)), d - 0.08, 0.05, 0.05, ground - 0.3, ground + 2.95, WHITE);
  } else if (f.room > 2.2 && (pick * 17) % 1 > 0.35) {
    // one long low wall of coursed stone on the boundary, with a gap for the path
    const o = Math.min(2.6, f.room - 0.4), gate = len * (0.3 + 0.4 * ((pick * 13) % 1));
    for (const [s0, s1] of [[-0.3, gate - 0.55], [gate + 0.55, len + 0.3]]) {
      if (s1 - s0 < 0.6) continue;
      for (let k = 0; k < 3; k++) {
        // blocks of uneven length, each a shade of its own, joints staggered from course to course
        for (let s = s0, i = 0; s < s1 - 0.05; i++) {
          const next = Math.min(s1, s + (i === 0 && k % 2 ? 0.35 : 0.6 + 0.5 * ((pick * 31 + i * 0.37 + k * 0.21) % 1)));
          box((s + next) / 2, o, (next - s) / 2 - 0.012, 0.13 - 0.012 * ((i + k) % 2), ground - (k ? 0 : 0.6) + k * 0.22, ground + (k + 1) * 0.22 - 0.012, STONE[(i * 3 + k) % 4]);
          s = next;
        }
      }
      box((s0 + s1) / 2, o, (s1 - s0) / 2, 0.17, ground + 0.66, ground + 0.75, STONE[1]);
    }
  }
}
