// The showpiece trees of the Bow Valley (biome.heroTrees with banffTrees): lodgepole pine and trembling aspen built
// limb by limb with twig-sized cards, in the machinery of heroTrees.ts. `full` is the tree near the camera; the other
// level is the same shape from a few larger sprays. Model space: height 1, base at the origin.
// The bark keeps its own colour (preserveCoverage takes the instance tint off it), so its vertex colours are absolute.

import * as THREE from 'three';
import type { BanffSlot } from './banffTrees.ts';
import { heroSpruce, spray } from './heroTrees.ts';
import { Builder, REGIONS, rng, UP, type RGB } from './treeModels.ts';

const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);

/** Lodgepole pine: a tall thin bare bole with flaking orange-grey bark, then a narrow crown of short upswept limbs
 * whose needle tufts sit at the ends, so sky and stem show between them. */
function lodgepole(seed: number, crownBase: number, fullness: number, full: boolean): THREE.BufferGeometry {
  const b = new Builder(), r = rng(seed * 31 + 7);
  const lean = V((r() - 0.5) * 0.02, 0, (r() - 0.5) * 0.02);
  const at = (t: number) => V(lean.x * t * t, t, lean.z * t * t);
  const rings = full ? 12 : 4;
  const pts: THREE.Vector3[] = [], rad: number[] = [];
  for (let i = 0; i <= rings; i++) {
    const t = i === 0 ? -0.03 : (i / rings) * 0.97;
    pts.push(at(t));
    rad.push(0.0095 * (1 - Math.max(0, t)) ** 0.6 * (i === 0 ? 1.35 : 1) + 0.0012);
  }
  // multipliers on the warm dark-bark tile: grey at the foot, orange where the scales have flaked higher up
  b.tube(pts, rad, full ? 8 : 4, REGIONS.barkDark, (i, k) => {
    const y = i / rings, f = 0.75 + 0.5 * r() + 0.15 * Math.sin(i * 3 + k * 2);
    const warm = Math.min(1, y * 1.8);
    return [(1.15 + 0.55 * warm) * f, (1.25 + 0.2 * warm) * f, (2.6 - 0.8 * warm) * f];
  });
  // dead stubs on the bare bole
  if (full) {
    for (let k = 0; k < 30; k++) {
      const y = 0.12 + r() * (crownBase - 0.1), a = r() * 6.283, l = 0.012 + r() * r() * 0.05;
      const p = at(y);
      b.limb(p, p.clone().add(V(Math.cos(a) * l, l * (r() - 0.6) * 0.8, Math.sin(a) * l)), 0.0009, 0.0003, 3, REGIONS.barkDark, 1.1, 0.9);
    }
  }
  const whorls = full ? 16 : 8;
  for (let k = 0; k < whorls; k++) {
    const rel = (k + r() * 0.6) / whorls;
    const y = crownBase + rel * (0.95 - crownBase);
    const R = (0.028 + 0.085 * Math.pow(1 - rel, 0.6) * Math.min(1, 0.45 + rel * 3)) * fullness;
    const count = full ? 5 : 4;
    const twist = r() * 6.283;
    for (let j = 0; j < count; j++) {
      if (r() < 0.12) continue;
      const a = twist + (j / count) * 6.283 + (r() - 0.5) * 0.8;
      const out = V(Math.cos(a), 0, Math.sin(a));
      const len = R * (0.65 + r() * 0.65);
      const from = at(y + (r() - 0.5) * 0.03);
      const lift = 0.1 + 0.6 * rel + r() * 0.25;
      // out and down a little, then up at the tip
      const B = (t: number) => from.clone().addScaledVector(out, len * t).add(V(0, len * (lift * t * t - 0.18 * t), 0));
      const nrm = out.clone().multiplyScalar(0.7).setY(0.6).normalize();
      const ao = 0.55 + 0.45 * rel;
      if (!full) {
        const d = B(1).sub(B(0.15)).normalize();
        spray(b, B(0.12), d, len * 1.15, len * 0.55, (r() - 0.5) * 2, 0, REGIONS.branch, nrm, ao * 0.7, 1, 1, 0.5);
        continue;
      }
      b.limb(B(0), B(0.5), 0.0022, 0.0012, 3, REGIONS.barkDark, 1.0, 1.0);
      b.limb(B(0.5), B(0.92), 0.0012, 0.0005, 3, REGIONS.barkDark, 1.0, 1.0);
      const size = 0.034 + len * 0.24;
      // tufts: a few short sprays fanning forwards and up from the outer half of the limb
      const tufts = 2 + Math.round(len / 0.045);
      for (let q = 0; q < tufts; q++) {
        const t = 0.42 + (0.56 * (q + r() * 0.6)) / tufts;
        const fw = B(Math.min(1, t + 0.1)).sub(B(t)).normalize();
        const sd = V(-out.z, 0, out.x);
        for (let s = -1; s <= 1; s += 2) {
          const d = fw.clone().multiplyScalar(0.7).addScaledVector(sd, s * (0.5 + r() * 0.5)).add(V(0, r() * 0.75 - 0.1, 0)).normalize();
          const l = size * (0.75 + r() * 0.5);
          spray(b, B(t), d, l, l * 0.55, (r() - 0.5) * 2.6, 0.08, REGIONS.branch, nrm, ao * (0.55 + 0.35 * t), ao * (0.8 + 0.2 * t), 1, 0.45);
        }
      }
      spray(b, B(0.88), B(1).sub(B(0.85)).normalize(), size * 1.1, size * 0.6, r() * 3, 0, REGIONS.branch, nrm, ao, 1, 1, 0.5);
    }
  }
  for (let j = 0; j < 4; j++) spray(b, at(0.92), V(Math.cos(j * 1.6) * 0.2, 1, Math.sin(j * 1.6) * 0.2).normalize(), 0.075, 0.022, j, 0, REGIONS.branch, UP, 0.8, 1, 1);
  return b.build();
}

/** Trembling aspen: a white bole with black eye scars and a light oval crown of small leaves in separate clumps. */
function aspen(seed: number, crownBase: number, width: number, full: boolean): THREE.BufferGeometry {
  const b = new Builder(), r = rng(seed * 17 + 3);
  const wob = r() * 6;
  const at = (t: number) => V((Math.sin(t * 4 + wob) - Math.sin(wob)) * 0.01, t, (Math.cos(t * 3.1 + wob) - Math.cos(wob)) * 0.01);
  const rings = full ? 22 : 5;
  const pts: THREE.Vector3[] = [], rad: number[] = [];
  for (let i = 0; i <= rings; i++) {
    const t = i === 0 ? -0.03 : (i / rings) * 0.9;
    pts.push(at(t));
    rad.push(0.0115 * (1 - Math.max(0, t) / 1.02) ** 0.7 * (i === 0 ? 1.3 : 1) + 0.0008);
  }
  // multipliers on the grey-olive light-bark tile: chalky white, a little greenish, with dark scars
  const white = (f: number): RGB => [6.2 * f, 6.0 * f, 8.6 * f];
  b.tube(pts, rad, full ? 9 : 4, REGIONS.barkLight, (i, k) => {
    const scar = full && (Math.sin(i * 12.9 + k * 78.2 + seed) * 43758.5) % 1 > 0.82;
    return white(i < 2 ? 0.3 : scar ? 0.14 : 0.85 + 0.15 * Math.sin(i * 2.7 + k));
  });
  const rx = 0.19 * width, cy = crownBase + (0.99 - crownBase) * 0.5, ry = (0.99 - crownBase) * 0.52;
  const limbs = full ? 17 : 9;
  for (let k = 0; k < limbs; k++) {
    const f = k / (limbs - 1);
    const t0 = crownBase * 0.9 + (0.86 - crownBase * 0.9) * f;
    const a = k * 2.399 + (r() - 0.5) * 0.7;
    const out = V(Math.cos(a), 0, Math.sin(a));
    const yt = Math.min(0.97, t0 + 0.07 + 0.08 * r());
    const reach = rx * Math.sqrt(Math.max(0.12, 1 - ((yt - cy) / ry) ** 2)) * (0.6 + r() * 0.55);
    const from = at(t0);
    const L = (t: number) => from.clone().addScaledVector(out, reach * t).add(V(0, (yt - t0) * Math.sin(t * 1.5), 0));
    if (full) {
      b.limb(L(0), L(0.55), 0.0032, 0.0018, 3, REGIONS.barkLight, 4.5, 4);
      b.limb(L(0.55), L(1), 0.0018, 0.0006, 3, REGIONS.barkLight, 4, 3);
    }
    // leaf clumps along the outer part: many small cards, hanging at all angles so they flash separately
    const clumps = full ? 3 : 2;
    for (let c = 0; c < clumps; c++) {
      const u = 0.45 + (0.6 * c) / (clumps - 1);
      const cen = L(u).add(V((r() - 0.5) * 0.03, (r() - 0.5) * 0.04, (r() - 0.5) * 0.03));
      const cards = full ? 9 : 3, rr = full ? 0.04 : 0.03;
      for (let e = 0; e < cards; e++) {
        const d = V(r() - 0.5, r() - 0.62, r() - 0.5).normalize();
        const p = cen.clone().add(V(r() - 0.5, (r() - 0.5) * 0.8, r() - 0.5).multiplyScalar(rr * 2 * width));
        const n = V(p.x / rx, (p.y - cy) / ry + 0.5, p.z / rx).normalize();
        const depth = Math.min(1, Math.hypot(p.x / rx, (p.y - cy) / ry, p.z / rx));
        const ao = (0.62 + 0.38 * depth * depth) * (0.85 + 0.15 * r());
        const l = full ? 0.04 + r() * 0.02 : 0.085 + r() * 0.03;
        spray(b, p.addScaledVector(d, -l * 0.5), d, l, l * 0.55, (r() - 0.5) * 3, 0.1, REGIONS.leaves, n, ao * 0.9, ao, 1, 0.2);
      }
    }
  }
  for (let k = 0; k < (full ? 14 : 4); k++) {
    const a = k * 2.399, l = full ? 0.05 : 0.09;
    spray(b, at(0.88 + r() * 0.07), V(Math.cos(a) * 0.6, 0.6 + r() * 0.4, Math.sin(a) * 0.6).normalize(), l, l * 0.55, r() * 3, 0.15, REGIONS.leaves, UP, 0.95, 1, 1, 0.2);
  }
  return b.build();
}

/** The middle-distance models in the slot order Vegetation.ts expects. */
export function heroBanffMid(): Record<BanffSlot, THREE.BufferGeometry> {
  return {
    spruceF: lodgepole(1, 0.6, 1, false),
    spruceO: lodgepole(4, 0.36, 1.2, false),
    beechF: aspen(2, 0.46, 0.85, false),
    beechO: aspen(7, 0.32, 1.2, false),
    extraA: heroSpruce(3, 0.08, false),
    extraB: heroSpruce(8, 0.22, false),
  };
}

/** The full models near the camera: per slot its variants. */
export function heroBanffFull(): THREE.BufferGeometry[][] {
  return [
    [lodgepole(1, 0.6, 1, true), lodgepole(11, 0.54, 0.9, true), lodgepole(21, 0.66, 1.1, true)],
    [lodgepole(4, 0.36, 1.2, true), lodgepole(14, 0.44, 1.1, true)],
    [aspen(2, 0.46, 0.85, true), aspen(12, 0.52, 0.95, true)],
    [aspen(7, 0.32, 1.2, true), aspen(17, 0.38, 1.05, true)],
    [heroSpruce(3, 0.08, true)],
    [heroSpruce(8, 0.22, true)],
  ];
}
