// The Tower of London drawn from its OpenStreetMap footprints (londonTowerData.ts, baked by scripts/bake-london-tower.mjs):
// the generic facade styles turned the fortress into rows of cream apartment blocks with arched windows, so scenes/london.json
// switches those elements off and this builds them as grey-buff ragstone curtain walls with battlements and slits,
// round and D-shaped towers under slate cones, the pale White Tower with its four corner turrets, and Tudor houses.
// Local frame: origin at TOWER_ORIGIN, x east, z south (the world frame), y up.

import * as THREE from 'three';
import { Kit, srgb } from './londonKit.ts';
import { TOWER_FEATURES, type TowerFeature } from './londonTowerData.ts';

const RAG = srgb(0.6, 0.57, 0.5); // Kentish ragstone, weathered
const RAG_DK = srgb(0.43, 0.41, 0.37);
const ASHLAR = srgb(0.7, 0.66, 0.58); // the nineteenth-century Gothic blocks inside
const WHITE = srgb(0.88, 0.86, 0.79); // the White Tower's Caen stone
const SLATE = srgb(0.34, 0.37, 0.4);
const LEAD = srgb(0.46, 0.5, 0.52);
const TILE = srgb(0.46, 0.28, 0.22);
const PLASTER = srgb(0.82, 0.76, 0.62);
const BRICK = srgb(0.52, 0.3, 0.25);
const TIMBER = srgb(0.3, 0.22, 0.17);
const GLASS = srgb(0.14, 0.15, 0.18);
const GILT = srgb(0.88, 0.68, 0.22);

type Pt = [number, number];
const toPts = (flat: number[]): Pt[] => {
  const p: Pt[] = [];
  for (let i = 0; i < flat.length; i += 2) p.push([flat[i], flat[i + 1]]);
  return p;
};
const signedArea = (p: Pt[]) => {
  let a = 0;
  for (let i = 0; i < p.length; i++) { const j = (i + 1) % p.length; a += p[i][0] * p[j][1] - p[j][0] * p[i][1]; }
  return a / 2;
};
const centroid = (p: Pt[]): Pt => [p.reduce((s, q) => s + q[0], 0) / p.length, p.reduce((s, q) => s + q[1], 0) / p.length];
const hullArea = (p: Pt[]) => {
  const s = [...p].sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  const cross = (o: Pt, a: Pt, b: Pt) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
  const h: Pt[] = [];
  for (const q of s) { while (h.length >= 2 && cross(h[h.length - 2], h[h.length - 1], q) <= 0) h.pop(); h.push(q); }
  const lo = h.length + 1;
  for (let i = s.length - 2; i >= 0; i--) { const q = s[i]; while (h.length >= lo && cross(h[h.length - 2], h[h.length - 1], q) <= 0) h.pop(); h.push(q); }
  h.pop();
  return Math.abs(signedArea(h));
};

/** A prism over the footprint from y0 to y1. */
function prism(k: Kit, col: THREE.Color, p: Pt[], y0: number, y1: number) {
  const shape = new THREE.Shape(p.map(([x, z]) => new THREE.Vector2(x, -z)));
  const g = new THREE.ExtrudeGeometry(shape, { depth: y1 - y0, bevelEnabled: false });
  g.rotateX(-Math.PI / 2);
  k.add(col, g, 0, y0, 0);
}

/** A hipped roof: every edge rises to one apex above the centroid, with the eaves pushed out a little. */
function hip(k: Kit, col: THREE.Color, p: Pt[], y: number, rise: number, eave = 1.07) {
  const [cx, cz] = centroid(p);
  const q = p.map(([x, z]) => [cx + (x - cx) * eave, cz + (z - cz) * eave] as Pt);
  // faces must look up and out: for a footprint of positive area the fan's natural winding faces down, so swap it
  const flip = signedArea(p) > 0;
  const pos: number[] = [];
  for (let i = 0; i < q.length; i++) {
    const a = q[i], b = q[(i + 1) % q.length];
    if (flip) pos.push(b[0], 0, b[1], a[0], 0, a[1], cx, rise, cz);
    else pos.push(a[0], 0, a[1], b[0], 0, b[1], cx, rise, cz);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(new Array((pos.length / 3) * 2).fill(0), 2));
  g.computeVertexNormals();
  k.add(col, g, 0, y, 0);
}

/** Walk the edges of a footprint: callback gets the start, unit direction, length and the outward normal. */
function edges(p: Pt[], fn: (x: number, z: number, dx: number, dz: number, len: number, nx: number, nz: number) => void) {
  const sgn = signedArea(p) >= 0 ? 1 : -1;
  for (let i = 0; i < p.length; i++) {
    const a = p[i], b = p[(i + 1) % p.length];
    const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
    if (len < 0.5) continue;
    const dx = (b[0] - a[0]) / len, dz = (b[1] - a[1]) / len;
    fn(a[0], a[1], dx, dz, len, sgn * dz, -sgn * dx); // inward is (-dz, dx) for a positive area, so outward is (dz, -dx)
  }
}

/** Battlements along the long edges: merlons every 2.4 m, set in from the face. */
function battlements(k: Kit, p: Pt[], y: number, minLen = 5, col: THREE.Color = RAG) {
  edges(p, (x, z, dx, dz, len, nx, nz) => {
    if (len < minLen) return;
    const n = Math.max(1, Math.floor(len / 2.4));
    for (let i = 0; i < n; i++) {
      const t = ((i + 0.5) * len) / n;
      k.box(col, 1.3, 1.3, 0.7, x + dx * t - nx * 0.4, y, z + dz * t - nz * 0.4, -Math.atan2(dz, dx));
    }
  });
}

/** Dark boxes set into a face at height y: arrow slits and windows. */
function openings(k: Kit, p: Pt[], ys: number[], w: number, h: number, pitch: number, minLen = 5) {
  edges(p, (x, z, dx, dz, len, nx, nz) => {
    if (len < minLen) return;
    const n = Math.max(1, Math.floor(len / pitch));
    for (let i = 0; i < n; i++) {
      const t = ((i + 0.5) * len) / n;
      for (const y of ys) k.box(GLASS, w, h, 0.5, x + dx * t + nx * 0.12, y, z + dz * t + nz * 0.12, -Math.atan2(dz, dx));
    }
  });
}

function whiteTower(k: Kit, f: TowerFeature) {
  const p = toPts(f.pts!);
  prism(k, WHITE, p, -2, f.h);
  // the plinth, the string courses between the floors and the roof slab behind the parapet
  const [cx, cz] = centroid(p);
  const shrink = (s: number) => p.map(([x, z]) => [cx + (x - cx) * s, cz + (z - cz) * s] as Pt);
  prism(k, RAG, shrink(1.012), -2, 2.2);
  prism(k, SLATE, shrink(0.93), f.h, f.h + 0.5);
  battlements(k, p, f.h, 8, WHITE);
  // three tiers of small round-headed windows, tall in the middle storey, as on the real keep
  openings(k, p, [6.5], 0.8, 1.6, 6, 8);
  openings(k, p, [13.2], 1.0, 3.0, 5.5, 8);
  openings(k, p, [21], 0.9, 2.2, 5.5, 8);
  // buttress strips up the faces
  edges(p, (x, z, dx, dz, len, nx, nz) => {
    if (len < 8) return;
    for (const t of [0.5, len - 0.5]) k.box(WHITE, 1.4, f.h, 0.5, x + dx * t + nx * 0.2, 0, z + dz * t + nz * 0.2, -Math.atan2(dz, dx));
  });
}

function turret(k: Kit, f: TowerFeature) {
  const p = toPts(f.pts!);
  const [cx, cz] = centroid(p);
  prism(k, WHITE, p, 20, f.h);
  if (f.round) {
    const r = Math.sqrt(Math.abs(signedArea(p)) / Math.PI) + 0.4;
    const cap = new THREE.SphereGeometry(r, 14, 7, 0, Math.PI * 2, 0, Math.PI / 2);
    cap.scale(1, 0.75, 1);
    k.add(LEAD, cap, cx, f.h, cz);
    k.cyl(GILT, 0.3, 0.3, 2.4, cx, f.h + r * 0.75 - 0.2, cz, 6);
  } else {
    hip(k, LEAD, p, f.h, 3.6, 1.15);
    k.cyl(GILT, 0.3, 0.3, 2.4, cx, f.h + 3.2, cz, 6);
    k.add(GILT, new THREE.SphereGeometry(0.55, 8, 6), cx, f.h + 5.2, cz);
  }
}

function wall(k: Kit, f: TowerFeature) {
  const p = toPts(f.pts!);
  prism(k, RAG, p, -2, f.h);
  prism(k, RAG_DK, p.map(([x, z]) => [x, z] as Pt), -2, 0.2); // keeps a dark footing line where the ground is higher
  battlements(k, p, f.h, 5);
  // arrow slits down the long faces
  openings(k, p, [f.h * 0.5], 0.35, 1.6, 7.5, 9);
}

function roundTower(k: Kit, f: TowerFeature) {
  const [cx, cz] = f.c!, r = f.r!;
  k.cyl(RAG, r, r, f.h + 2, cx, -2, cz, 14);
  k.cyl(RAG_DK, r + 0.5, r + 0.2, 1.2, cx, f.h - 1.6, cz, 14); // the corbelled top
  const n = Math.max(5, Math.round((2 * Math.PI * r) / 2.8));
  if (f.cone) {
    k.add(SLATE, new THREE.ConeGeometry(r + 0.9, Math.max(4, r * 1.35), 14), cx, f.h - 0.4 + Math.max(4, r * 1.35) / 2, cz);
  } else {
    for (let i = 0; i < n; i++) {
      const a = (i / n) * Math.PI * 2;
      k.box(RAG, 1.3, 1.3, 0.7, cx + Math.cos(a) * (r - 0.1), f.h - 0.4, cz + Math.sin(a) * (r - 0.1), -a + Math.PI / 2);
    }
  }
  for (let i = 0; i < 4; i++) {
    const a = (i / 4) * Math.PI * 2 + 0.4;
    k.box(GLASS, 0.4, 1.6, 0.5, cx + Math.cos(a) * (r + 0.1), f.h * 0.55, cz + Math.sin(a) * (r + 0.1), -a + Math.PI / 2);
  }
}

function tower(k: Kit, f: TowerFeature) {
  const p = toPts(f.pts!);
  prism(k, RAG, p, -2, f.h);
  prism(k, RAG_DK, p, f.h - 1.6, f.h - 0.4);
  if (f.cone && hullArea(p) / Math.abs(signedArea(p)) < 1.15) hip(k, SLATE, p, f.h - 0.4, 5.5, 1.1);
  else battlements(k, p, f.h - 0.4, 3);
  openings(k, p, [f.h * 0.35, f.h * 0.7], 0.7, 1.8, 4.5, 4);
}

function block(k: Kit, f: TowerFeature) {
  const p = toPts(f.pts!);
  const y0 = f.h0 ?? 0;
  const col = f.m === 't' ? PLASTER : f.m === 'b' ? BRICK : f.m === 'w' ? TIMBER : ASHLAR;
  prism(k, col, p, y0 > 0 ? y0 : -2, f.h);
  const a = Math.abs(signedArea(p));
  const convex = hullArea(p) / a > 0.9;
  const pitched = /gabled|hipped|pyramidal|half-hipped|dome/.test(f.roof ?? '') || f.m === 't' || f.m === 'b';
  if (pitched && convex && a < 700 && p.length <= 12) hip(k, f.m === 's' || a > 250 ? SLATE : TILE, p, f.h, f.rh && f.rh > 0.6 ? Math.min(f.rh, 6) : 3, 1.06);
  else if (a > 40 && f.h >= 8) battlements(k, p, f.h, 6, col);
  if (f.h >= 7 && y0 === 0) {
    const rows: number[] = [];
    for (let y = 2.2; y < f.h - 2 && rows.length < 3; y += 3.4) rows.push(y);
    if (f.m === 's') openings(k, p, rows.slice(0, 1), 0.5, 1.9, 6.5, 5);
    else openings(k, p, rows, 0.95, 1.5, 3.4, 5);
  }
  if (f.m === 't') { // half-timbered upper storey: dark bands read at a distance
    edges(p, (x, z, dx, dz, len, nx, nz) => {
      if (len < 4) return;
      k.box(TIMBER, len, 0.3, 0.3, x + dx * len / 2 + nx * 0.1, 3.4, z + dz * len / 2 + nz * 0.1, -Math.atan2(dz, dx));
    });
  }
}

/** Heights are measured from the ground at the origin; low ground around the moat is covered by the -2 m footings. */
export function makeLondonTower(): THREE.Group {
  const k = new Kit();
  for (const f of TOWER_FEATURES) {
    switch (f.k) {
      case 'wt': whiteTower(k, f); break;
      case 'wtt': turret(k, f); break;
      case 'low': prism(k, RAG_DK, toPts(f.pts!), -1, f.h); break;
      case 'wall': wall(k, f); break;
      case 'rtower': roundTower(k, f); break;
      case 'tower': tower(k, f); break;
      case 'block': block(k, f); break;
    }
  }
  return k.build();
}
