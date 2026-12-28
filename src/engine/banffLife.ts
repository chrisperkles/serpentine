// Life on the Banff roads (biome.banffLife): elk herds on the meadows and verges, mule deer, a band of bighorn sheep
// beside the road between Lake Minnewanka and Two Jack Lake, and the traffic of the Rockies (pickups, SUVs,
// motorhomes). Animals and vehicles are small procedural meshes of merged primitives with vertex colours: no
// models, no textures.

import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { OsmWorld } from '../geo/osm.ts';
import type { Route, RouteIndex } from '../geo/route.ts';
import { patchMaterial } from './atmosphere.ts';
import { mergeColored } from './Road.ts';
import { type CarKind, Shell, carGeometry, carLod, carMaterial, carModel, contactShadow, parkingBay } from './cars.ts';
import { markShared } from './dispose.ts';

const srgb = (r: number, g: number, b: number) => new THREE.Color().setRGB(r, g, b, THREE.SRGBColorSpace);

/** A tapered cylinder from a to b. */
function seg(a: THREE.Vector3, b: THREE.Vector3, r0: number, r1: number, sides = 6): THREE.BufferGeometry {
  const d = new THREE.Vector3().subVectors(b, a);
  const len = d.length();
  const g = new THREE.CylinderGeometry(r1, r0, len, sides, 1);
  const q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), d.clone().normalize());
  g.applyQuaternion(q);
  const m = new THREE.Vector3().addVectors(a, b).multiplyScalar(0.5);
  return g.translate(m.x, m.y, m.z);
}

const V = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);
const blob = (rx: number, ry: number, rz: number, x: number, y: number, z: number) => new THREE.SphereGeometry(1, 10, 8).scale(rx, ry, rz).translate(x, y, z);

interface Coat {
  body: THREE.Color;
  dark: THREE.Color;
  rump: THREE.Color;
  horn: THREE.Color;
}

/**
 * A cervid facing -Z: elk (wapiti: tan body, dark neck and head, pale rump, bulls with swept antlers) or mule deer
 * (smaller, grey-brown, big ears, white rump patch and a black-tipped tail).
 */
function deerGeometry(kind: 'elk' | 'mule', sex: 'bull' | 'cow'): THREE.BufferGeometry {
  const elk = kind === 'elk';
  const c: Coat = elk
    ? { body: srgb(0.56, 0.42, 0.27), dark: srgb(0.24, 0.15, 0.1), rump: srgb(0.82, 0.72, 0.54), horn: srgb(0.78, 0.7, 0.55) }
    : { body: srgb(0.5, 0.4, 0.3), dark: srgb(0.34, 0.27, 0.2), rump: srgb(0.9, 0.86, 0.78), horn: srgb(0.4, 0.33, 0.25) };
  const s = elk ? 1 : 0.68;
  const parts: [THREE.BufferGeometry, THREE.Color][] = [];
  // barrel, belly line and rump
  parts.push([blob(0.36 * s, 0.4 * s, 1.0 * s, 0, 1.15 * s, 0), c.body]);
  parts.push([blob(0.3 * s, 0.3 * s, 0.22 * s, 0, 1.2 * s, 0.9 * s), c.rump]);
  // shoulders and neck, dark on elk
  const neck = elk ? c.dark : c.body;
  parts.push([blob(0.3 * s, 0.34 * s, 0.4 * s, 0, 1.3 * s, -0.7 * s), elk ? c.dark : c.body]);
  parts.push([seg(V(0, 1.38 * s, -0.8 * s), V(0, 1.85 * s, -1.28 * s), 0.19 * s, 0.12 * s, 7), neck]);
  // head and ears
  parts.push([seg(V(0, 1.88 * s, -1.26 * s), V(0, 1.68 * s, -1.66 * s), 0.11 * s, 0.065 * s, 6), c.dark]);
  const ear = elk ? 0.16 : 0.26;
  for (const sx of [-1, 1]) {
    parts.push([seg(V(sx * 0.07 * s, 1.95 * s, -1.24 * s), V(sx * (0.2 + ear * 0.5) * s, 2.0 * s + ear * 0.2, -1.2 * s), 0.04 * s, 0.025 * s, 4), c.dark]);
  }
  // legs: dark, long, with a slight bend
  for (const [lx, lz] of [[-0.18, -0.62], [0.18, -0.62], [-0.18, 0.7], [0.18, 0.7]]) {
    parts.push([seg(V(lx * s, 0.98 * s, lz * s), V(lx * s, 0.0, (lz + 0.02) * s), 0.075 * s, 0.04 * s, 5), elk ? c.dark : c.body]);
  }
  // tail
  parts.push([seg(V(0, 1.4 * s, 1.02 * s), V(0, 1.22 * s, 1.1 * s), 0.05 * s, 0.03 * s, 4), elk ? c.rump : c.dark]);
  if (sex === 'bull') {
    // swept-back main beams with upright tines
    for (const sx of [-1, 1]) {
      const base = V(sx * 0.07, 1.95, -1.3);
      const pts = [base, V(sx * 0.16, 2.3, -1.22), V(sx * 0.34, 2.62, -1.0), V(sx * 0.52, 2.88, -0.74), V(sx * 0.62, 3.0, -0.5)];
      for (let k = 0; k + 1 < pts.length; k++) parts.push([seg(pts[k], pts[k + 1], 0.028 - k * 0.003, 0.024 - k * 0.003, 4), c.horn]);
      for (const k of [1, 2, 3]) {
        const p = pts[k];
        parts.push([seg(p, V(p.x + sx * 0.02, p.y + 0.34, p.z - 0.22), 0.02, 0.008, 4), c.horn]);
      }
    }
  } else if (!elk) {
    // mule deer bucks are rare on the road in autumn: only a hint of forked antlers on none (does)
  }
  return mergeColored(parts);
}

/** A bighorn sheep facing -Z: stocky brown body, pale muzzle and rump, a ram with curled horns. */
function sheepGeometry(ram: boolean): THREE.BufferGeometry {
  const body = srgb(0.46, 0.35, 0.25), pale = srgb(0.86, 0.8, 0.68), dark = srgb(0.3, 0.22, 0.16), horn = srgb(0.62, 0.52, 0.34);
  const parts: [THREE.BufferGeometry, THREE.Color][] = [];
  parts.push([blob(0.3, 0.32, 0.68, 0, 0.98, 0), body]);
  parts.push([blob(0.12, 0.14, 0.06, 0, 0.98, 0.64), srgb(0.72, 0.62, 0.47)]);
  parts.push([blob(0.24, 0.27, 0.3, 0, 1.08, -0.48), body]);
  parts.push([seg(V(0, 1.12, -0.6), V(0, 1.3, -0.82), 0.14, 0.1, 6), body]);
  parts.push([blob(0.11, 0.12, 0.18, 0, 1.32, -0.92), body]);
  parts.push([blob(0.07, 0.07, 0.1, 0, 1.27, -1.08), pale]);
  for (const [lx, lz] of [[-0.14, -0.4], [0.14, -0.4], [-0.14, 0.48], [0.14, 0.48]]) {
    parts.push([seg(V(lx, 0.8, lz), V(lx, 0.34, lz), 0.11, 0.055, 6), body], [seg(V(lx, 0.36, lz), V(lx, 0.0, lz), 0.05, 0.04, 5), dark]);
  }
  for (const sx of [-1, 1]) {
    // horns curl back and down round the ear: a ram's are heavy, a ewe's short spikes
    const pts = ram
      ? [V(sx * 0.07, 1.4, -0.9), V(sx * 0.16, 1.55, -0.86), V(sx * 0.27, 1.55, -0.78), V(sx * 0.31, 1.42, -0.74), V(sx * 0.26, 1.32, -0.82)]
      : [V(sx * 0.06, 1.4, -0.9), V(sx * 0.08, 1.52, -0.86), V(sx * 0.09, 1.58, -0.8)];
    for (let k = 0; k + 1 < pts.length; k++) parts.push([seg(pts[k], pts[k + 1], ram ? 0.055 - k * 0.008 : 0.025, ram ? 0.048 - k * 0.008 : 0.015, 5), horn]);
  }
  parts.push([seg(V(0, 1.14, 0.66), V(0, 0.92, 0.73), 0.045, 0.02, 4), dark]);
  return mergeColored(parts);
}

function rand(seed: number) {
  let s = seed >>> 0 || 1;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * Elk, mule deer and bighorn sheep, placed on the ground. Returns the meshes (the caller adds them and lets them
 * turn their heads now and then like the cattle of the other routes).
 */
export function buildBanffWildlife(
  route: Route, index: RouteIndex, groundAt: (x: number, z: number) => number, coverAt: (x: number, z: number) => number,
  halfWidth: number,
): THREE.Object3D[] {
  const r = rand(4242);
  const mat = patchMaterial(new THREE.MeshLambertMaterial({ vertexColors: true }), { key: 'banff-fauna' });
  const geos = {
    elkCow: deerGeometry('elk', 'cow'), elkBull: deerGeometry('elk', 'bull'), mule: deerGeometry('mule', 'cow'),
    ram: sheepGeometry(true), ewe: sheepGeometry(false),
  };
  const out: THREE.Object3D[] = [];
  const put = (geo: THREE.BufferGeometry, x: number, z: number, scale: number, yaw: number, onRoad = false, ele = 0): boolean => {
    const y = onRoad ? ele : groundAt(x, z);
    if (!Number.isFinite(y)) return false;
    // steep or cut ground is no place for a herd
    if (!onRoad && Math.abs(groundAt(x + 2, z) - y) > 0.9) return false;
    const m = new THREE.Mesh(geo, mat);
    m.position.set(x, y - 0.02, z);
    m.rotation.y = yaw;
    m.scale.setScalar(scale);
    m.castShadow = true;
    out.push(m);
    return true;
  };
  const at = (i: number, d: number, side: number) => {
    const h = route.heading[i];
    return [route.x[i] + Math.cos(h) * d * side, route.z[i] + Math.sin(h) * d * side] as const;
  };
  // elk: herds of 3 to 12 on the meadows 30 to 170 m from the road, a cow-and-calf group at the verge
  let herds = 0;
  for (let tries = 0; tries < 900 && herds < 9; tries++) {
    const i = Math.floor(r() * route.n);
    // the town's pavements and the shared stretch's two carriageways are no elk country
    if (i * route.step < 2200) continue;
    const side = r() < 0.5 ? -1 : 1;
    const verge = herds % 3 === 2;
    const d = verge ? halfWidth + 8 + r() * 25 : 35 + r() * 140;
    const [hx, hz] = at(i, d, side);
    if (coverAt(hx, hz) !== 1 && !verge) continue;
    if (coverAt(hx, hz) === 2 || coverAt(hx, hz) === 3) continue;
    if (index.nearest(hx, hz, 24).index >= 0) continue;
    const n = verge ? 3 + Math.floor(r() * 3) : 4 + Math.floor(r() * 9);
    const heading = r() * 6.283;
    let placed = 0;
    for (let k = 0; k < n * 3 && placed < n; k++) {
      const x = hx + (r() - 0.5) * 36, z = hz + (r() - 0.5) * 36;
      if (index.nearest(x, z, halfWidth + 6).index >= 0) continue;
      const bull = placed === 0 && !verge && r() < 0.8;
      const calf = !bull && r() < 0.22;
      if (put(bull ? geos.elkBull : geos.elkCow, x, z, calf ? 0.62 : bull ? 1.08 : 0.92 + r() * 0.12, heading + (r() - 0.5) * 1.6)) placed++;
    }
    if (placed) herds++;
  }
  // mule deer: pairs and threes closer to the road
  let deer = 0;
  for (let tries = 0; tries < 600 && deer < 5; tries++) {
    const i = Math.floor(r() * route.n);
    if (i * route.step < 2200) continue;
    const side = r() < 0.5 ? -1 : 1;
    const [hx, hz] = at(i, halfWidth + 10 + r() * 50, side);
    if (coverAt(hx, hz) === 2 || coverAt(hx, hz) === 3) continue;
    if (index.nearest(hx, hz, halfWidth + 7).index >= 0) continue;
    const n = 2 + Math.floor(r() * 2);
    let placed = 0;
    const heading = r() * 6.283;
    for (let k = 0; k < 8 && placed < n; k++) {
      if (put(geos.mule, hx + (r() - 0.5) * 10, hz + (r() - 0.5) * 10, 0.95 + r() * 0.15, heading + (r() - 0.5))) placed++;
    }
    if (placed) deer++;
  }
  // bighorn sheep: bands on the verge and shoulder between the lake and Two Jack Lake (km 11 to 13.5)
  for (const km of [11.35, 12.2, 12.95]) {
    const i = Math.min(route.n - 2, Math.round((km * 1000) / route.step));
    const side = r() < 0.5 ? -1 : 1;
    const n = 4 + Math.floor(r() * 4);
    const heading = route.heading[i] + (r() < 0.5 ? 0 : Math.PI) + (r() - 0.5);
    for (let k = 0; k < n; k++) {
      const j = Math.min(route.n - 2, i + Math.round((r() - 0.5) * 8 / route.step));
      // 3.4 to 8 m off the centre line: the shoulder and the verge, never in the rider's lane
      const [x, z] = at(j, halfWidth + 0.4 + r() * 4.2, side);
      put(k === 0 ? geos.ram : r() < 0.25 ? geos.ram : geos.ewe, x, z, 0.92 + r() * 0.16, heading + (r() - 0.5) * 1.2, true, route.ele[j] + 0.02);
    }
  }
  return out;
}

// ---- traffic ----

function box(w: number, h: number, l: number, x: number, y: number, z: number): THREE.BufferGeometry {
  return new THREE.BoxGeometry(l, h, w).translate(x, y, z);
}
const wheel = (x: number, z: number, r = 0.37) => new THREE.CylinderGeometry(r, r, 0.26, 14).rotateX(Math.PI / 2).translate(x, r, z);

const PICKUP = ['#f2f2ef', '#1f2329', '#8c1c13', '#b8bcc2', '#2d4a6b', '#4a5d3a'];

let motorhomeMat: THREE.MeshStandardMaterial | null = null;

/** The motorhome stays a tall box; drawn facing +X, then turned to the shared cars' forward (-Z). */
function motorhome(colour: string): THREE.Group {
  const body = new THREE.Color(colour);
  const glass = srgb(0.07, 0.09, 0.11), black = srgb(0.06, 0.06, 0.06);
  const parts: [THREE.BufferGeometry, THREE.Color][] = [];
    const stripe = srgb(0.16, 0.26, 0.45);
    parts.push([box(2.3, 0.4, 7.4, 0, 0.7, 0), srgb(0.55, 0.55, 0.55)]);
    parts.push([box(2.5, 2.2, 5.9, -0.7, 1.9, 0), body]);
    parts.push([box(2.4, 1.2, 2.0, 2.7, 1.3, 0), body]);
    parts.push([box(2.45, 0.9, 1.1, 2.1, 2.55, 0), body]);
    parts.push([box(2.5, 0.5, 5.0, -0.4, 1.45, 0.02), stripe]);
    parts.push([box(2.45, 0.5, 1.6, 2.9, 1.75, 0), glass]);
    for (const [x, z] of [[2.5, 1.0], [2.5, -1.0], [-2.2, 1.05], [-2.2, -1.05]]) parts.push([wheel(x, z, 0.45), black]);
  const out = new Shell();
  for (const [g, c] of parts) out.add(g.rotateY(Math.PI / 2), c, c === glass ? [0.05, 0.65] : c === body ? [0.35, 0.1] : [0.85, 0]);
  const m = new THREE.Mesh(out.build(), (motorhomeMat ??= markShared(carMaterial())));
  m.castShadow = true;
  return new THREE.Group().add(m) as THREE.Group;
}

/** A vehicle in a colour, facing -Z as the traffic code expects. */
export function banffVehicle(kind: CarKind | 'motorhome', colour: string): THREE.Group {
  return kind === 'motorhome' ? motorhome(colour) : carModel(kind, colour);
}

/** The Rockies' traffic mix: pickups and SUVs mostly, some estates and vans, a few motorhomes. */
export function banffTraffic(): THREE.Group[] {
  const kinds: CarKind[] = ['pickup', 'suv', 'pickup', 'suv', 'pickup', 'estate', 'hatch', 'van'];
  const out = kinds.map((k, i) => banffVehicle(k, PICKUP[(i + (i >> 2)) % PICKUP.length]));
  out.push(banffVehicle('motorhome', '#f2f2ef'), banffVehicle('motorhome', '#e8e4d8'));
  return out;
}

export const PARKED: [CarKind, string][] = [
  ['pickup', '#f2f2ef'], ['suv', '#8d9298'], ['pickup', '#1f2329'], ['suv', '#f2f2ef'], ['pickup', '#8c1c13'], ['suv', '#1f2329'],
  ['estate', '#2d4a6b'], ['hatch', '#b8bcc2'], ['suv', '#6b1f24'], ['van', '#f2f2ef'], ['pickup', '#b8bcc2'], ['estate', '#4a5d3a'],
];

/** Cars parked along both kerbs of Banff Avenue and the streets back into town, with gaps and clear crossings. */
export function banffParked(route: Route, osm: OsmWorld, halfWidth: number): THREE.Object3D[] {
  const r = rand(917);
  const kinds = PARKED;
  // merged per 100 m of street, so each block switches to the far models on its own and is culled on its own
  const blocks = new Map<number, ParkedBlock>();
  const mat = carMaterial();
  let shade: THREE.Material | undefined;
  const streets = osm.roads.filter((o) => o.kind !== 'path' && o.kind !== 'footway' && o.kind !== 'track' && o.kind !== 'cycleway');
  const n = route.x.length;
  /** A side street meets the kerb here: a road running across ours within a few metres. */
  const crossing = (x: number, z: number, tx: number, tz: number) => streets.some((road) => {
    const p = road.pts;
    for (let i = 0; i + 3 < p.length; i += 2) {
      const dx = p[i + 2] - p[i], dz = p[i + 3] - p[i + 1], l2 = dx * dx + dz * dz || 1;
      if (Math.abs(dx * tx + dz * tz) / Math.sqrt(l2) > 0.75) continue;
      const t = Math.max(0, Math.min(1, ((x - p[i]) * dx + (z - p[i + 1]) * dz) / l2));
      if (Math.hypot(x - p[i] - dx * t, z - p[i + 1] - dz * t) < 8) return true;
    }
    return false;
  });
  const gap = Math.max(1, Math.round(6.4 / route.step));
  for (let i = 1; i < n - 1; i += gap) {
    const s = i * route.step;
    if (s > 750 && s < route.length - 600) continue;
    const tx0 = route.x[i + 1] - route.x[i - 1], tz0 = route.z[i + 1] - route.z[i - 1], l = Math.hypot(tx0, tz0) || 1;
    const tx = tx0 / l, tz = tz0 / l;
    for (const side of [-1, 1]) {
      const x = route.x[i] - tz * side * (halfWidth + 3), z = route.z[i] + tx * side * (halfWidth + 3);
      if (crossing(x, z, tx, tz)) continue;
      let b = blocks.get(Math.floor(s / 100));
      if (!b) blocks.set(Math.floor(s / 100), (b = { near: [], far: [], shade: [] }));
      // right-hand traffic: each kerb's cars face their own direction, the road on their left
      const m4 = new THREE.Matrix4().makeRotationY(Math.atan2(-tx * side, -tz * side)).setPosition(x, route.ele[i] + 0.02, z);
      // every slot gets its asphalt, so the parking lane runs unbroken past the empty ones
      const bay = parkingBay(-1, 3, 1.2, gap * route.step + 0.1).geometry;
      b.near.push(bay.clone().applyMatrix4(m4));
      b.far.push(bay.clone().applyMatrix4(m4));
      if (r() < 0.3) continue;
      const [kind, colour] = kinds[Math.floor(r() * kinds.length)];
      shade = parkCar(b, kind, colour, m4);
    }
  }
  return mergeParked(blocks, mat, shade);
}

export type ParkedBlock = { near: THREE.BufferGeometry[]; far: THREE.BufferGeometry[]; shade: THREE.BufferGeometry[] };

/** Puts one car into its block, `m4` standing it in its bay; returns the contact shadow's material. */
export function parkCar(b: ParkedBlock, kind: CarKind, colour: string, m4: THREE.Matrix4): THREE.Material {
  const paint = new THREE.Color(colour), sm = contactShadow(kind);
  b.near.push(carGeometry(kind, false, paint).clone().applyMatrix4(m4));
  b.far.push(carGeometry(kind, true, paint).clone().applyMatrix4(m4));
  b.shade.push(sm.geometry.clone().applyMatrix4(m4));
  return sm.material as THREE.Material;
}

/** One mesh per block and distance, so a street of parked cars costs a handful of draw calls. */
export function mergeParked(blocks: Map<number, ParkedBlock>, mat: THREE.Material, shade: THREE.Material | undefined): THREE.Object3D[] {
  const out: THREE.Object3D[] = [];
  for (const b of blocks.values()) {
    const merged = [b.near, b.far, b.shade].map((list) => {
      const g = list.length ? mergeGeometries(list)! : new THREE.BufferGeometry();
      for (const part of list) part.dispose();
      return g;
    });
    merged[0].computeBoundingBox();
    const c = merged[0].boundingBox!.getCenter(new THREE.Vector3());
    for (const g of merged) g.translate(-c.x, -c.y, -c.z);
    const near = new THREE.Mesh(merged[0], mat), far = new THREE.Mesh(merged[1], mat);
    near.castShadow = near.receiveShadow = far.castShadow = far.receiveShadow = true;
    const lod = carLod(new THREE.Group().add(near, new THREE.Mesh(merged[2], shade)), far, 95);
    lod.position.copy(c);
    out.push(lod);
  }
  return out;
}
