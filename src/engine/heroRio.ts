// Rio's showpiece trees (heroTrees && rioTrees): coconut and imperial palms built frond by frond and leaflet by
// leaflet, tropical almonds with their flat tiers of leaf whorls. Atlas: public/textures/foliage-rio.png
// (scripts/bake-rio-atlas.py): `branch` is one leaflet, `leaves` a whorl of almond leaves. Model space as in
// treeModels.ts: height 1, base at the origin.

import * as THREE from 'three';
import { heroPark } from './heroTrees.ts';
import { forestGeometry } from './rioTrees.ts';
import { Builder, REGIONS, rng, UP, type RGB } from './treeModels.ts';

const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);

/** Bark tints are vertex colours; the material leaves the instance tint off the bark tiles. */
const flat = (c: RGB) => () => c;

interface Frond {
  from: THREE.Vector3; az: number;
  /** Elevation at the base and how far the rachis bends over along its length (radians). */
  rise: number; droop: number; len: number;
  /** Leaflets per side, their length and width, how far they hang, and the angle of a second row (imperial palm). */
  n: number; leaf: number; width: number; hang: number; plume: number;
  tint: RGB; rachis: RGB; bends: number;
}

/** A pinnate frond: the rachis as an arc under its own weight, leaflet blades hanging off both sides. */
function frond(b: Builder, f: Frond, r: () => number) {
  const out = V(Math.cos(f.az), 0, Math.sin(f.az)), side = V(-out.z, 0, out.x);
  const N = 8;
  const pts = [f.from.clone()];
  const twist = (r() - 0.5) * 0.25;
  for (let i = 1; i <= N; i++) {
    const t = i / N, e = f.rise - f.droop * t ** 1.4;
    pts.push(pts[i - 1].clone().addScaledVector(out, (Math.cos(e) * f.len) / N).addScaledVector(side, (twist * t * f.len) / N).add(V(0, (Math.sin(e) * f.len) / N, 0)));
  }
  const at = (t: number) => {
    const i = Math.min(N - 1, Math.floor(t * N));
    return pts[i].clone().lerp(pts[i + 1], t * N - i);
  };
  b.tube([0, 0.25, 0.5, 0.75, 1].map(at), [0.0045, 0.0032, 0.0022, 0.0013, 0.0004], 3, REGIONS.barkLight, flat(f.rachis));
  const reg = REGIONS.branch, uw = reg.u1 - reg.u0;
  for (let k = 0; k < f.n; k++) {
    const t = 0.1 + (0.9 * (k + 0.5)) / f.n;
    const tan = at(Math.min(1, t + 0.06)).sub(at(Math.max(0, t - 0.06))).normalize();
    const lat = V().crossVectors(tan, UP).normalize();
    const up = V().crossVectors(lat, tan).normalize();
    const size = f.leaf * (0.45 + 0.55 * Math.sin(Math.PI * Math.min(0.93, t * 0.92 + 0.05))) * (0.85 + r() * 0.3);
    for (const sd of [-1, 1]) {
      const from = at(t + (sd * 0.2) / f.n);
      const lift = f.plume * (k % 2 ? 1 : -1) * (0.6 + r() * 0.6);
      // out to the side, forwards towards the tip, then gravity
      const dir = lat.clone().multiplyScalar(sd).addScaledVector(tan, 0.5 + 0.8 * t * t).addScaledVector(up, lift - f.hang * (0.35 + r() * 0.3)).normalize();
      const nrm = up.clone().addScaledVector(lat, sd * 0.45).addScaledVector(out, 0.2).add(V(0, 0.5, 0)).normalize();
      const across = V().crossVectors(dir, nrm).normalize().multiplyScalar(f.width / 2);
      const spine = (u: number) => {
        const p = from.clone().addScaledVector(dir, size * u);
        p.y -= size * f.hang * u * u * 0.6;
        return p;
      };
      const ao = 0.6 + 0.4 * t, jit = 0.86 + r() * 0.3;
      const col = (u: number): RGB => [f.tint[0] * jit * ao * (0.85 + 0.2 * u), f.tint[1] * jit * ao * (0.85 + 0.2 * u), f.tint[2] * jit * ao];
      for (let s = 0; s < f.bends; s++) {
        const u0 = s / f.bends, u1 = (s + 1) / f.bends, a = spine(u0), c = spine(u1);
        b.quadC(
          [a.clone().sub(across), c.clone().sub(across), c.clone().add(across), a.clone().add(across)],
          [nrm, nrm, nrm, nrm], { ...reg, u0: reg.u0 + uw * u0, u1: reg.u0 + uw * u1 }, [col(u0), col(u1), col(u1), col(u0)],
        );
      }
    }
  }
}

/** A ringed palm trunk along a curve: every ring is a narrow dark leaf scar under a slightly swollen pale band. */
function palmTrunk(b: Builder, at: (t: number) => THREE.Vector3, radius: (t: number) => number, rings: number, seg: number, colour: RGB, scar: number, r: () => number) {
  const pts: THREE.Vector3[] = [], rad: number[] = [], col: RGB[] = [];
  for (let i = 0; i < rings; i++) {
    const t = i / rings, t1 = (i + 0.72) / rings, k = 0.85 + r() * 0.3;
    pts.push(at(t), at(t1));
    rad.push(radius(t) * 1.06, radius(t1) * 0.98);
    col.push([colour[0] * k, colour[1] * k, colour[2] * k], [colour[0] * scar, colour[1] * scar, colour[2] * scar]);
  }
  pts.push(at(1));
  rad.push(radius(1));
  col.push(colour);
  b.tube(pts, rad, seg, REGIONS.barkLight, (i) => col[i]);
}

/** Coconut palm: a leaning, curving trunk and a ragged crown of long fronds, the old ones hanging, with nuts below. */
export function heroCoconut(seed: number, full: boolean): THREE.BufferGeometry {
  const b = new Builder(), r = rng(seed * 31 + 7);
  const a = r() * 6.283, lean = 0.1 + r() * 0.13, top = 0.8;
  // out of the sand at a slant, then turning up
  const at = (t: number) => {
    const d = lean * Math.sin(t * 1.9) - 0.03 * Math.sin(t * 3.14);
    return V(Math.cos(a) * d, -0.04 + (top + 0.04) * t, Math.sin(a) * d);
  };
  palmTrunk(b, at, (t) => 0.0105 * (1 - 0.25 * t) + 0.014 * Math.max(0, 1 - t * 9) ** 2, full ? 34 : 8, full ? 9 : 5, [1.5, 1.32, 1.1], 0.55, r);
  const c = at(1);
  // the fibrous head and the bunch of nuts
  b.tube([c.clone().add(V(0, -0.025, 0)), c.clone().add(V(0, 0.01, 0)), c.clone().add(V(0, 0.055, 0))], [0.012, 0.022, 0.006], full ? 7 : 4, REGIONS.barkDark, flat([1.5, 1.15, 0.7]));
  if (full) {
    for (let k = 0; k < 9; k++) {
      const q = k * 2.4, p = c.clone().add(V(Math.cos(q) * (0.018 + r() * 0.012), -0.012 - r() * 0.03, Math.sin(q) * (0.018 + r() * 0.012)));
      const col: RGB = r() < 0.6 ? [0.75, 1.15, 0.3] : [1.7, 1.25, 0.35];
      b.tube([p.clone().add(V(0, 0.014, 0)), p.clone().add(V(0, 0.005, 0)), p.clone().add(V(0, -0.008, 0)), p.clone().add(V(0, -0.015, 0))], [0.002, 0.011, 0.01, 0.002], 6, REGIONS.barkLight, flat(col));
    }
  }
  const n = full ? 25 : 17;
  for (let k = 0; k < n; k++) {
    const age = (k + r() * 0.5) / n;
    const dead = full && k >= n - 2;
    frond(b, {
      from: c.clone().add(V(0, 0.03 - 0.04 * age, 0)), az: k * 2.39996 + (r() - 0.5) * 0.5,
      rise: dead ? -0.9 : 1.35 - 1.55 * age + (r() - 0.5) * 0.3, droop: dead ? 0.6 : 1.0 + 0.9 * Math.sin(age * 3) + r() * 0.3,
      len: (0.27 + 0.12 * Math.sin(Math.PI * (age * 0.8 + 0.15))) * (0.88 + r() * 0.24),
      n: full ? 36 : 12, leaf: 0.092, width: full ? 0.0085 : 0.021, hang: 0.55 + 0.6 * age, plume: 0.05,
      // vertex colour times the instance's green: young fronds yellow-green, dead ones tan
      tint: dead ? [2.5, 1.05, 0.55] : [1.04 - 0.28 * age, 0.96 - 0.14 * age, 0.9],
      rachis: dead ? [1.3, 0.9, 0.5] : [1.45, 1.55, 0.55], bends: full ? 2 : 1,
    }, r);
  }
  return b.build();
}

/** Imperial palm: a tall straight pale column with a low belly, a smooth green crownshaft and plumed fronds. */
export function heroImperial(seed: number, full: boolean): THREE.BufferGeometry {
  const b = new Builder(), r = rng(seed * 43 + 3);
  const at = (t: number) => V(0, -0.04 + 0.76 * t, 0);
  palmTrunk(b, at, (t) => 0.0092 + 0.0045 * Math.sin(Math.min(1, t * 1.7) * Math.PI) * (1 - t * 0.5) - 0.0022 * t + 0.008 * Math.max(0, 1 - t * 14) ** 2, full ? 42 : 7, full ? 12 : 6, [2.05, 2.0, 1.85], 0.82, r);
  const c = at(1);
  b.tube([c, c.clone().add(V(0, 0.03, 0)), c.clone().add(V(0, 0.09, 0)), c.clone().add(V(0, 0.125, 0))], [0.0095, 0.0105, 0.0072, 0.003], full ? 10 : 5, REGIONS.barkLight, (i) => [[0.62, 1.35, 0.42], [0.7, 1.45, 0.45], [0.9, 1.6, 0.55], [1.1, 1.7, 0.6]][i] as RGB);
  const crown = c.clone().add(V(0, 0.11, 0));
  const n = full ? 19 : 13;
  for (let k = 0; k < n; k++) {
    const age = (k + r() * 0.4) / n;
    frond(b, {
      from: crown.clone().add(V(0, -0.02 * age, 0)), az: k * 2.39996 + (r() - 0.5) * 0.3,
      rise: 1.4 - 1.35 * age, droop: 0.9 + 0.8 * age + r() * 0.3, len: (0.17 + 0.05 * Math.sin(Math.PI * (age * 0.8 + 0.1))) * (0.9 + r() * 0.2),
      n: full ? 34 : 11, leaf: 0.058, width: full ? 0.0055 : 0.014, hang: 0.25 + 0.5 * age, plume: 0.75,
      tint: [1.05 - 0.2 * age, 1.08 - 0.1 * age, 0.95], rachis: [1.1, 1.4, 0.55], bends: full ? 2 : 1,
    }, r);
  }
  // the spear leaf
  b.tube([crown, crown.clone().add(V(0.004, 0.075, 0))], [0.0025, 0.0004], 3, REGIONS.barkLight, flat([1.1, 1.6, 0.6]));
  return b.build();
}

/** Tropical almond: a straight stem and whorls of level branches, each carrying its big leaves in flat rosettes. */
export function heroAlmond(seed: number, full: boolean): THREE.BufferGeometry {
  const b = new Builder(), r = rng(seed * 23 + 11);
  const wob = r() * 6;
  const at = (t: number) => V((Math.sin(t * 4 + wob) - Math.sin(wob)) * 0.012, t, (Math.cos(t * 3 + wob) - Math.cos(wob)) * 0.012);
  b.tube([-0.03, 0.12, 0.3, 0.5, 0.7, 0.9].map(at), [0.028, 0.02, 0.017, 0.012, 0.007, 0.002], full ? 9 : 5, REGIONS.barkDark, flat([1.05, 0.95, 0.85]));
  const reg = REGIONS.leaves, um = (reg.u0 + reg.u1) / 2;
  const whorl = (p: THREE.Vector3, size: number, ao: number) => {
    const q = r() * 6.283, tilt = () => (r() - 0.5) * 0.55;
    const e1 = V(Math.cos(q), tilt(), Math.sin(q)).multiplyScalar(size / 2), e2 = V(-Math.sin(q), tilt(), Math.cos(q)).multiplyScalar(size / 2);
    const nrm = V(p.x * 1.2, 1, p.z * 1.2).normalize();
    // a few leaves turn red before they drop, all year round
    const red = r() < 0.008;
    const k = ao * (0.85 + r() * 0.3);
    const col: RGB = red ? [2.6 * k, 0.6 * k, 0.45 * k] : [k, k, k];
    const cup = V(0, size * 0.1, 0);
    const P = (u: number, v: number) => p.clone().addScaledVector(e1, u).addScaledVector(e2, v).addScaledVector(cup, Math.abs(u));
    b.quadC([P(-1, -1), P(0, -1), P(0, 1), P(-1, 1)], [nrm, nrm, nrm, nrm], { ...reg, u1: um }, [col, col, col, col]);
    b.quadC([P(0, -1), P(1, -1), P(1, 1), P(0, 1)], [nrm, nrm, nrm, nrm], { ...reg, u0: um }, [col, col, col, col]);
  };
  const tiers: [number, number, number][] = [[0.36, 0.5, 7], [0.53, 0.46, 7], [0.69, 0.37, 6], [0.83, 0.25, 6], [0.93, 0.13, 5]];
  tiers.forEach(([y, R, arms], ti) => {
    const a0 = r() * 6.283;
    for (let k = 0; k < arms; k++) {
      const a = a0 + (k / arms) * 6.283 + (r() - 0.5) * 0.5;
      const out = V(Math.cos(a), 0, Math.sin(a)), sd = V(-out.z, 0, out.x);
      const reach = R * (0.75 + r() * 0.35), from = at(y - 0.035);
      // out level, the tip turned up
      const L = (t: number) => from.clone().addScaledVector(out, reach * t).add(V(0, 0.035 * Math.sin(t * 2.2) + 0.05 * t ** 3 + (r() - 0.5) * 0.004, 0));
      const w = 0.0095 * (1 - ti * 0.14);
      b.tube([0, 0.33, 0.66, 1].map(L), [w, w * 0.65, w * 0.4, w * 0.15], full ? 5 : 3, REGIONS.barkDark, flat([0.95, 0.86, 0.76]));
      const cards = Math.max(3, Math.round((full ? 44 : 13) * (0.35 + reach * 1.5)));
      for (let q = 0; q < cards; q++) {
        const t = 0.18 + 0.86 * Math.sqrt((q + r()) / cards);
        const spread = (r() - 0.5) * reach * 0.85 * Math.sin(Math.PI * Math.min(1, t * 0.75 + 0.15));
        const p = L(Math.min(1, t)).addScaledVector(sd, spread).add(V(0, 0.012 + (r() - 0.45) * 0.05, 0));
        const depth = Math.min(1, Math.hypot(p.x, p.z) / R);
        whorl(p, (full ? 0.1 : 0.17) * (0.8 + r() * 0.4), (0.5 + 0.5 * depth) * (0.72 + 0.34 * y));
      }
    }
  });
  for (let q = 0; q < (full ? 14 : 5); q++) whorl(V((r() - 0.5) * 0.1, 0.9 + r() * 0.08, (r() - 0.5) * 0.1), full ? 0.08 : 0.14, 1.05);
  return b.build();
}

/** Crown width of a street tree or fig against the park tree it is made from (Vegetation sizes rio's by theirs). */
const narrow = (g: THREE.BufferGeometry, k: number) => g.scale(k, 1, k);

/** The six Vegetation slots (coconut, imperial, almond, street tree, forest, fig): middle models and full ones. */
export function heroRio() {
  const forest = forestGeometry(6);
  return {
    mid: {
      spruceF: heroCoconut(1, false), spruceO: heroImperial(1, false), beechF: heroAlmond(1, false),
      beechO: narrow(heroPark('oak', 3, false), 0.82), extraA: forest, extraB: narrow(heroPark('elm', 29, false), 0.92),
    },
    full: [
      [heroCoconut(1, true), heroCoconut(2, true), heroCoconut(5, true)], [heroImperial(1, true), heroImperial(2, true)],
      [heroAlmond(1, true), heroAlmond(4, true)], [narrow(heroPark('oak', 3, true), 0.82)], [forest], [narrow(heroPark('elm', 29, true), 0.92)],
    ],
  };
}

/**
 * Fronds heave in the sea breeze, each on its own beat; the further out on the frond, the more. Only leaflet texels
 * (the `branch` tile) move, so trunks and the leaf crowns of other trees stay with the common sway.
 */
export function swayFronds(mat: THREE.Material) {
  const prev = mat.onBeforeCompile, key = mat.customProgramCacheKey.bind(mat);
  mat.onBeforeCompile = (shader, renderer) => {
    prev.call(mat, shader, renderer);
    shader.vertexShader = shader.vertexShader.replace('atmoWp = modelMatrix * atmoWp;', `atmoWp = modelMatrix * atmoWp;
#ifdef USE_INSTANCING
if (uv.y > 0.5 && uv.x < 0.5) {
  float reach = smoothstep(0.02, 0.33, length(position.xz));
  float beat = uTime * 1.7 + dot(instanceMatrix[3].xz, vec2(0.31, 0.73)) + atan(position.z, position.x) * 3.0;
  atmoWp.y += (sin(beat) + 0.35 * sin(beat * 2.7)) * 0.2 * reach * reach;
  atmoWp.x += sin(beat * 0.8 + 2.0) * 0.08 * reach;
}
#endif`);
  };
  mat.customProgramCacheKey = () => `${key()}:fronds`;
}
