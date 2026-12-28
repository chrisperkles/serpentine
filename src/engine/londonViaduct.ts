// London's railway viaducts (Southwark, Borough, Waterloo East): a row of brick arches in sooty stock brick along the
// whole length, most of them let out as shops and workshops, and a flat iron girder span wherever the road goes
// through. The other routes keep the single arch of Bridges.ts.

import * as THREE from 'three';
import type { Overpass } from '../geo/bridges.ts';
import type { Route } from '../geo/route.ts';

type V3 = [number, number, number];
type RGB = [number, number, number];

export interface Quads {
  quad(a: V3, b: V3, c: V3, d: V3, color: RGB, jitter?: number): void;
  box(x: number, z: number, fx: number, fz: number, hl: number, hw: number, y0: number, y1: number, color: RGB, topColor?: RGB): void;
}

const c = (hex: string): RGB => new THREE.Color(hex).toArray() as RGB;
// London stock: yellow-brown, a century of soot on it
const STOCK = [c('#97805a'), c('#8a7250'), c('#a0895f'), c('#7d684b')];
const RING = c('#8c5a42'), COPE = c('#9a9384'), SOOT = c('#4a4034');
const IRON = [c('#4c5f5a'), c('#56606e'), c('#5d5a52')];
const PAINT = [c('#22402f'), c('#5c1f24'), c('#1f2f4a'), c('#2b2b2e'), c('#8a7a4e'), c('#35555c')];
const GLASS = c('#141b22'), LIT = c('#8a6a3e'), DOOR = c('#24221f'), DARK = c('#1c1915'), BALLAST = c('#5c5750'), RAIL = c('#5a4a3f');

const PITCH = 9.4, PIER = 1.7, RECESS = 0.7, DU = 0.45;

const hash = (n: number) => {
  const h = Math.sin(n * 127.1 + 3.7) * 43758.5453;
  return h - Math.floor(h);
};

export function londonViaduct(
  o: Overpass, q: { brick: Quads; stone: Quads; steel: Quads }, groundAt: (x: number, z: number) => number, route: Route, roadHalf: number,
) {
  const n = o.axis.length / 2, a = o.axis;
  const cum = [0];
  for (let i = 1; i < n; i++) cum.push(cum[i - 1] + Math.hypot(a[i * 2] - a[i * 2 - 2], a[i * 2 + 1] - a[i * 2 - 1]));
  const total = cum[n - 1], hw = o.width / 2, y = o.deckY, under = y - 1.1;
  /** A point `d` along the axis (beyond its ends: straight on), `lat` to the right of it. */
  const P = (d: number, lat: number, h: number): V3 => {
    let i = 1;
    while (i < n - 1 && cum[i] < d) i++;
    const len = cum[i] - cum[i - 1] || 1, fx = (a[i * 2] - a[i * 2 - 2]) / len, fz = (a[i * 2 + 1] - a[i * 2 - 1]) / len;
    const t = d - cum[i - 1];
    return [a[i * 2 - 2] + fx * t - fz * lat, h, a[i * 2 - 1] + fz * t + fx * lat];
  };
  // the road and its pavements, which every face, pier and wall stays out of
  const clear = roadHalf + 3.1;
  const reach = total / 2 + hw + 90;
  const near: number[] = [];
  for (let i = 0; i + 1 < route.n; i++) if (Math.hypot(route.x[i] - o.x, route.z[i] - o.z) < reach) near.push(i);
  const road = (x: number, z: number) => {
    let best = 1e9;
    for (const i of near) {
      const ax = route.x[i], az = route.z[i], vx = route.x[i + 1] - ax, vz = route.z[i + 1] - az;
      const t = Math.max(0, Math.min(1, ((x - ax) * vx + (z - az) * vz) / (vx * vx + vz * vz || 1)));
      best = Math.min(best, Math.hypot(ax + vx * t - x, az + vz * t - z));
    }
    return best;
  };
  const blocked = (d: number, lat: number) => {
    const p = P(d, lat, 0);
    return road(p[0], p[2]) < clear - 0.05;
  };
  const ground = (d: number, lat: number) => {
    const p = P(d, lat, 0), g = groundAt(p[0], p[2]);
    return Number.isFinite(g) ? g : under - 5.5;
  };
  // the railway carries on past where the data was cut: up to 45 m more, short of any other stretch of the route
  const stretch = (from: number, dir: -1 | 1) => {
    let d = from;
    while (Math.abs(d - from) < 45 && ![-hw, 0, hw].some((lat) => blocked(d + dir * 3, lat))) d += dir * 3;
    return d;
  };
  const d0 = stretch(0, -1), d1 = stretch(total, 1);
  const bays = Math.max(1, Math.round((d1 - d0) / PITCH)), pitch = (d1 - d0) / bays;
  const tone = (k: number) => STOCK[Math.floor(hash(k * 7 + o.s) * STOCK.length)];
  const iron = IRON[Math.floor(hash(o.s) * IRON.length)];

  for (const side of [-1, 1] as const) {
    const lat = side * hw, back = side * (hw - RECESS), proud = side * (hw + 0.05);
    for (let k = 0; k < bays; k++) {
      const s0 = d0 + k * pitch, mid = s0 + pitch / 2, halfSpan = (pitch - PIER) / 2;
      const brick = tone(k);
      const g = ground(mid, lat), base = g - 0.6;
      const apex = Math.min(y - 1.6, g + 5.2), spring = Math.min(g + 2.3, apex - 1);
      const flat = apex - g < 2.6;
      const soffit = (d: number) => {
        const t = (d - mid) / halfSpan;
        return Math.abs(t) >= 1 || flat ? null : spring + (apex - spring) * Math.sqrt(1 - t * t);
      };
      const use = Math.floor(hash(k * 13 + side * 5 + o.s) * 4), paint = PAINT[Math.floor(hash(k * 31 + side + o.s) * PAINT.length)];
      // cut at the piers' faces, so the jambs are straight
      const cuts = [s0, mid - halfSpan];
      for (let i = 1, m = Math.ceil((2 * halfSpan) / DU); i <= m; i++) cuts.push(mid - halfSpan + (2 * halfSpan * i) / m);
      cuts.push(s0 + pitch);
      for (let i = 0; i + 1 < cuts.length; i++) {
        const u = cuts[i], v = cuts[i + 1], w = (u + v) / 2;
        if ([u, w, v].some((d) => blocked(d, lat) || blocked(d, back))) {
          // the road goes through: an iron plate girder with its flanges and stiffeners
          q.steel.quad(P(u, proud, y - 1.75), P(v, proud, y - 1.75), P(v, proud, y - 0.15), P(u, proud, y - 0.15), iron, 0);
          q.steel.quad(P(u, side * (hw + 0.18), y - 1.75), P(v, side * (hw + 0.18), y - 1.75), P(v, side * (hw + 0.18), y - 1.57), P(u, side * (hw + 0.18), y - 1.57), iron, 0);
          q.steel.quad(P(u, proud, y - 1.57), P(v, proud, y - 1.57), P(v, side * (hw + 0.18), y - 1.57), P(u, side * (hw + 0.18), y - 1.57), iron, 0);
          q.steel.quad(P(u, side * (hw + 0.1), y - 1.57), P(u + 0.08, side * (hw + 0.1), y - 1.57), P(u + 0.08, side * (hw + 0.1), y - 0.15), P(u, side * (hw + 0.1), y - 0.15), iron.map((v) => v * 0.6) as RGB, 0);
          continue;
        }
        const su = soffit(Math.max(u, mid - halfSpan + 1e-4)), sv = soffit(Math.min(v, mid + halfSpan - 1e-4));
        if (w < mid - halfSpan || w > mid + halfSpan || su === null || sv === null) {
          q.brick.quad(P(u, lat, base), P(v, lat, base), P(v, lat, y), P(u, lat, y), brick, 0.02);
          // soot and damp at the foot of the pier
          q.brick.quad(P(u, proud, base), P(v, proud, base), P(v, proud, g + 0.45), P(u, proud, g + 0.45), SOOT, 0.05);
          continue;
        }
        q.brick.quad(P(u, lat, su), P(v, lat, sv), P(v, lat, y), P(u, lat, y), brick, 0.02);
        // two rings of bricks on edge round the arch, and the vault back to the infill
        q.brick.quad(P(u, proud, su), P(v, proud, sv), P(v, proud, sv + 0.5), P(u, proud, su + 0.5), RING, 0.09);
        q.brick.quad(P(u, lat, su), P(u, back, su), P(v, back, sv), P(v, lat, sv), SOOT, 0.04);
        /** A strip of the infill, `h0` to `h1` above the ground, clipped under the arch. */
        const fill = (sink: Quads, h0: number, h1: number, colour: RGB, out = 0) => {
          const l = side * (hw - RECESS + out);
          const tu = Math.min(g + h1, su), tv = Math.min(g + h1, sv);
          if (tu > g + h0 || tv > g + h0) sink.quad(P(u, l, g + h0), P(v, l, g + h0), P(v, l, Math.max(tv, g + h0)), P(u, l, Math.max(tu, g + h0)), colour, 0.02);
        };
        const t = (w - mid) / halfSpan, mullion = Math.abs(((w - mid + 30) % 1.35) - 0.67) < DU / 2;
        if (use <= 1) {
          // a shop or a cafe: stall riser, glazing in a painted frame, the fascia, a fanlight under the arch
          fill(q.steel, -0.6, 0.5, paint);
          fill(q.steel, 0.5, 2.6, Math.abs(t) > 0.9 || mullion ? paint : use === 0 ? LIT : GLASS);
          fill(q.steel, 2.6, 3.1, paint);
          fill(q.steel, 3.1, 9, mullion ? paint : GLASS);
        } else if (use === 2) {
          // a workshop: brick infill, tall boarded double doors, a lunette above
          fill(q.brick, -0.6, 9, brick);
          if (Math.abs(t) < 0.55) fill(q.steel, -0.6, 3.0, Math.abs(t) < 0.03 ? DARK : paint, 0.03);
          if (Math.abs(t) < 0.6) fill(q.steel, 3.4, 9, mullion ? DOOR : GLASS, 0.03);
        } else {
          // a lock-up: dark doors in a brick front
          fill(q.brick, -0.6, 9, STOCK[3]);
          if (Math.abs(t) < 0.72) fill(q.steel, -0.6, 2.8, mullion ? DARK : DOOR, 0.03);
        }
      }
      // the pier faces inside the arch
      for (const d of [mid - halfSpan, mid + halfSpan]) {
        if (flat || blocked(d, lat) || blocked(d, back)) continue;
        q.brick.quad(P(d, lat, base), P(d, back, base), P(d, back, spring), P(d, lat, spring), brick, 0.02);
      }
    }
    // string course, parapet and coping the whole length
    for (let d = d0; d < d1 - 0.01; d += 3) {
      const e = Math.min(d + 3, d1), m = P((d + e) / 2, side * (hw - 0.2), 0), p = P(d, 0, 0), r = P(e, 0, 0);
      const len = Math.hypot(r[0] - p[0], r[2] - p[2]) || 1, fx = (r[0] - p[0]) / len, fz = (r[2] - p[2]) / len;
      q.stone.box(m[0], m[2], fx, fz, len / 2 + 0.02, 0.32, y - 0.15, y + 0.08, COPE);
      q.brick.box(m[0], m[2], fx, fz, len / 2 + 0.02, 0.2, y, y + 1.15, tone(Math.floor((d - d0) / pitch)));
      q.stone.box(m[0], m[2], fx, fz, len / 2 + 0.02, 0.27, y + 1.15, y + 1.3, COPE);
    }
  }
  // deck: soffit and track bed
  for (let d = d0; d < d1 - 0.01; d += 3) {
    const e = Math.min(d + 3, d1);
    q.brick.quad(P(d, -hw, under), P(d, hw, under), P(e, hw, under), P(e, -hw, under), SOOT, 0.03);
    q.stone.quad(P(d, -hw, y), P(e, -hw, y), P(e, hw, y), P(d, hw, y), BALLAST, 0.04);
    const tracks = Math.max(1, o.tracks);
    for (let k = 0; k < tracks; k++) {
      for (const gauge of [-0.72, 0.72]) {
        const l = -((tracks - 1) * 4.2) / 2 + k * 4.2 + gauge;
        q.steel.quad(P(d, l - 0.04, y + 0.16), P(e, l - 0.04, y + 0.16), P(e, l + 0.04, y + 0.16), P(d, l + 0.04, y + 0.16), RAIL, 0);
      }
    }
  }
  // the two ends
  for (const d of [d0, d1]) {
    for (let l = -hw; l < hw - 0.01; l += 1) {
      const r = Math.min(l + 1, hw);
      if (blocked(d, l) || blocked(d, r)) continue;
      q.brick.quad(P(d, l, ground(d, l) - 0.6), P(d, r, ground(d, r) - 0.6), P(d, r, y), P(d, l, y), tone(0), 0.02);
    }
  }
  // walls of the passage: along the road, both sides, as far as the deck covers it
  const inDeck = (x: number, z: number) => {
    for (let i = 1; i < n; i++) {
      const len = cum[i] - cum[i - 1] || 1, fx = (a[i * 2] - a[i * 2 - 2]) / len, fz = (a[i * 2 + 1] - a[i * 2 - 1]) / len;
      const dx = x - a[i * 2 - 2], dz = z - a[i * 2 - 1], t = dx * fx + dz * fz;
      if (t < (i === 1 ? d0 : 0) || t > (i === n - 1 ? d1 - cum[i - 1] : len)) continue;
      if (Math.abs(dz * fx - dx * fz) < hw - 0.05) return true;
    }
    return false;
  };
  for (const side of [-1, 1] as const) {
    let run = 0, last: [number, number] | null = null;
    for (const i of near) {
      const ax = route.x[i], az = route.z[i], vx = route.x[i + 1] - ax, vz = route.z[i + 1] - az;
      const len = Math.hypot(vx, vz);
      if (len < 0.01) continue;
      const rx = (-vz / len) * side * clear, rz = (vx / len) * side * clear;
      const m = Math.ceil(len / DU);
      for (let k = 0; k <= m; k++) {
        const x = ax + (vx * k) / m + rx, z = az + (vz * k) / m + rz;
        const inside = inDeck(x, z) && road(x, z) > clear - 0.3;
        if (inside && last && Math.hypot(x - last[0], z - last[1]) < 2) {
          const [lx, lz] = last;
          const g = groundAt(x, z), gl = Number.isFinite(g) ? g : under - 5.5;
          q.brick.quad([lx, gl - 0.6, lz], [x, gl - 0.6, z], [x, under, z], [lx, under, lz], STOCK[1], 0.02);
          // blind arches in the passage wall, a few centimetres proud of it
          const step = Math.hypot(x - lx, z - lz);
          const t = (((run % 6) - 3) / 2.1);
          if (Math.abs(t) < 1) {
            const ox = -rx / clear * 0.05, oz = -rz / clear * 0.05;
            const top = gl + 2.2 + 1.3 * Math.sqrt(1 - t * t);
            q.brick.quad([lx + ox, gl - 0.5, lz + oz], [x + ox, gl - 0.5, z + oz], [x + ox, top, z + oz], [lx + ox, top, lz + oz], DARK, 0.03);
            q.brick.quad([lx + ox, top, lz + oz], [x + ox, top, z + oz], [x + ox, top + 0.3, z + oz], [lx + ox, top + 0.3, lz + oz], RING, 0.09);
          }
          run += step;
        }
        last = inside ? [x, z] : null;
      }
    }
  }
}
