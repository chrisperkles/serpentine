// London's OSM has many footprints that overlap: a plain outline drawn over the 3D parts that only half cover it, and
// two outlines of one block mapped twice. Two coplanar walls z-fight, and the brick of one shows through the stone of the
// other as a smeared stripe (km 16.15). The facade of the lower-priority footprint is left out.

import type { Building } from '../geo/osm.ts';

function inRing(r: Float32Array, x: number, z: number): boolean {
  let inside = false;
  for (let i = 0, n = r.length / 2, j = n - 1; i < n; j = i++) {
    const xi = r[i * 2], zi = r[i * 2 + 1], xj = r[j * 2], zj = r[j * 2 + 1];
    if (zi > z !== zj > z && x < ((xj - xi) * (z - zi)) / (zj - zi) + xi) inside = !inside;
  }
  return inside;
}

function bbox(r: Float32Array): [number, number, number, number] {
  let a = Infinity, b = Infinity, c = -Infinity, d = -Infinity;
  for (let i = 0; i < r.length; i += 2) {
    a = Math.min(a, r[i]); c = Math.max(c, r[i]);
    b = Math.min(b, r[i + 1]); d = Math.max(d, r[i + 1]);
  }
  return [a, b, c, d];
}

function area(r: Float32Array): number {
  let s = 0;
  for (let i = 0, n = r.length / 2, j = n - 1; i < n; j = i++) s += r[j * 2] * r[i * 2 + 1] - r[i * 2] * r[j * 2 + 1];
  return Math.abs(s) / 2;
}

/** Indices of the footprints whose walls would sit on another footprint's walls. */
export function londonOverlaps(buildings: Building[]): Set<number> {
  const CELL = 50;
  const box = buildings.map((b) => bbox(b.ring));
  const ar = buildings.map((b) => area(b.ring));
  const grid = new Map<string, number[]>();
  buildings.forEach((_, i) => {
    const [a, b, c, d] = box[i];
    for (let gx = Math.floor(a / CELL); gx <= Math.floor(c / CELL); gx++) {
      for (let gz = Math.floor(b / CELL); gz <= Math.floor(d / CELL); gz++) {
        const k = `${gx},${gz}`;
        const l = grid.get(k);
        if (l) l.push(i); else grid.set(k, [i]);
      }
    }
  });
  const drop = new Set<number>();
  const N = 7;
  buildings.forEach((bld, i) => {
    if (bld.part || ar[i] < 12) return;
    const [a, b, c, d] = box[i];
    const cand = new Set<number>();
    for (let gx = Math.floor(a / CELL); gx <= Math.floor(c / CELL); gx++) {
      for (let gz = Math.floor(b / CELL); gz <= Math.floor(d / CELL); gz++) for (const j of grid.get(`${gx},${gz}`) ?? []) if (j !== i) cand.add(j);
    }
    const others = [...cand].filter((j) => box[j][0] < c && box[j][2] > a && box[j][1] < d && box[j][3] > b);
    if (!others.length) return;
    let inB = 0, byPart = 0, byBigger = 0;
    for (let u = 0; u < N; u++) {
      for (let v = 0; v < N; v++) {
        const x = a + ((u + 0.5) / N) * (c - a), z = b + ((v + 0.5) / N) * (d - b);
        if (!inRing(bld.ring, x, z)) continue;
        inB++;
        let part = false, bigger = false;
        for (const j of others) {
          if (x < box[j][0] || x > box[j][2] || z < box[j][1] || z > box[j][3]) continue;
          const o = buildings[j];
          if (!o.part && !(ar[j] > ar[i] || (ar[j] === ar[i] && j < i))) continue;
          if (!inRing(o.ring, x, z)) continue;
          if (o.part) part = true; else bigger = true;
        }
        if (part) byPart++;
        if (bigger) byBigger++;
      }
    }
    if (inB >= 4 && (byPart / inB >= 0.45 || byBigger / inB >= 0.6)) drop.add(i);
  });
  return drop;
}
