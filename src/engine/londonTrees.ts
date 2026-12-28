// London's trees: planes, limes, chestnuts and oaks in the colours of a December city (the Central Park tints are
// New York's orange and scarlet), and the trees the canopy model does not see: the double rows of planes on The
// Mall, Constitution Hill and the Embankment, and the mapped street trees (OSM natural=tree).

import * as THREE from 'three';
import type { OsmWorld } from '../geo/osm.ts';
import type { BakedTrees } from '../geo/trees.ts';
import { pointAt, type Route, type RouteIndex } from '../geo/route.ts';
import { parkTreeGeometry } from './treeModels.ts';

export type LondonSpecies = 'plane' | 'lime' | 'oak';

// green, lime-yellow, yellow, gold, amber
const AUTUMN = [
  new THREE.Color(0.36, 0.56, 0.2), new THREE.Color(0.72, 0.76, 0.2), new THREE.Color(1.15, 0.96, 0.22),
  new THREE.Color(1.42, 0.98, 0.22), new THREE.Color(1.28, 0.76, 0.18),
];
const RUSSET = new THREE.Color(1.1, 0.55, 0.14);
const EVERGREEN = new THREE.Color(0.2, 0.31, 0.17);

export function londonTint(sp: LondonSpecies, day: number, elevation: number, rand: number, out: THREE.Color): THREE.Color {
  if (day < 150) return out.setRGB(0.5, 0.72, 0.28).multiplyScalar(0.9 + rand * 0.2);
  // holm oaks and cedars: one crown in nine stays dark green all year
  if ((rand * 9.1) % 1 < 0.11) return out.copy(EVERGREEN).multiplyScalar(0.85 + rand * 0.3);
  // late October: a few planes still green-gold, most yellow-green to gold, the first ones amber. London's planes
  // turn yellow and drop before they dry, so the palette holds no brown
  const turn = THREE.MathUtils.smoothstep(day - (elevation - 30) * 0.02, 268, 324) * (0.3 + ((rand * 6.13) % 1) * 1.05);
  const f = Math.min(1, turn) * (AUTUMN.length - 1), k = Math.min(AUTUMN.length - 2, Math.floor(f));
  out.copy(AUTUMN[k]).lerp(AUTUMN[k + 1], f - k);
  if (sp === 'oak') out.lerp(RUSSET, THREE.MathUtils.smoothstep(turn, 0.6, 1.2) * 0.6);
  return out.multiplyScalar(0.86 + rand * 0.24);
}

function hash(x: number, y: number): number {
  const h = Math.sin(x * 12.9898 + y * 78.233) * 43758.5453;
  return h - Math.floor(h);
}

/** Stretches (m along the route) lined by planes on both sides. */
// (the Southwark and Waterloo streets between the viaducts had wide bare forecourts: trees there too)
const ROWS: [number, number][] = [[0, 1450], [14550, 15650], [20500, 22000], [23850, 24400]];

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
  const onWater = londonOnWater(osm);
  // mapped street trees first (they stand where the real ones do), then the avenue rows fill the gaps
  for (let i = 0; i < osm.trees.length; i += 2) {
    const x = osm.trees[i], z = osm.trees[i + 1];
    const near = index.nearest(x, z, corridor);
    if (near.index < 0 || near.dist < hw + 1.8 || taken(x, z, 5) || onWater(x, z)) continue;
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

export type LondonKind = 'spruceF' | 'spruceO' | 'beechF' | 'beechO' | 'extraA' | 'extraB';

/**
 * The six crowns London shares out (see Vegetation): two planes (a tall straight bole with limbs climbing the leader,
 * and a leaning one with a higher fork), two limes (an ovoid and a narrow one), a horse chestnut and an oak. Trunks are
 * slim in crown-width units because the instance scale is the crown width: a 28 m wide plane has a 0.45 m radius bole.
 */
export function londonGeometries(): Record<LondonKind, THREE.BufferGeometry> {
  return {
    spruceF: parkTreeGeometry('plane', 7, 1, { bark: 'london', trunkR: 0.0145, fork: 0.38, limbR: 0.0095, stagger: 0.14, lean: 0.02, flare: 1.5, reach: 0.27 }),
    spruceO: parkTreeGeometry('elm', 11, 1.05, { trunkR: 0.0125, fork: 0.3, limbR: 0.0085, reach: 0.2, clusterR: 0.15, cards: 8, stagger: 0.1, flare: 1.45, leaderTop: 0.82 }),
    beechF: parkTreeGeometry('oak', 3, 1.1, { trunkR: 0.0155, fork: 0.18, limbR: 0.011, reach: 0.31, clusterR: 0.185, cards: 7, flare: 1.5 }),
    beechO: parkTreeGeometry('oak', 19, 1.05, { trunkR: 0.0165, fork: 0.24, limbR: 0.0105, reach: 0.27, flare: 1.5, lean: 0.05 }),
    extraA: parkTreeGeometry('plane', 23, 1.05, { bark: 'london', trunkR: 0.013, fork: 0.44, limbs: 6, limbR: 0.0085, stagger: 0.2, lean: 0.09, flare: 1.45, reach: 0.31 }),
    extraB: parkTreeGeometry('elm', 31, 1, { trunkR: 0.0115, fork: 0.26, limbR: 0.008, reach: 0.15, clusterR: 0.135, cards: 8, lean: 0.07, flare: 1.4, leaderTop: 0.88 }),
  };
}

/** Which of the six crowns a tree gets: `species` is the park species it was dealt (elm slot = lime, oak slot = chestnut or oak). */
export function londonKind(species: 'plane' | 'elm' | 'oak', r: number): LondonKind {
  if (species === 'plane') return r < 0.5 ? 'spruceF' : 'extraA';
  if (species === 'elm') return r < 0.55 ? 'spruceO' : 'extraB';
  return r < 0.5 ? 'beechF' : 'beechO';
}

/**
 * Whether a point stands in mapped water (a bench or street tree mapped on a pontoon or pier shows up on the river
 * once the pier islands are dropped from the mask). Rings are tested by bbox first; holes are islands.
 */
export function londonOnWater(osm: OsmWorld): (x: number, z: number) => boolean {
  const inside = (r: Float32Array, x: number, z: number) => {
    let c = false;
    for (let i = 0, j = r.length - 2; i < r.length; j = i, i += 2) {
      if ((r[i + 1] > z) !== (r[j + 1] > z) && x < ((r[j] - r[i]) * (z - r[i + 1])) / (r[j + 1] - r[i + 1]) + r[i]) c = !c;
    }
    return c;
  };
  return (x, z) => osm.water.some((w) => x >= w.bbox[0] && x <= w.bbox[2] && z >= w.bbox[1] && z <= w.bbox[3] && inside(w.outer, x, z) && !w.holes.some((h) => inside(h, x, z)));
}
