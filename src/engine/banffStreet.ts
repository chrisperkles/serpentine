// Banff Avenue's edges, built: a parking lane, a straight raised kerb and a paved walk that follow the ridden road,
// with lamp posts carrying banners and flower baskets, and benches. The terrain's painted paving underneath is
// narrower than the walk (banffTown.ts), so its soft edge never shows.

import * as THREE from 'three';
import type { OsmWorld } from '../geo/osm.ts';
import type { Route, RouteIndex } from '../geo/route.ts';
import { patchMaterial } from './atmosphere.ts';
import { banffTownRanges } from './banffTown.ts';
import { mergeColored } from './Road.ts';

/** From the road edge: parking lane, kerb stone, walk. */
const LANE = 4.3, KERB = 0.22, WALK = 8.6, LIFT = 0.13;

/** Whether a point lies on the built lane or walk: no grass grows there. */
export function banffPaved(route: Route, index: RouteIndex, osm: OsmWorld, halfWidth: number): (x: number, z: number) => boolean {
  const ranges = banffTownRanges(route, osm), reach = halfWidth + WALK + 0.3;
  return (x, z) => {
    const n = index.nearest(x, z, reach);
    return n.index >= 0 && n.dist < reach && ranges.some(([a, b]) => n.index >= a && n.index <= b);
  };
}

export function banffStreet(route: Route, osm: OsmWorld, halfWidth: number): THREE.Mesh {
  const col = (r: number, g: number, b: number) => new THREE.Color().setRGB(r, g, b, THREE.SRGBColorSpace);
  const asphalt = col(0.43, 0.43, 0.44), kerb = col(0.7, 0.68, 0.64), iron = col(0.1, 0.13, 0.12), wood = col(0.45, 0.3, 0.18);
  const pavers = [col(0.62, 0.57, 0.5), col(0.57, 0.53, 0.47), col(0.65, 0.59, 0.51), col(0.55, 0.49, 0.43)];
  const banners = [col(0.08, 0.36, 0.4), col(0.72, 0.5, 0.14), col(0.5, 0.1, 0.13)];
  const petals = [col(0.75, 0.1, 0.12), col(0.85, 0.3, 0.55), col(0.95, 0.75, 0.1), col(0.9, 0.9, 0.85)];
  const leaf = col(0.18, 0.36, 0.12);
  const pos: number[] = [], nor: number[] = [], rgb: number[] = [];
  const parts: [THREE.BufferGeometry, THREE.Color][] = [];
  const streets = osm.roads.filter((o) => o.kind !== 'path' && o.kind !== 'footway' && o.kind !== 'track' && o.kind !== 'cycleway');
  /** A side street leaves here: a road running across ours. */
  const crossing = (x: number, z: number, tx: number, tz: number) => streets.some((road) => {
    const p = road.pts;
    for (let i = 0; i + 3 < p.length; i += 2) {
      const dx = p[i + 2] - p[i], dz = p[i + 3] - p[i + 1], l2 = dx * dx + dz * dz || 1;
      if (Math.abs(dx * tx + dz * tz) / Math.sqrt(l2) > 0.75) continue;
      const t = Math.max(0, Math.min(1, ((x - p[i]) * dx + (z - p[i + 1]) * dz) / l2));
      if (Math.hypot(x - p[i] - dx * t, z - p[i + 1] - dz * t) < 5) return true;
    }
    return false;
  });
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
      for (const side of [-1, 1]) {
        const e = halfWidth;
        const strip = (d0: number, u0: number, d1: number, u1: number, normal: [number, number, number], c: THREE.Color) =>
          quad([at(f, side, d0, u0), at(g, side, d0, u0), at(g, side, d1, u1), at(f, side, d1, u1)], normal, c);
        strip(e - 0.02, -0.004, e + LANE, -0.004, [0, 1, 0], asphalt);
        const [mx, , mz] = at(f, side, e + 6, 0);
        if (crossing(mx, mz, f.tx, f.tz)) continue;
        strip(e + LANE, -0.004, e + LANE, LIFT, [f.tz * side, 0, -f.tx * side], kerb);
        strip(e + LANE, LIFT, e + LANE + KERB, LIFT, [0, 1, 0], kerb);
        const rows = 3, w = (WALK - LANE - KERB) / rows;
        for (let k = 0; k < rows; k++) strip(e + LANE + KERB + k * w + 0.015, LIFT, e + LANE + KERB + (k + 1) * w - 0.015, LIFT, [0, 1, 0], pavers[(n * 7 + k * 3 + (side > 0 ? 1 : 0)) % pavers.length]);
        strip(e + WALK - 0.02, LIFT, e + WALK + 0.5, -0.7, [-f.tz * side * 0.5, 0.85, f.tx * side * 0.5], pavers[1]);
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
  flat.dispose();
  furniture?.dispose();
  const mesh = new THREE.Mesh(geo, patchMaterial(new THREE.MeshLambertMaterial({ vertexColors: true }), { key: 'banff-street' }));
  mesh.castShadow = mesh.receiveShadow = true;
  return mesh;
}
