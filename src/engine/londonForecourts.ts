// The ground between London's pavements and the buildings from Southwark to Whitehall: the aerial photo there was a
// flat grey or beige plain. Yorkstone paving up to the walls, the side streets' asphalt, benches and planters; and
// Horse Guards Parade's pale rolled gravel. (Bollards only where OSM maps them: londonProps.ts.)

import * as THREE from 'three';
import type { OsmWorld, Polygon } from '../geo/osm.ts';
import { pointAt, type Route, type RouteIndex } from '../geo/route.ts';
import { patchMaterial } from './atmosphere.ts';
import { markShared } from './dispose.ts';
import { mergeColored } from './Road.ts';

type Ground = (x: number, z: number) => number;

const FROM = 19600, TO = 24300;
const srgb = (r: number, g: number, b: number) => new THREE.Color().setRGB(r, g, b, THREE.SRGBColorSpace);

let textures: { slabs: THREE.Texture; gravel: THREE.Texture; asphalt: THREE.Texture } | null = null;
function ground() {
  if (textures) return textures;
  const make = (draw: (g: CanvasRenderingContext2D, r: () => number) => void) => {
    const c = document.createElement('canvas');
    c.width = c.height = 256;
    let s = 17;
    draw(c.getContext('2d')!, () => ((s = (s * 16807) % 2147483647) / 2147483647));
    const t = new THREE.CanvasTexture(c);
    t.colorSpace = THREE.SRGBColorSpace;
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.anisotropy = 8;
    markShared(t);
    return t;
  };
  textures = {
    // 3.6 m a repeat: courses 0.6 m deep of slabs 0.9 m long
    slabs: make((g, r) => {
      g.fillStyle = '#8f8a80';
      g.fillRect(0, 0, 256, 256);
      for (let row = 0; row < 6; row++) {
        for (let k = -1; k < 4; k++) {
          const v = 172 + r() * 26, x = k * 64 + (row % 2) * 32;
          g.fillStyle = `rgb(${v},${v - 4},${v - 12})`;
          g.fillRect(x + 1, (row * 256) / 6 + 1, 62, 256 / 6 - 2);
        }
      }
      for (let i = 0; i < 2500; i++) {
        g.fillStyle = r() < 0.5 ? 'rgba(60,56,50,0.18)' : 'rgba(220,214,200,0.14)';
        g.fillRect(r() * 256, r() * 256, 2, 2);
      }
    }),
    // 2 m a repeat: buff grit
    gravel: make((g, r) => {
      g.fillStyle = '#dcc290';
      g.fillRect(0, 0, 256, 256);
      for (let i = 0; i < 9000; i++) {
        const v = 165 + r() * 80;
        g.fillStyle = `rgb(${v},${v * 0.87},${v * 0.64})`;
        g.fillRect(r() * 256, r() * 256, 1 + r() * 2.5, 1 + r() * 2.5);
      }
    }),
    asphalt: make((g, r) => {
      g.fillStyle = '#85868a';
      g.fillRect(0, 0, 256, 256);
      for (let i = 0; i < 6000; i++) {
        const v = 105 + r() * 60;
        g.fillStyle = `rgb(${v},${v},${v + 3})`;
        g.fillRect(r() * 256, r() * 256, 1.5, 1.5);
      }
    }),
  };
  return textures;
}

function inRing(r: Float32Array, x: number, z: number): boolean {
  let c = false;
  for (let i = 0, j = r.length - 2; i < r.length; j = i, i += 2) {
    if (r[i + 1] > z !== r[j + 1] > z && x < ((r[j] - r[i]) * (z - r[i + 1])) / (r[j + 1] - r[i + 1]) + r[i]) c = !c;
  }
  return c;
}

/** Polygons and polylines near the stretch, in a coarse grid. */
function grid<T>(items: T[], pts: (t: T) => Float32Array, pad: number) {
  const CELL = 30, m = new Map<string, T[]>();
  for (const it of items) {
    const r = pts(it);
    let x0 = Infinity, z0 = Infinity, x1 = -Infinity, z1 = -Infinity;
    for (let i = 0; i < r.length; i += 2) {
      x0 = Math.min(x0, r[i]); x1 = Math.max(x1, r[i]); z0 = Math.min(z0, r[i + 1]); z1 = Math.max(z1, r[i + 1]);
    }
    for (let a = Math.floor((x0 - pad) / CELL); a <= Math.floor((x1 + pad) / CELL); a++) {
      for (let b = Math.floor((z0 - pad) / CELL); b <= Math.floor((z1 + pad) / CELL); b++) {
        const k = `${a},${b}`, l = m.get(k);
        if (l) l.push(it);
        else m.set(k, [it]);
      }
    }
  }
  return (x: number, z: number) => m.get(`${Math.floor(x / CELL)},${Math.floor(z / CELL)}`) ?? [];
}

export function londonForecourts(route: Route, index: RouteIndex, osm: OsmWorld, groundAt: Ground, hw: number): THREE.Object3D {
  const out = new THREE.Group();
  const rings = (list: Polygon[]) => grid(list, (p) => p.outer, 0);
  const houses = grid(osm.buildings.filter((b) => !b.part || (b.minHeight ?? 0) < 2), (b) => b.ring, 0);
  const green = rings(osm.parks), wet = rings(osm.water), gravel = rings(osm.gravel ?? []);
  const streets = grid(osm.roads.filter((r) => !['footway', 'path', 'pedestrian', 'steps', 'cycleway', 'track'].includes(r.kind)), (r) => r.pts, 9);
  const onStreet = (x: number, z: number) => streets(x, z).some((r) => {
    for (let i = 0; i + 3 < r.pts.length; i += 2) {
      const ax = r.pts[i], az = r.pts[i + 1], vx = r.pts[i + 2] - ax, vz = r.pts[i + 3] - az;
      const t = Math.max(0, Math.min(1, ((x - ax) * vx + (z - az) * vz) / (vx * vx + vz * vz || 1)));
      if (Math.hypot(ax + vx * t - x, az + vz * t - z) < r.width / 2 + 0.4) return true;
    }
    return false;
  });
  // built-up ground: a house within about 30 m. Open land further out keeps the photo
  const fronts = grid(osm.buildings, (b) => b.ring, 30);
  const built = (x: number, z: number) => fronts(x, z).some((b) => {
    for (let i = 0; i < b.ring.length; i += 2) if (Math.hypot(b.ring[i] - x, b.ring[i + 1] - z) < 30) return true;
    return false;
  });
  const free = (x: number, z: number) => !houses(x, z).some((b) => inRing(b.ring, x, z)) && !wet(x, z).some((p) => inRing(p.outer, x, z));

  const pos: number[] = [], uv: number[] = [];
  const benches: THREE.Matrix4[] = [], planters: THREE.Matrix4[] = [];
  const one = new THREE.Vector3(1, 1, 1), up = new THREE.Vector3(0, 1, 0), q = new THREE.Quaternion();
  const at = (x: number, y: number, z: number, yaw: number) => new THREE.Matrix4().compose(new THREE.Vector3(x, y, z), q.setFromAxisAngle(up, yaw), one);
  /** A triangle of the ground, wound to face the sky (facing down, three lights it as an underside: mud brown). */
  type P = [number, number, number];
  const tri = (into: number[], tex: number[], scale: number, A: P, B: P, C: P) => {
    const skyward = (B[2] - A[2]) * (C[0] - A[0]) - (B[0] - A[0]) * (C[2] - A[2]) > 0;
    for (const v of skyward ? [A, B, C] : [A, C, B]) {
      into.push(v[0], v[1], v[2]);
      tex.push(v[0] / scale, v[2] / scale);
    }
  };
  const STEP = 3, ACROSS = 2.5, FROM_ROAD = hw + 2.6, REACH = hw + 40, APRON = hw + 16;
  for (const side of [-1, 1]) {
    for (let s = FROM, k = 0; s < Math.min(TO, route.length - STEP); s += STEP, k++) {
      const a = pointAt(route, s), ax = a.x, az = a.z, ae = a.ele, ah = a.heading;
      const b = pointAt(route, s + STEP), bx = b.x, bz = b.z, bh = b.heading;
      const at2 = (h: number, x: number, z: number, lat: number): [number, number] => [x + Math.cos(h) * lat * side, z + Math.sin(h) * lat * side];
      // a forecourt runs up to the first front
      let wall = REACH;
      for (let lat = FROM_ROAD; lat < wall; lat += 1) {
        const p = at2(ah, ax, az, lat);
        if (!free(p[0], p[1])) wall = lat;
      }
      for (let lat = FROM_ROAD; lat < wall; lat += ACROSS) {
        const c = [at2(ah, ax, az, lat), at2(ah, ax, az, lat + ACROSS), at2(bh, bx, bz, lat + ACROSS), at2(bh, bx, bz, lat)];
        const mx = (c[0][0] + c[2][0]) / 2, mz = (c[0][1] + c[2][1]) / 2;
        // never over grass or gravel
        if (lat > APRON && !built(mx, mz)) continue;
        if (green(mx, mz).some((p) => inRing(p.outer, mx, mz)) || gravel(mx, mz).some((p) => inRing(p.outer, mx, mz))) continue;
        const near = index.nearest(mx, mz, hw + 2.6);
        if (near.index >= 0 && near.dist < hw + 2.6) continue;
        const v = c.map((p): P => [p[0], groundAt(p[0], p[1]) + 0.04, p[1]]);
        // (the river and the embankment drop are further than that below the road)
        if (v.some((p) => !Number.isFinite(p[1]) || Math.abs(p[1] - ae) > (lat > APRON ? 1.2 : 2.5))) continue;
        tri(pos, uv, 3.6, v[0], v[1], v[2]);
        tri(pos, uv, 3.6, v[0], v[2], v[3]);
      }
      if (wall < hw + 8 || k % 8 !== 4) continue;
      const spot = at2(ah, ax, az, hw + 6);
      if (green(spot[0], spot[1]).some((p) => inRing(p.outer, spot[0], spot[1])) || onStreet(spot[0], spot[1])) continue;
      const y = groundAt(spot[0], spot[1]), yaw = -ah;
      // benches face the street
      if (k % 16 === 4) benches.push(at(spot[0], y, spot[1], yaw + (side > 0 ? Math.PI / 2 : -Math.PI / 2)));
      else planters.push(at(spot[0], y, spot[1], yaw));
    }
  }

  // the side streets: bare aerial photo between the paving was a sharp grey wedge
  const ap: number[] = [], au: number[] = [];
  const seen = new Set<Float32Array>();
  for (let s = FROM; s < Math.min(TO, route.length); s += 30) {
    const c = pointAt(route, s), cx = c.x, cz = c.z;
    for (const r of streets(cx, cz)) seen.add(r.pts);
    for (const dx of [-30, 30]) for (const r of [...streets(cx + dx, cz), ...streets(cx, cz + dx)]) seen.add(r.pts);
  }
  for (const r of osm.roads) {
    if (!seen.has(r.pts)) continue;
    for (let i = 0; i + 3 < r.pts.length; i += 2) {
      const x0 = r.pts[i], z0 = r.pts[i + 1], x1 = r.pts[i + 2], z1 = r.pts[i + 3], len = Math.hypot(x1 - x0, z1 - z0);
      if (len < 0.1) continue;
      const nx = (-(z1 - z0) / len) * (r.width / 2), nz = ((x1 - x0) / len) * (r.width / 2), n = Math.ceil(len / 2);
      for (let k = 0; k < n; k++) {
        const px = x0 + ((x1 - x0) * k) / n, pz = z0 + ((z1 - z0) * k) / n, ex = x0 + ((x1 - x0) * (k + 1)) / n, ez = z0 + ((z1 - z0) * (k + 1)) / n;
        const v = [[px + nx, pz + nz], [px - nx, pz - nz], [ex - nx, ez - nz], [ex + nx, ez + nz]].map(([x, z]): P => [x, groundAt(x, z) + 0.06, z]);
        if (v.some((p) => {
          const near = index.nearest(p[0], p[2], hw + 2.6);
          return !Number.isFinite(p[1]) || (near.index >= 0 && near.dist < hw + 2.6);
        })) continue;
        tri(ap, au, 2, v[0], v[1], v[2]);
        tri(ap, au, 2, v[0], v[2], v[3]);
      }
    }
  }

  // iron area railings before the terrace fronts: the one thing that gives those flat walls some depth
  const rails: THREE.Matrix4[] = [];
  for (const b of osm.buildings) {
    if (b.kind !== 'house' && b.kind !== 'terrace') continue;
    const r = b.ring;
    for (let i = 0; i < r.length; i += 2) {
      const ax = r[i], az = r[i + 1], bx = r[(i + 2) % r.length], bz = r[(i + 3) % r.length];
      const len = Math.hypot(bx - ax, bz - az);
      if (len < 3) continue;
      const mx = (ax + bx) / 2, mz = (az + bz) / 2;
      const near = index.nearest(mx, mz, 30);
      if (near.index < 0 || near.dist < hw + 4.5 || near.index * route.step < FROM || near.index * route.step > TO) continue;
      let nx = -(bz - az) / len, nz = (bx - ax) / len;
      if (inRing(r, mx + nx * 0.3, mz + nz * 0.3)) { nx = -nx; nz = -nz; }
      if ((route.x[near.index] - mx) * nx + (route.z[near.index] - mz) * nz < near.dist * 0.65) continue;
      const n = Math.floor((len - 1.2) / 2);
      for (let k = 0; k < n; k++) {
        const t = (1.2 + 2 * k + 1) / len; // the first 1.2 m stays open for the door
        const x = ax + (bx - ax) * t + nx * 1.1, z = az + (bz - az) * t + nz * 1.1;
        if (free(x, z) && !onStreet(x, z)) rails.push(at(x, groundAt(x, z), z, Math.atan2(-(bz - az), bx - ax)));
      }
    }
  }

  const sheet = (p: number[], t: number[], map: THREE.Texture, key: string, glow = 0) => {
    if (!p.length) return;
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(p, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(t, 2));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(p.map((_, i) => (i % 3 === 1 ? 1 : 0)), 3));
    const m = new THREE.Mesh(g, patchMaterial(new THREE.MeshLambertMaterial({ map, emissive: srgb(1, 0.93, 0.78), emissiveMap: map, emissiveIntensity: glow }), { key, depthBias: 0.01 }));
    m.receiveShadow = true;
    out.add(m);
  };
  sheet(pos, uv, ground().slabs, 'londonforecourt');
  sheet(ap, au, ground().asphalt, 'londonsidestreet');

  // Horse Guards: the parade's outline, cut into 3 m pieces so that it lies on the ground
  const gp: number[] = [], gt: number[] = [], kerb: THREE.Matrix4[] = [];
  for (const poly of osm.gravel ?? []) {
    const ring: THREE.Vector2[] = [];
    for (let i = 0; i < poly.outer.length; i += 2) ring.push(new THREE.Vector2(poly.outer[i], poly.outer[i + 1]));
    if (ring.length > 3 && ring[0].distanceTo(ring[ring.length - 1]) < 0.1) ring.pop();
    const cut = (A: THREE.Vector2, B: THREE.Vector2, C: THREE.Vector2, depth: number) => {
      const ab = A.distanceTo(B), bc = B.distanceTo(C), ca = C.distanceTo(A), long = Math.max(ab, bc, ca);
      if (long > 4 && depth < 14) {
        const [p, r, o] = long === ab ? [A, B, C] : long === bc ? [B, C, A] : [C, A, B];
        const m = p.clone().add(r).multiplyScalar(0.5);
        cut(p, m, o, depth + 1);
        cut(m, r, o, depth + 1);
        return;
      }
      const cx = (A.x + B.x + C.x) / 3, cz = (A.y + B.y + C.y) / 3;
      const near = index.nearest(cx, cz, hw + 3);
      if (near.index >= 0 && near.dist < hw + 3) return;
      const [a3, b3, c3] = [A, B, C].map((v): P => [v.x, groundAt(v.x, v.y) + 0.08, v.y]);
      if ([a3, b3, c3].every((v) => Number.isFinite(v[1]))) tri(gp, gt, 2, a3, b3, c3);
    };
    for (const [i, j, k] of THREE.ShapeUtils.triangulateShape(ring, [])) cut(ring[i], ring[j], ring[k], 0);
    for (let i = 0; i < ring.length; i++) {
      const p = ring[i], r = ring[(i + 1) % ring.length], len = p.distanceTo(r);
      for (let d = 0; d < len; d += 1.5) {
        const x = p.x + ((r.x - p.x) * d) / len, z = p.y + ((r.y - p.y) * d) / len, y = groundAt(x, z);
        const near = index.nearest(x, z, hw + 3);
        if (Number.isFinite(y) && !(near.index >= 0 && near.dist < hw + 3)) kerb.push(at(x, y, z, Math.atan2(r.x - p.x, r.y - p.y)));
      }
    }
  }
  sheet(gp, gt, ground().gravel, 'londongravel', 0.16);

  const box = (w: number, h: number, d: number, x: number, y: number, z: number, c: THREE.Color): [THREE.BufferGeometry, THREE.Color] =>
    [new THREE.BoxGeometry(w, h, d).translate(x, y + h / 2, z), c];
  const iron = srgb(0.07, 0.07, 0.08), wood = srgb(0.45, 0.32, 0.2), stone = srgb(0.66, 0.63, 0.56), leaf = srgb(0.2, 0.33, 0.14);
  const stamp = (parts: [THREE.BufferGeometry, THREE.Color][], ms: THREE.Matrix4[], key: string) => {
    if (!ms.length) return;
    const mesh = new THREE.InstancedMesh(mergeColored(parts), patchMaterial(new THREE.MeshLambertMaterial({ vertexColors: true }), { key }), ms.length);
    ms.forEach((m, i) => mesh.setMatrixAt(i, m));
    mesh.castShadow = mesh.receiveShadow = true;
    mesh.computeBoundingSphere();
    out.add(mesh);
  };
  stamp([box(1.8, 0.07, 0.5, 0, 0.42, 0, wood), box(1.8, 0.4, 0.06, 0, 0.55, 0.24, wood), box(0.08, 0.45, 0.5, -0.8, 0, 0, iron), box(0.08, 0.45, 0.5, 0.8, 0, 0, iron)], benches, 'londonfcbench');
  stamp([box(1.3, 0.6, 1.3, 0, 0, 0, stone), [new THREE.IcosahedronGeometry(0.62, 1).scale(1, 0.75, 1).translate(0, 0.95, 0), leaf]], planters, 'londonfcplanter');
  stamp([box(1.9, 0.05, 0.04, 0, 0.98, 0, iron), box(1.9, 0.05, 0.04, 0, 0.14, 0, iron),
    ...Array.from({ length: 13 }, (_, i) => box(0.03, 1.1, 0.03, -0.9 + i * 0.15, 0, 0, iron))], rails, 'londonfcrail');
  stamp([box(0.3, 0.14, 1.52, 0, 0, 0, stone)], kerb, 'londonfckerb');
  return out;
}
