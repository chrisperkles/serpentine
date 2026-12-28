// The banks and cuttings beside Rio's streets carry real plants: tufts of rough grass, and shrubs of single leaves. Paint
// alone on a 40 degree face read as a stretched texture. Only ground that really slopes is planted, in chunks that are
// dropped beyond a couple of hundred metres.

import * as THREE from 'three';
import type { OsmWorld } from '../geo/osm.ts';
import type { Route, RouteIndex } from '../geo/route.ts';
import { patchMaterial } from './atmosphere.ts';
import { rnd } from './Buildings.ts';
import { WorldGroup } from './dispose.ts';

const CHUNK = 120, FAR = 170;

/** Triangles with per-vertex colour; normals are tipped upwards so a clump is lit like a mass, not like cards. */
function clumpGeometry(pos: number[], col: number[]): THREE.BufferGeometry {
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  const nor = new Float32Array(pos.length);
  for (let i = 0; i < pos.length; i += 3) new THREE.Vector3(pos[i], Math.max(pos[i + 1], 0.2) + 0.7, pos[i + 2]).normalize().toArray(nor, i);
  g.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
  return g;
}

/** A tuft of 22 bent blades, about 0.55 m. */
function tuft(): THREE.BufferGeometry {
  const pos: number[] = [], col: number[] = [];
  for (let i = 0; i < 22; i++) {
    const a = rnd(i * 7 + 1) * Math.PI * 2, r = rnd(i * 7 + 2) * 0.2, lean = 0.12 + rnd(i * 7 + 3) * 0.3;
    const h = 0.3 + rnd(i * 7 + 4) * 0.35;
    const bx = Math.cos(a) * r, bz = Math.sin(a) * r, sx = -Math.sin(a) * 0.022, sz = Math.cos(a) * 0.022;
    pos.push(bx - sx, -0.05, bz - sz, bx + sx, -0.05, bz + sz, bx + Math.cos(a) * lean, h, bz + Math.sin(a) * lean);
    const t = rnd(i * 7 + 5);
    for (const k of [0.55, 0.55, 1.25]) col.push((0.07 + 0.09 * t) * k, (0.14 + 0.07 * t) * k, 0.028 * k);
  }
  return clumpGeometry(pos, col);
}

/** A rounded shrub of single pointed leaves, about 1 m across, darker inside and below. */
function shrub(): THREE.BufferGeometry {
  const pos: number[] = [], col: number[] = [];
  const c = new THREE.Vector3(), a = new THREE.Vector3(), b = new THREE.Vector3();
  for (let i = 0; i < 150; i++) {
    const t = rnd(i * 11 + 1) * Math.PI * 2, u = rnd(i * 11 + 2), rr = 0.3 + 0.24 * rnd(i * 11 + 3);
    const s = Math.sqrt(1 - u * u);
    c.set(Math.cos(t) * s * rr, 0.06 + u * rr * 1.1, Math.sin(t) * s * rr);
    a.set(rnd(i * 11 + 4) - 0.5, rnd(i * 11 + 5) - 0.3, rnd(i * 11 + 6) - 0.5).normalize().multiplyScalar(0.11);
    b.set(-a.z, 0.02, a.x).normalize().multiplyScalar(0.045);
    pos.push(c.x - a.x, c.y - a.y, c.z - a.z, c.x + b.x, c.y + b.y, c.z + b.z, c.x + a.x, c.y + a.y, c.z + a.z);
    pos.push(c.x - a.x, c.y - a.y, c.z - a.z, c.x + a.x, c.y + a.y, c.z + a.z, c.x - b.x, c.y - b.y, c.z - b.z);
    const lit = (0.45 + 0.85 * u) * (0.8 + 0.4 * rnd(i * 11 + 7));
    for (let v = 0; v < 6; v++) col.push(0.035 * lit, 0.105 * lit, 0.022 * lit);
  }
  return clumpGeometry(pos, col);
}

export function rioBank(route: Route, index: RouteIndex, osm: OsmWorld, groundAt: (x: number, z: number) => number, halfWidth: number): WorldGroup {
  const group = new WorldGroup();
  const boxes = new Map<number, Float32Array[]>();
  const key = (x: number, z: number) => Math.floor(x / 40) * 100003 + Math.floor(z / 40);
  for (const bl of osm.buildings) {
    const k = key(bl.ring[0], bl.ring[1]);
    let l = boxes.get(k);
    if (!l) boxes.set(k, (l = []));
    l.push(bl.ring);
  }
  const built = (x: number, z: number) => {
    for (let a = -1; a <= 1; a++) for (let c = -1; c <= 1; c++) {
      for (const r of boxes.get(key(x + a * 40, z + c * 40)) ?? []) {
        let inside = false;
        for (let i = 0, j = r.length - 2; i < r.length; j = i, i += 2) {
          if (r[i + 1] > z !== r[j + 1] > z && x < ((r[j] - r[i]) * (z - r[i + 1])) / (r[j + 1] - r[i + 1]) + r[i]) inside = !inside;
        }
        if (inside) return true;
      }
    }
    return false;
  };

  // one plant per jittered cell of a 1.1 m grid over the strips beside the route, each cell visited once
  const chunks = new Map<string, { tuft: number[]; shrub: number[] }>();
  const seen = new Set<number>();
  const STEP = 1.1;
  for (let i = 0; i < route.n; i++) {
    const h = route.heading[i], rx = Math.cos(h), rz = Math.sin(h);
    for (const side of [-1, 1]) {
      for (let d = halfWidth + 2.6; d < 24; d += STEP) {
        for (let al = 0; al < route.step; al += STEP) {
          const gx = Math.round((route.x[i] + rx * d * side + rz * al) / STEP), gz = Math.round((route.z[i] + rz * d * side - rx * al) / STEP);
          const id = gx * 1000003 + gz;
          if (seen.has(id)) continue;
          seen.add(id);
          const x = (gx + rnd(id) - 0.5) * STEP, z = (gz + rnd(id + 1) - 0.5) * STEP;
          const y = groundAt(x, z);
          if (!Number.isFinite(y) || y < 1) continue;
          const dx = groundAt(x + 1.2, z) - groundAt(x - 1.2, z), dz = groundAt(x, z + 1.2) - groundAt(x, z - 1.2);
          // the foot of a bank eases out into a gentle apron: plant that too where the ground behind still climbs
          const climbs = (r: number) => groundAt(x + rx * side * r, z + rz * side * r) - y;
          const foot = d < halfWidth + 8 && (climbs(2.5) > 0.4 || climbs(5) > 0.9);
          if (!foot && !(Math.hypot(dx, dz) > 0.8)) continue;
          if (index.nearest(x, z, halfWidth + 2.4).index >= 0 || built(x, z)) continue;
          const ck = `${Math.floor(x / CHUNK)},${Math.floor(z / CHUNK)}`;
          let c = chunks.get(ck);
          if (!c) chunks.set(ck, (c = { tuft: [], shrub: [] }));
          // shrubs gather in drifts, with rough grass between
          const drift = rnd(Math.floor(x / 5) * 7919 + Math.floor(z / 5));
          if (rnd(id + 2) < (drift > 0.55 ? 0.42 : 0.06)) c.shrub.push(x, y, z, 0.8 + 1.4 * rnd(id + 3) * drift, rnd(id + 4) * 6.283, rnd(id + 5));
          else c.tuft.push(x, y, z, 0.8 + 0.7 * rnd(id + 3), rnd(id + 4) * 6.283, rnd(id + 5));
        }
      }
    }
  }

  const mat = patchMaterial(new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide }), { key: 'rio-bank' });
  const geo = { tuft: tuft(), shrub: shrub() };
  const m = new THREE.Matrix4(), q = new THREE.Quaternion(), up = new THREE.Vector3(0, 1, 0), p = new THREE.Vector3(), s = new THREE.Vector3();
  const tint = new THREE.Color();
  for (const [ck, c] of chunks) {
    const [cx, cz] = ck.split(',').map((v) => (Number(v) + 0.5) * CHUNK);
    const near = new THREE.Group();
    const lod = new THREE.LOD();
    lod.position.set(cx, 0, cz);
    for (const kind of ['tuft', 'shrub'] as const) {
      const at = c[kind], n = at.length / 6;
      if (!n) continue;
      const mesh = new THREE.InstancedMesh(geo[kind], mat, n);
      for (let k = 0; k < n; k++) {
        const o = k * 6, w = at[o + 3], v = at[o + 5];
        q.setFromAxisAngle(up, at[o + 4]);
        mesh.setMatrixAt(k, m.compose(p.set(at[o] - cx, at[o + 1], at[o + 2] - cz), q, s.set(w, w, w)));
        mesh.setColorAt(k, tint.setRGB(0.8 + 0.5 * v, 0.85 + 0.3 * v, 0.9));
      }
      mesh.receiveShadow = true;
      mesh.computeBoundingSphere();
      near.add(mesh);
    }
    lod.addLevel(near, 0);
    lod.addLevel(new THREE.Object3D(), FAR);
    group.add(lod);
  }
  return group;
}
