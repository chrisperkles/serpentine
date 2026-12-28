// The showpiece forest (biome.heroTrees): spruces and beeches built from skeletons, limb by limb, with twig-sized
// cards (public/textures/foliage-hero.png). Full trees stand within HERO_R of the camera; the same generator with
// fewer, larger sprays gives the middle distance, and the impostors are rendered from the full trees.
// Model space as in treeModels.ts: height 1, base at the origin.

import * as THREE from 'three';
import { patchMaterial } from './atmosphere.ts';
import { Builder, preserveCoverage, REGIONS, rng, UP, type Region, type RGB } from './treeModels.ts';

export const HERO_R = 78;
/** Band over which the full tree dissolves into the simpler one (m). */
const FADE = 12;
const PARK_FADE = 2.5;

/** x, z, radius of the hero zone; radius 0 switches it off. Shared by the hero trees and the bucket trees. */
export const heroZone = { value: new THREE.Vector3(0, 0, 0) };

const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);

/** Bark along a trunk or limb: the texture repeats (mirrored) every ring instead of stretching over the whole length. */
export function barkTube(b: Builder, pts: THREE.Vector3[], radii: number[], seg: number, reg: Region, tint: RGB | ((ring: number) => RGB), flare = 0) {
  const col = typeof tint === 'function' ? tint : () => tint;
  const fr: [THREE.Vector3, THREE.Vector3][] = [];
  let x: THREE.Vector3 | undefined;
  for (let i = 0; i < pts.length; i++) {
    const t = pts[Math.min(i + 1, pts.length - 1)].clone().sub(pts[Math.max(i - 1, 0)]).normalize();
    x = x ? x.clone().addScaledVector(t, -x.dot(t)).normalize() : V().crossVectors(Math.abs(t.y) > 0.9 ? V(1, 0, 0) : UP, t).normalize();
    fr.push([x, V().crossVectors(t, x)]);
  }
  const dir = (i: number, k: number) => {
    const a = (k / seg) * Math.PI * 2;
    return fr[i][0].clone().multiplyScalar(Math.cos(a)).addScaledVector(fr[i][1], Math.sin(a));
  };
  // root flare: the first rings swell into a few buttresses
  const rad = (i: number, k: number) => radii[i] * (1 + (i < 2 ? flare * (1 - i * 0.7) * (0.6 + 0.4 * Math.cos(((k % seg) / seg) * Math.PI * 2 * 4)) : 0));
  for (let i = 0; i + 1 < pts.length; i++) {
    for (let k = 0; k < seg; k++) {
      const o = [dir(i, k), dir(i, k + 1), dir(i + 1, k + 1), dir(i + 1, k)];
      const p = [
        pts[i].clone().addScaledVector(o[0], rad(i, k)), pts[i].clone().addScaledVector(o[1], rad(i, k + 1)),
        pts[i + 1].clone().addScaledVector(o[2], rad(i + 1, k + 1)), pts[i + 1].clone().addScaledVector(o[3], rad(i + 1, k)),
      ];
      const w = reg.u1 - reg.u0;
      b.quadC(p, o, { ...reg, u0: reg.u0 + (w * k) / seg, u1: reg.u0 + (w * (k + 1)) / seg }, [col(i), col(i), col(i + 1), col(i + 1)], false, i % 2 ? [1, 0] : [0, 1]);
    }
  }
}

/**
 * A spray of twigs: a card from `at` along `dir`, bent downwards halfway and folded along its stem, so it never
 * shows as one flat plane. `n` is the crown normal (light wraps the whole crown, not the card).
 */
export function spray(b: Builder, at: THREE.Vector3, dir: THREE.Vector3, len: number, wid: number, roll: number, sag: number, reg: Region, n: THREE.Vector3, ao0: number, ao1: number, bends = 2, fold = 0.25) {
  const side = V().crossVectors(dir, UP).normalize();
  if (side.lengthSq() < 0.5) side.set(1, 0, 0);
  const up = V().crossVectors(side, dir).normalize();
  const s = side.clone().multiplyScalar(Math.cos(roll)).addScaledVector(up, Math.sin(roll));
  const f = V().crossVectors(s, dir).normalize();
  const P = (t: number, v: number) => {
    const p = at.clone().addScaledVector(dir, len * t).addScaledVector(s, v * wid).addScaledVector(f, -Math.abs(v) * wid * fold);
    p.y -= sag * len * t * t;
    return p;
  };
  const vm = (reg.v0 + reg.v1) / 2, w = reg.u1 - reg.u0;
  for (let i = 0; i < bends; i++) {
    const t0 = i / bends, t1 = (i + 1) / bends;
    const a0 = ao0 + (ao1 - ao0) * t0, a1 = ao0 + (ao1 - ao0) * t1;
    const u0 = reg.u0 + w * t0, u1 = reg.u0 + w * t1;
    b.quad([P(t0, -1), P(t1, -1), P(t1, 0), P(t0, 0)], [n, n, n, n], { u0, u1, v0: reg.v0, v1: vm }, [a0, a1, a1, a0]);
    b.quad([P(t0, 0), P(t1, 0), P(t1, 1), P(t0, 1)], [n, n, n, n], { u0, u1, v0: vm, v1: reg.v1 }, [a0, a1, a1, a0]);
  }
}

/** How one spruce differs from the common cone. */
export interface SpruceHabit {
  width: number;
  /** Below 0.82 the crown stays full up high, above it runs to a spike. */
  taper: number;
  /** Chance of a missing bough, and of a bald window on one side. */
  gap: number;
  /** Trunk out of plumb, in tree heights. */
  lean: number;
  top: 'single' | 'double' | 'broken';
}

export const SPRUCE_HABITS = {
  slim: { width: 0.72, taper: 0.66, gap: 0.04, lean: 0.008, top: 'single' },
  broad: { width: 1.2, taper: 1.0, gap: 0.08, lean: -0.014, top: 'single' },
  forked: { width: 0.85, taper: 0.7, gap: 0.16, lean: 0.03, top: 'double' },
  broken: { width: 1.08, taper: 0.5, gap: 0.24, lean: -0.026, top: 'broken' },
} satisfies Record<string, SpruceHabit>;

/** Norway spruce: whorls of boughs that droop and lift again at the tip, twigs hanging from them like combs. */
export function heroSpruce(seed: number, crownBase: number, full: boolean, habit?: SpruceHabit): THREE.BufferGeometry {
  const b = new Builder(), r = rng(seed);
  const lean = V((r() - 0.5) * 0.012, 0, (r() - 0.5) * 0.012);
  const at = (t: number) => V(lean.x * Math.sin(t * 5) + (habit?.lean ?? 0) * t * t, t, lean.z * Math.sin(t * 4 + 1));
  const rings = full ? 13 : 5;
  // the trunk ends early where the top broke off or forks
  const stem = habit?.top === 'broken' ? 0.85 : habit?.top === 'double' ? 0.76 : 0.985;
  const window = { a: (seed * 2.4) % 6.283, y: 0.25 + ((seed * 0.37) % 0.4) };
  const pts: THREE.Vector3[] = [], rad: number[] = [];
  for (let i = 0; i <= rings; i++) {
    const t = i === 0 ? -0.03 : (i / rings) ** 1.15 * stem;
    pts.push(at(t));
    rad.push(0.0125 * (1 - Math.max(t, 0)) ** 0.85 + 0.0012);
  }
  barkTube(b, pts, rad, full ? 9 : 5, REGIONS.barkDark, [0.62, 0.56, 0.52], full ? 0.7 : 0);
  // dead, bare lower branches: the scaffold you see inside a closed spruce stand
  if (full && crownBase > 0.2) {
    for (let k = 0; k < 26; k++) {
      const y = 0.08 + r() * (crownBase - 0.06), a = r() * 6.283, l = 0.025 + r() * 0.05;
      const p = at(y), q = p.clone().add(V(Math.cos(a) * l, -l * (0.1 + r() * 0.35), Math.sin(a) * l));
      b.limb(p, q, 0.0012, 0.0004, 3, REGIONS.barkDark, 0.4, 0.5);
    }
  }
  const whorls = full ? 34 : 19;
  for (let k = 0; k < whorls; k++) {
    const rel = (k + r() * 0.5) / whorls;
    const y = crownBase + rel * (0.965 - crownBase);
    // narrow cone, widest a little above the crown base, ragged outline
    if (habit && habit.top !== 'single' && y > stem - 0.01) continue;
    const R = 0.235 * (habit?.width ?? 1) * Math.pow(1 - rel, habit?.taper ?? 0.82) * (0.72 + 0.28 * Math.min(1, rel * 7)) + 0.012;
    const count = full ? (rel < 0.75 ? 6 : 5) : rel < 0.6 ? 6 : 5;
    const twist = r() * 6.283;
    for (let j = 0; j < count; j++) {
      if (r() < 0.05) continue;
      const a = twist + (j / count) * 6.283 + (r() - 0.5) * 0.5;
      if (habit && (r() < habit.gap || (habit.gap > 0.1 && Math.abs(rel - window.y) < 0.12 && Math.cos(a - window.a) > 0.35))) continue;
      const out = V(Math.cos(a), 0, Math.sin(a));
      const len = R * (0.68 + r() * 0.5);
      const drop = 0.18 + 0.42 * (1 - rel) + r() * 0.12;
      const from = at(y + (r() - 0.5) * 0.02);
      // boughs sag, then the tip lifts
      const B = (t: number) => from.clone().addScaledVector(out, len * t).add(V(0, len * (0.12 * t - drop * t * t * 1.25 + 0.28 * drop * t * t * t * t), 0));
      const nrm = (t: number) => out.clone().multiplyScalar(0.55 + 0.35 * t).setY(0.62).normalize();
      const ao = (t: number) => (0.3 + 0.7 * Math.pow(t, 0.8)) * (0.72 + 0.28 * rel);
      if (!full) {
        // one big spray along the bough and one hanging under it
        const d = B(1).sub(B(0)).normalize();
        spray(b, B(0.04), d, len * 1.08, len * 0.52, (r() - 0.5) * 0.5, 0.1, REGIONS.branch, nrm(0.7), ao(0.15), ao(1), 2, 0.45);
        continue;
      }
      if (rel < 0.8) b.limb(B(0), B(0.55), 0.0021, 0.0011, 3, REGIONS.barkDark, 0.35, 0.45);
      // twigs alternate along the bough and hang; one spray ends it
      const n = Math.max(1, Math.round(len / 0.027));
      const size = Math.min(0.056, 0.026 + len * 0.2);
      for (let q = 0; q < n; q++) {
        const t = 0.16 + (0.74 * (q + r() * 0.7)) / n;
        const p = B(t);
        const fw = B(Math.min(1, t + 0.1)).sub(p).normalize();
        for (const s of [-1, 1]) {
          const sd = V(-out.z * s, 0, out.x * s);
          const d = fw.clone().multiplyScalar(0.75).addScaledVector(sd, 0.72 + r() * 0.3).add(V(0, -0.22 - r() * 0.4, 0)).normalize();
          const l = size * (1.05 - 0.35 * t) * (0.8 + r() * 0.45);
          spray(b, p, d, l, l * 0.52, (r() - 0.5) * 1.1, 0.25, REGIONS.branch, nrm(t), ao(t * 0.75), ao(Math.min(1, t + 0.25)), 1, 0.4);
        }
      }
      const d = B(1).sub(B(0.8)).normalize();
      spray(b, B(0.72), d, Math.max(size, len * 0.36), Math.max(size, len * 0.36) * 0.5, (r() - 0.5) * 0.4, 0, REGIONS.branch, nrm(1), ao(0.8), 1, 2, 0.35);
    }
  }
  if (habit?.top === 'broken') {
    // snapped stem: a pale splintered stub with a few shards
    for (let j = 0; j < 4; j++) {
      const a = j * 1.9 + seed;
      b.limb(at(stem - 0.02), at(stem).add(V(Math.cos(a) * 0.006, 0.025 + 0.022 * r(), Math.sin(a) * 0.006)), 0.0038, 0.0005, 4, REGIONS.barkLight, 1.0, 1.2);
    }
    return b.build();
  }
  if (habit?.top === 'double') {
    for (const s of [-1, 1]) {
      const from = at(stem - 0.03), tip = from.clone().add(V(s * 0.055, s < 0 ? 0.27 : 0.21, s * 0.02));
      b.limb(from, tip, 0.0045, 0.001, full ? 5 : 3, REGIONS.barkDark, 0.5, 0.6);
      const tiers = full ? 9 : 4;
      for (let k = 0; k < tiers; k++) {
        const t = (k + 0.5) / tiers, p = from.clone().lerp(tip, t), R = 0.075 * (1 - t) + 0.018;
        for (let j = 0; j < 4; j++) {
          const a = j * 1.571 + k * 0.9 + r() * 0.5;
          spray(b, p, V(Math.cos(a), -0.3, Math.sin(a)).normalize(), R, R * 0.55, (r() - 0.5) * 0.8, 0.15, REGIONS.branch, V(Math.cos(a) * 0.6, 0.7, Math.sin(a) * 0.6).normalize(), 0.65, 0.95, 1, 0.4);
        }
      }
      for (let j = 0; j < 2; j++) spray(b, tip.clone().add(V(0, -0.03, 0)), V(Math.cos(j * 2.1) * 0.14, 1, Math.sin(j * 2.1) * 0.14).normalize(), 0.055, 0.018, j, 0, REGIONS.branch, V(0, 1, 0), 0.8, 1, 1);
    }
    return b.build();
  }
  // leader
  for (let j = 0; j < 3; j++) spray(b, V(0, 0.93, 0), V(Math.cos(j * 2.1) * 0.16, 1, Math.sin(j * 2.1) * 0.16).normalize(), 0.065, 0.02, j, 0, REGIONS.branch, V(0, 1, 0), 0.8, 1, 1);
  return b.build();
}

/** Beech: smooth grey bole, limbs that rise steeply and arch over, leaves in flat layered sprays. */
export function heroBeech(seed: number, crownBase: number, width: number, full: boolean): THREE.BufferGeometry {
  const b = new Builder(), r = rng(seed);
  const wob = r() * 6;
  const at = (t: number) => V(Math.sin(t * 4 + wob) * 0.014 - Math.sin(wob) * 0.014, t, Math.cos(t * 3.3 + wob) * 0.012 - Math.cos(wob) * 0.012);
  const bark: RGB = [1.75, 1.7, 1.6];
  const top = 0.82, rings = full ? 9 : 4;
  const pts: THREE.Vector3[] = [], rad: number[] = [];
  for (let i = 0; i <= rings; i++) {
    const t = i === 0 ? -0.03 : (i / rings) * top;
    pts.push(at(t));
    rad.push(0.0165 * (1 - Math.max(0, t) / 0.98) ** 0.7 + 0.001);
  }
  barkTube(b, pts, rad, full ? 9 : 5, REGIONS.barkLight, bark, full ? 0.8 : 0);

  const cy = crownBase + (0.98 - crownBase) * 0.48, ry = (0.98 - crownBase) * 0.54, rx = 0.33 * width;
  /** 0 in the middle of the crown, 1 at its surface. */
  const depth = (p: THREE.Vector3) => Math.min(1, Math.hypot(p.x / rx, (p.y - cy) / ry, p.z / rx));
  const leaf = (p: THREE.Vector3, d: THREE.Vector3, l: number, flat: number) => {
    const k = depth(p);
    const ao = 0.4 + 0.6 * k * k * (0.8 + 0.2 * Math.min(1, Math.max(0, (p.y - cy) / ry + 0.6)));
    const n = V(p.x / rx, (p.y - cy) / ry + 0.45, p.z / rx).normalize();
    spray(b, p, d, l, l * 0.5, flat, 0.18, REGIONS.leaves, n, ao * 0.85, ao, full ? 2 : 1, 0.18);
  };
  const limbs = full ? 26 : 15;
  for (let k = 0; k < limbs; k++) {
    const f = k / (limbs - 1);
    const t0 = crownBase * 0.86 + (top - crownBase * 0.86) * Math.pow(f, 0.85);
    const a = k * 2.399 + (r() - 0.5) * 0.7;
    const out = V(Math.cos(a), 0, Math.sin(a));
    // the reach follows the crown's outline; every limb a little different, so the edge is uneven
    const yt = Math.min(0.97, t0 + (0.1 + 0.12 * r()) * (1.1 - f * 0.6));
    const reach = rx * Math.sqrt(Math.max(0.05, 1 - ((yt - cy) / ry) ** 2)) * (0.72 + r() * 0.42);
    const from = at(t0);
    const L = (t: number) => from.clone().addScaledVector(out, reach * (0.25 * t + 0.75 * t ** 1.25)).add(V(0, (yt - t0) * Math.sin(t * 1.75) * 1.02, 0)).add(V(Math.sin(t * 7 + k), 0, Math.cos(t * 6 + k)).multiplyScalar(0.008 * t));
    const w0 = 0.0072 * (1 - f * 0.55);
    barkTube(b, [L(0), L(0.33), L(0.66), L(1)], [w0, w0 * 0.7, w0 * 0.42, w0 * 0.15], full ? 5 : 3, REGIONS.barkLight, bark.map((c) => c * 0.8) as RGB);
    const subs = full ? 8 : 4;
    for (let s = 0; s < subs; s++) {
      const t = 0.3 + (0.68 * (s + r() * 0.6)) / subs;
      const p = L(t);
      const fw = L(Math.min(1, t + 0.1)).sub(p).setY(0.0).normalize();
      const sd = V(-out.z, 0, out.x).multiplyScalar(s % 2 ? 1 : -1);
      const d = fw.multiplyScalar(0.7).addScaledVector(sd, 0.9).add(V(0, -0.25 + r() * 1.25, 0)).normalize();
      const l = reach * (0.5 - 0.22 * t) * (0.75 + r() * 0.5) + 0.02;
      const q = p.clone().addScaledVector(d, l);
      if (full) b.limb(p, q, w0 * 0.34, w0 * 0.08, 3, REGIONS.barkLight, 1.0, 1.0);
      const leaves = full ? 6 : 2;
      for (let e = 0; e < leaves; e++) {
        const u = 0.25 + (0.75 * (e + r() * 0.5)) / leaves;
        const c = p.clone().lerp(q, u);
        const la = Math.atan2(d.z, d.x) + (e % 2 ? 1 : -1) * (0.35 + r() * 0.75);
        const ld = V(Math.cos(la), (r() - 0.45) * 1.5, Math.sin(la)).normalize();
        leaf(c, ld, full ? 0.058 + r() * 0.034 : 0.12 + r() * 0.05, (r() - 0.5) * 2.4);
      }
    }
    leaf(L(0.86), L(1).sub(L(0.8)).normalize(), full ? 0.085 : 0.14, (r() - 0.5) * 0.8);
  }
  // the upright top shoots
  for (let k = 0; k < (full ? 16 : 6); k++) {
    const a = k * 2.399, s = 0.05 * Math.sqrt(k / 6);
    leaf(at(top + r() * 0.1).add(V(Math.cos(a) * s, 0, Math.sin(a) * s)), V(Math.cos(a) * 0.7, 0.8, Math.sin(a) * 0.7).normalize(), full ? 0.08 : 0.13, r());
  }
  return b.build();
}

type Park = 'elm' | 'plane' | 'oak';

/** Habit of a park tree. Limb k of n leaves the trunk between `from`, climbs by `rise` and reaches to the outline. */
const PARK_HABIT: Record<Park, { trunk: number; top: number; from: [number, number]; rise: [number, number]; reg: Region; bark: RGB; cy: number; ry: number; arch: number; hang: number }> = {
  // a vase: steep limbs from one fork, arching over at the top, twigs that hang
  elm: { trunk: 0.023, top: 0.37, from: [0.27, 0.4], rise: [0.45, 0.36], reg: REGIONS.barkDark, bark: [1.25, 1.16, 1.05], cy: 0.68, ry: 0.31, arch: 1.7, hang: -0.45 },
  // a tall, open crown on a bole that runs through; cream and olive bark
  plane: { trunk: 0.022, top: 0.8, from: [0.26, 0.78], rise: [0.18, 0.15], reg: REGIONS.barkLight, bark: [2.5, 2.35, 1.8], cy: 0.62, ry: 0.36, arch: 1.25, hang: -0.1 },
  // broad dome on heavy, wide limbs that start low
  oak: { trunk: 0.024, top: 0.72, from: [0.19, 0.7], rise: [0.16, 0.22], reg: REGIONS.barkDark, bark: [0.85, 0.8, 0.74], cy: 0.57, ry: 0.4, arch: 1.05, hang: 0.05 },
};

/** Open-grown park trees with a crown nearly as wide as they are tall: elm, plane and oak, limb by limb. */
export function heroPark(species: Park, seed: number, full: boolean): THREE.BufferGeometry {
  const H = PARK_HABIT[species], b = new Builder(), r = rng(seed), rx = 0.41;
  const wob = r() * 6;
  const at = (t: number) => V((Math.sin(t * 5 + wob) - Math.sin(wob)) * 0.016, t, (Math.cos(t * 4.1 + wob) - Math.cos(wob)) * 0.014);
  const rings = full ? 9 : 4, pts: THREE.Vector3[] = [], rad: number[] = [];
  for (let i = 0; i <= rings; i++) {
    const t = i === 0 ? -0.03 : (i / rings) * H.top;
    pts.push(at(t));
    rad.push(H.trunk * (t < H.from[0] ? 1 - 0.25 * (Math.max(0, t) / H.from[0]) : 0.75 * (1 - (t - H.from[0]) / (H.top - H.from[0])) ** 0.8) + 0.0012);
  }
  barkTube(b, pts, rad, full ? 11 : 6, H.reg, H.bark, full ? 0.75 : 0.2);
  // lumpy crown: a few boughs bulge, others leave a gap where the sky shows
  const lump = (p: THREE.Vector3) => 0.88 + 0.14 * Math.sin(Math.atan2(p.z, p.x) * 3 + seed) * Math.cos(p.y * 9 + seed);
  const outline = (y: number) => {
    const e = (y - H.cy) / H.ry;
    // the elm is widest near the top, the others in the middle
    return rx * Math.sqrt(Math.max(0.05, 1 - (species === 'elm' ? (e > 0.25 ? (e - 0.25) / 0.75 : (e - 0.25) * 0.72) : e) ** 2));
  };
  const leaf = (p: THREE.Vector3, d: THREE.Vector3, l: number, roll: number) => {
    const e = V(p.x / rx, (p.y - H.cy) / H.ry, p.z / rx), k = Math.min(1, e.length());
    const ao = 0.38 + 0.62 * k * k * (0.78 + 0.22 * Math.min(1, Math.max(0, e.y + 0.6)));
    const n = e.setY(e.y + 0.45).normalize();
    const first = b.col.length;
    spray(b, p, d, l, l * 0.52, roll, 0.2, REGIONS.leaves, n, ao * 0.85, ao, full ? 2 : 1, 0.18);
    // boughs turn at their own pace: some further towards orange, some still lagging towards green
    const turn = Math.sin(Math.atan2(p.z, p.x) * 2 + p.y * 11 + seed) * 0.7 + Math.sin(p.x * 37 + p.z * 29 + p.y * 23) * 0.3;
    for (let i = first; i < b.col.length; i += 3) {
      b.col[i] *= 1 + 0.06 * turn;
      b.col[i + 1] *= 1 - 0.17 * turn;
    }
  };
  /** A limb with its side branches and leaves; `bark` segments of radius `w0` at the foot. */
  const bough = (L: (t: number) => THREE.Vector3, w0: number, reach: number, k: number, sd0: THREE.Vector3, subs: number) => {
    barkTube(b, [0, 0.25, 0.5, 0.75, 1].map(L), [w0, w0 * 0.78, w0 * 0.52, w0 * 0.3, w0 * 0.1], full ? 6 : 3, H.reg, H.bark.map((c) => c * 0.82) as RGB);
    for (let s = 0; s < subs; s++) {
      const t = 0.32 + (0.66 * (s + r() * 0.6)) / subs, p = L(t);
      const fw = L(Math.min(1, t + 0.1)).sub(p).setY(0).normalize();
      const d = fw.multiplyScalar(0.7).addScaledVector(sd0, (s + k) % 2 ? 0.95 : -0.95).add(V(0, H.hang + r() * 1.2, 0)).normalize();
      const l = (0.05 + reach * (0.46 - 0.2 * t)) * (0.75 + r() * 0.5), q = p.clone().addScaledVector(d, l);
      if (full) b.limb(p, q, Math.min(w0, 0.008) * 0.32, w0 * 0.05, 3, H.reg, 0.8, 0.9);
      const leaves = full ? 6 : 2;
      for (let e = 0; e < leaves; e++) {
        const c = p.clone().lerp(q, 0.25 + (0.75 * (e + r() * 0.5)) / leaves);
        const la = Math.atan2(d.z, d.x) + (e % 2 ? 1 : -1) * (0.35 + r() * 0.75);
        leaf(c, V(Math.cos(la), (r() - 0.5) * 1.4 + H.hang * 0.6, Math.sin(la)).normalize(), full ? 0.06 + r() * 0.034 : 0.125 + r() * 0.05, (r() - 0.5) * 2.4);
      }
    }
    leaf(L(0.88), L(1).sub(L(0.82)).normalize(), full ? 0.085 : 0.14, (r() - 0.5) * 0.8);
  };
  if (species === 'elm') {
    // a few heavy limbs leave the bole over a short stretch, with sky between them; the thin ones fork off further up
    const heavy = Array.from({ length: 5 }, (_, i) => {
      const a = i * 1.2566 + (r() - 0.5) * 0.35, out = V(Math.cos(a), 0, Math.sin(a)), sd = V(-out.z, 0, out.x);
      const t0 = H.from[0] + 0.022 * ((i * 2) % 5), yt = 0.74 + r() * 0.13, reach = outline(yt) * (0.72 + r() * 0.2), from = at(t0);
      const bend = (r() - 0.5) * 0.06;
      const L = (t: number) => from.clone().addScaledVector(out, reach * (0.42 * t + 0.58 * t * t * t))
        .add(V(0, (yt - t0) * Math.sin(t * 1.75) * 1.015, 0)).addScaledVector(sd, bend * Math.sin(t * 3.6));
      bough(L, 0.0125 - i * 0.0006, reach, i, sd, full ? 8 : 5);
      return { a, L };
    });
    const thin = full ? 19 : 11;
    for (let k = 0; k < thin; k++) {
      const parent = heavy[k % 5], from = parent.L(0.4 + 0.45 * ((k * 0.618) % 1));
      const a = parent.a + (k % 2 ? 1 : -1) * (0.35 + r() * 0.75), out = V(Math.cos(a), 0, Math.sin(a)), sd = V(-out.z, 0, out.x);
      const rise = 0.05 + r() * 0.16, yt = Math.min(0.96, from.y + rise);
      // to the crown's outline from wherever the parent limb has got to
      const reach = Math.max(0.07, outline(yt) * (k % 3 === 2 ? 0.6 : 0.85 + r() * 0.2) - Math.hypot(from.x, from.z) * 0.8);
      const L = (t: number) => from.clone().addScaledVector(out, reach * (0.4 * t + 0.6 * t * t)).add(V(0, (yt - from.y) * Math.sin(t * 1.8) * 1.02, 0));
      bough(L, 0.0042, reach, k, sd, full ? 8 : 5);
    }
    return b.build();
  }
  const limbs = full ? 25 : 16;
  for (let k = 0; k < limbs; k++) {
    const f = k / (limbs - 1);
    const t0 = H.from[0] + (H.from[1] - H.from[0]) * f ** 0.9;
    const a = k * 2.399 + (r() - 0.5) * 0.6, out = V(Math.cos(a), 0, Math.sin(a)), sd0 = V(-out.z, 0, out.x);
    const yt = Math.min(0.95, t0 + (H.rise[0] + (H.rise[1] - H.rise[0]) * f) * (0.75 + 0.5 * r()));
    const from = at(t0);
    const reach = outline(yt) * lump(V(out.x, yt, out.z)) * (k % 3 === 2 ? 0.55 : 0.8 + r() * 0.24);
    const bend = (r() - 0.5) * 0.09;
    const L = (t: number) => from.clone().addScaledVector(out, reach * t ** H.arch * 0.75 + reach * 0.25 * t)
      .add(V(0, (yt - t0) * Math.sin(t * 1.8) * 1.02, 0)).addScaledVector(sd0, bend * Math.sin(t * 3.6) + 0.006 * Math.sin(t * 11 + k));
    bough(L, (k < 7 ? 0.0125 : 0.0085) * (1 - f * 0.35), reach, k, sd0, full ? 9 : 5);
  }
  return b.build();
}

/** A young beech or hazel, about 1 unit tall: a few thin stems with leaves to the ground. */
export function saplingGeometry(seed: number): THREE.BufferGeometry {
  const b = new Builder(), r = rng(seed);
  for (let k = 0; k < 5; k++) {
    const a = k * 1.257 + r(), tip = V(Math.cos(a) * (0.2 + r() * 0.25), 0.6 + r() * 0.4, Math.sin(a) * (0.2 + r() * 0.25));
    b.limb(V(0, -0.05, 0), tip, 0.009, 0.003, 3, REGIONS.barkLight, 0.7, 1);
    for (let j = 0; j < 7; j++) {
      const p = tip.clone().multiplyScalar(0.28 + 0.12 * j), la = a + (j % 2 ? 1 : -1) * (0.5 + r());
      spray(b, p, V(Math.cos(la), 0.15 + r() * 0.4, Math.sin(la)).normalize(), 0.22 + r() * 0.1, 0.13, (r() - 0.5) * 1.2, 0.3, REGIONS.leaves, V(Math.cos(la) * 0.5, 0.85, Math.sin(la) * 0.5).normalize(), 0.5 + 0.06 * j, 0.65 + 0.05 * j, 1, 0.2);
    }
  }
  return b.build();
}

/** Drop or dissolve instances at the hero zone's edge: `inside` keeps the trees within it, else those beyond. */
function zoneCut(shader: { uniforms: Record<string, { value: unknown }>; vertexShader: string; fragmentShader: string }, inside: boolean, fade = FADE) {
  shader.uniforms.uHeroZone = heroZone;
  shader.vertexShader = shader.vertexShader
    .replace('#include <common>', '#include <common>\nuniform vec3 uHeroZone;\nvarying float vZone;')
    .replace(/}\s*$/, `
  float zd = length(instanceMatrix[3].xz - uHeroZone.xy);
  vZone = uHeroZone.z < 1.0 ? ${inside ? '0.0' : '1.0'} : ${inside ? '1.0 - ' : ''}smoothstep(uHeroZone.z - ${fade.toFixed(1)}, uHeroZone.z, zd);
  // outside its zone the whole instance folds into a point off screen
  if (vZone <= 0.0) gl_Position = vec4(2.0, 2.0, 0.5, 1.0);
}`);
  shader.fragmentShader = shader.fragmentShader
    .replace('#include <common>', '#include <common>\nvarying float vZone;')
    .replace('#include <alphatest_fragment>', `#include <alphatest_fragment>
{
  float ign = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715))));
  if (vZone < 1.0 && ${inside ? 'ign > vZone' : '1.0 - ign > vZone'}) discard;
}`);
}

/**
 * Leaves let light through: the sun lights a leaf from both sides, softer behind, and glows through when we look
 * towards it. Inside the direct-light term, so shadows (terrain, crowns, clouds) dim it like everything else.
 */
const LEAF_LIGHT = /* glsl */ `
void RE_Direct_Leaf(const in IncidentLight directLight, const in vec3 geometryPosition, const in vec3 geometryNormal, const in vec3 geometryViewDir, const in vec3 geometryClearcoatNormal, const in LambertMaterial material, inout ReflectedLight reflectedLight) {
  float nl = dot(geometryNormal, directLight.direction);
  if (vMapUv.y < 0.5) {
    reflectedLight.directDiffuse += saturate(nl) * directLight.color * BRDF_Lambert(material.diffuseColor);
    return;
  }
  float broad = step(0.5, vMapUv.x);
#ifdef PARK_LEAF
  float front = clamp((nl + 0.6) / 1.6, 0.0, 1.0);
#else
  float front = clamp((nl + 0.35) / 1.35, 0.0, 1.0);
#endif
  float through = pow(clamp(dot(-geometryViewDir, directLight.direction), 0.0, 1.0), 3.0);
  // chlorophyll and carotene: transmitted light is more saturated than reflected light
  vec3 tint = material.diffuseColor;
  vec3 deep = tint * tint / max(max(tint.r, max(tint.g, tint.b)), 1e-3);
#ifdef PARK_LEAF
  float amount = 0.85 + 2.6 * through;
#else
  float amount = mix(0.16, 0.5, broad) + mix(0.5, 2.1, broad) * through;
#endif
  float pure = 0.6;
#ifdef PARK_LEAF
  // a maple's red went neon with the gold's glow: red leaves pass less light and keep their brown
  float gold = smoothstep(0.15, 0.5, tint.g / max(tint.r, 1e-3));
  pure *= gold;
  amount *= mix(0.55, 1.0, gold);
#endif
  reflectedLight.directDiffuse += directLight.color * (front * BRDF_Lambert(tint) + amount * BRDF_Lambert(mix(tint, deep, pure)));
}
#undef RE_Direct
#define RE_Direct RE_Direct_Leaf
`;

/**
 * The park's trees: the crown's colour stays off the bark, planes get their flaking cream and olive patches, elms and
 * oaks a grey-brown, and a share of the sun reaches leaves in the crown's own shade (thin autumn crowns glow).
 */
function parkLeaves(shader: { vertexShader: string; fragmentShader: string }) {
  shader.vertexShader = shader.vertexShader.replace('#include <color_vertex>', '#include <color_vertex>\nif (uv.y < 0.5) vColor.rgb = color;');
  shader.fragmentShader = '#define PARK_LEAF\n' + shader.fragmentShader
    .replace('#include <color_fragment>', `#include <color_fragment>
if (vMapUv.y < 0.5) {
  float grain = dot(texture2D(map, vMapUv).rgb, vec3(0.3, 0.6, 0.1));
  if (vMapUv.x > 0.25) {
    vec3 q = vAtmoWorld * vec3(5.0, 2.4, 5.0);
    float a = sin(q.x + 1.7 * sin(q.y * 0.9 + q.z)) * sin(q.y + 1.5 * sin(q.z * 1.1)) + 0.45 * sin(q.z * 2.3 + q.y * 1.9) * sin(q.x * 2.1 - q.y * 1.3);
    vec3 bark = mix(vec3(0.21, 0.19, 0.11), vec3(0.29, 0.26, 0.18), smoothstep(-0.35, -0.1, a));
    bark = mix(bark, vec3(0.44, 0.39, 0.26), smoothstep(0.14, 0.34, a));
    diffuseColor.rgb = bark * (0.75 + 2.4 * grain) * (vColor.r / 2.5);
  } else {
    diffuseColor.rgb = vec3(0.92, 0.85, 0.76) * (0.025 + 0.75 * grain) * vColor.r;
  }
}`)
    .replace('#include <lights_fragment_end>', `#include <lights_fragment_end>
#if NUM_DIR_LIGHTS > 0
if (vMapUv.y > 0.5) {
  float back = pow(clamp(dot(-geometryViewDir, directionalLights[0].direction), 0.0, 1.0), 2.0);
  reflectedLight.indirectDiffuse += directionalLights[0].color * material.diffuseColor * (0.08 + 0.3 * back);
  reflectedLight.indirectDiffuse *= 1.2;
}
#endif`);
}

export function leafMaterial(map: THREE.Texture, zone: 'inside' | 'outside' | 'none', key: string, vertexColors = true, park = false): THREE.MeshLambertMaterial {
  const mat = preserveCoverage(
    patchMaterial(new THREE.MeshLambertMaterial({ map, alphaTest: 0.5, side: THREE.DoubleSide, vertexColors }), { key: `${key}:${zone}${park ? ':park' : ''}`, wind: true }),
    2048, 0.24,
  );
  mat.alphaToCoverage = true;
  const prev = mat.onBeforeCompile;
  mat.onBeforeCompile = (shader, renderer) => {
    prev.call(mat, shader, renderer);
    // leaves tremble on their own, faster than the crown sways
    shader.vertexShader = shader.vertexShader.replace('atmoWp = modelMatrix * atmoWp;', `atmoWp = modelMatrix * atmoWp;
if (uv.y > 0.5) {
  float fl = uTime * 2.6 + dot(atmoWp.xyz, vec3(2.1, 1.7, 2.7));
  atmoWp.xyz += vec3(sin(fl), 0.7 * sin(fl * 1.31 + 1.0), cos(fl * 0.87)) * 0.018;
}`);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <lights_lambert_pars_fragment>', `#include <lights_lambert_pars_fragment>\n${LEAF_LIGHT}`)
      // the crown's normal on both sides of a card
      .replace('#include <normal_fragment_begin>', '#include <normal_fragment_begin>\nnormal = normalize(vNormal);');
    // MSAA extrapolates varyings at the rim of sub-pixel cards (see heroGround.ts)
    shader.fragmentShader = shader.fragmentShader.replace('#include <color_fragment>', '#include <color_fragment>\ndiffuseColor.rgb = clamp(diffuseColor.rgb, 0.0, 1.5);');
    if (park) parkLeaves(shader);
    if (zone !== 'none') zoneCut(shader, zone === 'inside', park ? PARK_FADE : FADE);
  };
  return mat;
}

export function leafDepthMaterial(map: THREE.Texture, zone: 'inside' | 'outside', park = false): THREE.MeshDepthMaterial {
  const mat = new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking, map, alphaTest: 0.4 });
  mat.onBeforeCompile = (shader) => zoneCut(shader, zone === 'inside', park ? PARK_FADE : FADE);
  mat.customProgramCacheKey = () => `herodepth:${zone}${park ? ':park' : ''}`;
  return mat;
}

const STRIDE = 9;
const CELL = 40;

/** The full trees around the camera, picked from all trees of the route whenever it has moved a few metres. */
export class HeroTrees {
  readonly meshes: THREE.InstancedMesh[] = [];
  private cells = new Map<string, { kind: number; data: number[] }[]>();
  private at = new THREE.Vector2(1e9, 1e9);

  private radius: number;
  /** With `lean` models: one per kind, drawn only into the shadow map, for every tree of the zone. */
  private shadows: THREE.InstancedMesh[] = [];
  private kindOf: number[] = [];
  private dir = new THREE.Vector2();

  /** `kinds`: per kind the variants of its model; `trees`: per kind x, y, z, width, height, rotation, r, g, b … */
  constructor(kinds: THREE.BufferGeometry[][], trees: number[][][], map: THREE.Texture, park = false, radius = HERO_R, lean?: THREE.BufferGeometry[]) {
    this.radius = radius;
    const mat = leafMaterial(map, 'inside', 'hero', true, park);
    const depth = leafDepthMaterial(map, 'inside', park);
    const offset: number[] = [];
    let n = 0;
    for (const variants of kinds) {
      offset.push(n);
      n += variants.length;
      for (const g of variants) {
        const m = new THREE.InstancedMesh(g, mat, 700);
        m.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(700 * 3), 3);
        m.count = 0;
        m.castShadow = !lean;
        m.receiveShadow = true;
        m.customDepthMaterial = depth;
        m.frustumCulled = false;
        this.kindOf.push(offset.length - 1);
        this.meshes.push(m);
      }
    }
    // A full tree is thousands of triangles and was drawn twice, once for its shadow. The middle model has the same
    // shape in a tenth of them: it casts instead, and the full ones can then be left out behind the camera.
    for (const g of lean ?? []) {
      const m = new THREE.InstancedMesh(g, mat, 1000);
      m.castShadow = true;
      m.customDepthMaterial = depth;
      m.frustumCulled = false;
      // (the colour attribute only keeps the shared material from recompiling between the two kinds of mesh)
      m.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(1000 * 3), 3);
      // nothing in the colour pass
      m.count = 0;
      m.userData.n = 0;
      m.onBeforeShadow = () => { m.count = m.userData.n; };
      m.onAfterShadow = () => { m.count = 0; };
      this.shadows.push(m);
      this.meshes.push(m);
    }
    trees.forEach((lists, kind) => {
      for (const arr of lists) {
        for (let k = 0; k < arr.length; k += STRIDE) {
          const key = `${Math.floor(arr[k] / CELL)},${Math.floor(arr[k + 2] / CELL)}`;
          let l = this.cells.get(key);
          if (!l) this.cells.set(key, (l = []));
          const v = Math.floor(((arr[k + 5] * 7.13) % 1) * kinds[kind].length);
          l.push({ kind: offset[kind] + v, data: arr.slice(k, k + STRIDE) });
        }
      }
    });
  }

  update(cam: THREE.Vector3, look?: THREE.Vector3) {
    heroZone.value.set(cam.x, cam.z, this.radius);
    // looking down steeply, everything round the camera can be in view
    const flat = look && this.shadows.length ? Math.hypot(look.x, look.z) : 0;
    const dx = flat > 0.7 ? look!.x / flat : 0, dz = flat > 0.7 ? look!.z / flat : 0;
    const turned = Math.abs(dx - this.dir.x) + Math.abs(dz - this.dir.y) > 0.12;
    if (!turned && Math.hypot(cam.x - this.at.x, cam.z - this.at.y) < (this.shadows.length ? 3 : 5)) return;
    this.at.set(cam.x, cam.z);
    this.dir.set(dx, dz);
    for (const m of this.meshes) m.count = 0;
    for (const m of this.shadows) m.userData.n = 0;
    const mat = new THREE.Matrix4(), q = new THREE.Quaternion(), pos = V(), scl = V();
    const R = this.radius + 6;
    for (let cx = Math.floor((cam.x - R) / CELL); cx <= Math.floor((cam.x + R) / CELL); cx++) {
      for (let cz = Math.floor((cam.z - R) / CELL); cz <= Math.floor((cam.z + R) / CELL); cz++) {
        for (const { kind, data: d } of this.cells.get(`${cx},${cz}`) ?? []) {
          const m = this.meshes[kind];
          const rx = d[0] - cam.x, rz = d[2] - cam.z, dist = Math.hypot(rx, rz);
          if (dist > R) continue;
          mat.compose(pos.set(d[0], d[1], d[2]), q.setFromAxisAngle(UP, d[5]), scl.set(d[3], d[4], d[3]));
          const s = this.shadows[this.kindOf[kind]];
          if (s && s.userData.n < 1000) mat.toArray(s.instanceMatrix.array, s.userData.n++ * 16);
          // behind the camera or far to the side (60 degrees and a crown's width): shadow only
          if (s && flat > 0.7 && dist > 12 && rx * dx + rz * dz < dist * 0.5 - 5) continue;
          if (m.count >= 700) continue;
          mat.toArray(m.instanceMatrix.array, m.count * 16);
          m.instanceColor!.array.set([d[6], d[7], d[8]], m.count * 3);
          m.count++;
        }
      }
    }
    for (const m of this.meshes) {
      m.instanceMatrix.needsUpdate = true;
      if (m.instanceColor) m.instanceColor.needsUpdate = true;
    }
  }
}
