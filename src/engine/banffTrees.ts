// The Bow Valley's trees (biome.banffTrees): lodgepole pine, white and Engelmann spruce, Douglas-fir on the dry
// slopes of Tunnel Mountain and trembling aspen groves. The canopy model only says "conifer" or "broadleaf", so the
// species come from places: aspen where a low-frequency grove field is high, spruce near water, Douglas-fir on the
// Tunnel Mountain stretch, lodgepole everywhere else. Colours are the end of September whatever the real date (the
// app's seasonal tints would turn aspen brown in December).

import * as THREE from 'three';
import type { OsmWorld } from '../geo/osm.ts';
import { lonLatToWorld } from '../geo/mercator.ts';
import type { Route } from '../geo/route.ts';
import { HOODOO_IN } from './banffRock.ts';
import { Builder, REGIONS, rng, spruceGeometry, type RGB } from './treeModels.ts';

/** Tree slots the Banff biome fills (Vegetation.ts: the six near models and impostors, in this order). */
export type BanffSlot = 'spruceF' | 'spruceO' | 'beechF' | 'beechO' | 'extraA' | 'extraB';

const UP = new THREE.Vector3(0, 1, 0);

function hash2(x: number, y: number): number {
  let h = Math.imul(x | 0, 374761393) + Math.imul(y | 0, 668265263);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

/** Smooth value noise on a lattice of `cell` metres. */
function valueNoise(x: number, z: number, cell: number, seed: number): number {
  const gx = x / cell, gz = z / cell;
  const ix = Math.floor(gx), iz = Math.floor(gz);
  const fx = gx - ix, fz = gz - iz;
  const sx = fx * fx * (3 - 2 * fx), sz = fz * fz * (3 - 2 * fz);
  const a = hash2(ix + seed, iz), b = hash2(ix + 1 + seed, iz), c = hash2(ix + seed, iz + 1), d = hash2(ix + 1 + seed, iz + 1);
  return a + (b - a) * sx + (c - a) * sz + (a - b - c + d) * sx * sz;
}

/**
 * Lodgepole pine, height 1: a thin straight trunk bare for the lower ~60 %, then a short narrow crown of a few
 * upswept branches whose needle sprays leave the trunk visible. Crown radius ~0.13.
 */
export function lodgepoleGeometry(seed = 1, crownBase = 0.58, fullness = 1): THREE.BufferGeometry {
  const b = new Builder();
  const r = rng(seed * 13 + 5);
  const lean = new THREE.Vector3(r() - 0.5, 0, r() - 0.5).multiplyScalar(0.03);
  b.limb(new THREE.Vector3(0, -0.05, 0), new THREE.Vector3(lean.x * 0.5, 0.55, lean.z * 0.5), 0.0095, 0.0065, 6, REGIONS.barkDark, 0.2, 0.34);
  b.limb(new THREE.Vector3(lean.x * 0.5, 0.55, lean.z * 0.5), new THREE.Vector3(lean.x, 0.97, lean.z), 0.0055, 0.002, 6, REGIONS.barkDark, 0.3, 0.45);
  // a dark core of narrow vertical cards so the crown does not read as a skeleton from a distance
  for (let j = 0; j < 3; j++) {
    const a = (j / 3) * Math.PI + r() * 0.4;
    const dir = new THREE.Vector3(Math.cos(a), 0, Math.sin(a));
    const y0 = crownBase + 0.04, y1 = 0.96;
    const n = new THREE.Vector3(-dir.z, 0.4, dir.x).normalize();
    b.quad(
      [dir.clone().multiplyScalar(-0.04).setY(y0), dir.clone().multiplyScalar(0.04).setY(y0), dir.clone().multiplyScalar(0.012).setY(y1), dir.clone().multiplyScalar(-0.012).setY(y1)],
      [n, n, n, n], REGIONS.branch, [0.3, 0.3, 0.42, 0.42], j % 2 === 1, [0.15, 0.9],
    );
  }
  const whorls = Math.round(11 * (0.7 + 0.3 * fullness));
  for (let k = 0; k < whorls; k++) {
    const rel = (k + r() * 0.5) / whorls;
    const y = crownBase + rel * (0.95 - crownBase);
    // widest low in the crown, tapering to a blunt top
    const len = 0.04 + 0.12 * Math.pow(1 - rel, 0.75) * fullness;
    const count = rel < 0.5 ? 5 : 4;
    const twist = r() * Math.PI * 2;
    for (let j = 0; j < count; j++) {
      const a = twist + (j / count) * Math.PI * 2 + (r() - 0.5) * 0.7;
      const dir = new THREE.Vector3(Math.cos(a), 0, Math.sin(a));
      const side = new THREE.Vector3(-dir.z, 0, dir.x);
      const l = len * (0.7 + r() * 0.6);
      // lodgepole branches sweep up at the tip rather than drooping like a spruce's
      const lift = l * (0.15 + 0.2 * rel) * (r() * 0.8 + 0.3);
      const by = y + (r() - 0.5) * 0.04;
      const ao0 = 0.35 + 0.25 * rel, ao1 = 0.78 + 0.2 * rel;
      const nOut = dir.clone().setY(0.6).normalize();
      const nIn = dir.clone().multiplyScalar(0.3).setY(0.9).normalize();
      const p0 = new THREE.Vector3(0, by, 0).addScaledVector(dir, 0.008);
      const p1 = new THREE.Vector3(0, by + lift, 0).addScaledVector(dir, 0.008 + l);
      const hgt = l * 0.55;
      b.quad(
        [p0.clone().add(new THREE.Vector3(0, -hgt * 0.4, 0)), p1.clone().add(new THREE.Vector3(0, -hgt * 0.4, 0)), p1.clone().add(new THREE.Vector3(0, hgt * 0.6, 0)), p0.clone().add(new THREE.Vector3(0, hgt * 0.6, 0))],
        [nIn, nOut, nOut, nIn], REGIONS.branch, [ao0, ao1, ao1, ao0], j % 2 === 0, [0.1, 0.95],
      );
      const roll = (r() < 0.5 ? 1 : -1) * (0.2 + r() * 0.4);
      const wid = l * (0.5 + r() * 0.2);
      const fw = side.clone().multiplyScalar(Math.cos(roll) * wid).setY(Math.sin(roll) * wid);
      b.quad([p0.clone().sub(fw), p1.clone().sub(fw), p1.clone().add(fw), p0.clone().add(fw)], [nIn, nOut, nOut, nIn], REGIONS.branch, [ao0, ao1, ao1, ao0], j % 2 === 1, [0.12, 0.88]);
    }
  }
  for (let j = 0; j < 2; j++) {
    const a = (j / 2) * Math.PI;
    const d = new THREE.Vector3(Math.cos(a), 0, Math.sin(a)).multiplyScalar(0.03);
    b.quad(
      [new THREE.Vector3(-d.x + lean.x, 0.9, -d.z + lean.z), new THREE.Vector3(d.x + lean.x, 0.9, d.z + lean.z), new THREE.Vector3(d.x * 0.2 + lean.x, 1.02, d.z * 0.2 + lean.z), new THREE.Vector3(-d.x * 0.2 + lean.x, 1.02, -d.z * 0.2 + lean.z)],
      [UP, UP, UP, UP], REGIONS.branch, [0.85, 0.85, 1, 1],
    );
  }
  return b.build();
}

/**
 * Trembling aspen, height 1: a slim, pale trunk with dark scars, a narrow oval crown of small round leaves that
 * flutter. `width` scales the crown (open-grown aspen are rounder); crown radius ~0.16 * width.
 */
export function aspenGeometry(seed = 1, crownBase = 0.4, width = 1): THREE.BufferGeometry {
  const b = new Builder();
  const r = rng(seed * 17 + 3);
  const top = 0.98;
  const cy = crownBase + (top - crownBase) * 0.5;
  const ry = (top - crownBase) * 0.5;
  const rx = 0.17 * width;
  // chalky white bole with black eye scars; tints are multipliers on the dark-bark texture, so they run above 1
  const bark = (i: number, k: number): RGB => {
    const n = Math.sin(i * 5.3 + k * 19.7 + seed) * 0.5 + 0.5;
    const v = (3.0 + n * 0.8) * (i < 1 ? 0.5 : 1);
    return [v, v * 0.97, v * 0.9];
  };
  const trunk = [new THREE.Vector3(0, -0.05, 0), new THREE.Vector3(0.004, 0.25, 0), new THREE.Vector3(-0.003, crownBase + ry * 0.7, 0.004), new THREE.Vector3(0, top - 0.05, 0)];
  b.tube(trunk, [0.0105, 0.0085, 0.0065, 0.002], 6, REGIONS.barkLight, bark);
  const clumps: THREE.Vector3[] = [];
  const limbs = 5;
  for (let k = 0; k < limbs; k++) {
    const a = (k / limbs) * Math.PI * 2 + r() * 0.8;
    const from = new THREE.Vector3(0, crownBase + ry * (0.1 + r() * 0.5), 0);
    const to = new THREE.Vector3(Math.cos(a) * rx * (0.4 + r() * 0.5), cy + ry * (-0.1 + r() * 0.7), Math.sin(a) * rx * (0.4 + r() * 0.5));
    b.limb(from, to, 0.004, 0.0018, 4, REGIONS.barkLight, 1.6, 1.4);
    clumps.push(to);
  }
  clumps.push(new THREE.Vector3((r() - 0.5) * rx * 0.3, top - ry * 0.25, (r() - 0.5) * rx * 0.3));
  const cards = 190;
  for (let k = 0; k < cards; k++) {
    const cl = clumps[k % clumps.length];
    const u = r() * 2 - 1, a = r() * Math.PI * 2, sq = Math.sqrt(1 - u * u);
    const dir = new THREE.Vector3(Math.cos(a) * sq, u * 0.8 + 0.1, Math.sin(a) * sq).normalize();
    const c = cl.clone().addScaledVector(dir, rx * (0.2 + r() * 0.7));
    c.y = Math.min(c.y, top);
    const outward = dir.clone().add(new THREE.Vector3(c.x, (c.y - cy) * 0.4, c.z).normalize().multiplyScalar(0.6)).normalize();
    const size = (0.026 + r() * 0.02) * Math.max(0.85, width * 0.9);
    const t1 = new THREE.Vector3().crossVectors(outward, Math.abs(outward.y) > 0.9 ? new THREE.Vector3(1, 0, 0) : UP).normalize();
    const t2 = new THREE.Vector3().crossVectors(outward, t1).normalize();
    const spin = r() * Math.PI * 2;
    const e1 = t1.clone().multiplyScalar(Math.cos(spin)).add(t2.clone().multiplyScalar(Math.sin(spin))).multiplyScalar(size);
    const e2 = t1.clone().multiplyScalar(-Math.sin(spin)).add(t2.clone().multiplyScalar(Math.cos(spin))).multiplyScalar(size);
    const p = [c.clone().sub(e1).sub(e2), c.clone().add(e1).sub(e2), c.clone().add(e1).add(e2), c.clone().sub(e1).add(e2)];
    const n = outward.clone().add(new THREE.Vector3(0, 0.4, 0)).normalize();
    const rel = Math.min(1, Math.hypot(c.x / (rx * 1.2), (c.y - cy) / (ry * 1.1), c.z / (rx * 1.2)));
    const ao = (0.5 + 0.5 * rel) * (0.78 + 0.22 * Math.max(0, outward.y));
    b.quad(p, [n, n, n, n], REGIONS.leaves, [ao, ao, ao, ao], k % 2 === 0);
  }
  return b.build();
}

/**
 * The six near models in the slot order Vegetation.ts expects. White and Engelmann spruce and Douglas-fir share the
 * Norway-spruce model (a conical conifer with drooping branches); instance width and tint tell them apart.
 */
export function banffGeometries(): Record<BanffSlot, THREE.BufferGeometry> {
  return {
    spruceF: lodgepoleGeometry(1, 0.48, 0.95),
    spruceO: lodgepoleGeometry(4, 0.32, 1.2),
    beechF: aspenGeometry(2, 0.42, 0.85),
    beechO: aspenGeometry(7, 0.28, 1.25),
    extraA: spruceGeometry(3, 0.07),
    extraB: spruceGeometry(8, 0.2),
  };
}

// ---- where each species stands ----

export interface BanffGround {
  bluff(x: number, z: number): boolean;
  /** True within ~110 m of open water (spruce and willow country). */
  nearWater(x: number, z: number): boolean;
  /** 0..1, low frequency: high values are aspen groves. */
  grove(x: number, z: number): number;
}

const CELL = 20;

export function banffGround(route: Route, osm: OsmWorld, margin: number): BanffGround {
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
  ctx.strokeStyle = '#fff';
  ctx.lineWidth = (2 * 110) / CELL;
  ctx.lineJoin = 'round';
  const path = new Path2D();
  for (const poly of osm.water) {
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
  ctx.stroke(path);
  const water = ctx.getImageData(0, 0, W, H).data;
  // Bare bluff at the viewpoint. Preserve the trees either side of the opening.
  const [hx, hz] = lonLatToWorld(route.frame, -115.520055, 51.18854);
  // and a view window from the road to the pillars, from 180 m before the viewpoint
  let near = 0;
  for (let i = 1; i < route.n; i++) if ((route.x[i] - hx) ** 2 + (route.z[i] - hz) ** 2 < (route.x[near] - hx) ** 2 + (route.z[near] - hz) ** 2) near = i;
  const dl = Math.hypot(hx - route.x[near], hz - route.z[near]) || 1;
  const px = hx - ((hx - route.x[near]) / dl) * HOODOO_IN, pz = hz - ((hz - route.z[near]) / dl) * HOODOO_IN;
  const from = Math.max(0, near - Math.round(170 / route.step));
  const window = (x: number, z: number) => {
    const ax = route.x[from], az = route.z[from], dx = px - ax, dz = pz - az;
    const t = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz)));
    return Math.hypot(x - ax - dx * t, z - az - dz * t) < 8 + 30 * t;
  };
  return {
    bluff: (x, z) => (x - px) ** 2 + (z - pz) ** 2 < 50 ** 2 || (x - hx) ** 2 + (z - hz) ** 2 < 78 ** 2 || window(x, z),
    nearWater: (x, z) => {
      const c = Math.floor((x - x0) / CELL), r = Math.floor((z - z0) / CELL);
      return c >= 0 && r >= 0 && c < W && r < H && water[(r * W + c) * 4] > 128;
    },
    grove: (x, z) => 0.65 * valueNoise(x, z, 140, 11) + 0.35 * valueNoise(x, z, 55, 23),
  };
}

export type BanffAdd = (k: BanffSlot, x: number, y: number, z: number, w: number, h: number, rot: number, c: THREE.Color) => void;

// Tunnel Mountain's Douglas-fir slopes, route metres
const DOUG_FROM = 21500, DOUG_TO = 27500;

/**
 * Put one baked canopy peak into the scene as a Banff species.
 * `kind` is the canopy model's guess (1 conifer, 2 broadleaf), `dist` the distance to the road edge.
 */
export function placeBanffTree(
  g: BanffGround, add: BanffAdd, tint: THREE.Color, ground: (x: number, z: number) => number,
  t: { i: number; x: number; y: number; z: number; h: number; cr: number; kind: number; edge: boolean; dist: number; s: number },
) {
  const { i, x, y, z, h, cr, kind, edge, dist, s } = t;
  const r1 = hash2(i, 17), r2 = hash2(i, 29), r3 = hash2(i, 53), r4 = hash2(i, 61);
  if (g.bluff(x, z)) return;
  const rot = r2 * 6.283;
  const grove = g.grove(x, z);
  const wet = g.nearWater(x, z);
  const jitter = 0.85 + hash2(i, 41) * 0.3;
  // Short spires grow in patches at the forest edge, leaving the dam,
  // meadows without canopy and the open town approaches clear.
  if (dist > 4 && dist < 42 && h > 8 && s > 5600 && s < 26600 && (s < 10600 || s > 11600)) {
    const patch = valueNoise(x, z, 23, 41);
    if (patch > 0.32 && hash2(i, 117) < (s < 9500 ? 0.72 : 0.46)) {
      const a = hash2(i, 121) * 6.283, d = 3 + hash2(i, 123) * 4;
      const px = x + d * Math.cos(a), pz = z + d * Math.sin(a);
      const py = ground(px, pz);
      if (Number.isFinite(py) && !g.bluff(px, pz)) {
        const height = 2.1 + (0.45 + patch) * hash2(i, 127) * 6;
        tint.setRGB(0.27, 0.435, 0.26).multiplyScalar(0.78 + r4 * 0.54);
        add('extraA', px, py - 0.23, pz, height * (0.81 + r3 * 0.38), height, a, tint);
      }
    }
  }
  // aspen: the canopy model's broadleaves in grove country, and some small conifers standing in a grove
  const aspen = h < 19 && ((kind === 2 && grove > 0.3) || (kind === 1 && grove > 0.62 && h < 17 && r3 < 0.55) || (kind === 1 && wet && grove > 0.5 && h < 14 && r3 < 0.3));
  if (aspen) {
    // late September: gold with some lime and a few orange-red crowns, bright enough to show against the dark pines
    const q = hash2(i, 71);
    if (q < 0.62) tint.setRGB(2.2, 1.6, 0.16);
    else if (q < 0.84) tint.setRGB(1.9, 1.7, 0.18);
    else if (q < 0.94) tint.setRGB(2.0, 0.95, 0.14);
    else tint.setRGB(0.9, 1.15, 0.25);
    tint.multiplyScalar(0.85 + r4 * 0.3);
    const wide = Math.min(Math.max(cr * 0.8, h * 0.12), h * 0.2, 2.8);
    add(edge ? 'beechO' : 'beechF', x, y - 0.3, z, wide / (edge ? 0.2 : 0.145) * jitter, h * (0.9 + r4 * 0.2), rot, tint);
    return;
  }
  // Douglas-fir: big open crowns on Tunnel Mountain's dry slopes
  if (s > DOUG_FROM && s < DOUG_TO && h >= 12 && r3 < 0.55) {
    tint.setRGB(0.33, 0.49, 0.32).multiplyScalar(0.8 + r4 * 0.35);
    add('extraB', x, y - 0.4, z, Math.min(Math.max(cr * 0.9, h * 0.2), h * 0.34) / 0.24 * jitter, h, rot, tint);
    return;
  }
  // spruce: near water and in moist hollows, dark and narrow, branches to the ground
  const spruce = (wet && r3 < 0.7) || (grove < 0.3 && h >= 10 && r3 < 0.28) || (edge && dist < 25 && r3 < 0.1);
  if (spruce) {
    tint.setRGB(0.24, 0.405, 0.33).multiplyScalar(0.8 + r4 * 0.35);
    add('extraA', x, y - 0.4, z, Math.min(Math.max(cr * 0.8, h * 0.1), h * 0.19) / 0.24 * jitter, h * (0.85 + r1 * 0.2), rot, tint);
    return;
  }
  // lodgepole pine: yellowish-green, slender; the ones along the road keep more of their crown
  tint.setRGB(0.39, 0.51, 0.28).multiplyScalar(0.75 + r4 * 0.4);
  const slot: BanffSlot = edge ? 'spruceO' : 'spruceF';
  const wLodge = Math.min(Math.max(cr * 0.95, h * 0.08), h * 0.15) / 0.13 * jitter;
  add(slot, x, y - 0.4, z, wLodge, h * (0.9 + r1 * 0.2), rot, tint);
  // the canopy model finds one top per crown and the stands along the road are closer than that: a neighbour
  // two to three metres off in most stems within 70 m of the verge (lodgepole stands run 2 to 3 m between stems)
  if (dist > 5 && dist < 70 && h >= 9 && hash2(i, 83) < 0.6) {
    const a = hash2(i, 89) * 6.283, d = 2.2 + hash2(i, 97) * 1.6;
    tint.multiplyScalar(0.9 + hash2(i, 101) * 0.2);
    const px = x + Math.cos(a) * d, pz = z + Math.sin(a) * d;
    const py = ground(px, pz);
    if (!Number.isFinite(py) || g.bluff(px, pz)) return;
    add(slot, px, py - 0.4, pz, wLodge * (0.8 + hash2(i, 103) * 0.3), h * (0.7 + hash2(i, 107) * 0.25), rot + 1.7, tint);
  }
}
