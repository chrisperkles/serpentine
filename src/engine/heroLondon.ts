// London's showpiece trees (biome.heroTrees with londonTrees): planes, limes, horse chestnuts and oaks built limb by
// limb with twig-sized cards from /textures/foliage-hero.png. Same machinery as heroTrees.ts (HeroTrees, leafMaterial,
// heroZone); the builders are separate so London's habits can be tuned without touching Central Park's.

import * as THREE from 'three';
import { Builder, REGIONS, rng, UP, type Region, type RGB } from './treeModels.ts';
import type { LondonKind } from './londonTrees.ts';

const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);

interface Habit {
  /** Bole radius at the foot and top of the leader, both in heights. */
  trunk: number;
  top: number;
  /** Limbs leave the bole between these heights and climb by `rise` (lowest, highest). */
  from: [number, number];
  rise: [number, number];
  /** Crown: half width, centre height, half height. */
  rx: number;
  cy: number;
  ry: number;
  arch: number;
  hang: number;
  lean: number;
  reg: Region;
  bark: RGB;
  /** London plane: the bark flakes off in cream, olive and grey plates. */
  mottled?: boolean;
  /** Leaf spray length (full tree). */
  leaf: number;
  /** Horse chestnut: sprays stand in drooping whorls, like its hand-shaped leaves. */
  whorl?: boolean;
}

const PLANE: Habit = { trunk: 0.018, top: 0.82, from: [0.27, 0.78], rise: [0.2, 0.13], rx: 0.43, cy: 0.63, ry: 0.36, arch: 1.25, hang: -0.12, lean: 0.012, reg: REGIONS.barkLight, bark: [2.3, 2.15, 1.6], mottled: true, leaf: 0.062 };
const LIME: Habit = { trunk: 0.015, top: 0.9, from: [0.2, 0.8], rise: [0.22, 0.12], rx: 0.37, cy: 0.58, ry: 0.41, arch: 1.15, hang: -0.3, lean: 0.01, reg: REGIONS.barkDark, bark: [0.8, 0.76, 0.7], leaf: 0.055 };

const HABITS: Record<LondonKind, Habit> = {
  spruceF: PLANE,
  spruceO: LIME,
  beechF: { trunk: 0.02, top: 0.74, from: [0.22, 0.68], rise: [0.2, 0.2], rx: 0.42, cy: 0.58, ry: 0.4, arch: 1.15, hang: -0.35, lean: 0.015, reg: REGIONS.barkDark, bark: [0.78, 0.68, 0.6], leaf: 0.068, whorl: true },
  beechO: { trunk: 0.021, top: 0.7, from: [0.2, 0.68], rise: [0.15, 0.22], rx: 0.44, cy: 0.57, ry: 0.4, arch: 1.05, hang: 0.05, lean: 0.02, reg: REGIONS.barkDark, bark: [0.88, 0.82, 0.74], leaf: 0.06 },
  extraA: { ...PLANE, from: [0.25, 0.74], rise: [0.24, 0.16], rx: 0.45, cy: 0.61, ry: 0.37, lean: 0.06, arch: 1.4 },
  extraB: { ...LIME, rx: 0.33, from: [0.18, 0.84], cy: 0.57, ry: 0.42 },
};

function noise(x: number, y: number): number {
  const h = Math.sin(x * 12.9898 + y * 78.233) * 43758.5453;
  return h - Math.floor(h);
}

/** Smooth value noise that wraps every `wrap` units of x, so plates close round the bole. */
function blob(x: number, y: number, wrap: number): number {
  const i = Math.floor(x), j = Math.floor(y);
  const u = x - i, v = y - j;
  const at = (a: number, b: number) => noise((a % wrap) + 1.3, b);
  const top = at(i, j) + (at(i + 1, j) - at(i, j)) * u, low = at(i, j + 1) + (at(i + 1, j + 1) - at(i, j + 1)) * u;
  return top + (low - top) * v;
}

/**
 * Bark along a bole or limb. Plane bark is coloured per facet: each ring and segment takes the colour of the plate it
 * falls in, so the plates have hard edges like the flaking outer bark.
 */
function barkTube(b: Builder, pts: THREE.Vector3[], radii: number[], seg: number, H: Habit, shade: number, rows: number, flare = 0) {
  const P: THREE.Vector3[] = [], R: number[] = [];
  for (let i = 0; i + 1 < pts.length; i++) {
    for (let k = 0; k < rows; k++) {
      P.push(pts[i].clone().lerp(pts[i + 1], k / rows));
      R.push(radii[i] + (radii[i + 1] - radii[i]) * (k / rows));
    }
  }
  P.push(pts[pts.length - 1]);
  R.push(radii[radii.length - 1]);
  const fr: [THREE.Vector3, THREE.Vector3][] = [];
  let x: THREE.Vector3 | undefined;
  for (let i = 0; i < P.length; i++) {
    const t = P[Math.min(i + 1, P.length - 1)].clone().sub(P[Math.max(i - 1, 0)]).normalize();
    x = x ? x.clone().addScaledVector(t, -x.dot(t)).normalize() : V().crossVectors(Math.abs(t.y) > 0.9 ? V(1, 0, 0) : UP, t).normalize();
    fr.push([x, V().crossVectors(t, x)]);
  }
  const dir = (i: number, k: number) => {
    const a = (k / seg) * Math.PI * 2;
    return fr[i][0].clone().multiplyScalar(Math.cos(a)).addScaledVector(fr[i][1], Math.sin(a));
  };
  const rad = (i: number, k: number) => R[i] * (1 + (P[i].y < 0.045 ? flare * (1 - Math.max(0, P[i].y) / 0.045) * (0.6 + 0.4 * Math.cos(((k % seg) / seg) * Math.PI * 8)) : 0));
  const reg = H.reg, w = reg.u1 - reg.u0;
  /** The colour at one vertex; blended across the facets, so a plane's plates have ragged, soft edges. */
  const tone = (i: number, k: number): RGB => {
    let c = H.bark;
    if (H.mottled) {
      // irregular plates: two octaves of smooth noise round the bole and up it, cut into four tones
      const u = k / seg, y = P[i].y * 34;
      const n = blob(u * 6, y, 6) * 0.66 + blob(u * 14, y * 2.4, 14) * 0.34;
      c = n > 0.62 ? [3.4, 3.05, 2.2] : n > 0.5 ? [2.3, 2.2, 1.45] : n > 0.37 ? [1.6, 1.6, 1.3] : [0.95, 0.9, 0.62];
    }
    return [c[0] * shade, c[1] * shade, c[2] * shade];
  };
  for (let i = 0; i + 1 < P.length; i++) {
    // the texture runs on over the rows of one limb piece, mirrored piece by piece (squeezed into each row it banded)
    const j = i % rows, back = Math.floor(i / rows) % 2 === 1;
    const v: [number, number] = back ? [1 - j / rows, 1 - (j + 1) / rows] : [j / rows, (j + 1) / rows];
    for (let k = 0; k < seg; k++) {
      const o = [dir(i, k), dir(i, k + 1), dir(i + 1, k + 1), dir(i + 1, k)];
      const p = [
        P[i].clone().addScaledVector(o[0], rad(i, k)), P[i].clone().addScaledVector(o[1], rad(i, k + 1)),
        P[i + 1].clone().addScaledVector(o[2], rad(i + 1, k + 1)), P[i + 1].clone().addScaledVector(o[3], rad(i + 1, k)),
      ];
      b.quadC(p, o, { ...reg, u0: reg.u0 + (w * k) / seg, u1: reg.u0 + (w * (k + 1)) / seg }, [tone(i, k), tone(i, k + 1), tone(i + 1, k + 1), tone(i + 1, k)], false, v);
    }
  }
}

/** A folded, drooping card of twigs from `at` along `dir` (see heroTrees.ts). */
function spray(b: Builder, at: THREE.Vector3, dir: THREE.Vector3, len: number, wid: number, roll: number, sag: number, n: THREE.Vector3, ao0: number, ao1: number, bends: number) {
  const reg = REGIONS.leaves;
  const side = V().crossVectors(dir, UP).normalize();
  if (side.lengthSq() < 0.5) side.set(1, 0, 0);
  const up = V().crossVectors(side, dir).normalize();
  const s = side.clone().multiplyScalar(Math.cos(roll)).addScaledVector(up, Math.sin(roll));
  const f = V().crossVectors(s, dir).normalize();
  const P = (t: number, v: number) => {
    const p = at.clone().addScaledVector(dir, len * t).addScaledVector(s, v * wid).addScaledVector(f, -Math.abs(v) * wid * 0.18);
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

function londonTree(H: Habit, seed: number, full: boolean): THREE.BufferGeometry {
  const b = new Builder(), r = rng(seed), rx = H.rx;
  const wob = r() * 6, la = r() * 6.283;
  const at = (t: number) => V(
    (Math.sin(t * 5 + wob) - Math.sin(wob)) * 0.01 + Math.cos(la) * H.lean * t * t,
    t,
    (Math.cos(t * 4.1 + wob) - Math.cos(wob)) * 0.01 + Math.sin(la) * H.lean * t * t,
  );
  const rings = full ? 10 : 4, pts: THREE.Vector3[] = [], rad: number[] = [];
  for (let i = 0; i <= rings; i++) {
    const t = i === 0 ? -0.03 : (i / rings) * H.top;
    pts.push(at(t));
    rad.push(H.trunk * (t < H.from[0] ? 1 - 0.22 * (Math.max(0, t) / H.from[0]) : 0.78 * (1 - (t - H.from[0]) / (H.top - H.from[0])) ** 0.8) + 0.0012);
  }
  barkTube(b, pts, rad, full ? (H.mottled ? 12 : 9) : 6, H, 1, full && H.mottled ? 5 : 1, full ? 0.7 : 0.2);
  const lump = (p: THREE.Vector3) => 0.88 + 0.15 * Math.sin(Math.atan2(p.z, p.x) * 3 + seed) * Math.cos(p.y * 9 + seed);
  const outline = (y: number) => rx * Math.sqrt(Math.max(0.05, 1 - ((y - H.cy) / H.ry) ** 2));
  const leaf = (p: THREE.Vector3, d: THREE.Vector3, l: number, roll: number, bends = 1) => {
    const e = V(p.x / rx, (p.y - H.cy) / H.ry, p.z / rx), k = Math.min(1, e.length());
    const ao = 0.4 + 0.6 * k * k * (0.78 + 0.22 * Math.min(1, Math.max(0, e.y + 0.6)));
    const n = e.setY(e.y + 0.45).normalize();
    spray(b, p, d, l, l * 0.56, roll, 0.2, n, ao * 0.85, ao, bends);
  };
  // an avenue puts fifty of these within the hero zone: about two thirds of Central Park's triangles a tree
  const limbs = full ? 21 : 16;
  for (let k = 0; k < limbs; k++) {
    const f = k / (limbs - 1);
    const t0 = H.from[0] + (H.from[1] - H.from[0]) * f ** 0.9;
    const a = k * 2.399 + (r() - 0.5) * 0.6, out = V(Math.cos(a), 0, Math.sin(a)), sd = V(-out.z, 0, out.x);
    const yt = Math.min(0.95, t0 + (H.rise[0] + (H.rise[1] - H.rise[0]) * f) * (0.75 + 0.5 * r()));
    const from = at(t0);
    const reach = outline(yt) * lump(V(out.x, yt, out.z)) * (k % 3 === 2 ? 0.55 : 0.8 + r() * 0.24);
    const bend = (r() - 0.5) * 0.09;
    const L = (t: number) => from.clone().addScaledVector(out, reach * t ** H.arch * 0.75 + reach * 0.25 * t)
      .add(V(0, (yt - t0) * Math.sin(t * 1.8) * 1.02, 0)).addScaledVector(sd, bend * Math.sin(t * 3.6) + 0.006 * Math.sin(t * 11 + k));
    const w0 = (k < 7 ? 0.011 : 0.0078) * (1 - f * 0.35);
    barkTube(b, [0, 0.25, 0.5, 0.75, 1].map(L), [w0, w0 * 0.78, w0 * 0.52, w0 * 0.3, w0 * 0.1], full ? 5 : 3, H, 0.85, 1);
    const subs = full ? 8 : 5;
    for (let s = 0; s < subs; s++) {
      const t = 0.3 + (0.68 * (s + r() * 0.6)) / subs, p = L(t);
      const fw = L(Math.min(1, t + 0.1)).sub(p).setY(0).normalize();
      const d = fw.multiplyScalar(0.7).addScaledVector(sd, s % 2 ? 0.95 : -0.95).add(V(0, H.hang + r() * 1.2, 0)).normalize();
      const l = (0.05 + reach * (0.46 - 0.2 * t)) * (0.75 + r() * 0.5), q = p.clone().addScaledVector(d, l);
      if (full) b.limb(p, q, w0 * 0.3, w0 * 0.07, 3, H.reg, 0.8, 0.9);
      const leaves = full ? 5 : 2;
      for (let e = 0; e < leaves; e++) {
        const c = p.clone().lerp(q, 0.25 + (0.75 * (e + r() * 0.5)) / leaves);
        const turn = H.whorl
          ? e * 1.257 + s
          : Math.atan2(d.z, d.x) + (e % 2 ? 1 : -1) * (0.35 + r() * 0.75);
        const lift = H.whorl ? -0.45 + r() * 0.5 : (r() - 0.5) * 1.4 + H.hang * 0.6;
        leaf(c, V(Math.cos(turn), lift, Math.sin(turn)).normalize(), full ? H.leaf * 0.95 + r() * 0.03 : 0.13 + r() * 0.05, H.whorl ? (r() - 0.5) * 0.8 : (r() - 0.5) * 2.4);
      }
    }
    leaf(L(0.88), L(1).sub(L(0.82)).normalize(), full ? 0.085 : 0.14, (r() - 0.5) * 0.8);
  }
  // the outer foliage: tiers of flat sprays over the whole dome, so the crown closes instead of ending in one tuft
  // per limb. One bend each: they are many and read by their outline
  const outer = full ? 460 : 130;
  for (let k = 0; k < outer; k++) {
    const a = k * 2.399 + r() * 0.5;
    const tier = Math.round((-0.8 + 1.76 * ((k * 0.618) % 1)) * 4.5) / 4.5;
    const e = THREE.MathUtils.clamp(tier + (r() - 0.5) * 0.12, -0.85, 0.98);
    const c = Math.sqrt(1 - e * e), out = V(Math.cos(a), 0, Math.sin(a));
    const y = H.cy + H.ry * e;
    const reach = rx * c * lump(V(out.x, y, out.z)) * (0.62 + 0.34 * Math.sqrt(r()));
    const p = at(Math.min(y, H.top)).setY(y).addScaledVector(out, reach);
    const turn = a + (r() - 0.5) * 1.8;
    leaf(p, V(Math.cos(turn), (r() - 0.55) * 0.8 + H.hang * 0.4, Math.sin(turn)).normalize(), full ? 0.058 + r() * 0.036 : 0.13 + r() * 0.05, (r() - 0.5) * 2.2);
  }
  // the top of the leader
  for (let k = 0; k < (full ? 8 : 4); k++) {
    const a = k * 2.399, s = 0.045 * Math.sqrt(k / 5);
    leaf(at(H.top - 0.03 + r() * 0.09).add(V(Math.cos(a) * s, 0, Math.sin(a) * s)), V(Math.cos(a) * 0.75, 0.6, Math.sin(a) * 0.75).normalize(), full ? 0.075 : 0.13, r() - 0.5);
  }
  return b.build();
}

/**
 * Light through the leaves, for London's materials only: a share of the sun reaches leaves in the crown's own shade
 * and glows towards a low sun, and the leaf tint stays off the bark.
 */
export function londonLeaves(mat: THREE.Material): void {
  const prev = mat.onBeforeCompile, key = mat.customProgramCacheKey();
  mat.onBeforeCompile = (shader, renderer) => {
    prev.call(mat, shader, renderer);
    shader.vertexShader = shader.vertexShader.replace('#include <color_vertex>', '#include <color_vertex>\nif (uv.y < 0.5) vColor.rgb = color * vec3(0.48, 0.4, 0.26);');
    shader.fragmentShader = shader.fragmentShader.replace('#include <lights_fragment_end>', `#include <lights_fragment_end>
#if NUM_DIR_LIGHTS > 0
if (vMapUv.y > 0.5) {
  float back = pow(clamp(dot(-geometryViewDir, directionalLights[0].direction), 0.0, 1.0), 2.0);
  reflectedLight.indirectDiffuse += directionalLights[0].color * material.diffuseColor * (0.07 + 0.28 * back);
  reflectedLight.indirectDiffuse *= 1.25;
}
#endif`);
  };
  mat.customProgramCacheKey = () => `${key}:london`;
}

/** The six London crowns in Vegetation's slot order (see londonKind): plane, lime, chestnut, oak, plane, lime. */
export function londonHeroModels(full: boolean): Record<LondonKind, THREE.BufferGeometry> {
  return {
    spruceF: londonTree(HABITS.spruceF, 7, full),
    spruceO: londonTree(HABITS.spruceO, 11, full),
    beechF: londonTree(HABITS.beechF, 3, full),
    beechO: londonTree(HABITS.beechO, 19, full),
    extraA: londonTree(HABITS.extraA, 41, full),
    extraB: londonTree(HABITS.extraB, 29, full),
  };
}
