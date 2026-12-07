// Buckingham Palace, east front (the one on the Mall, km 0.6 to 0.75). OSM maps the palace as stepped 3D parts under
// a shop-front facade shader; what a rider knows is one long flat Portland-stone front of 108 m: a rusticated ground
// floor, a piano nobile and an upper floor under a balustraded roof line, end pavilions, a central pavilion with four
// columns and a pediment, the balcony, and the black-and-gold railings with their stone piers across the forecourt.
// The parts stay (they are the mass); this layer stands proud of their east wall.

import * as THREE from 'three';
import type { Building } from '../geo/osm.ts';
import type { WorldFrame } from '../geo/mercator.ts';
import { lonLatToWorld } from '../geo/mercator.ts';
import { post } from './ViennaBlock.ts';
import type { Builder } from './Buildings.ts';

/** Facade-shader surface of the palace stone (londonBlock.ts draws it: no shops, arched rustication). */
export const LPALACE = 28;
const TRIM = 3;
const srgb = (r: number, g: number, b: number) => new THREE.Color().setRGB(r, g, b, THREE.SRGBColorSpace);
export const PALACE_STONE = srgb(0.8, 0.75, 0.64);
const LIGHT = srgb(0.88, 0.84, 0.74), SHADE = srgb(0.5, 0.47, 0.42), BLACK = srgb(0.03, 0.03, 0.035), GOLD = srgb(0.78, 0.6, 0.18);

interface Front { a: THREE.Vector2; e: THREE.Vector2; o: THREE.Vector2; len: number; centre: THREE.Vector2 }
let front: Front | null = null;
let drawn = false;

/** The palace's east front in world metres, from the OSM outline's two ends (lon, lat). */
export function setPalaceFront(frame: WorldFrame) {
  const [ax, az] = lonLatToWorld(frame, -0.142198, 51.501763);
  const [bx, bz] = lonLatToWorld(frame, -0.141345, 51.500955);
  const a = new THREE.Vector2(ax, az), bb = new THREE.Vector2(bx, bz);
  const len = a.distanceTo(bb);
  const e = bb.clone().sub(a).divideScalar(len);
  let o = new THREE.Vector2(-e.y, e.x);
  if (o.x < 0) o = o.multiplyScalar(-1); // the Mall is east of it
  const mid = a.clone().add(bb).multiplyScalar(0.5);
  front = { a, e, o, len, centre: mid.clone().addScaledVector(o, -45) };
  drawn = false;
}

/** A part of the palace: inside 140 m of the middle of its footprint. */
export function isPalacePart(bld: Building): boolean {
  if (!front || !bld.part) return false;
  return Math.hypot(bld.ring[0] - front.centre.x, bld.ring[1] - front.centre.y) < 140;
}

/** The front, drawn once (with the first palace part that gets built; geometry is relative to that chunk's origin). */
export function addPalaceFront(b: Builder, heightAt: (x: number, z: number) => number, ox: number, oz: number) {
  if (!front || drawn) return;
  drawn = true;
  const { a, e, o, len } = front;
  let g = -Infinity;
  for (let k = 0; k <= 8; k++) g = Math.max(g, heightAt(a.x + e.x * len * k / 8 + o.x * 1.5, a.y + e.y * len * k / 8 + o.y * 1.5));
  if (!Number.isFinite(g)) return;
  const y0 = g - 1, top = g + 24.5;
  const P = (u: number, v: number) => new THREE.Vector2(a.x + e.x * u + o.x * v - ox, a.y + e.y * u + o.y * v - oz);
  // a slab u0..u1 wide, v0..v1 deep (from the old wall), y0..y1 tall
  const slab = (u0: number, u1: number, v0: number, v1: number, ya: number, yb: number, col: THREE.Color, s: number) => {
    const c = P((u0 + u1) / 2, (v0 + v1) / 2);
    b.box(c.x, c.y, e, (u1 - u0) / 2, (v1 - v0) / 2, ya, yb, col, s);
  };
  b.setBase(g, top);
  b.setAux(0);
  // the wall itself: windows, rustication and cornice come from the shader (surface 28)
  slab(0, len, 0, 1.4, y0, top, PALACE_STONE, LPALACE);
  const mid = len / 2, cw = 17;
  // end pavilions and the central pavilion stand further out
  slab(0, 19, 1.0, 2.4, y0, top, PALACE_STONE, LPALACE);
  slab(len - 19, len, 1.0, 2.4, y0, top, PALACE_STONE, LPALACE);
  slab(mid - cw, mid + cw, 1.0, 3.4, y0, top, PALACE_STONE, LPALACE);
  b.setBase(g, g + 26);
  // string course above the rusticated floor and the cornice under the roof line, over the full length
  slab(0, len, 0, 2.0, g + 9.2, g + 9.7, LIGHT, TRIM);
  slab(-0.3, len + 0.3, 0, 2.9, g + 22.6, g + 24.0, LIGHT, TRIM);
  slab(-0.3, len + 0.3, 0, 2.5, g + 22.1, g + 22.6, SHADE, TRIM);
  // balustraded parapet with a pier every 5 m, and attic blocks over the pavilions
  slab(-0.3, len + 0.3, 1.0, 2.3, g + 24.0, g + 25.1, LIGHT, TRIM);
  for (let u = 0; u <= len; u += 4.5) { const c = P(u, 1.65); post(b, c.x, c.y, e, 0.35, 0.35, g + 24.0, g + 25.6, LIGHT, TRIM); }
  slab(mid - cw + 1, mid + cw - 1, 1.2, 3.2, g + 24.0, g + 26.6, PALACE_STONE, LPALACE);
  slab(2, 17, 1.4, 2.2, g + 24.0, g + 26.0, PALACE_STONE, LPALACE);
  slab(len - 17, len - 2, 1.4, 2.2, g + 24.0, g + 26.0, PALACE_STONE, LPALACE);
  // central portico: four columns on the piano nobile and upper floor, entablature, pediment with the arms
  const cols = [-12.5, -4.2, 4.2, 12.5];
  const cb = g + 9.7, ct = g + 22.1;
  for (const u of cols) {
    const c = P(mid + u, 4.7);
    post(b, c.x, c.y, e, 0.8, 0.8, cb, cb + 0.7, LIGHT, TRIM);
    post(b, c.x, c.y, e, 0.62, 0.62, cb + 0.7, ct - 0.8, LIGHT, TRIM);
    post(b, c.x, c.y, e, 0.85, 0.85, ct - 0.8, ct, LIGHT, TRIM);
  }
  slab(mid - cw - 0.4, mid + cw + 0.4, 0, 5.6, ct, ct + 1.8, LIGHT, TRIM);
  slab(mid - cw - 0.4, mid + cw + 0.4, 0, 5.8, ct + 1.8, ct + 2.2, SHADE, TRIM);
  const yb = ct + 2.2, pc = P(mid, 5.7);
  const pA = P(mid - cw - 0.6, 5.7), pB = P(mid + cw + 0.6, 5.7);
  const apex = new THREE.Vector3(pc.x, yb + 4.2, pc.y);
  const inside = new THREE.Vector3(pc.x - o.x * 20, yb + 1, pc.y - o.y * 20);
  b.tri(new THREE.Vector3(pA.x, yb, pA.y), new THREE.Vector3(pB.x, yb, pB.y), apex, LIGHT, TRIM, inside);
  const q0 = P(mid - cw + 1.2, 5.8), q1 = P(mid + cw - 1.2, 5.8), qa = P(mid, 5.8);
  b.tri(new THREE.Vector3(q0.x, yb + 0.35, q0.y), new THREE.Vector3(q1.x, yb + 0.35, q1.y), new THREE.Vector3(qa.x, yb + 3.2, qa.y), srgb(0.55, 0.52, 0.47), TRIM, inside);
  // the Royal balcony across the piano nobile of the central pavilion
  slab(mid - cw + 1, mid + cw - 1, 3.4, 5.6, g + 8.6, g + 9.5, LIGHT, TRIM);
  slab(mid - cw + 1, mid + cw - 1, 5.4, 5.55, g + 9.5, g + 10.4, srgb(0.16, 0.15, 0.14), TRIM);
  // flag staff over the central attic
  const fp = P(mid, 2.2);
  post(b, fp.x, fp.y, e, 0.08, 0.08, g + 26.6, g + 36, srgb(0.85, 0.85, 0.85), TRIM);
  const f0 = new THREE.Vector3(fp.x + e.x * 0.1, g + 35.8, fp.y + e.y * 0.1), f1 = new THREE.Vector3(fp.x + e.x * 3.4, g + 35.8, fp.y + e.y * 3.4);
  b.quad(f0, f1, f1.clone().setY(g + 33.4), f0.clone().setY(g + 33.4), srgb(0.7, 0.12, 0.1), TRIM, new THREE.Vector3(fp.x - o.x * 5, g + 34, fp.y - o.y * 5));
  // forecourt railings: black pickets with gilt tips between stone piers, a wider gate bay in the middle
  const rv = 17, fence = (u: number) => heightAt(a.x + e.x * u + o.x * rv, a.y + e.y * u + o.y * rv);
  const gate = 5;
  for (let u = -4; u <= len + 4; u += 1.1) {
    if (Math.abs(u - mid) < gate) continue;
    const c = P(u, rv), h = fence(u);
    if (Number.isFinite(h)) {
      post(b, c.x, c.y, e, 0.025, 0.025, h, h + 2.2, BLACK, TRIM);
      if (Math.round(u / 1.1) % 3 === 0) post(b, c.x, c.y, e, 0.05, 0.05, h + 2.2, h + 2.45, GOLD, TRIM);
    }
  }
  const rail = (u0: number, u1: number) => {
    const h = fence((u0 + u1) / 2);
    if (Number.isFinite(h)) { slab(u0, u1, rv - 0.03, rv + 0.03, h + 0.2, h + 0.3, BLACK, TRIM); slab(u0, u1, rv - 0.03, rv + 0.03, h + 1.9, h + 2.0, BLACK, TRIM); }
  };
  rail(-4, mid - gate); rail(mid + gate, len + 4);
  const pierAt = [mid - gate, mid + gate];
  for (let u = -4; u <= len + 4.5; u += 12) if (Math.abs(u - mid) > gate + 6) pierAt.push(u);
  for (const uu of pierAt) {
    const c = P(uu, rv), h = fence(uu);
    if (!Number.isFinite(h)) continue;
    post(b, c.x, c.y, e, 0.5, 0.5, h, h + 3.4, PALACE_STONE, TRIM);
    post(b, c.x, c.y, e, 0.62, 0.62, h + 3.4, h + 3.7, LIGHT, TRIM);
    post(b, c.x, c.y, e, 0.14, 0.14, h + 3.7, h + 4.3, GOLD, TRIM);
  }
  b.setAux(0);
}
