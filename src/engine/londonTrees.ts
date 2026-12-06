// London's trees: planes, limes, chestnuts and oaks in the colours of a December city (the Central Park tints are
// New York's orange and scarlet), and the trees the canopy model does not see: the double rows of planes on The
// Mall, Constitution Hill and the Embankment, and the mapped street trees (OSM natural=tree).

import * as THREE from 'three';
import type { OsmWorld } from '../geo/osm.ts';
import type { BakedTrees } from '../geo/trees.ts';
import { pointAt, type Route, type RouteIndex } from '../geo/route.ts';
import { autumnProgress } from './season.ts';

export type LondonSpecies = 'plane' | 'lime' | 'oak';

const G = new THREE.Color(0.3, 0.5, 0.2);
const YG = new THREE.Color(0.8, 0.76, 0.24);
// where each species ends up late in the year: planes hold dull olive-tan leaves, limes go pale yellow and drop
// early, oaks keep russet-brown ones
const MID: Record<LondonSpecies, THREE.Color> = {
  plane: new THREE.Color(0.9, 0.74, 0.26),
  lime: new THREE.Color(1.05, 0.9, 0.34),
  oak: new THREE.Color(0.86, 0.55, 0.2),
};
const END: Record<LondonSpecies, THREE.Color> = {
  plane: new THREE.Color(0.6, 0.5, 0.2),
  lime: new THREE.Color(0.85, 0.72, 0.28),
  oak: new THREE.Color(0.55, 0.36, 0.15),
};
const EVERGREEN = new THREE.Color(0.2, 0.31, 0.17);

export function londonTint(sp: LondonSpecies, day: number, elevation: number, rand: number, out: THREE.Color): THREE.Color {
  if (day < 150) return out.setRGB(0.5, 0.72, 0.28).multiplyScalar(0.9 + rand * 0.2);
  // holm oaks and cedars: one crown in nine stays dark green all year
  if ((rand * 9.1) % 1 < 0.11) return out.copy(EVERGREEN).multiplyScalar(0.85 + rand * 0.3);
  let p = autumnProgress(day, elevation, rand);
  if ((rand * 6.13) % 1 < 0.2) p *= 0.45;
  if (p <= 0) out.copy(G);
  else if (p < 0.35) out.copy(G).lerp(YG, p / 0.35);
  else if (p < 0.8) out.copy(YG).lerp(MID[sp], (p - 0.35) / 0.45);
  else out.copy(MID[sp]).lerp(END[sp], Math.min(1, (p - 0.8) / 0.6));
  return out.multiplyScalar(0.82 + rand * 0.24);
}

function hash(x: number, y: number): number {
  const h = Math.sin(x * 12.9898 + y * 78.233) * 43758.5453;
  return h - Math.floor(h);
}

/** Stretches (m along the route) lined by planes on both sides. */
const ROWS: [number, number][] = [[0, 1450], [14550, 15650], [23850, 24400]];

export interface TreeSpot {
  x: number;
  z: number;
  h: number;
  seed: number;
  row: boolean;
}

/** Trees to add to the baked canopy: avenue planes and mapped street trees, none within `gap` m of a baked crown. */
export function londonExtraTrees(route: Route, index: RouteIndex, osm: OsmWorld, t: BakedTrees, hw: number, corridor: number): TreeSpot[] {
  const cell = 8;
  const grid = new Map<number, number[]>();
  const key = (x: number, z: number) => Math.floor(x / cell) * 100003 + Math.floor(z / cell);
  const put = (x: number, z: number) => {
    const k = key(x, z), l = grid.get(k);
    if (l) l.push(x, z);
    else grid.set(k, [x, z]);
  };
  const taken = (x: number, z: number, d: number) => {
    for (let a = -1; a <= 1; a++) {
      for (let b = -1; b <= 1; b++) {
        const l = grid.get(key(x + a * cell, z + b * cell));
        if (l) for (let i = 0; i < l.length; i += 2) if (Math.hypot(l[i] - x, l[i + 1] - z) < d) return true;
      }
    }
    return false;
  };
  for (let i = 0; i < t.n; i++) if (t.h[i] >= 5) put(t.x[i], t.z[i]);
  const out: TreeSpot[] = [];
  // mapped street trees first (they stand where the real ones do), then the avenue rows fill the gaps
  for (let i = 0; i < osm.trees.length; i += 2) {
    const x = osm.trees[i], z = osm.trees[i + 1];
    const near = index.nearest(x, z, corridor);
    if (near.index < 0 || near.dist < hw + 1.8 || taken(x, z, 5)) continue;
    put(x, z);
    out.push({ x, z, h: 13 + hash(i, 3) * 8, seed: i, row: false });
  }
  const step = 15 / route.step;
  for (const [a, b] of ROWS) {
    for (let f = Math.ceil(a / route.step); f * route.step < Math.min(b, route.length); f += step) {
      const s = Math.round(f) * route.step;
      const p = pointAt(route, s);
      const rx = Math.cos(p.heading), rz = Math.sin(p.heading);
      for (const side of [-1, 1]) {
        for (const [row, off] of [[0, 3.6], [1, 9.5]] as const) {
          const j = hash(Math.round(f), side * 7 + row);
          if (row && j < 0.35) continue;
          const lat = hw + off + (j - 0.5) * 1.2;
          const x = p.x + rx * side * lat, z = p.z + rz * side * lat + (hash(row, Math.round(f)) - 0.5) * 3;
          if (index.nearest(x, z, hw + 1.8).index >= 0) continue;
          if (taken(x, z, 7.5)) continue;
          put(x, z);
          out.push({ x, z, h: 21 + j * 6, seed: Math.round(f) * 3 + side, row: true });
        }
      }
    }
  }
  return out;
}
