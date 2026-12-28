// Banff Avenue's edges, built: a parking lane, a straight raised kerb and a paved walk that follow the ridden road,
// with marked parking bays, lamp posts carrying banners and flower baskets, and benches. Behind the walk the paving
// runs on to the shop fronts. The terrain's painted paving underneath is narrower (banffTown.ts), so its soft edge
// never shows.

import * as THREE from 'three';
import type { OsmWorld } from '../geo/osm.ts';
import type { Route, RouteIndex } from '../geo/route.ts';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { patchMaterial } from './atmosphere.ts';
import { banffTraffic } from './banffLife.ts';
import { banffTownRanges } from './banffTown.ts';
import { mergeColored } from './Road.ts';

/** From the road edge: parking lane, kerb stone, walk. */
const LANE = 4.3, KERB = 0.22, WALK = 8.6, LIFT = 0.13;

/** How far behind the walk a building may stand and still be paved up to. */
const REACH = 26;

/** A road running across ours at (x, z), within `reach` metres. */
function crosses(streets: OsmWorld['roads'], x: number, z: number, tx: number, tz: number, reach: number): boolean {
  return streets.some((road) => {
    const p = road.pts;
    for (let i = 0; i + 3 < p.length; i += 2) {
      const dx = p[i + 2] - p[i], dz = p[i + 3] - p[i + 1], l2 = dx * dx + dz * dz || 1;
      if (Math.abs(dx * tx + dz * tz) / Math.sqrt(l2) > 0.75) continue;
      const t = Math.max(0, Math.min(1, ((x - p[i]) * dx + (z - p[i + 1]) * dz) / l2));
      if (Math.hypot(x - p[i] - dx * t, z - p[i + 1] - dz * t) < reach) return true;
    }
    return false;
  });
}

const sideStreets = (osm: OsmWorld) => osm.roads.filter((o) => o.kind !== 'path' && o.kind !== 'footway' && o.kind !== 'track' && o.kind !== 'cycleway');

/**
 * Per route sample and side (0: side -1, 1: side +1): how far out from the road's centre the paving runs in town, up
 * to the wall of the building that stands there, or a plain forecourt's width where there is none.
 */
function fronts(route: Route, osm: OsmWorld, halfWidth: number): Float32Array[] {
  const walls = new Map<number, number[]>(), CELL = 32;
  const key = (x: number, z: number) => Math.floor(x / CELL) * 100003 + Math.floor(z / CELL);
  for (const b of osm.buildings) {
    const p = b.ring, n = p.length;
    for (let i = 0; i < n; i += 2) {
      const e = [p[i], p[i + 1], p[(i + 2) % n], p[(i + 3) % n]];
      const steps = Math.ceil(Math.hypot(e[2] - e[0], e[3] - e[1]) / CELL) + 1;
      const seen = new Set<number>();
      for (let s = 0; s <= steps; s++) seen.add(key(e[0] + ((e[2] - e[0]) * s) / steps, e[1] + ((e[3] - e[1]) * s) / steps));
      for (const k of seen) {
        let l = walls.get(k);
        if (!l) walls.set(k, (l = []));
        l.push(...e);
      }
    }
  }
  const out = [new Float32Array(route.n), new Float32Array(route.n)];
  const from = halfWidth + 5, to = halfWidth + REACH;
  for (const [i0, i1] of banffTownRanges(route, osm)) {
    for (let i = i0; i <= i1; i++) {
      const a = Math.max(0, i - 1), b = Math.min(route.n - 1, i + 1);
      const dx = route.x[b] - route.x[a], dz = route.z[b] - route.z[a], l = Math.hypot(dx, dz) || 1;
      for (const side of [-1, 1]) {
        const nx = (-dz / l) * side, nz = (dx / l) * side;
        let found = 0;
        for (let d = from; d < to && !found; d += 0.5) {
          const x = route.x[i] + nx * d, z = route.z[i] + nz * d;
          for (const k of [key(x, z), key(x - nx * 0.5, z - nz * 0.5)]) {
            const w = walls.get(k);
            for (let q = 0; w && q < w.length; q += 4) {
              const ex = w[q + 2] - w[q], ez = w[q + 3] - w[q + 1];
              const t = Math.max(0, Math.min(1, ((x - w[q]) * ex + (z - w[q + 1]) * ez) / (ex * ex + ez * ez || 1)));
              if (Math.hypot(x - w[q] - ex * t, z - w[q + 1] - ez * t) < 0.45) found = d;
            }
          }
        }
        out[side > 0 ? 1 : 0][i] = found ? Math.max(halfWidth + WALK, found) : halfWidth + 13;
      }
    }
  }
  return out;
}

/**
 * Paint the same ground into the land-cover mask's built-up channel (over the lawns), so that wherever the terrain
 * comes up through the built forecourt it is paving too.
 */
export function paintBanffForecourts(
  ctx: CanvasRenderingContext2D, route: Route, osm: OsmWorld, halfWidth: number, x0: number, z0: number, res: number,
) {
  const front = fronts(route, osm, halfWidth), path = new Path2D();
  for (const [i0, i1] of banffTownRanges(route, osm)) {
    for (let i = i0; i < i1; i++) {
      for (const [k, side] of [[0, -1], [1, 1]]) {
        const corner = (j: number, d: number) => {
          const a = Math.max(0, j - 1), b = Math.min(route.n - 1, j + 1);
          const dx = route.x[b] - route.x[a], dz = route.z[b] - route.z[a], l = Math.hypot(dx, dz) || 1;
          return [(route.x[j] - (dz / l) * side * d - x0) / res, (route.z[j] + (dx / l) * side * d - z0) / res] as const;
        };
        path.moveTo(...corner(i, halfWidth));
        for (const p of [corner(i, front[k][i]), corner(i + 1, front[k][i + 1] || front[k][i]), corner(i + 1, halfWidth)]) path.lineTo(...p);
        path.closePath();
      }
    }
  }
  ctx.save();
  ctx.globalCompositeOperation = 'source-over';
  ctx.fillStyle = '#0000ff';
  ctx.fill(path);
  ctx.restore();
}

/** Whether a point lies on the built lane, walk or forecourt: no grass grows there. */
export function banffPaved(route: Route, index: RouteIndex, osm: OsmWorld, halfWidth: number): (x: number, z: number) => boolean {
  const front = fronts(route, osm, halfWidth), reach = halfWidth + REACH;
  return (x, z) => {
    const n = index.nearest(x, z, reach);
    if (n.index < 0) return false;
    const i = n.index, a = Math.max(0, i - 1), b = Math.min(route.n - 1, i + 1);
    const side = -(x - route.x[i]) * (route.z[b] - route.z[a]) + (z - route.z[i]) * (route.x[b] - route.x[a]) > 0 ? 1 : 0;
    return n.dist < front[side][i] + 0.4;
  };
}

/** Grain for asphalt and paving: pale noise with a few dark chips, repeating every 4 m. */
function grain(): THREE.DataTexture {
  const N = 128, data = new Uint8Array(N * N * 4);
  let seed = 5;
  const r = () => ((seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296);
  for (let i = 0; i < N * N; i++) {
    const v = i === 0 ? 255 : r() < 0.06 ? 120 + r() * 60 : 205 + r() * 50;
    data.set([v, v, v, 255], i * 4);
  }
  const t = new THREE.DataTexture(data, N, N);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.magFilter = THREE.LinearFilter;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  t.generateMipmaps = true;
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  t.needsUpdate = true;
  return t;
}

/** Cars in the bays along the avenue, where banffParked (banffLife.ts) does not already park them. */
function bayCars(route: Route, osm: OsmWorld, halfWidth: number): THREE.Mesh | null {
  const kinds = banffTraffic().slice(0, 8), streets = sideStreets(osm);
  const gap = Math.max(1, Math.round(6.4 / route.step));
  const bodies: THREE.BufferGeometry[] = [];
  let seed = 41;
  const r = () => ((seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296);
  for (const [i0, i1] of banffTownRanges(route, osm)) {
    for (let i = 1; i < route.n - 1; i += gap) {
      const s = i * route.step;
      if (i < i0 || i > i1 || s <= 750 || s >= route.length - 600) continue;
      const tx0 = route.x[i + 1] - route.x[i - 1], tz0 = route.z[i + 1] - route.z[i - 1], l = Math.hypot(tx0, tz0) || 1;
      const tx = tx0 / l, tz = tz0 / l;
      for (const side of [-1, 1]) {
        if (r() < 0.45) continue;
        const x = route.x[i] - tz * side * (halfWidth + 3), z = route.z[i] + tx * side * (halfWidth + 3);
        if (crosses(streets, x, z, tx, tz, 8)) continue;
        const car = kinds[Math.floor(r() * kinds.length)].children[0] as THREE.Mesh;
        bodies.push(car.geometry.clone().rotateY(Math.atan2(-tz * side, tx * side)).translate(x, route.ele[i] - 0.03, z));
      }
    }
  }
  const geo = bodies.length ? mergeGeometries(bodies) : null;
  for (const g of bodies) g.dispose();
  if (!geo) return null;
  const mesh = new THREE.Mesh(geo, (kinds[0].children[0] as THREE.Mesh).material);
  mesh.castShadow = mesh.receiveShadow = true;
  return mesh;
}

export function banffStreet(route: Route, osm: OsmWorld, halfWidth: number, groundAt: (x: number, z: number) => number): THREE.Object3D[] {
  const col = (r: number, g: number, b: number) => new THREE.Color().setRGB(r, g, b, THREE.SRGBColorSpace);
  const asphalt = col(0.43, 0.43, 0.44), kerb = col(0.7, 0.68, 0.64), iron = col(0.1, 0.13, 0.12), wood = col(0.45, 0.3, 0.18);
  const pavers = [col(0.62, 0.57, 0.5), col(0.57, 0.53, 0.47), col(0.65, 0.59, 0.51), col(0.55, 0.49, 0.43)];
  const banners = [col(0.08, 0.36, 0.4), col(0.72, 0.5, 0.14), col(0.5, 0.1, 0.13)];
  const petals = [col(0.75, 0.1, 0.12), col(0.85, 0.3, 0.55), col(0.95, 0.75, 0.1), col(0.9, 0.9, 0.85)];
  const leaf = col(0.18, 0.36, 0.12), paint = col(0.86, 0.86, 0.83), court = [col(0.52, 0.49, 0.45), col(0.49, 0.46, 0.43)];
  const front = fronts(route, osm, halfWidth);
  const pos: number[] = [], nor: number[] = [], rgb: number[] = [];
  const parts: [THREE.BufferGeometry, THREE.Color][] = [];
  const streets = sideStreets(osm);
  const frame = (i: number) => {
    const a = Math.max(0, i - 1), b = Math.min(route.n - 1, i + 1);
    const dx = route.x[b] - route.x[a], dz = route.z[b] - route.z[a], l = Math.hypot(dx, dz) || 1;
    return { x: route.x[i], z: route.z[i], y: route.ele[i], tx: dx / l, tz: dz / l };
  };
  type F = ReturnType<typeof frame>;
  /** A point `d` metres out from the road's centre on `side`, `up` above the road. */
  const at = (f: F, side: number, d: number, up: number): [number, number, number] => [f.x - f.tz * side * d, f.y + up, f.z + f.tx * side * d];
  const quad = (p: [number, number, number][], n: [number, number, number], c: THREE.Color) => {
    // wound to face up or out whichever side of the road it is on
    const [a, b, d] = [new THREE.Vector3(...p[0]), new THREE.Vector3(...p[1]), new THREE.Vector3(...p[3])];
    const flip = b.sub(a).cross(d.sub(a)).dot(new THREE.Vector3(...n)) < 0;
    for (const k of flip ? [0, 2, 1, 0, 3, 2] : [0, 1, 2, 0, 2, 3]) {
      pos.push(...p[k]);
      nor.push(...n);
      rgb.push(c.r, c.g, c.b);
    }
  };
  const box = (f: F, side: number, d: number, up: number, along: number, high: number, deep: number, c: THREE.Color) => {
    const [x, y, z] = at(f, side, d, up);
    parts.push([new THREE.BoxGeometry(along, high, deep).rotateY(Math.atan2(-f.tz, f.tx)).translate(x, y, z), c]);
  };
  const every = Math.max(1, Math.round(2.4 / route.step));
  for (const [i0, i1] of banffTownRanges(route, osm)) {
    let n = 0;
    for (let i = i0; i + every <= i1; i += every, n++) {
      const f = frame(i), g = frame(i + every);
      const gap = Math.max(1, Math.round(6.4 / route.step));
      const bays: F[] = [];
      for (let j = i; j < i + every; j++) if ((j - 1 - (gap >> 1)) % gap === 0) bays.push(frame(j));
      for (const side of [-1, 1]) {
        const e = halfWidth;
        const strip = (d0: number, u0: number, d1: number, u1: number, normal: [number, number, number], c: THREE.Color) =>
          quad([at(f, side, d0, u0), at(g, side, d0, u0), at(g, side, d1, u1), at(f, side, d1, u1)], normal, c);
        strip(e - 0.02, -0.004, e + LANE, -0.004, [0, 1, 0], asphalt);
        for (const h of bays) {
          const along = (d: number, s: number): [number, number, number] => {
            const p = at(h, side, d, 0.004);
            return [p[0] + h.tx * s, p[1], p[2] + h.tz * s];
          };
          quad([along(e + 1.75, -0.06), along(e + 1.75, 0.06), along(e + LANE - 0.15, 0.06), along(e + LANE - 0.15, -0.06)], [0, 1, 0], paint);
          quad([along(e + 1.75, -0.6), along(e + 1.75, 0.6), along(e + 1.87, 0.6), along(e + 1.87, -0.6)], [0, 1, 0], paint);
        }
        const [mx, , mz] = at(f, side, e + 6, 0);
        if (crosses(streets, mx, mz, f.tx, f.tz, 5)) continue;
        // the forecourt, stepping out with the ground to the wall
        const reach = front[side > 0 ? 1 : 0];
        const out = (j: number) => reach[Math.min(route.n - 1, j)] || e + 13;
        const fa = out(i + 1), fb = out(i + every - 1);
        const lay = (h: F, d: number): [number, number, number] => {
          const p = at(h, side, d, LIFT);
          const y = groundAt(p[0], p[2]);
          // (clear of the drawn mesh, which is coarser than the height it is drawn from)
          if (d > e + WALK + 0.1 && Number.isFinite(y)) p[1] = Math.max(p[1] - 0.05, y + 0.22);
          return p;
        };
        const PARTS = 8;
        for (let k = 0; k < PARTS; k++) {
          const da = (w: number, far: number) => e + WALK - 0.02 + ((far - e - WALK) * w) / PARTS;
          quad([lay(f, da(k, fa)), lay(g, da(k, fb)), lay(g, da(k + 1, fb)), lay(f, da(k + 1, fa))], [0, 1, 0], court[(n + k) % 2]);
        }
        strip(e + LANE, -0.004, e + LANE, LIFT, [f.tz * side, 0, -f.tx * side], kerb);
        strip(e + LANE, LIFT, e + LANE + KERB, LIFT, [0, 1, 0], kerb);
        const rows = 3, w = (WALK - LANE - KERB) / rows;
        for (let k = 0; k < rows; k++) strip(e + LANE + KERB + k * w + 0.015, LIFT, e + LANE + KERB + (k + 1) * w - 0.015, LIFT, [0, 1, 0], pavers[(n * 7 + k * 3 + (side > 0 ? 1 : 0)) % pavers.length]);
        const k = n * every * route.step;
        const phase = Math.round(k / (every * route.step));
        if (phase % 10 === (side > 0 ? 2 : 7)) {
          const d = e + LANE + 0.55;
          box(f, side, d, 2.2 + LIFT, 0.11, 4.4, 0.11, iron);
          box(f, side, d, 4.45 + LIFT, 0.34, 0.26, 0.34, col(0.95, 0.9, 0.7));
          box(f, side, d, 3.9 + LIFT, 0.05, 0.05, 1.3, iron);
          const tone = banners[(phase / 10 | 0) % banners.length];
          box(f, side, d + 0.4, 3.28 + LIFT, 0.03, 1.15, 0.46, tone);
          box(f, side, d + 0.4, 3.45 + LIFT, 0.04, 0.16, 0.3, col(0.93, 0.9, 0.82));
          // two hanging baskets
          for (const s of [-1, 1]) {
            const [x, y, z] = at(f, side, d + s * 0.36, 2.55 + LIFT);
            box(f, side, d + s * 0.36, 2.85 + LIFT, 0.02, 0.55, 0.02, iron);
            parts.push([new THREE.IcosahedronGeometry(0.24, 0).scale(1, 0.75, 1).translate(x, y, z), leaf]);
            for (let q = 0; q < 5; q++) parts.push([new THREE.IcosahedronGeometry(0.075, 0).translate(x + Math.cos(q * 1.3) * 0.2, y + 0.08 + (q % 2) * 0.06, z + Math.sin(q * 1.3) * 0.2), petals[(phase + q) % petals.length]]);
          }
        }
        if (phase % 14 === (side > 0 ? 5 : 11)) {
          const d = e + WALK - 0.75;
          for (let q = 0; q < 3; q++) box(f, side, d - 0.16 + q * 0.16, 0.47 + LIFT, 1.7, 0.05, 0.13, wood);
          for (let q = 0; q < 2; q++) box(f, side, d + 0.3, 0.7 + q * 0.19 + LIFT, 1.7, 0.13, 0.05, wood);
          for (const s of [-0.75, 0.75]) {
            const [x, y, z] = at(f, side, d, 0.23 + LIFT);
            parts.push([new THREE.BoxGeometry(0.07, 0.46, 0.5).rotateY(Math.atan2(-f.tz, f.tx)).translate(x + f.tx * s, y, z + f.tz * s), iron]);
          }
        }
      }
    }
  }
  const flat = new THREE.BufferGeometry();
  flat.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  flat.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  flat.setAttribute('color', new THREE.Float32BufferAttribute(rgb, 3));
  const furniture = parts.length ? mergeColored(parts) : null;
  const geo = new THREE.BufferGeometry();
  for (const name of ['position', 'normal', 'color']) {
    const a = flat.getAttribute(name).array as Float32Array, b = (furniture?.getAttribute(name).array as Float32Array | undefined) ?? new Float32Array(0);
    const both = new Float32Array(a.length + b.length);
    both.set(a);
    both.set(b, a.length);
    geo.setAttribute(name, new THREE.BufferAttribute(both, 3));
  }
  // world-metre grain on the flat paving; furniture samples the one white texel
  const uv = new Float32Array((geo.getAttribute('position').count) * 2);
  for (let v = 0; v < pos.length / 3; v++) uv.set([pos[v * 3] / 4, pos[v * 3 + 2] / 4], v * 2);
  geo.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  flat.dispose();
  furniture?.dispose();
  const mesh = new THREE.Mesh(geo, patchMaterial(new THREE.MeshLambertMaterial({ vertexColors: true, map: grain() }), { key: 'banff-street' }));
  mesh.castShadow = mesh.receiveShadow = true;
  const cars = bayCars(route, osm, halfWidth);
  return cars ? [mesh, cars] : [mesh];
}
