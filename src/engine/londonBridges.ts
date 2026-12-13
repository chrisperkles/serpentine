// Landmark structures that are more than a deck: Tower Bridge (two Gothic towers, high-level walkways, blue suspension
// chains) and a triumphal gate (Wellington Arch with its quadriga). Pure geometry into the quad builders of Bridges.ts;
// everything is placed from data (public/bridges/<id>.json: `landmark: "tower"` on a bridge, style "gate" on an overpass),
// nothing here knows a route.

import * as THREE from 'three';

type V3 = [number, number, number];
type RGB = [number, number, number];

/** What the builders draw into (the Quads of Bridges.ts). */
export interface QuadSink {
  quad(a: V3, b: V3, c: V3, d: V3, color: RGB, jitter?: number): void;
  box(x: number, z: number, fx: number, fz: number, hl: number, hw: number, y0: number, y1: number, color: RGB, topColor?: RGB): void;
}

export interface Sinks {
  stone: QuadSink;
  steel: QuadSink;
  concrete: QuadSink;
}

const col = (hex: string): RGB => {
  const c = new THREE.Color(hex);
  return [c.r, c.g, c.b];
};

const C = {
  stone: col('#b5ad9a'),
  stoneLight: col('#cdc6b3'),
  stoneDark: col('#8d8574'),
  window: col('#262a31'),
  slate: col('#3b414b'),
  blue: col('#2f56a6'),
  blueDark: col('#243f78'),
  white: col('#e8e8e2'),
  glass: col('#46586c'),
  bronze: col('#5d5a3c'),
  bronzeDark: col('#3f3d29'),
  gold: col('#9c8644'),
};

/** A local frame: origin, unit forward (along the road) and right vectors; points are (u forward, v right, y world). */
export class Frame {
  readonly ox: number;
  readonly oz: number;
  readonly fx: number;
  readonly fz: number;
  readonly rx: number;
  readonly rz: number;
  constructor(ox: number, oz: number, fx: number, fz: number) {
    this.ox = ox;
    this.oz = oz;
    this.fx = fx;
    this.fz = fz;
    this.rx = -fz;
    this.rz = fx;
  }
  p(u: number, v: number, y: number): V3 {
    return [this.ox + this.fx * u + this.rx * v, y, this.oz + this.fz * u + this.rz * v];
  }
}

/** A quad whose normal points away from `inside` (a point in the solid), whatever order the corners were given in. */
function face(q: QuadSink, a: V3, b: V3, c: V3, d: V3, inside: V3, color: RGB, jitter = 0.05) {
  const ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2];
  const vx = d[0] - a[0], vy = d[1] - a[1], vz = d[2] - a[2];
  const nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
  const mx = (a[0] + c[0]) / 2 - inside[0], my = (a[1] + c[1]) / 2 - inside[1], mz = (a[2] + c[2]) / 2 - inside[2];
  if (nx * mx + ny * my + nz * mz >= 0) q.quad(a, b, c, d, color, jitter);
  else q.quad(a, d, c, b, color, jitter);
}

/** Pointed (two-centre) arch: height above the springing at lateral position x, for half width w. */
const pointed = (x: number, w: number): number => {
  const ax = Math.abs(x);
  return Math.sqrt(Math.max(0, 4 * w * w - (ax + w) * (ax + w)));
};

/** A prism of `sides` faces round (u, v), for columns, turrets and roofs; `top` radius < r makes a cone-like taper. */
function prism(q: QuadSink, f: Frame, u: number, v: number, r: number, sides: number, y0: number, y1: number, color: RGB, topR = r, rot = Math.PI / sides) {
  const ring = (rad: number, y: number) =>
    Array.from({ length: sides }, (_, i): V3 => f.p(u + Math.cos(rot + (i * 2 * Math.PI) / sides) * rad, v + Math.sin(rot + (i * 2 * Math.PI) / sides) * rad, y));
  const lo = ring(r, y0), hi = ring(topR, y1);
  const inside = f.p(u, v, (y0 + y1) / 2);
  for (let i = 0; i < sides; i++) {
    const j = (i + 1) % sides;
    face(q, lo[i], lo[j], hi[j], hi[i], inside, color, 0.03);
  }
}

/** A pyramid / spire: a square or round base shrinking to a point. */
function spire(q: QuadSink, f: Frame, u: number, v: number, hl: number, hw: number, y0: number, y1: number, color: RGB, tipU = u, tipV = v) {
  const tip = f.p(tipU, tipV, y1);
  const corners = [f.p(u - hl, v - hw, y0), f.p(u + hl, v - hw, y0), f.p(u + hl, v + hw, y0), f.p(u - hl, v + hw, y0)];
  const inside = f.p(u, v, (y0 + y1) / 2);
  for (let i = 0; i < 4; i++) face(q, corners[i], corners[(i + 1) % 4], tip, tip, inside, color, 0.04);
}

// ------------------------------------------------------------------------------------------------------------ Tower Bridge

export interface TowerOptions {
  /** Deck top at the tower (world y) and where the water is (for the pier below). */
  deckY: number;
  waterY: number;
  /** Half width of the clear passage through the tower (m). */
  passage: number;
  /** Tower height above the deck (m); the real one is 65 m above the water. */
  height: number;
  /** Footprint half sizes: along the road and across it. */
  halfL: number;
  halfW: number;
}

/**
 * One Gothic tower with a pointed-arch passage for the road: granite-clad body with window recesses and string courses,
 * four corner turrets, a steep slate roof. `f` is on the road's centre line at the tower's middle.
 */
export function gothicTower(s: Sinks, f: Frame, o: TowerOptions) {
  const { stone, steel } = s;
  const { deckY, passage: P, halfL, halfW } = o;
  const y0 = o.waterY - 3;
  const bodyTop = deckY + o.height * 0.62;
  const spring = deckY + 3.2;
  const inside = f.p(0, 0, deckY + 5);
  const archAt = (v: number) => spring + pointed(v, P);
  // the pier in the river, a little wider than the tower
  const pl = halfL + 2.5, pw = halfW + 2.5;
  const pierTop = deckY - 1.0;
  const pc = f.p(0, 0, 0);
  for (const [u, v, uu, vv] of [[-pl, -pw, pl, -pw], [pl, -pw, pl, pw], [pl, pw, -pl, pw], [-pl, pw, -pl, -pw]] as const) {
    face(stone, f.p(u, v, y0), f.p(uu, vv, y0), f.p(uu, vv, pierTop), f.p(u, v, pierTop), [pc[0], deckY, pc[2]], C.stoneDark);
  }
  stone.quad(f.p(-pl, -pw, pierTop), f.p(pl, -pw, pierTop), f.p(pl, pw, pierTop), f.p(-pl, pw, pierTop), C.stoneDark);
  // body: the two long faces (u = +/-halfL) have the passage cut out; the side faces (v = +/-halfW) are solid
  const vs: number[] = [];
  for (let v = -halfW; v < halfW - 1e-6; v += 0.75) vs.push(v);
  vs.push(halfW);
  for (const u of [-halfL, halfL]) {
    for (let i = 0; i + 1 < vs.length; i++) {
      const v0 = vs[i], v1 = vs[i + 1];
      const b0 = Math.abs(v0) < P ? archAt(v0) : pierTop, b1 = Math.abs(v1) < P ? archAt(v1) : pierTop;
      face(stone, f.p(u, v0, b0), f.p(u, v1, b1), f.p(u, v1, bodyTop), f.p(u, v0, bodyTop), inside, C.stone);
    }
    // the hood moulding round the arch: a lighter band standing proud
    for (let i = 0; i + 1 < vs.length; i++) {
      const v0 = vs[i], v1 = vs[i + 1];
      if (Math.abs(v0) > P + 0.9 || Math.abs(v1) > P + 0.9) continue;
      const w = 0.9;
      const t0 = Math.abs(v0) < P ? archAt(v0) : pierTop, t1 = Math.abs(v1) < P ? archAt(v1) : pierTop;
      const k = Math.sign(u) * 0.18;
      face(stone, f.p(u + k, v0, t0), f.p(u + k, v1, t1), f.p(u + k, v1, t1 + w), f.p(u + k, v0, t0 + w), inside, C.stoneLight);
    }
  }
  for (const v of [-halfW, halfW]) {
    face(stone, f.p(-halfL, v, pierTop), f.p(halfL, v, pierTop), f.p(halfL, v, bodyTop), f.p(-halfL, v, bodyTop), inside, C.stone);
  }
  // inside the passage: the walls to the springing and the pointed vault
  for (const sg of [-1, 1]) {
    face(stone, f.p(-halfL, sg * P, deckY), f.p(halfL, sg * P, deckY), f.p(halfL, sg * P, spring), f.p(-halfL, sg * P, spring), inside, C.stoneDark);
  }
  for (let i = 0; i + 1 < vs.length; i++) {
    const v0 = vs[i], v1 = vs[i + 1];
    if (Math.abs(v0) >= P || Math.abs(v1) >= P) continue;
    face(stone, f.p(-halfL, v0, archAt(v0)), f.p(halfL, v0, archAt(v0)), f.p(halfL, v1, archAt(v1)), f.p(-halfL, v1, archAt(v1)), f.p(0, 0, deckY), C.stoneDark);
  }
  // roof of the body, then string courses and window recesses
  stone.quad(f.p(-halfL, -halfW, bodyTop), f.p(halfL, -halfW, bodyTop), f.p(halfL, halfW, bodyTop), f.p(-halfL, halfW, bodyTop), C.stoneDark);
  const bands = [Math.max(archAt(0) + 1.2, deckY + 14.5), deckY + 24.7, bodyTop - 1.2];
  for (const y of bands) {
    stone.box(f.ox, f.oz, f.fx, f.fz, halfL + 0.3, halfW + 0.3, y, y + 0.6, C.stoneLight);
  }
  // pointed window recesses, two tiers on every face
  const win = (u: number, v: number, nu: number, nv: number, y: number, h: number) => {
    // Measure width along the facade tangent, depth along its outward normal.
    const p = (t: number, dy: number, depth: number) => f.p(u + nu * depth - nv * t, v + nv * depth + nu * t, y + dy);
    const inset = (w: number, pad: number, depth: number, colour: RGB) => {
      const l = p(-w, h * 0.76, depth), r = p(w, h * 0.76, depth), tip = p(0, h + pad, depth);
      face(stone, p(-w, -pad, depth), p(w, -pad, depth), r, l, inside, colour, 0);
      face(stone, l, r, tip, tip, inside, colour, 0);
    };
    inset(1.02, 0.23, 0.09, C.stoneLight);
    inset(0.79, 0, 0.15, C.window);
    face(stone, p(-0.08, 0, 0.2), p(0.08, 0, 0.2), p(0.08, h * 0.95, 0.2), p(-0.08, h * 0.95, 0.2), inside, C.stoneLight, 0);
  };
  for (const [tier, h] of [[deckY + 8, 4.5], [deckY + 17.5, 5.8], [deckY + 26.4, 5.4]] as const) {
    if (tier + h > bodyTop - 1.5) continue;
    for (const u of [-halfL, halfL]) {
      for (let k = -2; k <= 2; k++) {
        const v = k * (halfW / 2.6);
        if (Math.abs(v) < P + 1 && tier < archAt(Math.max(0, Math.abs(v) - 1)) + 1.4) continue;
        win(u, v, Math.sign(u), 0, tier, h);
      }
    }
    for (const v of [-halfW, halfW]) {
      for (let k = -1; k <= 1; k++) win(k * (halfL / 1.8), v, 0, Math.sign(v), tier, h);
    }
  }
  // corner turrets with slate caps, and the steep central roof
  const tr = 1.7;
  for (const su of [-1, 1]) {
    for (const sv of [-1, 1]) {
      const u = su * (halfL - 1.0), v = sv * (halfW - 1.0);
      prism(stone, f, u, v, tr, 8, deckY, bodyTop + o.height * 0.2, C.stone);
      for (const y of [...bands, bodyTop + o.height * 0.19]) {
        prism(stone, f, u, v, tr + 0.24, 8, y, y + 0.6, C.stoneLight);
      }
      prism(steel, f, u, v, tr + 0.25, 8, bodyTop + o.height * 0.2, bodyTop + o.height * 0.26, C.slate, 0.01);
      prism(steel, f, u, v, 0.12, 4, bodyTop + o.height * 0.26, bodyTop + o.height * 0.3, C.gold, 0.05);
    }
  }
  const rl = halfL - 3.2, rw = halfW - 3.2;
  stone.box(f.ox, f.oz, f.fx, f.fz, rl, rw, bodyTop, bodyTop + o.height * 0.12, C.stone);
  spire(steel, f, 0, 0, rl + 0.4, rw + 0.4, bodyTop + o.height * 0.12, bodyTop + o.height * 0.38, C.slate);
}

export interface TowerBridgeOptions {
  /** Deck points: `at(s)` is the frame on the road's centre line at route metre s, `y` the deck top. */
  at: (s: number) => { f: Frame; y: number };
  a: number;
  b: number;
  /** Route metres of the two tower centres. */
  towers: [number, number];
  waterY: number;
  /** Half width of the deck (railing to railing). */
  half: number;
  height?: number;
  /** Ground height at a world point (shore pylons stand on it). */
  groundAt: (x: number, z: number) => number;
}

/** The whole of Tower Bridge round its (already built) deck: towers, walkways, chains, hangers, shore pylons. */
export function towerBridge(s: Sinks, o: TowerBridgeOptions) {
  const { steel, stone } = s;
  const height = o.height ?? 56;
  const passage = o.half + 0.9;
  const halfW = passage + 7.5;
  const halfL = 10.5;
  const fr = o.towers.map((t) => o.at(t));
  fr.forEach((t) => gothicTower(s, t.f, { deckY: t.y, waterY: o.waterY, passage, height, halfL, halfW }));
  const [t0, t1] = fr;
  // high-level walkways: two glazed boxes between the towers, blue and white, carried on the towers' inner faces
  const wy = t0.y + height * 0.55;
  const span = Math.hypot(t1.f.ox - t0.f.ox, t1.f.oz - t0.f.oz);
  const dir = new THREE.Vector2(t1.f.ox - t0.f.ox, t1.f.oz - t0.f.oz).normalize();
  const wf = new Frame(t0.f.ox, t0.f.oz, dir.x, dir.y);
  for (const sg of [-1, 1]) {
    const v = sg * (passage + 3.2);
    const u0 = halfL - 0.2, u1 = span - halfL + 0.2;
    steel.box(wf.ox + wf.fx * (u0 + u1) / 2 + wf.rx * v, wf.oz + wf.fz * (u0 + u1) / 2 + wf.rz * v, wf.fx, wf.fz, (u1 - u0) / 2, 1.9, wy, wy + 0.5, C.blueDark);
    steel.box(wf.ox + wf.fx * (u0 + u1) / 2 + wf.rx * v, wf.oz + wf.fz * (u0 + u1) / 2 + wf.rz * v, wf.fx, wf.fz, (u1 - u0) / 2, 1.8, wy + 0.5, wy + 2.9, C.glass);
    steel.box(wf.ox + wf.fx * (u0 + u1) / 2 + wf.rx * v, wf.oz + wf.fz * (u0 + u1) / 2 + wf.rz * v, wf.fx, wf.fz, (u1 - u0) / 2, 2.0, wy + 2.9, wy + 3.4, C.white);
    // frame posts every 3 m, in white
    for (let u = u0 + 1.5; u < u1; u += 3) {
      steel.box(wf.ox + wf.fx * u + wf.rx * (v - 1.85), wf.oz + wf.fz * u + wf.rz * (v - 1.85), wf.fx, wf.fz, 0.09, 0.09, wy + 0.5, wy + 2.9, C.white);
      steel.box(wf.ox + wf.fx * u + wf.rx * (v + 1.85), wf.oz + wf.fz * u + wf.rz * (v + 1.85), wf.fx, wf.fz, 0.09, 0.09, wy + 0.5, wy + 2.9, C.white);
    }
  }
  // chains from each tower down to its shore pylons, with hangers to the deck
  const cv = o.half + 0.1;
  const chainTop = t0.y + height * 0.5;
  for (const [i, tw] of o.towers.entries()) {
    const shoreS = i === 0 ? o.a + 8 : o.b - 8;
    const end = o.at(shoreS);
    const endY = end.y + 12;
    const len = Math.abs(tw - shoreS);
    const N = Math.max(8, Math.round(len / 1.5));
    // t = 0 at the shore pylon, 1 at the tower: a chain sags between them, steeper toward the tower
    const pt = (k: number, sg: number): V3 => o.at(shoreS + (tw - shoreS) * (k / N)).f.p(0, sg * cv, endY + (chainTop - endY) * Math.pow(k / N, 1.9));
    for (const sg of [-1, 1]) {
      for (let k = 1; k <= N; k++) {
        const a = pt(k - 1, sg), b = pt(k, sg);
        const hl = Math.hypot(b[0] - a[0], b[2] - a[2]);
        if (hl < 1e-3) continue;
        const ym = (a[1] + b[1]) / 2;
        steel.box((a[0] + b[0]) / 2, (a[2] + b[2]) / 2, (b[0] - a[0]) / hl, (b[2] - a[2]) / hl, hl / 2 + 0.03, 0.32, ym - 0.4, ym + 0.4, C.blue);
        if (k < N && k % 4 === 0) {
          const d = o.at(shoreS + (tw - shoreS) * (k / N));
          steel.box(b[0], b[2], d.f.fx, d.f.fz, 0.06, 0.06, d.y + 1.0, b[1] - 0.6, C.white);
        }
      }
    }
    // the shore pylons: stone, square, with a small pointed cap, one beside each chain
    for (const sg of [-1, 1]) {
      const pe = end.f.p(0, sg * (cv + 0.1), 0);
      const g = o.groundAt(pe[0], pe[2]);
      const base = Number.isFinite(g) ? Math.min(g, end.y - 1) : end.y - 8;
      stone.box(pe[0], pe[2], end.f.fx, end.f.fz, 2.0, 1.6, base - 0.4, endY + 0.4, C.stone);
      stone.box(pe[0], pe[2], end.f.fx, end.f.fz, 2.2, 1.8, end.y + 4.5, end.y + 5.1, C.stoneLight);
      spire(steel, new Frame(pe[0], pe[2], end.f.fx, end.f.fz), 0, 0, 2.2, 1.9, endY + 0.4, endY + 4.4, C.slate);
    }
  }
}

// ------------------------------------------------------------------------------------------------------------ the gate

export interface GateOptions {
  /** Frame on the road's centre line in the middle of the gate; u runs along the road. */
  f: Frame;
  /** Road surface height. */
  y: number;
  /** Half width of the opening (m) and half size of the block along the road and across it. */
  opening: number;
  halfL: number;
  halfW: number;
  height: number;
  /** Put a bronze quadriga on top. */
  quadriga: boolean;
}

/**
 * A triumphal arch over the road: a stone block with a round-headed passage, paired columns on both faces, an
 * entablature and attic, and (optionally) a bronze four-horse chariot group on top.
 */
export function triumphalGate(s: Sinks, o: GateOptions) {
  const { stone } = s;
  const { f, y, opening: W, halfL, halfW } = o;
  const top = y + o.height;
  const spring = y + 5.2;
  const inside = f.p(0, 0, y + 6);
  const archAt = (v: number) => spring + Math.sqrt(Math.max(0, W * W - v * v));
  const vs: number[] = [];
  for (let v = -halfW; v < halfW - 1e-6; v += 0.6) vs.push(v);
  vs.push(halfW);
  for (const u of [-halfL, halfL]) {
    for (let i = 0; i + 1 < vs.length; i++) {
      const v0 = vs[i], v1 = vs[i + 1];
      const b0 = Math.abs(v0) < W ? archAt(v0) : y - 0.3, b1 = Math.abs(v1) < W ? archAt(v1) : y - 0.3;
      face(stone, f.p(u, v0, b0), f.p(u, v1, b1), f.p(u, v1, top), f.p(u, v0, top), inside, C.stone);
    }
  }
  for (const v of [-halfW, halfW]) face(stone, f.p(-halfL, v, y - 0.3), f.p(halfL, v, y - 0.3), f.p(halfL, v, top), f.p(-halfL, v, top), inside, C.stone);
  for (const sg of [-1, 1]) face(stone, f.p(-halfL, sg * W, y), f.p(halfL, sg * W, y), f.p(halfL, sg * W, spring), f.p(-halfL, sg * W, spring), inside, C.stoneDark);
  for (let i = 0; i + 1 < vs.length; i++) {
    const v0 = vs[i], v1 = vs[i + 1];
    if (Math.abs(v0) >= W || Math.abs(v1) >= W) continue;
    face(stone, f.p(-halfL, v0, archAt(v0)), f.p(halfL, v0, archAt(v0)), f.p(halfL, v1, archAt(v1)), f.p(-halfL, v1, archAt(v1)), f.p(0, 0, y), C.stoneDark);
  }
  stone.quad(f.p(-halfL, -halfW, top), f.p(halfL, -halfW, top), f.p(halfL, halfW, top), f.p(-halfL, halfW, top), C.stoneDark);
  // entablature and cornice, attic course, plinth
  const ent = y + o.height * 0.72;
  stone.box(f.ox, f.oz, f.fx, f.fz, halfL + 0.5, halfW + 0.5, ent, ent + 1.1, C.stoneLight);
  stone.box(f.ox, f.oz, f.fx, f.fz, halfL + 0.25, halfW + 0.25, top - 0.7, top, C.stoneLight);
  // plinth beside the passage only: the road runs through the arch
  for (const sg of [-1, 1]) {
    const c = f.p(0, (sg * (W + halfW + 0.3)) / 2, 0);
    stone.box(c[0], c[2], f.fx, f.fz, halfL + 0.3, (halfW + 0.3 - W) / 2, y - 0.3, y + 1.2, C.stoneDark);
  }
  // Corinthian-ish columns: four per face, standing proud of the wall, each with a capital and base
  const colH = ent - y - 1.2;
  for (const su of [-1, 1]) {
    for (const v of [-halfW + 1.6, -halfW + 3.9, halfW - 3.9, halfW - 1.6]) {
      prism(stone, f, su * (halfL + 0.55), v, 0.62, 12, y + 1.2, y + 1.2 + colH, C.stoneLight, 0.55);
      stone.box(f.p(su * (halfL + 0.55), v, 0)[0], f.p(su * (halfL + 0.55), v, 0)[2], f.fx, f.fz, 0.85, 0.85, y + 1.2 + colH - 0.1, y + 1.2 + colH + 0.55, C.stoneLight);
    }
  }
  if (!o.quadriga) return;
  // the horses face the rider coming through the arch
  quadriga(s, new Frame(f.ox, f.oz, -f.fx, -f.fz), top);
}

/** A four-sided tapering rod from `a` to `b` (frame coordinates u, v, y): legs, necks, tails, arms, wing spars. */
function rod(q: QuadSink, f: Frame, a: V3, b: V3, r0: number, r1: number, color: RGB, jitter = 0.03) {
  const pa = f.p(a[0], a[1], a[2]), pb = f.p(b[0], b[1], b[2]);
  const dx = pb[0] - pa[0], dy = pb[1] - pa[1], dz = pb[2] - pa[2];
  const dl = Math.hypot(dx, dy, dz) || 1;
  const d: V3 = [dx / dl, dy / dl, dz / dl];
  // a side axis that is never parallel to the rod
  const ref: V3 = Math.abs(d[1]) > 0.9 ? [f.fx, 0, f.fz] : [0, 1, 0];
  const c: V3 = [d[1] * ref[2] - d[2] * ref[1], d[2] * ref[0] - d[0] * ref[2], d[0] * ref[1] - d[1] * ref[0]];
  const l1 = Math.hypot(c[0], c[1], c[2]) || 1;
  const s1: V3 = [c[0] / l1, c[1] / l1, c[2] / l1];
  const s2: V3 = [d[1] * s1[2] - d[2] * s1[1], d[2] * s1[0] - d[0] * s1[2], d[0] * s1[1] - d[1] * s1[0]];
  const ring = (p: V3, r: number): V3[] =>
    ([[1, 1], [-1, 1], [-1, -1], [1, -1]] as const).map(([i, j]): V3 => [
      p[0] + (s1[0] * i + s2[0] * j) * r, p[1] + (s1[1] * i + s2[1] * j) * r, p[2] + (s1[2] * i + s2[2] * j) * r,
    ]);
  const lo = ring(pa, r0), hi = ring(pb, r1);
  const inside: V3 = [(pa[0] + pb[0]) / 2, (pa[1] + pb[1]) / 2, (pa[2] + pb[2]) / 2];
  for (let i = 0; i < 4; i++) face(q, lo[i], lo[(i + 1) % 4], hi[(i + 1) % 4], hi[i], inside, color, jitter);
  face(q, hi[0], hi[1], hi[2], hi[3], inside, color, jitter);
  face(q, lo[0], lo[1], lo[2], lo[3], inside, color, jitter);
}

/**
 * The bronze on top of the arch (Peace descending in a chariot drawn by four horses, a boy at the horses' heads): a
 * silhouette against the sky, so a dark green-black bronze, long-bodied horses with rearing necks and raised forelegs,
 * and a winged figure with an arm up. The group faces along +u (the road's direction), 6 m high.
 */
function quadriga(s: Sinks, f: Frame, top: number) {
  const { stone, steel } = s;
  const dark = col('#2d3329'), mid = col('#3d4535'), edge = col('#566045');
  stone.box(f.ox, f.oz, f.fx, f.fz, 4.4, 5.0, top, top + 1.1, C.stoneDark);
  stone.box(f.ox, f.oz, f.fx, f.fz, 4.0, 4.6, top + 1.1, top + 1.5, C.stoneLight);
  const by = top + 1.5;
  for (let i = 0; i < 4; i++) {
    const v = -2.85 + i * 1.9;
    // each horse is a touch different so the four do not read as one stamped shape
    const lift = i % 2 === 0 ? 0.35 : 0, k = 0.92 + (i % 3) * 0.05;
    // barrel: rump low behind, chest high in front
    rod(steel, f, [-1.1, v, by + 1.9], [0.9 * k, v, by + 2.35 + lift * 0.4], 0.52, 0.55, mid);
    // neck rising and arching, then the head dropping forward
    rod(steel, f, [0.8 * k, v, by + 2.3 + lift * 0.4], [1.35 * k, v, by + 3.45 + lift], 0.34, 0.22, mid);
    rod(steel, f, [1.35 * k, v, by + 3.45 + lift], [1.95 * k, v, by + 3.2 + lift], 0.2, 0.12, dark);
    rod(steel, f, [1.3 * k, v, by + 3.5 + lift], [1.1 * k, v, by + 3.0 + lift], 0.05, 0.03, edge); // mane crest
    // forelegs: one flung forward and up, one bent
    rod(steel, f, [0.7 * k, v - 0.15, by + 2.0], [1.45 * k, v - 0.15, by + 2.2 + lift], 0.15, 0.1, dark);
    rod(steel, f, [1.45 * k, v - 0.15, by + 2.2 + lift], [1.85 * k, v - 0.15, by + 1.65 + lift], 0.1, 0.07, dark);
    rod(steel, f, [0.5 * k, v + 0.15, by + 1.95], [0.9 * k, v + 0.15, by + 1.3], 0.15, 0.1, dark);
    rod(steel, f, [0.9 * k, v + 0.15, by + 1.3], [0.85 * k, v + 0.15, by + 0.05], 0.1, 0.07, dark);
    // hind legs planted, a tail streaming back
    for (const dv of [-0.17, 0.17]) rod(steel, f, [-0.95, v + dv, by + 1.9], [-1.15, v + dv, by + 0.05], 0.17, 0.08, dark);
    rod(steel, f, [-1.15, v, by + 2.2], [-2.0, v, by + 1.5], 0.09, 0.04, dark);
  }
  // pole between the middle pair, the chariot behind and its wheels
  rod(steel, f, [-3.0, 0, by + 1.5], [1.0, 0, by + 2.0], 0.1, 0.07, dark);
  stone.box(f.ox, f.oz, f.fx, f.fz, 1.1, 1.3, by + 0.55, by + 0.6, C.stoneDark);
  const cp = f.p(-3.0, 0, 0);
  steel.box(cp[0], cp[2], f.fx, f.fz, 1.25, 1.35, by + 0.7, by + 2.1, mid);
  for (const sv of [-1, 1]) {
    const w = f.p(-3.0, sv * 1.55, 0);
    steel.box(w[0], w[2], f.fx, f.fz, 0.75, 0.1, by + 0.05, by + 1.55, dark);
  }
  // Peace: robed figure, a head, one arm raised with the wreath, two big wings swept back
  prism(steel, f, -3.0, 0, 0.5, 8, by + 2.1, by + 4.4, mid, 0.3);
  prism(steel, f, -3.0, 0, 0.26, 8, by + 4.4, by + 5.1, edge, 0.2);
  rod(steel, f, [-3.0, 0.3, by + 4.2], [-2.3, 0.9, by + 5.7], 0.12, 0.08, mid);
  rod(steel, f, [-2.3, 0.9, by + 5.7], [-2.2, 1.0, by + 6.0], 0.22, 0.2, edge);
  for (const sg of [-1, 1]) {
    rod(steel, f, [-3.2, sg * 0.4, by + 3.9], [-4.1, sg * 2.2, by + 5.9], 0.2, 0.08, dark);
    steel.quad(f.p(-3.2, sg * 0.4, by + 3.6), f.p(-4.6, sg * 2.5, by + 5.6), f.p(-4.3, sg * 2.7, by + 5.0), f.p(-3.3, sg * 0.7, by + 3.2), dark, 0.02);
    steel.quad(f.p(-3.3, sg * 0.7, by + 3.2), f.p(-4.3, sg * 2.7, by + 5.0), f.p(-4.6, sg * 2.5, by + 5.6), f.p(-3.2, sg * 0.4, by + 3.6), dark, 0.02);
  }
  // the boy at the horses' heads
  prism(steel, f, 2.4, 0, 0.22, 6, by + 0.0, by + 1.5, mid, 0.18);
  prism(steel, f, 2.4, 0, 0.17, 6, by + 1.5, by + 1.9, edge, 0.12);
}
