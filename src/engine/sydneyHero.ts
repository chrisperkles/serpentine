// The showpiece trees of Sydney's roadsides (biome.sydneyHero): the Norfolk Island pine with its tiers, spotted and
// scribbly gums with hanging leaves on smooth mottled trunks, the angophora, and the Moreton Bay fig with its
// buttresses and dome. Leaf sprigs and bark come from public/textures/foliage-sydney.png. The full and the
// middle-distance tree share one skeleton. Model space as in treeModels.ts: height 1, base at the origin.

import * as THREE from 'three';
import { barkTube, spray } from './heroTrees.ts';
import { Builder, REGIONS, rng, UP, type Region, type RGB } from './treeModels.ts';

const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);

/** The sprigs in the needle quarter of the atlas (scripts/bake-sydney-atlas.py). */
const [GUM, GUM_BLUE, FIG, NORFOLK]: Region[] = [0, 1, 2, 3].map((i) => ({
  u0: (i % 2) * 0.25, u1: (i % 2) * 0.25 + 0.25, v0: 0.5 + Math.floor(i / 2) * 0.25, v1: 0.75 + Math.floor(i / 2) * 0.25,
}));

export type SydneyHeroKind = 'norfolk' | 'gum' | 'angophora' | 'fig';

/** Vertex colours of the bark: the instance colour is the leaves' green, so these undo most of it. */
const tintOf = (base: RGB, seed: number) => (i: number): RGB => {
  const h = Math.sin(i * 91.7 + seed * 13.1) * 43758.5453, m = 0.82 + 0.3 * (h - Math.floor(h));
  return [base[0] * m, base[1] * m, base[2] * m];
};

/** Norfolk Island pine: a straight mast with whorls of level branches, tips lifted, in clear tiers that narrow evenly. */
function norfolk(b: Builder, r: () => number, full: boolean) {
  const bark = tintOf([1.3, 1.05, 1.75], 1);
  barkTube(b, [V(0, -0.04, 0), V(0, 0.06, 0), V(0, 0.4, 0), V(0, 0.75, 0), V(0, 0.985, 0)], [0.022, 0.017, 0.012, 0.007, 0.002], full ? 9 : 5, REGIONS.barkDark, bark, 0.3);
  const tiers = full ? 19 : 10, lo = 0.17 + r() * 0.08;
  for (let t = 0; t < tiers; t++) {
    const f = t / tiers, y = lo + (0.965 - lo) * f;
    const reach = 0.185 * (1 - f) ** 0.75 + 0.022;
    const n = 6, a0 = t * 0.9 + r();
    for (let k = 0; k < n; k++) {
      const a = a0 + (k / n) * 6.283 + (r() - 0.5) * 0.25, out = V(Math.cos(a), 0, Math.sin(a)), side = V(-out.z, 0, out.x);
      const L = reach * (0.85 + r() * 0.3);
      const at = (s: number) => V(0, y, 0).addScaledVector(out, L * s).add(V(0, L * (0.34 * s * s * s - 0.1 * s), 0));
      if (full) barkTube(b, [at(0), at(0.5), at(1)], [0.0042, 0.0026, 0.001], 3, REGIONS.barkDark, bark);
      const nrm = out.clone().multiplyScalar(0.55).add(V(0, 0.85, 0)).normalize();
      const ao = 0.62 + 0.38 * f + r() * 0.12;
      if (!full) {
        for (const roll of [0.15, 1.45]) spray(b, at(0.15), out.clone().add(V(0, 0.12, 0)).normalize(), L * 0.95, L * 0.3, roll, 0.04, NORFOLK, nrm, ao * 0.7, ao, 1, 0.3);
        continue;
      }
      // overlapping flat sprays along the branch, then the upturned tip
      const cards = Math.max(3, Math.round(L / 0.028));
      for (let c = 0; c < cards; c++) {
        const s = 0.22 + (0.72 * c) / cards, len = 0.028 + 0.3 * L * (1 - 0.4 * s);
        for (const sgn of [-1, 1]) {
          const d = out.clone().multiplyScalar(0.75).addScaledVector(side, sgn * (0.55 + r() * 0.3)).add(V(0, 0.1 + r() * 0.2, 0)).normalize();
          spray(b, at(s), d, len, len * 0.3, sgn * (0.15 + r() * 0.3), 0.05, NORFOLK, nrm, ao * 0.68, ao, 1, 0.3);
        }
      }
      spray(b, at(0.8), out.clone().add(V(0, 0.55, 0)).normalize(), L * 0.35 + 0.015, L * 0.11 + 0.006, 0.2, -0.04, NORFOLK, nrm, ao, ao, 1, 0.3);
    }
  }
  spray(b, V(0, 0.945, 0), V(0.02, 1, 0).normalize(), 0.065, 0.02, 0, 0, NORFOLK, V(0, 1, 0), 0.9, 1);
  spray(b, V(0, 0.945, 0), V(-0.02, 1, 0).normalize(), 0.065, 0.02, 1.57, 0, NORFOLK, V(0, 1, 0), 0.9, 1);
}

/** A clump of drooping sprigs around c. */
function hang(b: Builder, r: () => number, c: THREE.Vector3, R: number, crown: THREE.Vector3, reg: Region, full: boolean) {
  const count = full ? 30 : 7, size = full ? 1 : 2;
  for (let q = 0; q < count; q++) {
    const a = r() * 6.283, s = Math.sqrt(r()), lift = r() * 2 - 1;
    const p = c.clone().add(V(Math.cos(a) * s * R, lift * R * 0.55, Math.sin(a) * s * R));
    const d = V(Math.cos(a) * (0.25 + r() * 0.6), -0.45 - r() * 0.75, Math.sin(a) * (0.25 + r() * 0.6)).normalize();
    const n = p.clone().sub(crown).normalize().add(V(0, 0.7, 0)).normalize();
    const len = (0.06 + r() * 0.035) * size, ao = 0.66 + 0.34 * (lift + 1) / 2 + 0.1 * s;
    spray(b, p.addScaledVector(d, -len * 0.3), d, len, len * 0.42, (r() - 0.5) * 3, 0.1, reg, n, ao, ao * 0.9, 1, 0.3);
  }
}

/** Spotted and scribbly gums (`spread`: the angophora): a smooth trunk, ascending crooked limbs, an open crown with sky
 *  between hanging clumps. Crown radius ~0.3 (angophora 0.46). */
function gum(b: Builder, r: () => number, seed: number, spread: boolean, full: boolean) {
  const bark = tintOf(spread ? [1.45, 1.34, 1.4] : [1.55, 1.46, 1.48], seed);
  const fork = spread ? 0.2 + r() * 0.08 : 0.4 + r() * 0.14;
  const lean = V((r() - 0.5) * 0.09, 0, (r() - 0.5) * 0.09), tw = r() * 6;
  const tube = (pts: THREE.Vector3[], rad: number[], seg: number, flare = 0) =>
    barkTube(b, pts, rad, full ? seg : Math.min(5, seg), REGIONS.barkLight, bark, flare);
  const trunk = [...Array(8)].map((_, i) => {
    const t = i / 7, k = spread ? 0.028 : 0.009;
    return V(lean.x * t * t + Math.sin(t * 4 + tw) * k * t, -0.04 + (fork + 0.04) * t, lean.z * t * t + Math.cos(t * 3 + tw) * k * t);
  });
  const girth = spread ? 0.03 : 0.022;
  tube(trunk, trunk.map((_, i) => girth * (1 - 0.34 * (i / 7))), 10, 0.55);
  const top = trunk[7], crown = V(lean.x, spread ? 0.55 : 0.72, lean.z);
  const clumps: { c: THREE.Vector3; R: number }[] = [];
  const nl = spread ? 5 : 4, a0 = r() * 6.283;
  for (let k = 0; k < nl; k++) {
    const a = a0 + (k / nl) * 6.283 + (r() - 0.5) * 0.7, out = V(Math.cos(a), 0, Math.sin(a)), side = V(-out.z, 0, out.x);
    const reach = spread ? 0.28 + r() * 0.15 : 0.11 + r() * 0.16;
    const rise = (spread ? 0.4 : 0.34) + r() * (spread ? 0.2 : 0.14);
    const wob = (r() < 0.5 ? 1 : -1) * (spread ? 0.09 : 0.035);
    const p1 = top.clone().addScaledVector(out, reach * 0.34).addScaledVector(side, wob).add(V(0, rise * 0.36, 0));
    const p2 = top.clone().addScaledVector(out, reach * 0.65).addScaledVector(side, -wob * 0.3).add(V(0, rise * 0.68, 0));
    const p3 = top.clone().addScaledVector(out, reach).add(V(0, rise, 0));
    tube([top, p1, p2, p3], [girth * 0.55, girth * 0.4, girth * 0.27, 0.003], 7);
    clumps.push({ c: p3.clone().add(V(0, 0.01, 0)), R: 0.1 + r() * 0.035 });
    for (const [from, s] of [[p1, 1], [p2, -1]] as const) {
      const e = from.clone().addScaledVector(side, s * (0.09 + r() * 0.08)).addScaledVector(out, 0.04 + r() * 0.08).add(V(0, 0.07 + r() * 0.09, 0));
      tube([from, from.clone().lerp(e, 0.5).add(V(0, 0.025, 0)), e], [girth * 0.22, girth * 0.15, 0.002], 5);
      clumps.push({ c: e, R: 0.075 + r() * 0.035 });
    }
  }
  clumps.push({ c: top.clone().add(V((r() - 0.5) * 0.09, (spread ? 0.55 : 0.42) + r() * 0.06, (r() - 0.5) * 0.09)), R: 0.11 });
  const reg = seed % 2 ? GUM : GUM_BLUE;
  for (const k of clumps) hang(b, r, k.c.setY(Math.min(k.c.y, 0.95)), k.R, crown, reg, full);
}

/** Moreton Bay fig: a short huge trunk on plank buttresses, limbs spreading low and level, a dense dark dome. */
function fig(b: Builder, r: () => number, full: boolean) {
  const bark = tintOf([1.25, 1.45, 2.3], 4);
  const tube = (pts: THREE.Vector3[], rad: number[], seg: number, flare = 0) =>
    barkTube(b, pts, rad, full ? seg : Math.min(5, seg), REGIONS.barkDark, bark, flare);
  tube([V(0, -0.05, 0), V(0, 0.02, 0), V(0.008, 0.1, 0), V(0, 0.2, 0.008), V(0, 0.3, 0)], [0.075, 0.058, 0.048, 0.046, 0.05], 12, 0.5);
  // roots running out over the ground
  for (let k = 0; k < 7; k++) {
    const a = k * 0.9 + r() * 0.5, out = V(Math.cos(a), 0, Math.sin(a)), L = 0.11 + r() * 0.09;
    tube([V(0, 0.13, 0).addScaledVector(out, 0.03), V(0, 0.028, 0).addScaledVector(out, 0.075), V(0, -0.006, 0).addScaledVector(out, L)], [0.018, 0.015, 0.004], 5);
  }
  const top = V(0, 0.27, 0), clumps: { c: THREE.Vector3; R: number }[] = [];
  const nl = 7, a0 = r() * 6.283;
  for (let k = 0; k < nl; k++) {
    const a = a0 + (k / nl) * 6.283 + (r() - 0.5) * 0.5, out = V(Math.cos(a), 0, Math.sin(a));
    const L = 0.3 + r() * 0.1;
    const at = (s: number) => top.clone().addScaledVector(out, L * s).add(V(0, 0.22 * s ** 0.8 + 0.02 * Math.sin(s * 7 + k), 0));
    tube([at(0), at(0.3), at(0.65), at(1)], [0.03, 0.021, 0.012, 0.004], 8);
    // an aerial root that reached the ground
    if (full && k % 3 === 0) {
      const p = at(0.55);
      tube([V(p.x, -0.02, p.z), V(p.x * 0.97, p.y * 0.5, p.z * 0.97), p], [0.009, 0.006, 0.008], 5);
    }
    clumps.push({ c: at(1).add(V(0, 0.09, 0)), R: 0.15 });
    clumps.push({ c: at(0.62).add(V(0, 0.19, 0)), R: 0.17 });
    clumps.push({ c: at(0.9).add(V(0, -0.01, 0)), R: 0.09 });
  }
  clumps.push({ c: V(0, 0.76, 0), R: 0.2 });
  for (const { c, R } of clumps) {
    const count = Math.round((full ? 62 : 9) * (R / 0.17) ** 1.6), size = full ? 1 : 2.1;
    for (let q = 0; q < count; q++) {
      const u = r() * 1.8 - 0.8, a = r() * 6.283, sq = Math.sqrt(Math.max(0, 1 - u * u));
      const dir = V(Math.cos(a) * sq, u, Math.sin(a) * sq);
      const p = c.clone().addScaledVector(dir, R * (0.55 + 0.45 * r()));
      p.y = Math.min(p.y, 0.96);
      const n = V(p.x / 0.47, (p.y - 0.55) / 0.34, p.z / 0.47).normalize().add(V(0, 0.45, 0)).normalize();
      // tangent to the clump, so the sprigs shingle its surface
      const d = V().crossVectors(dir, UP).normalize().multiplyScalar(r() - 0.5).add(V().crossVectors(dir, V(1, 0, 0)).multiplyScalar(r() - 0.5)).addScaledVector(dir, 0.3).normalize();
      const len = (0.062 + r() * 0.03) * size, ao = 0.5 + 0.55 * Math.min(1, Math.max(0, (p.y - 0.3) / 0.6));
      spray(b, p.addScaledVector(d, -len * 0.5), d, len, len * 0.45, (r() - 0.5) * 2.4, 0.08, FIG, n, ao, ao, 1, 0.25);
    }
  }
}

export function sydneyHero(kind: SydneyHeroKind, seed: number, full: boolean): THREE.BufferGeometry {
  const b = new Builder(), r = rng(seed * 101 + 3);
  if (kind === 'norfolk') norfolk(b, r, full);
  else if (kind === 'fig') fig(b, r, full);
  else gum(b, r, seed, kind === 'angophora', full);
  return b.build();
}
