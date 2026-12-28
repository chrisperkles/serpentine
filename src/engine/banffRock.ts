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
  const w = smooth(1560, 1850, h) * smooth(0.22, 0.8, slope);
  if (w < 0.01) return 0;
  // domain warp so the ribs do not line up with the noise grid
  const wx = x + (vnoise(x * 0.004, z * 0.004) - 0.5) * 300;
  const wz = z + (vnoise(x * 0.004 + 9, z * 0.004 + 9) - 0.5) * 300;
  // finer octaves fade in as the mesh gets fine enough to carry them (a hard switch cracked the LOD borders)
  const oct = (wl: number, amp: number) => (ridge(wx / wl, wz / wl) - 0.6) * amp * (1 - smooth(wl / 5, wl / 2.5, cell));
  const d = oct(710, 90) + oct(420, 115) + oct(160, 52) + oct(60, 16) + oct(22, 3);
  return d * w;
}

/** How far the pillars stand from the mapped viewpoint towards the road (m). */
export const HOODOO_IN = 58;

/**
 * The hoodoos below the viewpoint on Tunnel Mountain Road: warm buff earth pillars under dark cap stones, standing
 * out of a fluted till bluff with pines at its foot and along its crest.
 * The 30 m elevation model has no bluff here, so the bank is built.
 */
export function buildHoodoos(cx: number, cz: number, dirX: number, dirZ: number, groundAt: (x: number, z: number) => number): THREE.Group {
  const g = new THREE.Group();
  let seed = 7;
  const rnd = () => ((seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296);
  const along = [-dirZ, dirX];
  // local (a along the road, b away from it) to world
  const at = (a: number, b: number): [number, number] => [cx + along[0] * a + dirX * b, cz + along[1] * a + dirZ * b];
  const ground = (x: number, z: number) => {
    const y = groundAt(x, z);
    return Number.isFinite(y) ? y : groundAt(cx, cz);
  };
  const pos: number[] = [], col: number[] = [], idx: number[] = [];
  const vert = (x: number, y: number, z: number, c: THREE.Color, k: number) => {
    pos.push(x, y, z);
    col.push(c.r * k, c.g * k, c.b * k);
    return pos.length / 3 - 1;
  };
  const buff = new THREE.Color(0.66, 0.4, 0.18), pale = new THREE.Color(0.78, 0.55, 0.29);
  const cap = new THREE.Color(0.2, 0.15, 0.11), grass = new THREE.Color(0.34, 0.27, 0.09), c = new THREE.Color();

  // the bluff: a fluted face rising from a talus toe to a grassy crest, falling away gently behind
  const COLS = 240, FACE = 10, ROWS = FACE + 4, LEN = 124;
  const first = pos.length / 3;
  for (let i = 0; i <= COLS; i++) {
    const a = (i / COLS - 0.5) * LEN;
    const env = smooth(0, 22, LEN / 2 - Math.abs(a));
    const H = env * (8.5 + 5 * vnoise(a * 0.06, 3.1) + 2 * vnoise(a * 0.21, 8.4));
    const rill = Math.pow(ridge(a * 0.19 + vnoise(a * 0.05, 1) * 2, 0.5), 2.2);
    const fine = ridge(a * 0.62, 4.5);
    for (let j = 0; j <= ROWS; j++) {
      const face = j <= FACE;
      const u = face ? j / FACE : (j - FACE) / (ROWS - FACE);
      let b: number, h: number;
      if (face) {
        const cut = Math.sin(Math.PI * Math.min(1, u * 1.15));
        b = 6 + u * 13 - (rill * 7 + fine * 2) * cut + (vnoise(a * 0.03, 2) - 0.5) * 9;
        h = H * Math.pow(u, 1.45) * (1 - 0.12 * (1 - rill) * cut);
      } else {
        b = 19 + u * 24 + (vnoise(a * 0.03, 2) - 0.5) * 9 * (1 - u);
        h = H * (1 - u * u);
      }
      const [x, z] = at(a, b);
      const band = 0.72 + 0.56 * vnoise(h * 0.75, a * 0.015);
      if (face) {
        c.copy(buff).lerp(pale, rill * 0.8);
        if (u > 0.93) c.lerp(grass, 0.7);
        if (u < 0.2) c.lerp(grass, (0.2 - u) * 4 * vnoise(a * 0.3, u * 9));
      } else c.copy(grass).lerp(buff, Math.max(0, 0.5 - u * 2));
      vert(x, ground(x, z) - 0.6 + h + (j === 0 ? -0.4 : 0), z, c, band * (face ? 0.45 + 0.7 * rill + 0.15 * fine : 0.9 + 0.3 * hash(i, j)));
    }
  }
  for (let i = 0; i < COLS; i++) {
    for (let j = 0; j < ROWS; j++) {
      const a0 = first + i * (ROWS + 1) + j, a1 = a0 + ROWS + 1;
      idx.push(a0, a0 + 1, a1, a1, a0 + 1, a1 + 1);
    }
  }

  // clusters of joined earth spires: fluted, banded, most of the big ones still under their cap stone
  const SIDES = 9, RINGS = 10;
  for (let k = 0; k < 14; k++) {
    const ca = (rnd() - 0.5) * 80, cb = (rnd() - 0.45) * 14;
    const spires = 3 + Math.floor(rnd() * 3), big = 8 + rnd() * 10;
    for (let j = 0; j < spires; j++) {
      const [x, z] = at(ca + (rnd() - 0.5) * 9, cb + (rnd() - 0.5) * 6);
      const y = ground(x, z);
      const hgt = big * (j === 0 ? 1 : 0.4 + rnd() * 0.45);
      const r0 = 0.9 + hgt * (0.145 + rnd() * 0.06);
      const base = pos.length / 3;
      const tone = 0.88 + rnd() * 0.24;
      const lean = (rnd() - 0.5) * 0.08;
      // some keep their stone, some have lost it and weathered to a point or a blunt knob
      const capped = rnd() < (j === 0 ? 0.55 : 0.15);
      const blunt = 0.08 + rnd() * rnd() * 0.45;
      for (let i = 0; i <= RINGS; i++) {
        const t = i / RINGS;
        // a broad skirt, a column, a thin neck under the cap
        const r = r0 * (capped ? 0.34 + 0.66 * Math.pow(1 - t, 1.3) : i === RINGS ? 0.05 : blunt + (1 - blunt) * Math.pow(1 - t, 1.1));
        for (let s = 0; s < SIDES; s++) {
          const ang = (s / SIDES) * Math.PI * 2 + k;
          // flutes run the whole height: the same side of each ring stands out
          const rr = r * (0.66 + 0.55 * hash(s * 31 + k * 7 + j, 13) + 0.18 * hash(s + j * 5, i + k));
          c.copy(buff).lerp(pale, hash(i * 3 + k, 5));
          vert(x + Math.cos(ang) * rr + lean * t * hgt, y - 0.8 + t * hgt, z + Math.sin(ang) * rr, c, tone * (0.8 + 0.34 * hash(s * 7 + j, k)));
        }
      }
      for (let i = 0; i < RINGS; i++) {
        for (let s = 0; s < SIDES; s++) {
          const a0 = base + i * SIDES + s, a1 = base + i * SIDES + ((s + 1) % SIDES);
          idx.push(a0, a0 + SIDES, a1, a1, a0 + SIDES, a1 + SIDES);
        }
      }
      if (!capped) continue;
      // the stone on top: a flat slab, a lump or a leaning block, seldom centred
      const shape = rnd();
      const cr = r0 * (shape < 0.35 ? 0.5 + rnd() * 0.2 : 0.26 + rnd() * 0.18), ch = cr * (shape < 0.35 ? 0.4 : 0.7 + rnd() * 0.9);
      const tx = x + lean * hgt + (rnd() - 0.5) * cr * 0.7, tz = z + (rnd() - 0.5) * cr * 0.7, ty = y - 0.8 + hgt;
      const tipX = (rnd() - 0.5) * cr, tipZ = (rnd() - 0.5) * cr, sides = 5 + Math.floor(rnd() * 4), stone = 0.8 + rnd() * 0.9;
      const top = vert(tx + tipX, ty + ch, tz + tipZ, cap, stone * 1.25), bot = vert(tx, ty - 0.35, tz, cap, stone * 0.7), ring: number[] = [];
      for (let s = 0; s < sides; s++) {
        const ang = (s / sides) * Math.PI * 2 + rnd(), rr = cr * (0.6 + 0.8 * rnd());
        ring.push(vert(tx + Math.cos(ang) * rr, ty + ch * (0.1 + 0.6 * rnd()), tz + Math.sin(ang) * rr, cap, stone * (0.8 + 0.4 * rnd())));
      }
      for (let s = 0; s < sides; s++) {
        const n = ring[(s + 1) % sides];
        idx.push(ring[s], top, n, ring[s], n, bot);
      }
    }
  }

  // pines: jagged whorls of boughs round a short trunk
  const green = new THREE.Color(0.075, 0.13, 0.055), olive = new THREE.Color(0.13, 0.17, 0.06), bark = new THREE.Color(0.14, 0.08, 0.04);
  const pine = (a: number, b: number, hgt: number, lift = 0) => {
    const [x, z] = at(a, b);
    const y = ground(x, z) + lift - 0.3;
    const tint = c.copy(green).lerp(olive, rnd()).clone();
    const wide = hgt * (0.17 + rnd() * 0.06);
    const t0 = vert(x, y + hgt * 0.8, z, bark, 1), trunk: number[] = [];
    for (let s = 0; s < 4; s++) trunk.push(vert(x + Math.cos(s * 1.571) * hgt * 0.022, y, z + Math.sin(s * 1.571) * hgt * 0.022, bark, 0.9));
    for (let s = 0; s < 4; s++) idx.push(trunk[s], t0, trunk[(s + 1) % 4]);
    const TIERS = 9;
    for (let n = 0; n < TIERS; n++) {
      const t = n / TIERS;
      const yb = y + hgt * (0.16 + 0.8 * t), r = wide * (1 - t * 0.85) * (0.85 + 0.3 * rnd());
      const apex = vert(x, yb + hgt * 0.17 * (1 - t * 0.4), z, tint, 0.8 + 0.35 * t);
      const rim: number[] = [];
      for (let s = 0; s < 12; s++) {
        const ang = (s / 12) * Math.PI * 2 + n * 1.3, rr = r * (s % 2 ? 0.45 : 0.85 + 0.35 * rnd());
        rim.push(vert(x + Math.cos(ang) * rr, yb - (s % 2 ? 0 : hgt * 0.025), z + Math.sin(ang) * rr, tint, s % 2 ? 0.7 : 1.15));
      }
      for (let s = 0; s < 12; s++) idx.push(rim[s], apex, rim[(s + 1) % 12]);
    }
  };
  // along the foot: low groves, thicker at both ends so the pillars stay open in the middle
  for (let i = 0; i < 46; i++) {
    const a = (rnd() - 0.5) * 112;
    const end = smooth(14, 40, Math.abs(a));
    pine(a, -15 + rnd() * 17 + end * 4, 2 + rnd() * 3 + end * rnd() * 6);
  }
  // behind the crest: taller, a dark wood the pale spires stand against
  for (let i = 0; i < 60; i++) pine((rnd() - 0.5) * 120, 24 + rnd() * 22, 7 + rnd() * 8);

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  geo.setIndex(idx);
  geo.computeVertexNormals();
  const mesh = new THREE.Mesh(geo, patchMaterial(new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: true, side: THREE.DoubleSide }), { key: 'hoodoo' }));
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  g.add(mesh);
  // the bare till of the toe
  terrainUniforms.uTill.value.set(cx, cz, 30, 1);
  return g;
}
