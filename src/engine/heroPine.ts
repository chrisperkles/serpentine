// The showpiece Aleppo pine (biome.heroPines): a crooked, leaning trunk, limbs that open into an umbrella of flat,
// separate pads, and in every pad twig-sized cards of single needles (public/textures/foliage-pine.png), so the sky
// shows through. The full and the middle-distance tree share one skeleton, so their outlines match.
// Model space as in treeModels.ts: height 1, base at the origin.

import * as THREE from 'three';
import { barkTube, spray } from './heroTrees.ts';
import { Builder, REGIONS, rng, type Region, type RGB } from './treeModels.ts';

const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);

/** The four twigs in the needle quarter of the atlas (scripts/bake-pine-atlas.py). */
const TUFTS: Region[] = [0, 1, 2, 3].map((i) => ({
  u0: (i % 2) * 0.25, u1: (i % 2) * 0.25 + 0.25, v0: 0.5 + Math.floor(i / 2) * 0.25, v1: 0.75 + Math.floor(i / 2) * 0.25,
}));

/** Ash-grey plates for most of the trunk; only the young upper limbs flake to a muted orange. Ring by ring lighter
 *  and darker, so a trunk is never one colour. */
function bark(y: number): RGB {
  const k = THREE.MathUtils.smoothstep(y, 0.56, 0.86);
  const h = Math.sin(y * 173.3) * 43758.5453, m = 0.78 + 0.34 * (h - Math.floor(h));
  return [(1.02 + 0.5 * k) * m, (1.1 + 0.05 * k) * m, (1.26 - 0.3 * k) * m];
}

/** Needles let low sun through: backlit crowns glow a little instead of going black. */
export function pineGlow(mat: THREE.Material) {
  const prev = mat.onBeforeCompile, key = mat.customProgramCacheKey;
  mat.onBeforeCompile = (shader, renderer) => {
    prev.call(mat, shader, renderer);
    shader.fragmentShader = shader.fragmentShader.replace('mix(0.16, 0.5, broad) + mix(0.5, 2.1, broad)', 'mix(0.42, 0.5, broad) + mix(2.4, 2.1, broad)');
  };
  mat.customProgramCacheKey = () => `${key.call(mat)}:pine`;
}

/** `open`: a tree with room, lower and wider and leaning further than one from the stand. */
export function heroPine(seed: number, open: boolean, full: boolean): THREE.BufferGeometry {
  const b = new Builder(), r = rng(seed);
  const la = r() * 6.283, lean = open ? 0.09 + r() * 0.09 : 0.04 + r() * 0.08;
  const fork = open ? 0.34 + r() * 0.1 : 0.48 + r() * 0.1;
  const tube = (pts: THREE.Vector3[], radii: number[], seg: number, flare = 0) =>
    barkTube(b, pts, radii, seg, REGIONS.barkDark, (i) => bark(pts[i].y), flare);

  // the trunk: leaning, with a few elbows
  const n = full ? 10 : 4, trunk: THREE.Vector3[] = [], rad: number[] = [];
  // bends far enough apart that the trunk curves instead of zigzagging
  const elbows = [...Array(4)].map(() => V((r() - 0.5) * 0.05, 0, (r() - 0.5) * 0.05));
  for (let i = 0; i <= n; i++) {
    const t = i / n, j = Math.min(2, Math.floor(t * 3)), bend = elbows[j].clone().lerp(elbows[j + 1], t * 3 - j).sub(elbows[0]);
    trunk.push(V(Math.cos(la) * lean * t ** 1.4, i === 0 ? -0.04 : t * fork, Math.sin(la) * lean * t ** 1.4).add(bend));
    rad.push(0.025 - 0.009 * t);
  }
  tube(trunk, rad, full ? 10 : 5, full ? 0.6 : 0.2);
  const head = trunk[n];

  // two or three leaders climbing out of the fork
  const nLead = r() < 0.45 ? 2 : 3, a0 = r() * 6.283;
  const leaders: THREE.Vector3[][] = [];
  for (let k = 0; k < nLead; k++) {
    const a = a0 + (k / nLead) * 6.283 + (r() - 0.5) * 0.7, out = V(Math.cos(a), 0, Math.sin(a));
    const reach = (open ? 0.11 : 0.07) + r() * 0.07, top = 0.76 + r() * 0.12;
    const path = [0, 0.33, 0.66, 1].map((t) => head.clone()
      .addScaledVector(out, reach * t ** 1.3)
      .add(V((r() - 0.5) * 0.035 * t, (top - head.y) * t, (r() - 0.5) * 0.035 * t)));
    leaders.push(path);
    tube(path, [0.014, 0.0105, 0.0075, 0.004], full ? 7 : 4);
  }

  // dead stubs below the crown
  if (full) {
    for (let k = 0; k < 6; k++) {
      const t = 0.45 + r() * 0.5, p = trunk[Math.floor(t * n)].clone(), a = r() * 6.283, l = 0.025 + r() * 0.05;
      b.limb(p, p.clone().add(V(Math.cos(a) * l, l * (r() - 0.3) * 0.8, Math.sin(a) * l)), 0.0028, 0.0006, 3, REGIONS.barkDark, 0.75, 0.9);
    }
  }

  // the pads: a golden-angle umbrella, high in the middle and falling to the rim, plus a few lower ones
  const R = (open ? 0.31 : 0.245) + r() * 0.03, crown = head.clone().setY(0);
  for (const l of leaders) crown.addScaledVector(V(l[3].x - head.x, 0, l[3].z - head.z), 0.5 / nLead);
  const nPads = open ? 14 : 11;
  const pads: { c: THREE.Vector3; r: number }[] = [];
  for (let i = 0; i < nPads; i++) {
    const a = i * 2.399 + r() * 0.6, q = Math.sqrt((i + 0.35) / nPads) * (0.86 + r() * 0.24);
    const y = 0.93 - (open ? 0.22 : 0.19) * q * q + (r() - 0.5) * 0.07;
    pads.push({ c: V(crown.x + Math.cos(a) * R * q, y, crown.z + Math.sin(a) * R * q), r: 0.072 + r() * 0.032 });
  }
  for (let i = 0; i < 3; i++) {
    const a = a0 + i * 2.2 + r(), q = 0.45 + r() * 0.4;
    pads.push({ c: V(crown.x + Math.cos(a) * R * q, Math.max(fork + 0.08, 0.6 + r() * 0.12 - (open ? 0.1 : 0)), crown.z + Math.sin(a) * R * q), r: 0.055 + r() * 0.025 });
  }

  pads.forEach((pad, pi) => {
    // the limb starts on the leader nearest to the pad, below it
    let from = head, best = Infinity;
    for (const path of leaders) {
      for (let s = 0; s <= 6; s++) {
        const t = s / 2, i = Math.min(2, Math.floor(t));
        const p = path[i].clone().lerp(path[i + 1], t - i);
        const d = p.distanceTo(pad.c) + Math.max(0, p.y - pad.c.y + 0.07) * 4;
        if (d < best) { best = d; from = p; }
      }
    }
    const end = pad.c.clone().setY(pad.c.y - pad.r * 0.2);
    const mid = from.clone().lerp(end, 0.55).add(V(0, -0.025 + r() * 0.015, 0));
    tube([from, mid, end], [0.0075, 0.0048, 0.0022], full ? 5 : 3);

    const q = rng(seed * 131 + pi * 17 + (full ? 0 : 5));
    const rim = V(pad.c.x - crown.x, 0, pad.c.z - crown.z).normalize().multiplyScalar(0.3);
    const card = (p: THREE.Vector3, dir: THREE.Vector3, len: number, roll: number, ao: number) => {
      const nrm = V((p.x - pad.c.x) / pad.r, 0.9, (p.z - pad.c.z) / pad.r).normalize().multiplyScalar(1.1).add(rim).normalize();
      spray(b, p, dir, len, len * 0.5, roll, 0.06, TUFTS[Math.floor(q() * 4)], nrm, ao * 0.82, ao, 1, 0.3);
    };
    if (!full) {
      // few large cards: a ring of flat ones and two upright, so the pad has the same outline from any side
      for (let k = 0; k < 6; k++) {
        const a = (k / 6) * 6.283 + q(), d = V(Math.cos(a), 0.1 + q() * 0.3, Math.sin(a)).normalize();
        card(pad.c.clone().addScaledVector(d, -pad.r * 0.2).add(V(0, (q() - 0.5) * pad.r * 0.4, 0)), d, pad.r * 1.3, (k % 2 ? 1 : -1) * (0.2 + q() * 0.5), 0.6 + q() * 0.35);
      }
      for (let k = 0; k < 2; k++) {
        const a = k * 1.57 + q(), d = V(Math.cos(a), 0.1, Math.sin(a)).normalize();
        card(pad.c.clone().addScaledVector(d, -pad.r), d, pad.r * 2, 1.57, 0.75);
      }
      return;
    }
    for (let k = 0; k < 7; k++) {
      const a = k * 2.399 + q(), s = pad.r * (0.45 + q() * 0.45);
      b.limb(end, pad.c.clone().add(V(Math.cos(a) * s, (q() - 0.35) * pad.r * 0.35, Math.sin(a) * s)), 0.0022, 0.0006, 3, REGIONS.barkDark, 0.8, 0.9);
    }
    const count = Math.round(44 * (pad.r / 0.1) ** 2);
    for (let k = 0; k < count; k++) {
      const a = q() * 6.283, s = Math.sqrt(q()), lift = q();
      // domed on top, nearly flat underneath
      const p = pad.c.clone().add(V(Math.cos(a) * s * pad.r, (lift - 0.4) * pad.r * 0.5 + (1 - s * s) * pad.r * 0.22, Math.sin(a) * s * pad.r));
      const d = V(Math.cos(a) + (q() - 0.5) * 1.2, -0.05 + q() * 0.9, Math.sin(a) + (q() - 0.5) * 1.2).normalize();
      const len = 0.058 + q() * 0.028;
      card(p.addScaledVector(d, -len * 0.45), d, len, (q() - 0.5) * 2.6, 0.48 + 0.52 * lift);
    }
  });
  return b.build();
}
