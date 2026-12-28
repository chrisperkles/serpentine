// What makes Sydney's streets and headlands Sydney at riding speed (biome.sydneyHero): jacarandas in November bloom
// over their fallen petals, flowering front gardens, timber power poles with their wires, and coastal heath with
// golden tussocks over the headlands. Built once for the route, in 100 m buckets that drop out with distance.

import * as THREE from 'three';
import type { OsmWorld } from '../geo/osm.ts';
import type { Route, RouteIndex } from '../geo/route.ts';
import { patchMaterial } from './atmosphere.ts';
import { clumpGeometry } from './heroGround.ts';
import { barkTube, leafMaterial, spray } from './heroTrees.ts';
import { beds, leafShrubGeometry, stoneLayerMaterial } from './southGround.ts';
import { Builder, preserveCoverage, REGIONS, rng, treeAtlas, type Region, type RGB } from './treeModels.ts';

const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);
/** The broad-leaf sprig of foliage-sydney.png (scripts/bake-sydney-atlas.py), tinted to blossom. */
const SPRIG: Region = { u0: 0, u1: 0.25, v0: 0.75, v1: 1 };
/** Stretches of built-up street and of open headland, in route metres (docs/art/sydney.md). */
const STREET: [number, number][] = [[0, 1500], [5500, 10600], [13700, 17700]];
const HEATH: [number, number] = [1500, 5500];
const BUCKET = 100;

/** A spreading street tree, 1 high and about 1 wide, forking low under an open dome. `bloom`: a jacaranda in violet
 *  over its fallen petals; else the green of a paperbark or lilly pilly, its trunk pale. */
function spreading(seed: number, bloom: boolean): THREE.BufferGeometry {
  const b = new Builder(), r = rng(seed);
  const bark: RGB = bloom ? [0.85, 0.82, 0.95] : [1.0, 1.25, 1.75];
  const tint = bloom ? [1.3, 0.72, 3.1] : [0.34, 0.38, 0.24];
  const cards = bloom ? 34 : 90, size = bloom ? 1 : 0.62;
  const fork = 0.24 + r() * 0.08, top = V((r() - 0.5) * 0.06, fork, (r() - 0.5) * 0.06);
  barkTube(b, [V(0, -0.04, 0), V(top.x * 0.3, fork * 0.5, top.z * 0.3), top], [0.04, 0.028, 0.022], 7, REGIONS.barkDark, bark, 0.4);
  const clumps: THREE.Vector3[] = [];
  for (let k = 0; k < 5; k++) {
    const a = k * 1.257 + r() * 0.6, out = V(Math.cos(a), 0, Math.sin(a)), reach = 0.24 + r() * 0.17;
    const mid = top.clone().addScaledVector(out, reach * 0.45).add(V(0, 0.24, 0));
    const end = top.clone().addScaledVector(out, reach).add(V(0, 0.34 + r() * 0.14, 0));
    barkTube(b, [top, mid, end], [0.018, 0.009, 0.003], 4, REGIONS.barkDark, bark);
    clumps.push(end, mid.clone().add(V(0, 0.18, 0)));
  }
  clumps.push(V(top.x, 0.86, top.z));
  for (const c of clumps) {
    for (let q = 0; q < cards; q++) {
      const u = r() * 1.6 - 0.6, a = r() * 6.283, sq = Math.sqrt(1 - u * u), dir = V(Math.cos(a) * sq, u, Math.sin(a) * sq);
      const p = c.clone().addScaledVector(dir, 0.14 * (0.4 + 0.6 * r()));
      const d = V(dir.x + r() - 0.5, -0.25 + r() * 0.5, dir.z + r() - 0.5).normalize();
      const n = V(p.x, (p.y - 0.45) * 1.4 + 0.3, p.z).normalize();
      // the atlas sprig is leaf green: these vertex colours turn it violet
      const ao = 0.6 + 0.55 * Math.min(1, Math.max(0, (p.y - 0.35) / 0.55));
      const before = b.col.length;
      spray(b, p.addScaledVector(d, -0.04 * size), d, (0.085 + r() * 0.03) * size, 0.042 * size, (r() - 0.5) * 2.5, 0.08, SPRIG, n, ao, ao, 1, 0.3);
      for (let i = before; i < b.col.length; i++) b.col[i] *= tint[i % 3];
    }
  }
  // the carpet of fallen flowers
  for (let q = 0; q < (bloom ? 70 : 0); q++) {
    const a = r() * 6.283, s = Math.sqrt(r()) * 0.5, p = V(Math.cos(a) * s, 0.004 + r() * 0.004, Math.sin(a) * s);
    const d = V(Math.cos(r() * 6.283), 0, Math.sin(r() * 6.283)).normalize();
    const before = b.col.length;
    spray(b, p, d, 0.032, 0.013, 0, 0, SPRIG, V(0, 1, 0), 0.9, 0.9, 1, 0);
    for (let i = before; i < b.col.length; i += 3) {
      b.col[i] *= 1.3;
      b.col[i + 1] *= 0.6;
      b.col[i + 2] *= 4.5;
    }
  }
  return b.build();
}

/** Blossom scattered over a shrub dome (1 high, 1.3 wide): tiny four-petal stars, coloured per instance. */
function blossom(): THREE.BufferGeometry {
  const r = rng(41), pos: number[] = [], nor: number[] = [], idx: number[] = [];
  for (let i = 0; i < 160; i++) {
    const a = r() * 6.283, u = r() * 0.9, sq = Math.sqrt(1 - u * u), n = V(Math.cos(a) * sq, u + 0.2, Math.sin(a) * sq).normalize();
    const c = V(Math.cos(a) * sq * 0.62, 0.34 + u * 0.6, Math.sin(a) * sq * 0.62);
    const t = V().crossVectors(n, V(0.3, 1, 0.1)).normalize(), s = V().crossVectors(n, t), w = 0.015 + r() * 0.014;
    const k = pos.length / 3;
    for (const p of [t, s, t.clone().negate(), s.clone().negate()]) {
      pos.push(c.x + p.x * w, c.y + p.y * w, c.z + p.z * w);
      nor.push(n.x, n.y, n.z);
    }
    idx.push(k, k + 1, k + 2, k, k + 2, k + 3);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  g.setIndex(idx);
  return g;
}

/** A 10 m hardwood pole with a crossarm and insulators, arm along x. */
function pole(): THREE.BufferGeometry {
  const parts = [
    new THREE.CylinderGeometry(0.065, 0.095, 10.2, 7).translate(0, 5.0, 0),
    new THREE.BoxGeometry(1.9, 0.13, 0.11).translate(0, 9.7, 0),
    ...[-0.85, -0.45, 0.45, 0.85].map((x) => new THREE.CylinderGeometry(0.04, 0.05, 0.13, 5).translate(x, 9.83, 0)),
  ].map((g) => g.toNonIndexed());
  const pos = parts.flatMap((g) => [...(g.attributes.position.array as Float32Array)]);
  const nor = parts.flatMap((g) => [...(g.attributes.normal.array as Float32Array)]);
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  return g;
}

type Item = { m: THREE.Matrix4; c?: THREE.Color };

export function sydneyStreet(
  route: Route, index: RouteIndex, osm: OsmWorld, groundAt: (x: number, z: number) => number, halfWidth: number,
  atlasUrl: string | undefined, coverAt: (x: number, z: number) => number,
): THREE.Group {
  // houses and other roads by 16 m cell, so nothing grows through them
  const cells = new Map<number, { rings: Float32Array[]; segs: number[] }>();
  const cellsOf = (x0: number, z0: number, x1: number, z1: number, f: (c: { rings: Float32Array[]; segs: number[] }) => void) => {
    for (let cz = Math.floor(z0 / 16); cz <= Math.floor(z1 / 16); cz++) {
      for (let cx = Math.floor(x0 / 16); cx <= Math.floor(x1 / 16); cx++) {
        const k = cx * 100003 + cz;
        let c = cells.get(k);
        if (!c) cells.set(k, (c = { rings: [], segs: [] }));
        f(c);
      }
    }
  };
  for (const { ring } of osm.buildings) {
    const xs = [...ring].filter((_, i) => !(i % 2)), zs = [...ring].filter((_, i) => i % 2);
    cellsOf(Math.min(...xs) - 2, Math.min(...zs) - 2, Math.max(...xs) + 2, Math.max(...zs) + 2, (c) => c.rings.push(ring));
  }
  for (const road of osm.roads) {
    const half = Math.max(road.width, 1.6) / 2;
    for (let i = 0; i + 3 < road.pts.length; i += 2) {
      const [ax, az, bx, bz] = [road.pts[i], road.pts[i + 1], road.pts[i + 2], road.pts[i + 3]];
      // our own street's OSM line runs along the ribbon: the route distance test covers that one
      const n = index.nearest((ax + bx) / 2, (az + bz) / 2, halfWidth + 5);
      if (n.index >= 0 && Math.abs((bx - ax) * Math.cos(route.heading[n.index]) + (bz - az) * Math.sin(route.heading[n.index])) < 0.4 * Math.hypot(bx - ax, bz - az)) continue;
      cellsOf(Math.min(ax, bx) - 3, Math.min(az, bz) - 3, Math.max(ax, bx) + 3, Math.max(az, bz) + 3, (c) => c.segs.push(ax, az, bx, bz, half));
    }
  }
  const inRing = (ring: Float32Array, x: number, z: number) => {
    let inside = false;
    for (let i = 0, j = ring.length - 2; i < ring.length; j = i, i += 2) {
      if (ring[i + 1] > z !== ring[j + 1] > z && x < ((ring[j] - ring[i]) * (z - ring[i + 1])) / (ring[j + 1] - ring[i + 1]) + ring[i]) inside = !inside;
    }
    return inside;
  };
  /** Room for something of radius `r` at x, z. */
  const free = (x: number, z: number, r: number) => {
    const n = index.nearest(x, z, halfWidth + r + 2);
    if (n.index >= 0 && n.dist < halfWidth + r + 0.5) return false;
    if (coverAt(x, z) === 3) return false;
    const c = cells.get(Math.floor(x / 16) * 100003 + Math.floor(z / 16));
    if (!c) return true;
    for (const ring of c.rings) if (inRing(ring, x, z) || inRing(ring, x + r, z) || inRing(ring, x - r, z) || inRing(ring, x, z + r) || inRing(ring, x, z - r)) return false;
    const s = c.segs;
    for (let i = 0; i < s.length; i += 5) {
      const dx = s[i + 2] - s[i], dz = s[i + 3] - s[i + 1];
      const t = Math.max(0, Math.min(1, ((x - s[i]) * dx + (z - s[i + 1]) * dz) / (dx * dx + dz * dz || 1)));
      if (Math.hypot(x - s[i] - dx * t, z - s[i + 1] - dz * t) < s[i + 4] + r * 0.6) return false;
    }
    return true;
  };

  const atlas = treeAtlas(atlasUrl);
  const leafMat = leafMaterial(atlas, 'none', 'sydstreet');
  const leafShadow = new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking, map: atlas, alphaTest: 0.4 });
  const shrubMat = preserveCoverage(patchMaterial(new THREE.MeshLambertMaterial({ map: atlas, alphaTest: 0.5, side: THREE.DoubleSide, vertexColors: true }), { key: 'shrub', wind: true }));
  shrubMat.alphaToCoverage = true;
  // `lo`: a lighter shrub from 120 m on, where single leaves are under a pixel (heath by the thousand)
  const kinds: Record<'jacaranda' | 'canopy' | 'rock' | 'shrub' | 'bloom' | 'tussock' | 'pole', { geo: THREE.BufferGeometry; mat: THREE.Material; far: number; shadow: boolean; lo?: THREE.BufferGeometry }> = {
    jacaranda: { geo: spreading(3, true), mat: leafMat as THREE.Material, far: 550, shadow: true },
    canopy: { geo: spreading(8, false), mat: leafMat as THREE.Material, far: 450, shadow: true },
    rock: { geo: beds(7, 12, 8, 3), mat: stoneLayerMaterial('lawn'), far: 450, shadow: true },
    shrub: { geo: leafShrubGeometry(9), mat: shrubMat, far: 280, shadow: true, lo: leafShrubGeometry(9, 11, 1.8) },
    bloom: { geo: blossom(), mat: patchMaterial(new THREE.MeshLambertMaterial({ side: THREE.DoubleSide }), { key: 'blossom', wind: true }) as THREE.Material, far: 130, shadow: false },
    tussock: { geo: clumpGeometry(16), mat: patchMaterial(new THREE.MeshLambertMaterial({ side: THREE.DoubleSide }), { key: 'tussock' }) as THREE.Material, far: 150, shadow: false },
    pole: { geo: pole(), mat: patchMaterial(new THREE.MeshLambertMaterial({ color: 0x6e5a47 }), { key: 'powerpole' }) as THREE.Material, far: 600, shadow: true },
  };
  const buckets = new Map<string, { x: number; z: number; items: Partial<Record<keyof typeof kinds, Item[]>> }>();
  const up = V(0, 1, 0), q = new THREE.Quaternion();
  const put = (kind: keyof typeof kinds, x: number, y: number, z: number, w: number, h: number, yaw: number, c?: THREE.Color) => {
    const key = `${Math.floor(x / BUCKET)},${Math.floor(z / BUCKET)}`;
    let bk = buckets.get(key);
    if (!bk) buckets.set(key, (bk = { x: (Math.floor(x / BUCKET) + 0.5) * BUCKET, z: (Math.floor(z / BUCKET) + 0.5) * BUCKET, items: {} }));
    q.setFromAxisAngle(up, yaw);
    (bk.items[kind] ??= []).push({ m: new THREE.Matrix4().compose(V(x - bk.x, y, z - bk.z), q, V(w, h, w)), c });
  };

  const rgb = (r: number, g: number, b: number) => new THREE.Color(r, g, b);
  // the shrub's atlas leaves are pale: these are the greens of westringia (grey), banksia, lilly pilly and hedge
  const GREENS = [rgb(0.8, 0.94, 0.88), rgb(0.62, 0.85, 0.42), rgb(0.82, 0.98, 0.4), rgb(0.45, 0.66, 0.38)];
  // bottlebrush red, oleander pink, white, agapanthus blue, grevillea orange
  const BLOOMS = [rgb(0.8, 0.03, 0.02), rgb(0.85, 0.22, 0.4), rgb(0.85, 0.83, 0.76), rgb(0.2, 0.2, 0.8), rgb(0.9, 0.32, 0.03)];
  /** A shrub, in flower when `bloom` names a colour. */
  const shrub = (x: number, z: number, size: number, green: number, bloom: number, yaw: number) => {
    const y = groundAt(x, z);
    if (!Number.isFinite(y) || y < 1.5) return;
    put('shrub', x, y - 0.12, z, size, size * 0.95, yaw, GREENS[green]);
    if (bloom >= 0) put('bloom', x, y - 0.12, z, size * 1.04, size, yaw, BLOOMS[bloom]);
  };

  const wires: number[] = [];
  let lastPole: THREE.Vector3[] | null = null;
  const STEP = 2;
  for (let k = 0; k * STEP < route.length; k++) {
    const s = k * STEP, i = Math.min(route.n - 1, Math.floor(s / route.step)), h = route.heading[i];
    const r = rng(Math.imul(k + 7, 2246822519));
    const at = (d: number, side: number, along = (r() - 0.5) * STEP) =>
      [route.x[i] + Math.cos(h) * d * side + Math.sin(h) * along, route.z[i] + Math.sin(h) * d * side - Math.cos(h) * along] as const;
    const street = STREET.some(([a, b]) => s >= a && s < b);
    if (s >= HEATH[0] && s < HEATH[1]) {
      for (const side of [-1, 1]) {
        // clumps with turf between: a slow wave along the headland decides where
        for (let n = 0; n < 8; n++) {
          const d = halfWidth + 1.6 + r() ** 1.2 * 55, [x, z] = at(d, side);
          const clump = Math.sin(x * 0.11 + Math.sin(z * 0.07) * 2) + Math.cos(z * 0.09 - x * 0.04);
          if (clump < -0.25) continue;
          if (r() < 0.75) {
            const size = 0.7 + r() * r() * 2.1;
            if (free(x, z, size * 0.6)) shrub(x, z, size, r() < 0.45 ? 0 : 1 + Math.floor(r() * 3), r() < 0.18 ? (r() < 0.6 ? 2 : 4) : -1, r() * 6.28);
          }
          for (let t = 0; t < 3; t++) {
            const [tx, tz] = [x + (r() - 0.5) * 3.4, z + (r() - 0.5) * 3.4];
            const y = groundAt(tx, tz);
            if (!Number.isFinite(y) || y < 1.5 || !free(tx, tz, 0.3)) continue;
            const size = 0.45 + r() * 0.55, v = 0.75 + r() * 0.5;
            put('tussock', tx, y - 0.05, tz, size * 0.8, size, r() * 6.28, rgb(0.5 * v, 0.38 * v, 0.12 * v));
          }
        }
      }
    }
    if (s >= HEATH[0] && s < HEATH[1] && r() < 0.35) {
      // sandstone breaking through: a shelf of slabs along the contour
      const side = r() < 0.5 ? -1 : 1, d = halfWidth + 4 + r() ** 1.5 * 40, n = 2 + Math.floor(r() * 4);
      for (let t = 0; t < n; t++) {
        const [x, z] = at(d + (r() - 0.5) * 1.5, side, (t - n / 2) * 1.8), y = groundAt(x, z);
        const size = 1 + r() * 1.3, thick = 0.5 + r() * 0.7;
        if (!Number.isFinite(y) || y < 1.5 || !free(x, z, size)) continue;
        put('rock', x, y + thick * 0.1, z, size, thick, -h + Math.PI / 2 + (r() - 0.5) * 0.4);
      }
    }
    // shade trees close to the road, everywhere there is room: their crowns reach over the lane
    if (k % 7 === 3) {
      const side = ((k - 3) / 7) % 2 ? 1 : -1;
      const [x, z] = at(halfWidth + 2.8 + r() * 2.5, side, 0), y = groundAt(x, z);
      if (Number.isFinite(y) && y >= 1.5 && free(x, z, 0.8) && r() < 0.8) {
        const height = 7 + r() * 4;
        put('canopy', x, y - 0.1, z, height * (1.45 + r() * 0.35), height * 0.85, r() * 6.28);
      }
    }
    // banksia and westringia hedges in runs; gardens with flowers where there are houses
    for (const side of [-1, 1]) {
      const run = Math.sin(s * 0.047 + side * 2.1) + Math.sin(s * 0.0131 - side);
      if (run > -0.3) {
        const [x, z] = at(halfWidth + 2.3 + (street ? 0.3 : 1.2) + Math.sin(s * 0.09) * 0.5, side, 0);
        const size = 0.75 + 0.3 * r() + (run > 0.9 ? 0.35 : 0);
        if (free(x, z, size * 0.5)) shrub(x, z, size, run > 0.6 ? 0 : 1 + (Math.floor(s / 40) % 3), r() < 0.22 ? Math.floor(s / 90) % BLOOMS.length : -1, r() * 6.28);
      }
      // beds further out: the lawns are planted, not bare
      for (let n = 0; n < 2; n++) {
        const [x, z] = at(halfWidth + 4 + r() * 16, side);
        if (Math.sin(x * 0.13 + Math.sin(z * 0.09) * 2) + Math.cos(z * 0.11 - x * 0.05) < 0.45) continue;
        const size = 0.6 + r() * r() * 1.6;
        if (free(x, z, size * 0.6)) shrub(x, z, size, Math.floor(r() * 4), r() < 0.35 ? Math.floor(r() * BLOOMS.length) : -1, r() * 6.28);
      }
    }
    if (!street) {
      lastPole = null;
      continue;
    }
    // jacarandas on the nature strips, alternating sides
    if (k % 9 === 0) {
      const side = (k / 9) % 2 ? 1 : -1;
      for (let d = halfWidth + 3.2; d < halfWidth + 9; d += 1.4) {
        const [x, z] = at(d, side, 0), y = groundAt(x, z);
        if (!Number.isFinite(y) || y < 1.5 || !free(x, z, 1.3) || r() < 0.15) continue;
        const height = 6.5 + r() * 3.5;
        put('jacaranda', x, y - 0.1, z, height * (0.95 + r() * 0.25), height, r() * 6.28);
        break;
      }
    }
    // power poles down one side, three wires from arm to arm
    if (k % 18 === 0) {
      const [x, z] = at(halfWidth + 0.85, -1, 0), y = groundAt(x, z);
      if (!Number.isFinite(y) || !free(x, z, 0.12)) {
        lastPole = null;
        continue;
      }
      put('pole', x, y - 0.2, z, 1, 1, -h);
      const tops = [-0.85, 0, 0.85].map((o) => V(x + Math.cos(h) * o, y + (o ? 9.7 : 9.2), z + Math.sin(h) * o));
      if (lastPole && lastPole[1].distanceTo(tops[1]) < 45) {
        tops.forEach((b, w) => {
          const a = lastPole![w];
          for (let t = 0; t < 8; t++) {
            for (const u of [t / 8, (t + 1) / 8]) wires.push(a.x + (b.x - a.x) * u, a.y + (b.y - a.y) * u - 1.4 * u * (1 - u), a.z + (b.z - a.z) * u);
          }
        });
      }
      lastPole = tops;
    }
  }

  const group = new THREE.Group();
  for (const bk of buckets.values()) {
    for (const [name, items] of Object.entries(bk.items)) {
      const kind = kinds[name as keyof typeof kinds];
      const instanced = (geo: THREE.BufferGeometry, shadow: boolean) => {
        const mesh = new THREE.InstancedMesh(geo, kind.mat, items.length);
        items.forEach((it, n) => {
          mesh.setMatrixAt(n, it.m);
          if (it.c) mesh.setColorAt(n, it.c);
        });
        mesh.computeBoundingSphere();
        mesh.castShadow = shadow;
        mesh.receiveShadow = true;
        if (name === 'jacaranda' || name === 'canopy') mesh.customDepthMaterial = leafShadow;
        return mesh;
      };
      // a LOD per kind and bucket: each kind leaves the scene at its own distance
      const lod = new THREE.LOD();
      lod.position.set(bk.x, 0, bk.z);
      lod.addLevel(instanced(kind.geo, kind.shadow), 0);
      if (kind.lo) lod.addLevel(instanced(kind.lo, false), 120);
      lod.addLevel(new THREE.Object3D(), kind.far);
      group.add(lod);
    }
  }
  if (wires.length) {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(wires, 3));
    group.add(new THREE.LineSegments(g, patchMaterial(new THREE.LineBasicMaterial({ color: 0x1c1c1e }), { key: 'powerwire' })));
  }
  return group;
}
