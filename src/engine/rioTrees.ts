// Rio's trees (biome.rioTrees): coconut palms on the beach side, imperial palms at the lagoon and in formal rows,
// tropical almonds and ficus along the streets, dense dark Atlantic-forest crowns on the hills. The canopy model
// only says "broadleaf", so species come from places (distance to the sea, parks, ground height) like Sydney's.

import * as THREE from 'three';
import type { OsmWorld } from '../geo/osm.ts';
import { Builder, REGIONS, UP, rng } from './treeModels.ts';

type RGB = [number, number, number];
const V = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);

/**
 * Coconut palm, height 1: a slim ringed trunk that leans and curves, topped by a crown of arching fronds that
 * droop at the tips (crown radius ~0.26). Trunk radii are in crown-width units, see the lessons entry on the fig.
 */
export function coconutPalmGeometry(seed = 1): THREE.BufferGeometry {
  const b = new Builder();
  const r = rng(seed * 13 + 5);
  const lean = V((r() - 0.5) * 0.2, 0, (r() - 0.5) * 0.2);
  const pts: THREE.Vector3[] = [];
  const rad: number[] = [];
  for (let i = 0; i < 7; i++) {
    const t = i / 6;
    pts.push(V(lean.x * t * t, -0.05 + 0.9 * t, lean.z * t * t));
    rad.push(0.0085 * (i === 0 ? 1.7 : 1 - 0.28 * t));
  }
  // ringed grey trunk: bark texture, pale and with a faint banding from the ring colour
  b.tube(pts, rad, 6, REGIONS.barkLight, (i, k) => {
    const band = 0.8 + 0.25 * Math.sin(i * 9 + k * 0.3);
    return [band * 0.95, band * 0.9, band * 0.8];
  });
  const top = pts[6].clone();
  const n = 21 + Math.floor(r() * 4);
  const a0 = r() * Math.PI * 2;
  for (let k = 0; k < n; k++) {
    const a = a0 + k * 2.39996323 + (r() - 0.5) * 0.4;
    const out = V(Math.cos(a), 0, Math.sin(a));
    const side = V(-out.z, 0, out.x);
    // young central fronds stand up, old outer ones hang down
    const up = k < 5 ? 0.95 : 0.03 + r() * 0.57;
    const len = (k < 4 ? 0.22 : 0.31) * (0.9 + r() * 0.25);
    const w = 0.08 * (0.9 + r() * 0.3);
    const seg = 4;
    const spine: THREE.Vector3[] = [];
    for (let s = 0; s <= seg; s++) {
      const t = s / seg;
      // arc: rises with `up`, then gravity pulls the tip down
      spine.push(top.clone().addScaledVector(out, len * t * (1 - 0.35 * up)).add(V(0, len * (up * t * 0.9 - (1 - up) * 0.55 * t * t + 0.12 * t), 0)));
    }
    for (let s = 0; s < seg; s++) {
      const t0 = s / seg, t1 = (s + 1) / seg;
      const w0 = w * Math.sin(Math.PI * (0.12 + 0.88 * t0) * 0.9) + 0.004, w1 = w * Math.sin(Math.PI * (0.12 + 0.88 * t1) * 0.9) + 0.002;
      const nrm = V(0, 1, 0).addScaledVector(out, 0.15).normalize();
      const ao = 0.62 + 0.38 * t1;
      b.quad(
        [spine[s].clone().addScaledVector(side, -w0), spine[s].clone().addScaledVector(side, w0), spine[s + 1].clone().addScaledVector(side, w1), spine[s + 1].clone().addScaledVector(side, -w1)],
        [nrm, nrm, nrm, nrm], REGIONS.grass, [ao * 0.85, ao * 0.85, ao, ao], k % 2 === 0, [0.05 + 0.2 * t0, 0.05 + 0.2 * t1],
      );
    }
  }
  return b.build();
}

/** Imperial palm: a very tall straight pale-grey trunk, a green crownshaft and a small crown of upright fronds (crown radius ~0.15). */
export function imperialPalmGeometry(seed = 1): THREE.BufferGeometry {
  const b = new Builder();
  const r = rng(seed * 17 + 3);
  const pts: THREE.Vector3[] = [];
  const rad: number[] = [];
  for (let i = 0; i < 6; i++) {
    const t = i / 5;
    pts.push(V((r() - 0.5) * 0.004, -0.05 + 0.82 * t, (r() - 0.5) * 0.004));
    // a belly low on the trunk, then a slim neck
    rad.push(0.0068 * (i === 0 ? 1.5 : 1 + 0.25 * Math.sin(t * 2.4) - 0.2 * t));
  }
  b.tube(pts, rad, 7, REGIONS.barkLight, (i) => [1.18 - 0.05 * (i % 2), 1.14, 1.05]);
  const top = pts[5].clone();
  // the green crownshaft
  b.tube([top, top.clone().add(V(0, 0.07, 0))], [0.0065, 0.0072], 6, REGIONS.leaves, () => [0.6, 0.8, 0.45]);
  const base = top.clone().add(V(0, 0.07, 0));
  const n = 11;
  const a0 = r() * 6;
  for (let k = 0; k < n; k++) {
    const a = a0 + k * 2.4;
    const out = V(Math.cos(a), 0, Math.sin(a));
    const side = V(-out.z, 0, out.x);
    const up = k < 3 ? 1 : 0.15 + r() * 0.45;
    const len = (k < 3 ? 0.12 : 0.17) * (0.9 + r() * 0.2);
    const w = 0.04;
    const seg = 3;
    const spine: THREE.Vector3[] = [];
    for (let s = 0; s <= seg; s++) {
      const t = s / seg;
      spine.push(base.clone().addScaledVector(out, len * t * (1 - 0.7 * up)).add(V(0, len * (up * t - (1 - up) * 0.4 * t * t + 0.1 * t), 0)));
    }
    for (let s = 0; s < seg; s++) {
      const t0 = s / seg, t1 = (s + 1) / seg;
      const w0 = w * Math.sin(Math.PI * (0.15 + 0.85 * t0) * 0.9) + 0.003, w1 = w * Math.sin(Math.PI * (0.15 + 0.85 * t1) * 0.9) + 0.002;
      const nrm = V(0, 1, 0).addScaledVector(out, 0.2).normalize();
      const ao = 0.65 + 0.35 * t1;
      b.quad(
        [spine[s].clone().addScaledVector(side, -w0), spine[s].clone().addScaledVector(side, w0), spine[s + 1].clone().addScaledVector(side, w1), spine[s + 1].clone().addScaledVector(side, -w1)],
        [nrm, nrm, nrm, nrm], REGIONS.grass, [ao * 0.85, ao * 0.85, ao, ao], k % 2 === 0, [0.05 + 0.2 * t0, 0.05 + 0.2 * t1],
      );
    }
  }
  return b.build();
}

/**
 * Tropical almond (Terminalia catappa), height 1: a straight trunk and horizontal branches in flat tiers, each tier a
 * layer of large leaves; the crown is wider than tall and tiered (crown radius ~0.4).
 */
export function almondGeometry(seed = 1): THREE.BufferGeometry {
  const b = new Builder();
  const r = rng(seed * 11 + 9);
  const trunk = [V(0, -0.05, 0), V((r() - 0.5) * 0.03, 0.18, (r() - 0.5) * 0.03), V((r() - 0.5) * 0.04, 0.42, (r() - 0.5) * 0.04)];
  b.tube(trunk, [0.02, 0.015, 0.01], 6, REGIONS.barkDark, (i) => [0.8 - 0.05 * i, 0.74, 0.68]);
  const tiers: [number, number, number][] = [[0.28, 0.42, 0.8], [0.42, 0.4, 0.88], [0.56, 0.33, 0.95], [0.69, 0.24, 1], [0.8, 0.14, 1.05]];
  tiers.forEach(([y, R, ao0], ti) => {
    const arms = 5;
    const aa = r() * 6;
    for (let k = 0; k < arms && ti < 3; k++) {
      const a = aa + (k / arms) * Math.PI * 2 + (r() - 0.5) * 0.5;
      const out = V(Math.cos(a), 0, Math.sin(a));
      const from = V(trunk[Math.min(2, ti)].x, y - 0.04, trunk[Math.min(2, ti)].z);
      b.tube([from, from.clone().addScaledVector(out, R * 0.7).add(V(0, 0.04, 0))], [0.007, 0.003], 4, REGIONS.barkDark, () => [0.7, 0.66, 0.6]);
    }
    // a thick layer of big leaf cards, each tier a shallow pillow so it reads from the side as well as from above
    const cards = Math.round(40 + R * 90);
    for (let q = 0; q < cards; q++) {
      const a = r() * Math.PI * 2;
      const d = Math.sqrt(0.1 + r() * 0.9) * R;
      const ctr = V(Math.cos(a) * d, y + (r() - 0.35) * 0.1 * (1 - 0.5 * d / R), Math.sin(a) * d);
      const s = (0.1 + r() * 0.07) * (ti === 4 ? 0.8 : 1);
      const sp = r() * Math.PI;
      const e1 = V(Math.cos(sp), 0, Math.sin(sp)).multiplyScalar(s);
      const e2 = V(-Math.sin(sp), (r() - 0.5) * 0.7, Math.cos(sp)).multiplyScalar(s);
      const nn = V((r() - 0.5) * 0.5, 1, (r() - 0.5) * 0.5).normalize();
      const ao = ao0 * (0.5 + 0.5 * Math.min(1, d / R + 0.3)) * (0.75 + 0.25 * (y));
      b.quadC(
        [ctr.clone().sub(e1).sub(e2), ctr.clone().add(e1).sub(e2), ctr.clone().add(e1).add(e2), ctr.clone().sub(e1).add(e2)],
        [nn, nn, nn, nn], REGIONS.leaves, [[ao * 0.7, ao * 0.7, ao * 0.7], [ao * 0.7, ao * 0.7, ao * 0.7], [ao, ao, ao], [ao, ao, ao]] as RGB[], q % 2 === 0,
      );
    }
  });
  return b.build();
}

/** Dense, dark, rounded Atlantic-forest crown (mango, jackfruit, ficus; crown radius ~0.42): closed, lumpy, no trunk to speak of. */
export function forestGeometry(seed = 1): THREE.BufferGeometry {
  const b = new Builder();
  const r = rng(seed * 19 + 1);
  b.tube([V(0, -0.05, 0), V(0, 0.2, 0), V(0.01, 0.38, 0)], [0.02, 0.016, 0.01], 6, REGIONS.barkDark, () => [0.6, 0.55, 0.5]);
  const blobs: { c: THREE.Vector3; R: number }[] = [{ c: V(0, 0.62, 0), R: 0.3 }];
  for (let k = 0; k < 7; k++) {
    const a = r() * Math.PI * 2;
    const d = 0.18 + r() * 0.16;
    blobs.push({ c: V(Math.cos(a) * d, 0.45 + r() * 0.35, Math.sin(a) * d), R: 0.17 + r() * 0.08 });
  }
  for (const { c, R } of blobs) {
    for (let q = 0; q < 26; q++) {
      const u = r() * 2 - 1, a = r() * Math.PI * 2, sq = Math.sqrt(1 - u * u);
      const dir = V(Math.cos(a) * sq, u, Math.sin(a) * sq);
      const ctr = c.clone().addScaledVector(dir, R * (0.55 + 0.4 * r()));
      ctr.y = Math.min(ctr.y, 0.99);
      const nn = dir.clone().add(V(0, 0.35, 0)).normalize();
      const t1 = new THREE.Vector3().crossVectors(nn, Math.abs(nn.y) > 0.9 ? V(1, 0, 0) : UP).normalize();
      const t2 = new THREE.Vector3().crossVectors(nn, t1).normalize();
      const sp = r() * Math.PI * 2;
      const s = R * (0.5 + r() * 0.25);
      const e1 = t1.clone().multiplyScalar(Math.cos(sp)).addScaledVector(t2, Math.sin(sp)).multiplyScalar(s);
      const e2 = t1.clone().multiplyScalar(-Math.sin(sp)).addScaledVector(t2, Math.cos(sp)).multiplyScalar(s);
      const ao = 0.5 + 0.5 * Math.min(1, Math.max(0, 0.5 + 0.6 * dir.y));
      b.quadC(
        [ctr.clone().sub(e1).sub(e2), ctr.clone().add(e1).sub(e2), ctr.clone().add(e1).add(e2), ctr.clone().sub(e1).add(e2)],
        [nn, nn, nn, nn], REGIONS.leaves, [[ao, ao, ao], [ao, ao, ao], [ao, ao, ao], [ao, ao, ao]] as RGB[], q % 2 === 0,
      );
    }
  }
  return b.build();
}

export type RioSpecies = 'coconut' | 'imperial' | 'almond' | 'street' | 'forest' | 'fig';

/** Linear-RGB tints per species (multiplies the near-neutral foliage atlas). */
export function rioTint(sp: RioSpecies, rand: number, rand2: number, out: THREE.Color): THREE.Color {
  const l = 0.85 + rand2 * 0.35;
  switch (sp) {
    case 'coconut': return out.setRGB(0.36 + rand * 0.1, 0.62 + rand * 0.1, 0.24).multiplyScalar(l);
    case 'imperial': return out.setRGB(0.3, 0.58, 0.22).multiplyScalar(l);
    case 'almond': return out.setRGB(0.28 + rand * 0.12, 0.5 + rand * 0.1, 0.18).multiplyScalar(l);
    case 'street': return out.setRGB(0.26 + rand * 0.1, 0.46 + rand * 0.1, 0.17).multiplyScalar(l);
    case 'fig': return out.setRGB(0.15, 0.34, 0.14).multiplyScalar(l);
    default: return out.setRGB(0.12 + rand * 0.06, 0.3 + rand * 0.08, 0.11).multiplyScalar(0.8 + rand2 * 0.3);
  }
}

/**
 * Species of one canopy peak. Palms stand on the beach side: within ~170 m of the sea and not tall (the model reads
 * a palm's crown as a small crown). Lagoon and park edges take imperial palms; the hills are forest; streets get
 * almonds and ficus.
 */
export function rioSpecies(seaDist: number, park: boolean, ground: number, h: number, rand: number, rand2: number): RioSpecies {
  if (seaDist < 170 && h < 24) return rand < 0.62 ? 'coconut' : rand < 0.78 ? 'almond' : rand < 0.88 ? 'street' : 'fig';
  if (park && h >= 10) return rand < 0.3 ? 'imperial' : rand < 0.52 ? 'almond' : rand < 0.8 ? 'fig' : 'street';
  // hills: closed dark forest
  if (ground > 22) return rand2 < 0.8 ? 'forest' : 'fig';
  if (h >= 9 && rand < 0.1) return 'imperial';
  if (h < 8) return rand2 < 0.5 ? 'street' : 'coconut';
  return rand < 0.5 ? 'almond' : rand < 0.8 ? 'street' : 'fig';
}

/**
 * Where the beach palms stand where the canopy model found few: along the route where it runs near the sea, on the
 * sea side, in loose groups of two or three with gaps (a palm every 6 to 9 m inside a group), at two depths so the
 * strip reads as a promenade planting and not as a hedge.
 */
export function beachPalmSpots(
  route: { n: number; step: number; x: ArrayLike<number>; z: ArrayLike<number>; heading: ArrayLike<number> },
  seaDist: (x: number, z: number) => number, hw: number,
): [number, number, number][] {
  const out: [number, number, number][] = [];
  const hash = (a: number, b: number) => { const s = Math.sin(a * 127.1 + b * 311.7) * 43758.5453; return s - Math.floor(s); };
  const every = Math.max(1, Math.round(6 / route.step));
  for (let i = 3; i < route.n - 3; i += every) {
    const x = route.x[i], z = route.z[i];
    // Anchor the front row to the two mapped promenades even where OSM
    // splits the beach into separate strips. Keep the gaps at the headlands.
    const s = i * route.step;
    const front = (s > 75 && s < 3010) || (s > 3690 && s < 6610);
    if (!front && seaDist(x, z) > 160) continue;
    const h = route.heading[i], rx = Math.cos(h), rz = Math.sin(h);
    const sd = front || seaDist(x + rx * 25, z + rz * 25) <= seaDist(x - rx * 25, z - rz * 25) ? 1 : -1;
    // groups: a window of 40 m with palms, then 25 m without
    const phase = (i * route.step) % 65;
    if (front && phase < 51 && hash(i, 8) < 0.92) {
      const row = hw + 9.1 + hash(i, 9) * 1.2;
      out.push([x + rx * row, z + rz * row, i * 31 + 19]);
    }
    if (phase > 40 || hash(i, 1) > 0.7) continue;
    const lat = hw + (front ? 15 : 9) + hash(i, 2) * 6 + (hash(i, 4) > 0.55 ? 9 : 0);
    out.push([x + rx * sd * lat + (hash(i, 5) - 0.5) * 2, z + rz * sd * lat + (hash(i, 6) - 0.5) * 2, i * 31 + 7]);
  }
  return out;
}

/**
 * Imperial palms in a formal row along the lagoon's east and south shore (route metres 12900 to 17200, water on the
 * right): one every 10 to 13 m, a few metres inside the kerb, as on the Avenida Epitacio Pessoa.
 */
export function lagoonPalmSpots(
  route: { n: number; step: number; x: ArrayLike<number>; z: ArrayLike<number>; heading: ArrayLike<number> }, hw: number,
): [number, number, number][] {
  const out: [number, number, number][] = [];
  const hash = (a: number, b: number) => { const s = Math.sin(a * 91.3 + b * 17.9) * 43758.5453; return s - Math.floor(s); };
  const every = Math.max(1, Math.round(11.5 / route.step));
  for (let i = Math.floor(12900 / route.step); i < Math.min(route.n - 3, Math.floor(17200 / route.step)); i += every) {
    const h = route.heading[i], rx = Math.cos(h), rz = Math.sin(h);
    const lat = hw + 7 + hash(i, 2) * 1.5;
    out.push([route.x[i] + rx * lat + (hash(i, 5) - 0.5) * 1.5, route.z[i] + rz * lat + (hash(i, 6) - 0.5) * 1.5, i * 17 + 3]);
  }
  return out;
}

/**
 * Where the beach sand is, from the OSM beach polygons, as a point test on a 24 m grid (the same grid
 * sydneyGround measures on, so `sydneyGround(..., (x, z) => sand(x, z) ? 0 : 5, margin)` gives the distance to the
 * sand). The height model cannot say where sea ends and land begins here: the road is flattened to ~0 m and so is
 * the beach.
 */
export function sandMask(route: { bounds: [number, number, number, number] }, osm: OsmWorld, margin: number): (x: number, z: number) => boolean {
  const CELL = 24;
  const [bx0, bz0, bx1, bz1] = route.bounds;
  const x0 = bx0 - margin, z0 = bz0 - margin;
  const W = Math.ceil((bx1 - bx0 + 2 * margin) / CELL), H = Math.ceil((bz1 - bz0 + 2 * margin) / CELL);
  const canvas = document.createElement('canvas');
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext('2d', { willReadFrequently: true })!;
  ctx.fillStyle = '#000';
  ctx.fillRect(0, 0, W, H);
  ctx.fillStyle = '#fff';
  const path = new Path2D();
  for (const poly of osm.shore?.sand ?? []) {
    for (const ring of [poly.outer, ...poly.holes]) {
      for (let i = 0; i < ring.length; i += 2) {
        const px = (ring[i] - x0) / CELL, pz = (ring[i + 1] - z0) / CELL;
        if (i === 0) path.moveTo(px, pz);
        else path.lineTo(px, pz);
      }
      path.closePath();
    }
  }
  ctx.fill(path, 'evenodd');
  const data = ctx.getImageData(0, 0, W, H).data;
  return (x, z) => {
    const c = Math.floor((x - x0) / CELL), r = Math.floor((z - z0) / CELL);
    return c >= 0 && r >= 0 && c < W && r < H && data[(r * W + c) * 4] > 128;
  };
}
