// The shared cars: one lofted body (side profile, wheel arches, shoulder line), a separate glasshouse, wheels, lamps and
// trim in a single mesh with one material, a far stand-in, and a soft contact shadow. Forward is -Z, ground at y = 0.

import * as THREE from 'three';
import { patchMaterial } from './atmosphere.ts';
import { markShared } from './dispose.ts';

export type CarKind = 'hatch' | 'estate' | 'suv' | 'van' | 'pickup' | 'cab';

type V = [number, number, number];
/** Roughness, metalness. */
type Surf = [number, number];
const PAINT: Surf = [0.26, 0.18], GLASS: Surf = [0.05, 0.65], TRIM: Surf = [0.7, 0], RUBBER: Surf = [0.92, 0], ALLOY: Surf = [0.3, 0.75], LAMP: Surf = [0.12, 0.5];

const lin = (r: number, g: number, b: number) => new THREE.Color(r, g, b);
const DARK = lin(0.012, 0.012, 0.013), TYRE = lin(0.016, 0.016, 0.017), ALU = lin(0.42, 0.44, 0.46), PLATE = lin(0.7, 0.7, 0.66);
const HEAD = lin(0.75, 0.76, 0.72), TAIL = lin(0.36, 0.008, 0.008), GLASS_LO = lin(0.014, 0.019, 0.025), GLASS_HI = lin(0.11, 0.16, 0.23);
const WHITE = lin(1, 1, 1), AMBER = lin(1, 0.45, 0.02);

/** Collects triangles with a colour and a surface per vertex. A null colour is paint: the material's or the baked one. */
export class Shell {
  private pos: number[] = [];
  private nor: number[] = [];
  private col: number[] = [];
  private surf: number[] = [];
  private paint: THREE.Color | null;

  constructor(paint: THREE.Color | null = null) {
    this.paint = paint;
  }

  private vertex(p: V, n: V, c: THREE.Color | null, s: Surf) {
    const k = c ?? this.paint ?? WHITE;
    this.pos.push(...p);
    this.nor.push(...n);
    this.col.push(k.r, k.g, k.b);
    this.surf.push(s[0], s[1], !c && !this.paint ? 1 : 0);
  }

  /** A triangle turned to face `out`; flat unless normals are given. */
  tri(p: V[], c: THREE.Color | null | THREE.Color[], s: Surf, out: V, n?: V[]) {
    const [a, b, d] = p;
    const u: V = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], v: V = [d[0] - a[0], d[1] - a[1], d[2] - a[2]];
    let f: V = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]];
    const len = Math.hypot(...f);
    if (len < 1e-7) return;
    const flip = f[0] * out[0] + f[1] * out[1] + f[2] * out[2] < 0;
    f = f.map((x) => ((flip ? -x : x) / len)) as V;
    for (const i of flip ? [0, 2, 1] : [0, 1, 2]) this.vertex(p[i], n?.[i] ?? f, Array.isArray(c) ? c[i] : c, s);
  }

  quad(a: V, b: V, d: V, e: V, c: THREE.Color | null, s: Surf, out: V) {
    this.tri([a, b, d], c, s, out);
    this.tri([a, d, e], c, s, out);
  }

  add(g: THREE.BufferGeometry, c: THREE.Color | null, s: Surf) {
    const src = g.index ? g.toNonIndexed() : g;
    const p = src.getAttribute('position'), n = src.getAttribute('normal');
    for (let i = 0; i < p.count; i++) this.vertex([p.getX(i), p.getY(i), p.getZ(i)], [n.getX(i), n.getY(i), n.getZ(i)], c, s);
  }

  build(): THREE.BufferGeometry {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.pos, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(this.nor, 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute(this.col, 3));
    g.setAttribute('surf', new THREE.Float32BufferAttribute(this.surf, 3));
    return g;
  }
}

/** One material for every car: surface per vertex, and only painted vertices take the material's colour. */
export function carMaterial(name = 'car'): THREE.MeshStandardMaterial {
  const mat = new THREE.MeshStandardMaterial({ vertexColors: true });
  mat.name = name;
  mat.onBeforeCompile = (shader) => {
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nattribute vec3 surf;\nvarying vec3 vSurf;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvSurf = surf;');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vSurf;')
      .replace('#include <color_fragment>', 'diffuseColor.rgb = vColor.rgb * mix(vec3(1.0), diffuse, step(0.5, vSurf.z));')
      .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = vSurf.x;')
      .replace('#include <metalnessmap_fragment>', 'float metalnessFactor = vSurf.y;')
      // a clear coat over paint, glass and lamps: the sky in them, strongest at grazing angles
      .replace('#include <opaque_fragment>', `#ifdef USE_ENVMAP
if (vSurf.x < 0.3) {
  float coat = 0.07 + 0.6 * pow(1.0 - saturate(dot(normal, geometryViewDir)), 3.0);
  outgoingLight += getIBLRadiance(geometryViewDir, normal, 0.06) * coat;
}
#endif
#include <opaque_fragment>`);
  };
  patchMaterial(mat, { key: 'car' });
  // Material.clone drops the shader hook: a tinted copy is a fresh material with the same name
  mat.clone = (() => carMaterial(mat.name)) as typeof mat.clone;
  return mat;
}

interface Spec {
  len: number;
  /** Half width. */
  w: number;
  /** Overall height, roof crown included. */
  h: number;
  sill: number;
  r: number;
  /** Front and rear overhang: nose to front axle, rear axle to tail. */
  over: [number, number];
  /** Belt line: [metres from the nose, height]. The first point is the top of the upright front. */
  belt: [number, number][];
  /** Glasshouse from the nose: windscreen foot, windscreen head, roof end, rear window foot. */
  cabin: [number, number, number, number];
  /** Side glass stops here (vans: a panel behind). */
  glassTo?: number;
}

const SPECS: Record<CarKind, Spec> = {
  hatch: { len: 4.0, w: 0.9, h: 1.47, sill: 0.22, r: 0.32, over: [0.8, 0.66], belt: [[0, 0.84], [0.14, 0.9], [1.05, 1.0], [4.0, 1.05]], cabin: [1.05, 1.82, 3.55, 3.92] },
  estate: { len: 4.7, w: 0.91, h: 1.49, sill: 0.22, r: 0.32, over: [0.86, 0.98], belt: [[0, 0.83], [0.14, 0.89], [1.2, 0.99], [4.7, 1.05]], cabin: [1.2, 1.98, 4.4, 4.64] },
  suv: { len: 4.6, w: 0.95, h: 1.69, sill: 0.34, r: 0.37, over: [0.86, 0.9], belt: [[0, 0.99], [0.14, 1.05], [1.2, 1.14], [4.6, 1.18]], cabin: [1.2, 1.88, 4.22, 4.52] },
  van: { len: 5.4, w: 0.98, h: 2.2, sill: 0.3, r: 0.34, over: [0.9, 1.15], belt: [[0, 0.9], [0.14, 0.98], [0.72, 1.2], [5.4, 1.2]], cabin: [0.72, 1.38, 5.33, 5.39], glassTo: 2.2 },
  pickup: { len: 5.3, w: 0.97, h: 1.87, sill: 0.42, r: 0.4, over: [0.92, 1.12], belt: [[0, 1.05], [0.14, 1.13], [1.35, 1.22], [5.3, 1.2]], cabin: [1.35, 1.95, 3.25, 3.32] },
  cab: { len: 4.75, w: 0.93, h: 1.86, sill: 0.27, r: 0.34, over: [0.8, 0.86], belt: [[0, 0.9], [0.14, 0.99], [1.1, 1.1], [4.3, 1.1], [4.75, 1.0]], cabin: [1.1, 1.52, 4.15, 4.55] },
};

const interp = (pts: [number, number][], u: number) => {
  if (u <= pts[0][0]) return pts[0][1];
  for (let i = 1; i < pts.length; i++) {
    if (u <= pts[i][0]) return pts[i - 1][1] + ((pts[i][1] - pts[i - 1][1]) * (u - pts[i - 1][0])) / (pts[i][0] - pts[i - 1][0] || 1);
  }
  return pts[pts.length - 1][1];
};

/** Lay a car into `out` (near: about 1,800 triangles; far: about 150). */
function lay(out: Shell, kind: CarKind, far: boolean) {
  const S = SPECS[kind], { len, w, h, sill, r } = S;
  const z0 = -len / 2;
  const belt = (u: number) => interp(S.belt, u);
  const axles = [S.over[0], len - S.over[1]];
  const R = r + 0.07;
  const bottom = (u: number) => {
    let y = u < 0.25 ? sill + 0.05 * (1 - u / 0.25) : u > len - 0.3 ? sill + 0.14 * (1 - (len - u) / 0.3) : sill;
    if (!far) for (const a of axles) if (Math.abs(u - a) < R) y = Math.max(y, r + Math.sqrt(R * R - (u - a) ** 2));
    return y;
  };
  // plan view: rounded corners, a flat flank between them
  const corner = (d: number, rc: number) => (d >= rc ? 0 : rc - Math.sqrt(rc * rc - (rc - d) ** 2));
  const half = (u: number) => w - 0.7 * corner(u, 0.34) - 0.6 * corner(len - u, kind === 'van' ? 0.14 : 0.26);

  // ---- lower body: a half section lofted along the car, mirrored
  const section = (u: number): [number, number][] => {
    const hw = half(u), b = belt(u), yb = bottom(u), mid = Math.max(yb + (b - yb) * 0.55, yb + 0.1);
    // near-vertical flanks with a crease below the window line
    const low = kind === 'suv' || kind === 'pickup' ? 0.2 : 0.11;
    return [
      [0, yb], [hw * 0.91, yb], [hw * 0.985, Math.min(yb + low, mid - 0.03)], [hw, mid], [hw * 0.995, b - 0.1],
      [hw * 0.93, b], [0, b + 0.035],
    ];
  };
  const stations: number[] = far ? [0, 0.14, len - 0.14, len] : [0, 0.015, 0.05, 0.11, 0.14, 0.2, 0.34, len - 0.26, len - 0.15, len - 0.07, len - 0.025, len];
  if (!far) {
    for (const a of axles) for (let k = 0; k <= 8; k++) stations.push(a - R * Math.cos((k / 8) * Math.PI));
    stations.push(S.cabin[0], (axles[0] + axles[1]) / 2);
  } else stations.push(S.cabin[0]);
  const us = stations.filter((u) => u >= 0 && u <= len).sort((a, b) => a - b).filter((u, i, a) => !i || u - a[i - 1] > 0.015);
  const sections = us.map(section);
  // normals are smoothed below and above the shoulder separately, so the shoulder stays a crisp line
  const groups: [number, number][] = [[0, 4], [4, 6]];
  for (const side of [1, -1]) {
    for (const [k0, k1] of groups) {
      const P = us.map((u, i) => sections[i].slice(k0, k1 + 1).map(([x, y]): V => [side * x, y, z0 + u]));
      const N = P.map((ring) => ring.map((): V => [0, 0, 0]));
      const faces: [number, number][][] = [];
      for (let i = 0; i + 1 < us.length; i++) {
        for (let k = 0; k < k1 - k0; k++) faces.push([[i, k], [i + 1, k], [i + 1, k + 1], [i, k + 1]]);
      }
      const outward = (i: number, k: number): V => {
        const s = sections[i], a = s[Math.max(0, k0 + k - 1)], b = s[Math.min(s.length - 1, k0 + k + 1)];
        return [side * (b[1] - a[1]), -(b[0] - a[0]), 0];
      };
      for (const f of faces) {
        const [a, b, , d] = f.map(([i, k]) => P[i][k]);
        const u: V = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], v: V = [d[0] - a[0], d[1] - a[1], d[2] - a[2]];
        const n: V = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]];
        const hint = outward(f[0][0], f[0][1]), hint2 = outward(f[2][0], f[2][1]);
        const sign = n[0] * (hint[0] + hint2[0]) + n[1] * (hint[1] + hint2[1]) < 0 ? -1 : 1;
        for (const [i, k] of f) for (let j = 0; j < 3; j++) N[i][k][j] += sign * n[j];
      }
      for (const ring of N) for (const n of ring) {
        const l = Math.hypot(...n) || 1;
        n[0] /= l; n[1] /= l; n[2] /= l;
      }
      for (const f of faces) {
        const k = k0 + f[0][1];
        const [c, s]: [THREE.Color | null, Surf] = k <= 1 ? [DARK, TRIM] : [null, PAINT];
        const p = f.map(([i, j]) => P[i][j]), n = f.map(([i, j]) => N[i][j]);
        const hint = n[0].map((x, j) => x + n[2][j]) as V;
        out.tri([p[0], p[1], p[2]], c, s, hint, [n[0], n[1], n[2]]);
        out.tri([p[0], p[2], p[3]], c, s, hint, [n[0], n[2], n[3]]);
      }
    }
  }
  // nose and tail: bumper dark below, paint above
  for (const [i, dir] of [[0, -1], [us.length - 1, 1]] as const) {
    const s = sections[i], z = z0 + us[i];
    for (let k = 1; k < 6; k++) {
      const trim = k === 1 || (k === 2 && kind === 'suv');
      out.quad([s[k][0], s[k][1], z], [s[k + 1][0], s[k + 1][1], z], [-s[k + 1][0], s[k + 1][1], z], [-s[k][0], s[k][1], z], trim ? DARK : null, trim ? TRIM : PAINT, [0, 0, dir]);
    }
  }

  // ---- glasshouse
  const [cA, cB, cC, cD] = S.cabin;
  const wb = w * (kind === 'van' ? 0.985 : 0.93), wr = wb * (kind === 'van' ? 0.97 : 0.87), top = h - 0.035;
  const rail: { u: number; y: number; x: number }[] = [
    { u: cA, y: belt(cA), x: wb }, { u: cB, y: top - 0.05, x: wr }, { u: S.glassTo ?? (cB + cC) / 2, y: top, x: wr },
    { u: cC, y: top - (kind === 'van' ? 0.005 : 0.05), x: wr }, { u: cD, y: belt(cD), x: wb },
  ];
  const at = (i: number, side: number, x = rail[i].x): V => [side * x, rail[i].y, z0 + rail[i].u];
  const foot = (i: number, side: number): V => [side * wb, belt(rail[i].u) - 0.005, z0 + rail[i].u];
  const glassAt = (y: number) => GLASS_LO.clone().lerp(GLASS_HI, THREE.MathUtils.smoothstep(y, belt(cA), h));
  const pane = (p: V[], out_: V) => {
    for (const t of [[0, 1, 2], [0, 2, 3]]) out.tri(t.map((i) => p[i]), t.map((i) => glassAt(p[i][1])), GLASS, out_);
  };
  // the roof is shaded smooth across its stations and over the crown
  const lean = (i: number): number => {
    const j0 = Math.max(1, i - 1), j1 = Math.min(kind === 'van' ? 4 : 3, i + 1);
    return -(rail[j1].y - rail[j0].y) / (rail[j1].u - rail[j0].u || 1);
  };
  const roofNormal = (i: number, x: number): V => {
    const z = i === 4 ? 0 : lean(i), l = Math.hypot(x, 1, z);
    return [x / l, 1 / l, z / l];
  };
  for (let i = 0; i + 1 < rail.length; i++) {
    const screen = i === 0 || i === 3, panel = S.glassTo !== undefined && i >= 2;
    for (const side of [1, -1]) {
      // the roof (or a screen), crowned in the middle
      const a = at(i, side), b = at(i + 1, side);
      const am: V = [0, a[1] + 0.035, a[2]], bm: V = [0, b[1] + 0.035, b[2]];
      const hint: V = [side * 0.15, 1, i === 0 ? -0.6 : i === 3 ? 0.6 : 0];
      if (screen && !(panel && i === 3)) pane([a, am, bm, b], hint);
      else {
        const na = roofNormal(i, side * 0.22), nb = roofNormal(i + 1, side * 0.22), ma = roofNormal(i, 0), mb = roofNormal(i + 1, 0);
        out.tri([a, am, bm], null, PAINT, hint, [na, ma, mb]);
        out.tri([a, bm, b], null, PAINT, hint, [na, mb, nb]);
      }
      // the flank
      const p = [foot(i, side), at(i, side), at(i + 1, side), foot(i + 1, side)];
      if (panel) out.quad(p[0], p[1], p[2], p[3], null, PAINT, [side, 0.3, 0]);
      else pane(p, [side, 0.3, 0]);
    }
  }

  // ---- wheels
  const seg = far ? 7 : 16;
  for (const u of axles) {
    for (const side of [1, -1]) {
      const x = side * (w - 0.12), z = z0 + u, wide = 0.23;
      out.add(new THREE.CylinderGeometry(r, r, wide, seg, 1, true).rotateZ(Math.PI / 2).translate(x, r, z), TYRE, RUBBER);
      const face = (g: THREE.BufferGeometry, off: number) => g.rotateY(side * Math.PI / 2).translate(x + side * (wide / 2 + off), r, z);
      if (far) {
        out.add(face(new THREE.CircleGeometry(r, seg), 0), TYRE, RUBBER);
        out.add(face(new THREE.CircleGeometry(r * 0.6, seg), 0.004), ALU, ALLOY);
        continue;
      }
      out.add(face(new THREE.RingGeometry(r * 0.66, r, seg), 0), TYRE, RUBBER);
      out.add(face(new THREE.RingGeometry(r * 0.56, r * 0.66, seg), 0.002), ALU, ALLOY);
      out.add(face(new THREE.CircleGeometry(r * 0.56, seg), -0.03), DARK, ALLOY);
      for (let k = 0; k < 5; k++) {
        out.add(face(new THREE.PlaneGeometry(r * 0.13, r * 0.56).translate(0, r * 0.3, 0).rotateZ((k / 5) * Math.PI * 2), -0.008), ALU, ALLOY);
      }
      out.add(face(new THREE.CircleGeometry(r * 0.15, 8), 0), ALU, ALLOY);
    }
  }
  if (far) {
    for (const side of [1, -1]) {
      out.quad([side * w * 0.3, belt(0) - 0.14, z0 - 0.006], [side * w * 0.72, belt(0) - 0.14, z0 - 0.006], [side * w * 0.72, belt(0) - 0.04, z0 - 0.006], [side * w * 0.3, belt(0) - 0.04, z0 - 0.006], HEAD, LAMP, [0, 0, -1]);
      out.quad([side * w * 0.56, belt(len) - 0.22, -z0 + 0.006], [side * w * 0.8, belt(len) - 0.22, -z0 + 0.006], [side * w * 0.8, belt(len) - 0.06, -z0 + 0.006], [side * w * 0.56, belt(len) - 0.06, -z0 + 0.006], TAIL, LAMP, [0, 0, 1]);
    }
    return;
  }

  // ---- details, laid just proud of the surfaces
  /** Half width of the body's flank at height y. */
  const flank = (u: number, y: number) => {
    const s = section(u);
    for (let k = 2; k < 5; k++) {
      if (y <= s[k + 1][1]) return THREE.MathUtils.mapLinear(Math.max(y, s[k][1]), s[k][1], s[k + 1][1] || s[k][1] + 1, s[k][0], s[k + 1][0]);
    }
    return s[5][0];
  };
  /** A band on the flank from (u0, y0) to (u1, y1), `t` wide across. */
  const band = (u0: number, y0: number, u1: number, y1: number, t: number, c: THREE.Color | null, s: Surf, side: number) => {
    const du = u1 - u0, dy = y1 - y0, l = Math.hypot(du, dy) || 1, nu = (-dy / l) * t / 2, ny = (du / l) * t / 2;
    const p = (u: number, y: number): V => [side * (flank(u, y) + 0.007), y, z0 + u];
    out.quad(p(u0 + nu, y0 + ny), p(u1 + nu, y1 + ny), p(u1 - nu, y1 - ny), p(u0 - nu, y0 - ny), c, s, [side, 0, 0]);
  };
  const glassX = (y: number, hb: number) => wb + (wr - wb) * THREE.MathUtils.clamp((y - hb) / (top - 0.05 - hb), 0, 1) + 0.008;
  /** A band on the glasshouse flank (pillars, frames). */
  const frame = (u0: number, y0: number, u1: number, y1: number, t: number, c: THREE.Color | null, s: Surf, side: number, lift = 0) => {
    const du = u1 - u0, dy = y1 - y0, l = Math.hypot(du, dy) || 1, nu = (-dy / l) * t / 2, ny = (du / l) * t / 2;
    const p = (u: number, y: number): V => [side * (glassX(y, belt(cA)) + lift), y, z0 + u];
    out.quad(p(u0 + nu, y0 + ny), p(u1 + nu, y1 + ny), p(u1 - nu, y1 - ny), p(u0 - nu, y0 - ny), c, s, [side, 0.3, 0]);
  };
  const pillarB = kind === 'van' ? S.glassTo! - 0.1 : kind === 'pickup' ? cB + 0.62 : Math.min(cB + 0.85, cC - 0.5);
  for (const side of [1, -1]) {
    for (let i = 0; i + 1 < rail.length; i++) {
      if (S.glassTo !== undefined && i >= 2) continue;
      const a = rail[i], b = rail[i + 1], t = i === 3 ? (kind === 'hatch' || kind === 'cab' ? 0.2 : 0.13) : 0.075;
      if (i !== 3) {
        frame(a.u, a.y - 0.01, b.u, b.y - 0.01, t, null, PAINT, side);
        continue;
      }
      // the rear pillar: a solid corner from the roofline down to the belt, wide on a hatchback
      const wide = kind === 'hatch' || kind === 'cab' ? 0.26 : 0.14;
      const q = (u: number, y: number): V => [side * (glassX(y, belt(cA)) + 0.004), y, z0 + u];
      out.quad(q(a.u - wide, a.y - 0.005), q(a.u, a.y), q(b.u, b.y), q(b.u - wide * 0.8, belt(b.u - wide * 0.8)), null, PAINT, [side, 0.3, 0]);
    }
    frame(pillarB, belt(pillarB), pillarB - 0.03, top - 0.03, 0.085, DARK, TRIM, side, 0.002);
    if (kind === 'cab' || kind === 'estate' || kind === 'suv') frame(cC - 0.42, belt(cC), cC - 0.45, top - 0.06, 0.06, DARK, TRIM, side, 0.002);
    frame(cA + 0.1, belt(cA) + 0.015, Math.min(cD - 0.06, S.glassTo ?? cD), belt(cD) + 0.015, 0.03, DARK, TRIM, side, 0.006);
    // headrests behind the glass: the hint of an interior
    for (const u of [pillarB - 0.28, pillarB + 0.45]) {
      if (u > (S.glassTo ?? cD) - 0.4) continue;
      frame(u, belt(u) + 0.02, u + 0.02, belt(u) + 0.2, 0.13, DARK, TRIM, side, -0.003);
      frame(u + 0.02, belt(u) + 0.23, u + 0.025, belt(u) + 0.33, 0.1, DARK, TRIM, side, -0.003);
    }
    // door gaps and handles
    const doors = kind === 'pickup' ? [cA + 0.1, pillarB, cC - 0.04] : kind === 'van' ? [cA + 0.2, pillarB, S.glassTo! + 1.3] : [cA + 0.1, pillarB, Math.min(cC - 0.12, axles[1] - R + 0.05)];
    for (const u of doors) {
      const y0 = bottom(u) + 0.14, b = belt(u) - 0.02, my = bottom(u) + (belt(u) - bottom(u)) * 0.55;
      band(u, y0, u, my, 0.016, DARK, TRIM, side);
      band(u, my, u, b, 0.016, DARK, TRIM, side);
    }
    for (const u of [pillarB - 0.17, doors[2] - 0.17]) band(u - 0.07, belt(u) - 0.16, u + 0.07, belt(u) - 0.16, 0.028, DARK, ALLOY, side);
    // arch lips
    for (const a of axles) {
      for (let k = 0; k < 10; k++) {
        const t0 = (k / 10) * Math.PI, t1 = ((k + 1) / 10) * Math.PI;
        const p = (t: number, q: number): V => {
          const u = a - q * Math.cos(t), y = r + q * Math.sin(t);
          return [side * (flank(u, y) + 0.01), y, z0 + u];
        };
        out.quad(p(t0, R - 0.005), p(t1, R - 0.005), p(t1, R + 0.045), p(t0, R + 0.045), DARK, TRIM, [side, 0, 0]);
      }
    }
    // mirrors
    out.add(new THREE.BoxGeometry(0.2, 0.12, 0.09).translate(side * (wb + 0.14), belt(cA) + 0.09, z0 + cA + 0.17), null, PAINT);
    out.add(new THREE.BoxGeometry(0.09, 0.03, 0.05).translate(side * (wb + 0.03), belt(cA) + 0.04, z0 + cA + 0.17), DARK, TRIM);
  }
  // lamps, grille, plates
  const end = (dir: -1 | 1, x0: number, x1: number, y0: number, y1: number, c: THREE.Color, s: Surf, lift = 0.008) => {
    const z = dir * (len / 2 + lift);
    out.quad([x0, y0, z], [x1, y0, z], [x1, y1, z], [x0, y1, z], c, s, [0, 0, dir]);
  };
  const nose = belt(0), tail = belt(len), foot0 = bottom(0);
  const round = (x: number, y: number, rad: number, c: THREE.Color, su: Surf, lift: number) =>
    out.add(new THREE.CircleGeometry(rad, 12).rotateY(Math.PI).translate(x, y, -len / 2 - lift), c, su);
  const hw = half(0), tw = half(len), tall = kind === 'van' || kind === 'suv' || kind === 'estate';
  for (const side of [1, -1]) {
    if (kind === 'cab') {
      round(side * hw * 0.74, nose - 0.18, 0.11, ALU, ALLOY, 0.008);
      round(side * hw * 0.74, nose - 0.18, 0.085, HEAD, LAMP, 0.013);
    } else {
      end(-1, side * hw * 0.5, side * hw * 0.93, nose - 0.17, nose - 0.03, HEAD, LAMP);
    }
    end(1, side * tw * 0.66, side * tw * 0.93, tail - (tall ? 0.42 : 0.24), tail - 0.04, TAIL, LAMP);
  }
  if (kind === 'cab') {
    // the upright chrome-framed grille of a London cab
    end(-1, -0.23, 0.23, foot0 + 0.2, nose - 0.02, ALU, ALLOY);
    for (let k = -3; k <= 3; k++) end(-1, k * 0.058 - 0.017, k * 0.058 + 0.017, foot0 + 0.23, nose - 0.05, DARK, TRIM, 0.012);
  } else {
    const deep = kind === 'pickup' || kind === 'suv' || kind === 'van';
    end(-1, -hw * 0.44, hw * 0.44, nose - (deep ? 0.34 : 0.2), nose - 0.05, DARK, TRIM);
    for (const y of [nose - 0.09, nose - 0.14]) end(-1, -hw * 0.4, hw * 0.4, y - 0.012, y, ALU, ALLOY, 0.012);
  }
  end(-1, -hw * 0.8, hw * 0.8, foot0 + 0.04, foot0 + 0.13, DARK, TRIM);
  end(-1, -0.26, 0.26, foot0 + 0.15, foot0 + 0.26, PLATE, TRIM, 0.016);
  end(1, -0.26, 0.26, tail - 0.36, tail - 0.24, PLATE, TRIM);
  end(1, -tw * 0.85, tw * 0.85, bottom(len) + 0.02, bottom(len) + 0.14, DARK, TRIM);
  if (kind === 'van') end(1, -0.008, 0.008, bottom(len) + 0.16, h - 0.12, DARK, TRIM, 0.012);
  if (kind === 'pickup') {
    // the open bed, seen from above
    const u0 = cD + 0.12, u1 = len - 0.14, x = w * 0.74;
    out.quad([-x, belt(u0) + 0.042, z0 + u0], [x, belt(u0) + 0.042, z0 + u0], [x, belt(u1) + 0.042, z0 + u1], [-x, belt(u1) + 0.042, z0 + u1], DARK, TRIM, [0, 1, 0]);
  }
  if (kind === 'cab') out.add(new THREE.BoxGeometry(0.56, 0.16, 0.16).translate(0, h + 0.04, z0 + cB + 0.1), AMBER, LAMP);
}

const geos = new Map<string, THREE.BufferGeometry>();

/** The car's mesh; `paint` bakes the colour into the vertices, so differently coloured cars can be merged. */
export function carGeometry(kind: CarKind, far = false, paint: THREE.Color | null = null): THREE.BufferGeometry {
  const key = `${kind}:${far}:${paint?.getHexString() ?? ''}`;
  let g = geos.get(key);
  if (!g) {
    const out = new Shell(paint);
    lay(out, kind, far);
    g = markShared(out.build());
    geos.set(key, g);
  }
  return g;
}

let shadowMat: THREE.MeshBasicMaterial | null = null;
const shadows = new Map<CarKind, THREE.BufferGeometry>();

/** A soft dark patch under a car, so it stands on the road in any light. */
export function contactShadow(kind: CarKind): THREE.Mesh {
  const { w, len } = SPECS[kind];
  let g = shadows.get(kind);
  if (!g) {
    const xs = [-w - 0.22, -w + 0.2, 0, w - 0.2, w + 0.22], zs = [-len / 2 - 0.25, -len / 2 + 0.3, 0, len / 2 - 0.3, len / 2 + 0.25];
    const pos: number[] = [], col: number[] = [], idx: number[] = [];
    zs.forEach((z, j) => xs.forEach((x, i) => {
      pos.push(x, 0.02, z);
      col.push(0, 0, 0, i === 0 || i === 4 || j === 0 || j === 4 ? 0 : 0.62);
    }));
    for (let j = 0; j < 4; j++) for (let i = 0; i < 4; i++) {
      const a = j * 5 + i;
      idx.push(a, a + 5, a + 1, a + 1, a + 5, a + 6);
    }
    g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute(col, 4));
    g.setIndex(idx);
    markShared(g);
    shadows.set(kind, g);
  }
  shadowMat ??= markShared(patchMaterial(new THREE.MeshBasicMaterial({ vertexColors: true, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 }), { key: 'car-shadow' }));
  return new THREE.Mesh(g, shadowMat);
}

const bases = new Map<string, THREE.Group>();

/** Near and far stand-ins behind one distance switch. */
export function carLod(near: THREE.Object3D, far: THREE.Object3D, distance = 40): THREE.LOD {
  const lod = new THREE.LOD();
  lod.addLevel(near, 0);
  lod.addLevel(far, distance, 0.1);
  return lod;
}

/**
 * A car as a model: clones share geometry. Without a colour its material is named like the old GLB paint
 * (`car-hatchback_body`, `car-van_body`), so `tinted` and the scene files' tints keep working.
 */
export function carModel(kind: CarKind, colour?: string): THREE.Group {
  const key = `${kind}:${colour ?? ''}`;
  let base = bases.get(key);
  if (!base) {
    const paint = colour ? new THREE.Color(colour) : null;
    const mat = carMaterial(kind === 'van' ? 'car-van_body' : 'car-hatchback_body');
    const near = new THREE.Group();
    const body = new THREE.Mesh(carGeometry(kind, false, paint), mat);
    const far = new THREE.Mesh(carGeometry(kind, true, paint), mat);
    body.castShadow = far.castShadow = true;
    body.receiveShadow = true;
    near.add(body, contactShadow(kind));
    base = new THREE.Group().add(carLod(near, far));
    base.userData.car = kind;
    markShared(base);
    bases.set(key, base);
  }
  return base.clone(true);
}

let bayMat: THREE.MeshStandardMaterial | null = null;
const bayGeos = new Map<string, THREE.BufferGeometry>();

/** A strip of asphalt under a parked car, from `near` metres towards the road to `away` from it (road at local x * side). */
export function parkingBay(side: number, near: number, away: number, len = 6): THREE.Mesh {
  const key = `${side}:${near}:${away}:${len}`;
  let g = bayGeos.get(key);
  if (!g) {
    const out = new Shell(lin(0.045, 0.047, 0.052));
    const x0 = side * near, x1 = -side * away;
    out.quad([x0, -0.012, -len / 2], [x1, -0.012, -len / 2], [x1, -0.012, len / 2], [x0, -0.012, len / 2], null, RUBBER, [0, 1, 0]);
    g = markShared(out.build());
    bayGeos.set(key, g);
  }
  bayMat ??= markShared(carMaterial());
  const m = new THREE.Mesh(g, bayMat);
  m.receiveShadow = true;
  return m;
}
