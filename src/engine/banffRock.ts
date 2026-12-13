// Rock relief for the Rockies routes: the global DEM is a 30 m model, smoothed again for the far mesh, so a
// 1,500 m limestone wall comes out as a rounded hill. Ridged noise, keyed to world position (so every level of
// the quadtree agrees), gives steep ground above the valley its ribs, gullies and ledges.

import * as THREE from 'three';
import { patchMaterial } from './atmosphere.ts';
import { terrainUniforms } from './terrainMaterial.ts';

function hash(ix: number, iz: number): number {
  let h = Math.imul(ix, 374761393) ^ Math.imul(iz, 668265263);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

function vnoise(x: number, z: number): number {
  const ix = Math.floor(x), iz = Math.floor(z);
  const fx = x - ix, fz = z - iz;
  const ux = fx * fx * (3 - 2 * fx), uz = fz * fz * (3 - 2 * fz);
  const a = hash(ix, iz), b = hash(ix + 1, iz), c = hash(ix, iz + 1), d = hash(ix + 1, iz + 1);
  return a + (b - a) * ux + (c - a) * uz + (a - b - c + d) * ux * uz;
}

const ridge = (x: number, z: number) => 1 - Math.abs(vnoise(x, z) * 2 - 1);
const smooth = (a: number, b: number, x: number) => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

/**
 * Height to add (m) at world (x, z) on ground of height h whose rise over run is `slope`. Nothing on the valley
 * floor or on gentle ground; `cell` (m) is the mesh spacing, features finer than two cells are left out.
 */
export function rockRelief(x: number, z: number, h: number, slope: number, cell: number): number {
  const w = smooth(1620, 1950, h) * smooth(0.3, 0.9, slope);
  if (w < 0.01) return 0;
  // domain warp so the ribs do not line up with the noise grid
  const wx = x + (vnoise(x * 0.004, z * 0.004) - 0.5) * 300;
  const wz = z + (vnoise(x * 0.004 + 9, z * 0.004 + 9) - 0.5) * 300;
  // finer octaves fade in as the mesh gets fine enough to carry them (a hard switch cracked the LOD borders)
  const oct = (wl: number, amp: number) => (ridge(wx / wl, wz / wl) - 0.6) * amp * (1 - smooth(wl / 5, wl / 2.5, cell));
  const d = oct(710, 64) + oct(420, 85) + oct(160, 34) + oct(60, 12) + oct(22, 3);
  return d * w;
}

/** The hoodoos below the viewpoint on Tunnel Mountain Road: pale buff earth pillars with a dark cap rock. */
export function buildHoodoos(cx: number, cz: number, dirX: number, dirZ: number, groundAt: (x: number, z: number) => number): THREE.Group {
  const g = new THREE.Group();
  let seed = 7;
  const rnd = () => ((seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296);
  const pos: number[] = [], col: number[] = [], idx: number[] = [];
  const along = [-dirZ, dirX];
  const SIDES = 9, RINGS = 9;
  const buff = new THREE.Color(0.33, 0.25, 0.145), cap = new THREE.Color(0.14, 0.115, 0.09);
  const n = 70;
  for (let k = 0; k < n; k++) {
    // a loose row along the bluff edge, a few deeper in
    const a = (rnd() - 0.5) * 90, b = (rnd() - 0.3) * 26 + (rnd() < 0.3 ? 10 : 0);
    const x = cx + along[0] * a + dirX * b, z = cz + along[1] * a + dirZ * b;
    const y = groundAt(x, z);
    if (!Number.isFinite(y)) continue;
    const hgt = 2.5 + rnd() * rnd() * 11;
    const r0 = 0.7 + hgt * (0.08 + rnd() * 0.05);
    const base = pos.length / 3;
    const tone = 0.85 + rnd() * 0.3;
    const lean = (rnd() - 0.5) * 0.12;
    for (let i = 0; i <= RINGS; i++) {
      const t = i / RINGS;
      // wide skirt of talus, thin neck, a cap that overhangs
      let r = r0 * (0.32 + 0.9 * Math.pow(1 - t, 3.2));
      if (t > 0.84) r = r0 * (0.5 - (t - 0.84) * 0.4);
      const cy = y - 0.6 + t * hgt;
      for (let s = 0; s < SIDES; s++) {
        const ang = (s / SIDES) * Math.PI * 2 + k;
        const rr = r * (0.7 + 0.6 * hash(s * 31 + k * 7, i * 13 + k)) * (1 + 0.12 * Math.sin(s * 2.3 + k));
        pos.push(x + Math.cos(ang) * rr + lean * t * hgt, cy, z + Math.sin(ang) * rr);
        const isCap = t > 0.84;
        const band = 0.82 + 0.3 * hash(i * 3 + k, 5);
        const c = isCap ? cap : buff;
        col.push(c.r * tone * (isCap ? 1 : band), c.g * tone * (isCap ? 1 : band), c.b * tone * (isCap ? 1 : band));
      }
    }
    for (let i = 0; i < RINGS; i++) {
      for (let s = 0; s < SIDES; s++) {
        const a0 = base + i * SIDES + s, a1 = base + i * SIDES + ((s + 1) % SIDES);
        idx.push(a0, a0 + SIDES, a1, a1, a0 + SIDES, a1 + SIDES);
      }
    }
    // flat top
    const topC = pos.length / 3;
    pos.push(x + lean * hgt, y - 0.6 + hgt + 0.1, z);
    col.push(cap.r * tone, cap.g * tone, cap.b * tone);
    for (let s = 0; s < SIDES; s++) idx.push(topC, base + RINGS * SIDES + ((s + 1) % SIDES), base + RINGS * SIDES + s);
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  geo.setIndex(idx);
  geo.computeVertexNormals();
  const mesh = new THREE.Mesh(geo, patchMaterial(new THREE.MeshLambertMaterial({ vertexColors: true }), { key: 'hoodoo' }));
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  g.add(mesh);
  // the bare buff till around them
  terrainUniforms.uTill.value.set(cx, cz, 85, 1);
  return g;
}
