// Rio's beaches: what stands on the sand and the promenade beside the route. Parasols in red, yellow and blue with
// people under them, towels, standing groups at the waterline, volleyball nets (footvolley), beach football goals,
// the twelve numbered lifeguard posts ("postos", 12 at Leblon to 1 at Leme) and the promenade kiosks. All of it is
// static and merged per 250 m of route into one mesh each, so it costs a handful of draw calls.
// Places come from OpenStreetMap (public/osm/rio-life.json, scripts/bake-rio-life.mjs) where it maps them and from
// rules along the sand where it does not: OSM has 4 of the 12 postos and few of the kiosks and nets.

import { carGeometry } from './cars.ts';
import * as THREE from 'three';
import type { OsmWorld, Polygon } from '../geo/osm.ts';
import type { Route, RouteIndex } from '../geo/route.ts';
import { lonLatToWorld } from '../geo/mercator.ts';
import { patchMaterial } from './atmosphere.ts';
import { lite } from './lite.ts';
import { WorldGroup } from './dispose.ts';
import { PersonKit } from './People.ts';

export const srgb = (hex: string) => new THREE.Color().setRGB(...(hex.match(/\w\w/g)!.map((h) => parseInt(h, 16) / 255) as [number, number, number]), THREE.SRGBColorSpace);

const PARASOLS = ['#d62828', '#d62828', '#f5c518', '#f5c518', '#1d4fd8', '#1d4fd8', '#f77f00', '#2a9d5c', '#f4f1e8'];
const TOWELS = ['#d94f3d', '#2f7fc1', '#f2c14e', '#e8e4d8', '#3a9d7c', '#e36fa0', '#f08a24', '#6a4fb0'];

function hash(a: number, b = 0) {
  const x = Math.sin(a * 127.1 + b * 311.7 + 17.3) * 43758.5453;
  return x - Math.floor(x);
}

/** One of the twelve postos' numbers on a blue plate, as a small texture. */
function plate(n: number): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 128;
  c.height = 64;
  const g = c.getContext('2d')!;
  g.fillStyle = '#12306b';
  g.fillRect(0, 0, 128, 64);
  g.fillStyle = '#f5f1e4';
  g.font = 'bold 15px sans-serif';
  g.textAlign = 'center';
  g.fillText('POSTO', 64, 18);
  g.font = 'bold 40px sans-serif';
  g.fillText(String(n), 64, 56);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}

export interface Piece {
  pos: Float32Array;
  nor: Float32Array;
  col: Float32Array;
}

/** A geometry made flat (non-indexed) with a colour per vertex, ready to be copied through a matrix. */
export function piece(g: THREE.BufferGeometry, c?: THREE.Color): Piece {
  const src = g.index ? g.toNonIndexed() : g;
  const pos = (src.getAttribute('position').array as Float32Array).slice();
  const nor = (src.getAttribute('normal').array as Float32Array).slice();
  let col: Float32Array;
  const have = src.getAttribute('color');
  if (have) col = (have.array as Float32Array).slice();
  else {
    col = new Float32Array(pos.length);
    for (let i = 0; i < pos.length; i += 3) c!.toArray(col, i);
  }
  return { pos, nor, col };
}

/** Collects transformed pieces into one geometry. */
export class Batch {
  pos: number[] = [];
  nor: number[] = [];
  col: number[] = [];
  private v = new THREE.Vector3();
  private m3 = new THREE.Matrix3();

  add(p: Piece, m: THREE.Matrix4, tint?: THREE.Color) {
    this.m3.getNormalMatrix(m);
    const v = this.v;
    for (let i = 0; i < p.pos.length; i += 3) {
      v.set(p.pos[i], p.pos[i + 1], p.pos[i + 2]).applyMatrix4(m);
      this.pos.push(v.x, v.y, v.z);
      v.set(p.nor[i], p.nor[i + 1], p.nor[i + 2]).applyMatrix3(this.m3).normalize();
      this.nor.push(v.x, v.y, v.z);
      if (tint) this.col.push(tint.r, tint.g, tint.b);
      else this.col.push(p.col[i], p.col[i + 1], p.col[i + 2]);
    }
  }

  get empty() {
    return this.pos.length === 0;
  }

  build() {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.pos, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(this.nor, 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute(this.col, 3));
    g.computeBoundingSphere();
    return g;
  }
}

export const box = (w: number, h: number, d: number, x = 0, y = 0, z = 0) => new THREE.BoxGeometry(w, h, d).translate(x, y + h / 2, z);

/** Merge several coloured parts into one piece (so a prop is one template). */
export function compose(parts: [THREE.BufferGeometry, string | THREE.Color][]): Piece {
  const ps = parts.map(([g, c]) => piece(g, typeof c === 'string' ? srgb(c) : c));
  const n = ps.reduce((a, p) => a + p.pos.length, 0);
  const out: Piece = { pos: new Float32Array(n), nor: new Float32Array(n), col: new Float32Array(n) };
  let o = 0;
  for (const p of ps) {
    out.pos.set(p.pos, o);
    out.nor.set(p.nor, o);
    out.col.set(p.col, o);
    o += p.pos.length;
  }
  return out;
}

/** A beach parasol: pole, a faceted canopy in one colour with a pale top button, standing at the origin. */
function parasol(colour: string): Piece {
  return compose([
    [new THREE.CylinderGeometry(0.025, 0.03, 2.3, 5).translate(0, 1.15, 0), '#e8e4d8'],
    [new THREE.ConeGeometry(1.15, 0.42, 8).translate(0, 2.3, 0), colour],
    [new THREE.SphereGeometry(0.06, 5, 4).translate(0, 2.54, 0), '#f4f1e8'],
  ]);
}

/** Volleyball net between two poles, along local X, 8.6 m wide. */
function net(): Piece {
  return compose([
    [box(0.07, 2.5, 0.07, -4.3), '#d9d9d4'],
    [box(0.07, 2.5, 0.07, 4.3), '#d9d9d4'],
    [box(8.6, 0.9, 0.012, 0, 1.55), '#dcdcd6'],
    [box(8.6, 0.07, 0.03, 0, 2.42), '#f4f1e8'],
  ]);
}

/** Football goal on the sand, facing +Z, 6 m wide, 2.2 m high; posts and bar white, net a pale slab behind. */
function goal(): Piece {
  return compose([
    [box(0.12, 2.2, 0.12, -3), '#f4f1e8'],
    [box(0.12, 2.2, 0.12, 3), '#f4f1e8'],
    [box(6.12, 0.12, 0.12, 0, 2.2), '#f4f1e8'],
    [box(6, 2.1, 0.02, 0, 0, -1.6), '#cfd2cc'],
    [box(0.02, 2.1, 1.6, -3, 0, -0.8), '#cfd2cc'],
    [box(0.02, 2.1, 1.6, 3, 0, -0.8), '#cfd2cc'],
  ]);
}

/**
 * A lifeguard post (posto): a white concrete base, a glazed cabin on top under a red roof, a flag mast and the number
 * plate on the landward face (+Z). Stands on the sand with its front (the sea side) towards -Z.
 */
function posto(): Piece {
  const white = '#f1efe6', glass = '#1f3b57', red = '#c8372d';
  const body = compose([
    [box(4.2, 2.5, 3.2, 0, 0, 0), white],
    [box(4.4, 0.3, 3.4, 0, 2.5, 0), '#d9d6ca'],
    [box(3.6, 0.2, 2.8, 0, 2.8, 0), white],
    // cabin: glass on the sea side and both ends
    [box(3.2, 1.6, 2.4, 0, 3.0, 0), glass],
    [box(3.3, 0.18, 0.06, 0, 3.0, 1.22), white],
    [box(3.3, 0.18, 0.06, 0, 4.42, 1.22), white],
    [box(4.2, 0.22, 3.4, 0, 4.6, 0), red],
    // a stair up the side to the deck
    [box(0.9, 0.2, 2.4, 2.6, 1.0, 0), '#cfcbbd'],
    [box(0.9, 0.2, 1.2, 2.6, 2.0, 0), '#cfcbbd'],
    // flagpole with a yellow-and-red flag (beach conditions)
    [box(0.06, 3.4, 0.06, -1.9, 4.8, 1.1), '#e8e4d8'],
    [box(0.9, 0.55, 0.02, -1.45, 7.5, 1.1), '#f5c518'],
    [box(0.9, 0.18, 0.025, -1.45, 7.5, 1.1), red],
  ]);
  return body;
}

/** Metres from the road's edge to a kiosk's middle: its roof is 3 m in radius, the stools and a path need the rest. */
const KIOSK_ROOM = 5;

/** A promenade kiosk: an eight-sided glazed counter under a wide flat roof, tables with parasols on the sand side (-Z). */
function kiosk(roof: string, awning: string): Piece {
  const ring = (r0: number, r1: number, h: number, y: number) => new THREE.CylinderGeometry(r0, r1, h, 8).rotateY(Math.PI / 8).translate(0, y + h / 2, 0);
  const parts: [THREE.BufferGeometry, string][] = [
    [ring(2.0, 2.0, 0.95, 0), '#e9e4d6'],
    [ring(2.16, 2.16, 0.1, 0.95), '#6e4a2e'],
    // glazing between slim posts
    [ring(1.55, 1.55, 1.25, 1.05), '#2b475c'],
    [ring(1.7, 1.7, 0.28, 2.3), '#f1efe6'],
    [ring(2.95, 2.95, 0.16, 2.58), roof],
    [ring(2.98, 2.98, 0.12, 2.46), awning],
    [ring(0.5, 2.7, 0.55, 2.74), roof],
  ];
  for (let k = 0; k < 8; k++) {
    const a = (k / 8) * Math.PI * 2, x = Math.cos(a) * 1.82, z = Math.sin(a) * 1.82;
    parts.push([box(0.09, 1.55, 0.09, x, 1.0, z), '#d9d9d4']);
    // stools round the counter
    parts.push([new THREE.CylinderGeometry(0.17, 0.17, 0.07, 6).translate(x * 1.42, 0.68, z * 1.42), awning]);
    parts.push([box(0.05, 0.66, 0.05, x * 1.42, 0, z * 1.42), '#8a8a86']);
  }
  // tables with round parasols in the beer brands' colours
  for (const [i, tx] of [-3.2, 3.2, 6.2].entries()) {
    const c = ['#d62828', '#f5c518', '#1d4fd8'][i];
    parts.push([new THREE.CylinderGeometry(0.4, 0.4, 0.05, 8).translate(tx, 0.74, -2.8), '#f4f1e8']);
    parts.push([new THREE.CylinderGeometry(0.04, 0.04, 0.75, 4).translate(tx, 0.37, -2.8), '#8a8a86']);
    parts.push([new THREE.CylinderGeometry(0.03, 0.03, 2.3, 4).translate(tx, 1.15, -2.8), '#e8e4d8']);
    parts.push([new THREE.ConeGeometry(1.2, 0.4, 8).translate(tx, 2.3, -2.8), c]);
    parts.push([box(0.45, 0.45, 0.45, tx - 0.8, 0, -2.8), '#f4f1e8']);
    parts.push([box(0.45, 0.45, 0.45, tx + 0.8, 0, -2.8), '#f4f1e8']);
  }
  return compose(parts);
}

/** A towel on the sand: a coloured slab with a pale stripe at each end, along local Z. */
function towel(c: string): Piece {
  return compose([
    [box(0.8, 0.02, 1.8), c],
    [box(0.82, 0.024, 0.14, 0, 0, -0.55), '#f2efe6'],
    [box(0.82, 0.024, 0.14, 0, 0, 0.55), '#f2efe6'],
  ]);
}

export class RioProps extends WorldGroup {
  async build(route: Route, index: RouteIndex, osm: OsmWorld, groundAt: (x: number, z: number) => number, halfWidth: number) {
    const [kit, data] = await Promise.all([
      PersonKit.load(),
      fetch('/osm/rio-life.json').then((r) => r.json() as Promise<RioLifeData>).catch(() => null),
    ]);
    const mat = kit.material;
    const sand = osm.shore?.sand ?? [];
    if (!sand.length) return;
    const frame = route.frame;

    // --- where the sand lies across the route, found once: first and last sand on a ray out to the sea side
    const inRing = (ring: Float32Array, x: number, z: number) => {
      let inside = false;
      for (let i = 0, j = ring.length - 2; i < ring.length; j = i, i += 2) {
        const xi = ring[i], zi = ring[i + 1], xj = ring[j], zj = ring[j + 1];
        if (zi > z !== zj > z && x < ((xj - xi) * (z - zi)) / (zj - zi) + xi) inside = !inside;
      }
      return inside;
    };
    const onPoly = (p: Polygon, x: number, z: number) => {
      const bb = p.bbox;
      if (x < bb[0] || x > bb[2] || z < bb[1] || z > bb[3]) return false;
      return inRing(p.outer, x, z) && !p.holes.some((h) => inRing(h, x, z));
    };
    const onSand = (x: number, z: number) => sand.some((p) => onPoly(p, x, z));
    interface Strip { i: number; s: number; sd: 1 | -1; x: number; z: number; rx: number; rz: number; d0: number; d1: number }
    const strips: Strip[] = [];
    const stride = Math.max(1, Math.round(9 / route.step));
    // only rays near some sand are worth walking
    const nearSand = (x: number, z: number) => sand.some((p) => x > p.bbox[0] - 240 && x < p.bbox[2] + 240 && z > p.bbox[1] - 240 && z < p.bbox[3] + 240);
    for (let i = 2; i < route.n - 2; i += stride) {
      if (!nearSand(route.x[i], route.z[i])) continue;
      if (route.tunnels.some(([a, b]) => i * route.step > a - 20 && i * route.step < b + 20)) continue;
      const h = route.heading[i], rx = Math.cos(h), rz = Math.sin(h);
      for (const sd of [1] as const) {
        let d0 = -1, d1 = -1;
        for (let d = halfWidth + 3; d < 230; d += 3) {
          if (!onSand(route.x[i] + rx * sd * d, route.z[i] + rz * sd * d)) continue;
          if (d0 < 0) d0 = d;
          d1 = d;
        }
        if (d0 < 0 || d1 - d0 < 14) continue;
        strips.push({ i, s: i * route.step, sd, x: route.x[i], z: route.z[i], rx, rz, d0, d1 });
      }
    }

    // --- chunks of 250 m of route, one merged mesh each
    const chunkOf = (s: number) => Math.floor(s / 250);
    const batches = new Map<number, Batch>();
    const batch = (s: number) => {
      const k = chunkOf(s);
      let b = batches.get(k);
      if (!b) batches.set(k, (b = new Batch()));
      return b;
    };
    // Lite: merged, the crowd is 7 million triangles, 1.6 GB with the copy batch.ts makes, and iOS closes the app.
    // There each model is kept once and placed per 125 m of beach, which lite.ts then leaves out far from the rider.
    const placed = new Map<string, Map<Piece, number[]>>();
    const setDown = (b: Batch, pc: Piece, at: THREE.Matrix4, tint?: THREE.Color) => {
      if (!lite.on || tint) return b.add(pc, at, tint);
      const key = `${Math.floor(at.elements[12] / 125)},${Math.floor(at.elements[14] / 125)}`;
      let chunk = placed.get(key);
      if (!chunk) placed.set(key, (chunk = new Map()));
      const list = chunk.get(pc);
      if (list) list.push(...at.elements);
      else chunk.set(pc, [...at.elements]);
    };
    const m = new THREE.Matrix4(), q = new THREE.Quaternion(), up = new THREE.Vector3(0, 1, 0), sc = new THREE.Vector3(), p = new THREE.Vector3();
    const onRoad = (x: number, z: number, room = 0.8) => index.nearest(x, z, halfWidth + room).index >= 0;
    /** Place a piece at (x, z) on the ground, turned `yaw` (0 faces -Z), `lift` above it. */
    const put = (b: Batch, pc: Piece, x: number, z: number, yaw: number, lift = 0, scale = 1, tint?: THREE.Color) => {
      const y = groundAt(x, z);
      if (!Number.isFinite(y) || y < -0.6 || onRoad(x, z)) return false;
      q.setFromAxisAngle(up, yaw);
      m.compose(p.set(x, y + lift, z), q, sc.set(scale, scale, scale));
      setDown(b, pc, m, tint);
      return true;
    };
    /** A person's merged mesh from the kit, placed like a piece. */
    const person = (b: Batch, mesh: THREE.Mesh, x: number, z: number, yaw: number, lift = 0) => {
      const y = groundAt(x, z);
      if (!Number.isFinite(y) || y < -0.6 || onRoad(x, z)) return;
      q.setFromAxisAngle(up, yaw);
      m.compose(p.set(x, y + lift, z), q, sc.copy(mesh.scale));
      const g = mesh.geometry;
      const key = g.uuid;
      let pc = pieceCache.get(key);
      if (!pc) pieceCache.set(key, (pc = piece(g)));
      setDown(b, pc, m);
    };
    const pieceCache = new Map<string, Piece>();
    const rnd = (seed: number) => {
      let s = seed >>> 0 || 1;
      return () => {
        s = (s + 0x6d2b79f5) >>> 0;
        let t = s;
        t = Math.imul(t ^ (t >>> 15), t | 1);
        t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
      };
    };
    const rr = rnd(2024);
    const parasolP = PARASOLS.map((c) => parasol(c));
    const towelP = TOWELS.map((c) => towel(c));
    const netP = net(), goalP = goal();
    const look = () => kit.look('beach', rr);

    // --- lifeguard posts: OSM where mapped, the rest by rule along the beaches
    // route metre of each posto 12..1 (Leblon at the start of the loop to Leme at km 6.6): Leblon has 11 and 12,
    // Ipanema 7 to 10 (9 is the famous one, off Rua Vinícius de Moraes), Copacabana 1 to 6 (6 at the Forte)
    const POSTOS: [number, number][] = [
      [12, 350], [11, 1000], [10, 1700], [9, 2250], [8, 2650], [7, 3000],
      [6, 3650], [5, 4300], [4, 4900], [3, 5450], [2, 6000], [1, 6500],
    ];
    const osmPosts = (data?.lifeguards ?? []).map(([lo, la]) => lonLatToWorld(frame, lo, la));
    const postoP = posto();
    const postoPieces: { n: number; x: number; z: number; yaw: number; y: number; s: number }[] = [];
    for (const [n, target] of POSTOS) {
      const near = strips.filter((s) => s.sd === 1 && Math.abs(s.s - target) < 160).sort((a, b) => Math.abs(a.s - target) - Math.abs(b.s - target))[0];
      if (!near) continue;
      // the sea is out to the right (sd = +1): the post stands a third of the way across the dry sand
      let d = near.d0 + (near.d1 - near.d0) * 0.34;
      let x = near.x + near.rx * d, z = near.z + near.rz * d;
      for (const [ox, oz] of osmPosts) if (Math.hypot(ox - x, oz - z) < 140) { x = ox; z = oz; break; }
      d = Math.hypot(x - near.x, z - near.z);
      // the sea direction is the ray's; the front of the post (-Z) faces it
      const yaw = Math.atan2(-near.rx * near.sd, -near.rz * near.sd);
      const y = groundAt(x, z);
      if (!Number.isFinite(y)) continue;
      postoPieces.push({ n, x, z, yaw, y, s: near.s });
    }
    const plateMat = new Map<number, THREE.MeshLambertMaterial>();
    for (const pp of postoPieces) {
      const b = batch(pp.s);
      q.setFromAxisAngle(up, pp.yaw);
      m.compose(p.set(pp.x, pp.y - 0.15, pp.z), q, sc.set(1, 1, 1));
      setDown(b, postoP, m);
      // the number plate: one small mesh per post (a texture each)
      let pm = plateMat.get(pp.n);
      if (!pm) {
        pm = patchMaterial(new THREE.MeshLambertMaterial({ map: plate(pp.n) }), { key: `rio-posto-${pp.n}` }) as THREE.MeshLambertMaterial;
        plateMat.set(pp.n, pm);
      }
      const g = new THREE.PlaneGeometry(2.0, 1.0);
      const sign = new THREE.Mesh(g, pm);
      sign.position.set(pp.x, pp.y - 0.15 + 1.6, pp.z);
      sign.rotation.y = pp.yaw;
      sign.translateZ(1.64);
      sign.castShadow = false;
      this.add(sign);
    }

    // --- parasols, towels and people on the dry sand, clumped by value noise along the beach
    const noise = (s: number) => {
      const a = s / 70, i = Math.floor(a), f = a - i, t = f * f * (3 - 2 * f);
      return hash(i, 1) * (1 - t) + hash(i + 1, 1) * t;
    };
    const postoAt = (s: number) => postoPieces.reduce((best, pp) => Math.min(best, Math.abs(pp.s - s)), 1e9);
    for (const st of strips) {
      if (st.sd !== 1) continue;
      const dry0 = st.d0 + 6, dry1 = st.d1 - 16;
      if (dry1 - dry0 < 8) continue;
      const b = batch(st.s);
      // more of everything near a posto, a few quiet stretches
      const crowd = 0.25 + 0.75 * noise(st.s) + (postoAt(st.s) < 160 ? 0.45 : 0);
      const rows = Math.max(1, Math.floor((dry1 - dry0) / 9));
      for (let row = 0; row < rows; row++) {
        const k = st.i * 31 + row * 7;
        if (hash(k, 3) > crowd * 0.55) continue;
        const d = dry0 + row * 9 + hash(k, 4) * 4;
        // up to 9 m of slack along the shore keeps the rows from lining up
        const along = (hash(k, 5) - 0.5) * 8;
        const fx = Math.sin(route.heading[st.i]), fz = -Math.cos(route.heading[st.i]);
        const x = st.x + st.rx * d + fx * along, z = st.z + st.rz * d + fz * along;
        const colour = Math.floor(hash(k, 6) * PARASOLS.length);
        const tilt = (hash(k, 7) - 0.5) * 1.2;
        put(b, parasolP[colour], x, z, tilt, -0.05, 0.95 + hash(k, 8) * 0.2);
        // a towel or two under it with people on it, facing the sea
        const seaYaw = Math.atan2(-st.rx, -st.rz);
        const n = 1 + Math.floor(hash(k, 9) * 3);
        for (let c = 0; c < n; c++) {
          const ox = (c - (n - 1) / 2) * 1.0 + (hash(k, 10 + c) - 0.5) * 0.3, oz = (hash(k, 20 + c) - 0.5) * 0.8;
          const cx = x + fx * ox + st.rx * oz, cz = z + fz * ox + st.rz * oz;
          const ty = groundAt(cx, cz);
          if (!Number.isFinite(ty)) continue;
          put(b, towelP[Math.floor(hash(k, 30 + c) * TOWELS.length)], cx, cz, seaYaw + Math.PI / 2 + (hash(k, 40 + c) - 0.5) * 0.3, 0.01);
          if (hash(k, 50 + c) < 0.82) {
            const lean = [-0.3, -0.15, 0, 0.1][Math.floor(hash(k, 60 + c) * 4)];
            person(b, kit.seated(look(), 0.93 + hash(k, 61 + c) * 0.12, 'ground', lean), cx, cz, seaYaw + (hash(k, 62 + c) - 0.5) * 1.4, 0.2 - 0.9 * 0.95);
          }
        }
      }
      // people standing about on the sand and at the water's edge, looking at the sea
      for (let t = 0; t < 2; t++) {
        const k = st.i * 17 + t * 5;
        if (hash(k, 71) > 0.28 * crowd) continue;
        const d = t ? st.d1 - 4 - hash(k, 72) * 5 : dry0 + hash(k, 72) * (dry1 - dry0);
        const x = st.x + st.rx * d, z = st.z + st.rz * d;
        const n = 1 + Math.floor(hash(k, 73) * 3);
        for (let c = 0; c < n; c++) {
          const yaw = Math.atan2(-st.rx, -st.rz) + (hash(k, 74 + c) - 0.5) * (t ? 0.5 : 2.5);
          person(b, kit.standing(look(), 0.92 + hash(k, 80 + c) * 0.14), x + (c - 1) * 0.8 + hash(k, 81 + c) * 0.5, z + hash(k, 82 + c) * 0.8, yaw);
        }
      }
    }

    // --- volleyball nets: OSM courts and a rule every ~120 m on beaches deep enough to hold one
    const stripNear = (x: number, z: number) => {
      let best: Strip | null = null, bd = 1e9;
      for (const st of strips) {
        const d = Math.hypot(st.x - x, st.z - z);
        if (d < bd) { bd = d; best = st; }
      }
      return best && bd < 230 ? best : null;
    };
    const netsAt: { x: number; z: number }[] = [];
    const net1 = (x: number, z: number, yawLike: number, s: number) => {
      if (netsAt.some((n) => Math.hypot(n.x - x, n.z - z) < 14)) return;
      if (!onSand(x, z)) return;
      if (put(batch(s), netP, x, z, yawLike, 0)) netsAt.push({ x, z });
    };
    for (const [lo, la, sport, ang] of data?.pitches ?? []) {
      if (!/volley/.test(sport)) continue;
      const [x, z] = lonLatToWorld(frame, lo, la);
      const st = stripNear(x, z);
      if (!st) continue;
      // the net crosses the court's short axis: the court's long axis is `ang` degrees clockwise from north
      net1(x, z, -(ang * Math.PI) / 180, st.s);
    }
    for (const st of strips) {
      if (st.sd !== 1 || st.d1 - st.d0 < 36 || st.i % (stride * 14) !== 0) continue;
      if (hash(st.i, 91) > 0.65) continue;
      const d = st.d0 + (st.d1 - st.d0) * (0.5 + hash(st.i, 92) * 0.12);
      // net parallel to the shore
      net1(st.x + st.rx * d, st.z + st.rz * d, -route.heading[st.i] + Math.PI / 2 + 0, st.s);
      // two players' worth of life round it: the standing kit people either side
      const b = batch(st.s);
      for (let c = 0; c < 4; c++) {
        const off = c < 2 ? 3.2 : -3.2;
        const fx = Math.sin(route.heading[st.i]), fz = -Math.cos(route.heading[st.i]);
        const lx = st.x + st.rx * (d + off) + fx * ((c % 2) * 3 - 1.5), lz = st.z + st.rz * (d + off) + fz * ((c % 2) * 3 - 1.5);
        person(b, kit.standing(look(), 0.95 + hash(st.i, 93 + c) * 0.1), lx, lz, Math.atan2(-st.rx * (off > 0 ? -1 : 1), -st.rz * (off > 0 ? -1 : 1)));
      }
    }
    // --- football goals: pairs on the sand at OSM soccer pitches that lie on it, and one pair every ~500 m
    const goalPair = (x: number, z: number, along: [number, number], s: number) => {
      const b = batch(s);
      const yaw = Math.atan2(-along[0], -along[1]);
      // each goal faces the middle of the pitch
      put(b, goalP, x + along[0] * 15, z + along[1] * 15, yaw, 0);
      put(b, goalP, x - along[0] * 15, z - along[1] * 15, yaw + Math.PI, 0);
    };
    for (const [lo, la, sport, ang] of data?.pitches ?? []) {
      if (/volley/.test(sport)) continue;
      const [x, z] = lonLatToWorld(frame, lo, la);
      if (!onSand(x, z)) continue;
      const st = stripNear(x, z);
      if (!st) continue;
      const a = (ang * Math.PI) / 180;
      goalPair(x, z, [Math.sin(a), -Math.cos(a)], st.s);
    }
    let lastGoal = -1e9;
    for (const st of strips) {
      if (st.sd !== 1 || st.d1 - st.d0 < 55 || st.s - lastGoal < 520) continue;
      lastGoal = st.s;
      const d = st.d0 + (st.d1 - st.d0) * 0.55;
      goalPair(st.x + st.rx * d, st.z + st.rz * d, [Math.sin(route.heading[st.i]), -Math.cos(route.heading[st.i])], st.s);
      // a kickabout between the goals
      const b = batch(st.s);
      for (let c = 0; c < 5; c++) {
        const t = (c / 4 - 0.5) * 22;
        const fx = Math.sin(route.heading[st.i]), fz = -Math.cos(route.heading[st.i]);
        person(b, kit.standing(look(), 0.95 + hash(st.i, 100 + c) * 0.1), st.x + st.rx * (d + (hash(st.i, 110 + c) - 0.5) * 8) + fx * t, st.z + st.rz * (d + (hash(st.i, 110 + c) - 0.5) * 8) + fz * t, hash(st.i, 120 + c) * 6.28);
      }
    }

    // --- kiosks at the edge of the sand, about every 200 m, from OSM where it maps one nearby
    const roofs = ['#2f6b4a', '#2f6b4a', '#1d4f7a', '#8f2f24'];
    const awnings = ['#d62828', '#f5c518', '#1d4fd8', '#2a9d5c'];
    const kioskP = roofs.map((rf, i) => kiosk(rf, awnings[i % awnings.length]));
    const osmKiosks = (data?.kiosks ?? []).map(([lo, la]) => lonLatToWorld(frame, lo, la));
    let lastKiosk = -1e9;
    for (const st of strips) {
      if (st.sd !== 1 || st.s - lastKiosk < 210) continue;
      // mapped kiosks near the sand edge win over the rule
      const d = Math.max(halfWidth + 8, st.d0 - 5);
      let x = st.x + st.rx * d, z = st.z + st.rz * d;
      for (const [kx, kz] of osmKiosks) {
        const dd = Math.hypot(kx - x, kz - z);
        // OSM maps many of them right beside the carriageway's centre line, where the ridden lane is
        if (dd < 60 && !onRoad(kx, kz, KIOSK_ROOM)) { x = kx; z = kz; break; }
      }
      const k = Math.floor(st.s / 210);
      if (hash(k, 130) > 0.9 || onRoad(x, z, KIOSK_ROOM)) continue;
      // face the sea: the front (-Z) looks to +right
      const yaw = Math.atan2(-st.rx, -st.rz);
      if (put(batch(st.s), kioskP[k % kioskP.length], x, z, yaw, -0.1)) lastKiosk = st.s;
    }

    // --- cars parked along the side streets behind the lagoon and the bay front (OSM carriageways off the ridden one)
    const cars = ['#e9e9e6', '#e9e9e6', '#b9bdc2', '#1c1d20', '#8d9096', '#a01f1f', '#1f3f73', '#c9b36a'].map(parkedCar);
    let n = 0;
    for (const l of osm.roads) {
      if (!['residential', 'tertiary', 'secondary', 'unclassified', 'service'].includes(l.kind)) continue;
      let along = 0;
      for (let i = 2; i < l.pts.length && n < 2600; i += 2) {
        const ax = l.pts[i - 2], az = l.pts[i - 1], len = Math.hypot(l.pts[i] - ax, l.pts[i + 1] - az);
        if (len < 1) continue;
        const dx = (l.pts[i] - ax) / len, dz = (l.pts[i + 1] - az) / len;
        for (; along < len; along += 6) {
          const x = ax + dx * along - dz * 2.3, z = az + dz * along + dx * 2.3;
          const near = index.nearest(x, z, 55);
          if (near.index < 0 || near.dist < halfWidth + 5) continue;
          const s = near.f * route.step, y = groundAt(x, z);
          if (s < 7900 || hash(Math.round(x), Math.round(z)) > 0.55 || !(y > 0.6)) continue;
          if (Math.abs(groundAt(x + dx * 2, z + dz * 2) - y) > 0.25 || Math.abs(y - near.ele) > 3) continue;
          put(batch(s), cars[(n * 5 + i) % cars.length], x, z, Math.atan2(dx, dz), -0.02);
          n++;
        }
        along -= len;
      }
    }

    for (const [k, b] of batches) {
      if (b.empty) continue;
      const mesh = new THREE.Mesh(b.build(), mat);
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      mesh.name = `rio-beach-${k}`;
      this.add(mesh);
    }
    const shapes = new Map<Piece, THREE.BufferGeometry>();
    for (const chunk of placed.values()) {
      for (const [pc, at] of chunk) {
        let g = shapes.get(pc);
        if (!g) {
          shapes.set(pc, (g = new THREE.BufferGeometry()));
          g.setAttribute('position', new THREE.BufferAttribute(pc.pos, 3));
          g.setAttribute('normal', new THREE.BufferAttribute(pc.nor, 3));
          g.setAttribute('color', new THREE.BufferAttribute(pc.col, 3));
        }
        const mesh = new THREE.InstancedMesh(g, mat, at.length / 16);
        (mesh.instanceMatrix.array as Float32Array).set(at);
        mesh.castShadow = true;
        mesh.receiveShadow = true;
        mesh.name = 'rio-beach';
        mesh.computeBoundingSphere();
        this.add(mesh);
      }
    }
  }
}

/** A parked car along local Z: the shared far model, which is what the side streets are seen as. */
function parkedCar(colour: string, i: number): Piece {
  return piece(carGeometry((['hatch', 'hatch', 'suv', 'estate'] as const)[i % 4], true, new THREE.Color(colour)).clone());
}

interface RioLifeData {
  lifeguards: [number, number][];
  kiosks: [number, number, string, string][];
  pitches: [number, number, string, number, string][];
}
