// The showpiece ground of the two southern routes. biome.garrigue (Mallorca): needle litter under the pines, pale
// limestone rubble, clumps of dry blond grass on reddish earth. biome.coastLawn (Sydney): a couch lawn with blades and
// clover. biome.garrigue / coastLawn also: bedded ledges in the cut banks and rounded leafy shrubs.
// World tiles of 8 m around the camera as in heroGround.ts, whose blades and lighting it reuses.

import * as THREE from 'three';
import { mergeVertices } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { patchMaterial } from './atmosphere.ts';
import { clumpGeometry, groundLit, type HeroGroundOptions } from './heroGround.ts';
import { terrainUniforms } from './terrainMaterial.ts';
import { Builder, REGIONS, rng, UP, type RGB } from './treeModels.ts';

const TILE = 8;
const REACH = 58;
const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);

export type SouthKind = 'garrigue' | 'lawn';

/** Small flat things lying on the ground, one instance covering half a metre: needles, chips of stone, clover leaves. */
function scatterGeometry(kind: 'needles' | 'chips' | 'clover'): THREE.BufferGeometry {
  const pos: number[] = [], nor: number[] = [], col: number[] = [], idx: number[] = [];
  const r = rng(kind === 'needles' ? 5 : kind === 'chips' ? 9 : 13);
  const poly = (pts: [number, number, number][], c: number[]) => {
    const b = pos.length / 3;
    for (const p of pts) {
      pos.push(...p);
      nor.push(0, 1, 0);
      col.push(c[0], c[1], c[2]);
    }
    for (let k = 1; k + 1 < pts.length; k++) idx.push(b, b + k + 1, b + k);
  };
  const count = kind === 'needles' ? 70 : kind === 'chips' ? 9 : 26;
  for (let i = 0; i < count; i++) {
    const a = r() * 6.283, d = 0.45 * Math.sqrt(r()), x = Math.cos(a) * d, z = Math.sin(a) * d, rot = r() * 6.283, k = 0.7 + r() * 0.6;
    const c = Math.cos(rot), s = Math.sin(rot);
    const P = (u: number, v: number, y: number): [number, number, number] => [x + u * c - v * s, y, z + u * s + v * c];
    if (kind === 'needles') {
      // Aleppo needles fall in pairs, rust brown
      const l = 0.05 + r() * 0.05, y = 0.008 + r() * 0.02, w = 0.0035;
      for (const spread of [-0.22, 0.22]) poly([P(0, -w, y), P(l, l * spread - w, y + 0.006), P(l, l * spread + w, y + 0.006), P(0, w, y)], [0.34 * k, 0.15 * k, 0.05 * k]);
    } else if (kind === 'chips') {
      // angular limestone rubble, a few centimetres to a hand
      const s0 = 0.025 + r() * r() * 0.09, h = s0 * (0.5 + r() * 0.5), top = P(s0 * (r() - 0.5), s0 * (r() - 0.5), h);
      const ring = [0, 1, 2, 3, 4].map((j) => {
        const aa = j * 1.257 + r() * 0.7, rr = s0 * (0.6 + r() * 0.6);
        return P(Math.cos(aa) * rr, Math.sin(aa) * rr, -0.005);
      });
      for (let j = 0; j < 5; j++) {
        const m = (0.75 + r() * 0.4) * k;
        poly([ring[j], ring[(j + 1) % 5], top], [0.5 * m, 0.47 * m, 0.4 * m]);
      }
    } else {
      const l = 0.011 + r() * 0.008, y = 0.028 + r() * 0.025;
      if (i % 13 === 5) {
        // a white clover head
        for (let j = 0; j < 3; j++) poly([P(-l, 0, y + 0.02), P(0, -l, y + 0.025 + j * 0.003), P(l, 0, y + 0.02), P(0, l, y + 0.025)], [0.7, 0.72, 0.62]);
        continue;
      }
      for (let j = 0; j < 3; j++) {
        const t = j * 2.094, cx = Math.cos(t), sx = Math.sin(t);
        const L = (u: number, v: number) => P((u * cx - v * sx) * l, (u * sx + v * cx) * l, y + u * 0.003);
        poly([L(0, 0), L(0.8, -0.65), L(1.35, -0.3), L(1.15, 0), L(1.35, 0.3), L(0.8, 0.65)], [0.075 * k, 0.17 * k, 0.04 * k]);
      }
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  g.setIndex(idx);
  return g;
}

/** A rounded shrub (rosemary, lentisk, westringia, coast banksia), 1 high and about 1.3 wide: many small leaf sprays
 *  over a lumpy dome with gaps, not a few big cards. For the biome atlas's LEAVES quarter. */
export function leafShrubGeometry(seed = 4): THREE.BufferGeometry {
  const b = new Builder(), r = rng(seed);
  const lobes = [...Array(6)].map((_, i) => V(i ? Math.cos(i * 1.257) * 0.36 : 0, i ? 0.32 + r() * 0.14 : 0.62, i ? Math.sin(i * 1.257) * 0.36 : 0));
  const R = REGIONS.leaves, w = R.u1 - R.u0, h = R.v1 - R.v0;
  for (const lobe of lobes) {
    for (let k = 0; k < 40; k++) {
      const u = r() * 1.7 - 0.7, a = r() * 6.283, sq = Math.sqrt(Math.max(0, 1 - u * u));
      const dir = V(Math.cos(a) * sq, u, Math.sin(a) * sq);
      const c = lobe.clone().addScaledVector(dir, 0.27 * (0.7 + r() * 0.45));
      if (c.y < 0.03) c.y = 0.03 + r() * 0.1;
      const t1 = V().crossVectors(dir, Math.abs(dir.y) > 0.9 ? V(1, 0, 0) : UP).normalize(), t2 = V().crossVectors(dir, t1);
      const s = 0.085 + r() * 0.04, sp = r() * 6.283;
      const e1 = t1.clone().multiplyScalar(Math.cos(sp) * s).addScaledVector(t2, Math.sin(sp) * s).addScaledVector(dir, s * 0.3);
      const e2 = t1.clone().multiplyScalar(-Math.sin(sp) * s).addScaledVector(t2, Math.cos(sp) * s);
      const n = V(c.x, (c.y - 0.3) * 1.3 + 0.35, c.z).normalize();
      // a small window of the leaf tile: many small leaves per card
      const cu = R.u0 + w * (0.2 + r() * 0.3), cv = R.v0 + h * (0.2 + r() * 0.3);
      const ao = 0.45 + 0.7 * Math.min(1, c.y / 0.85);
      b.quad([c.clone().sub(e1).sub(e2), c.clone().add(e1).sub(e2), c.clone().add(e1).add(e2), c.clone().sub(e1).add(e2)], [n, n, n, n],
        { u0: cu, u1: cu + w * 0.3, v0: cv, v1: cv + h * 0.3 }, [ao, ao, ao, ao]);
    }
  }
  return b.build();
}

/** A bedded block about 2 wide: beds set back differently, dark notches between them, split by joints. */
function beds(seed: number): THREE.BufferGeometry {
  const r = rng(seed * 31);
  const cuts = [-0.8, -0.38 + r() * 0.2, 0.08 + r() * 0.22, 0.8];
  const layer = cuts.slice(1).map(() => ({ x: 0.7 + r() * 0.36, z: 0.7 + r() * 0.32, dx: (r() - 0.5) * 0.4, joints: [-0.45, 0.1, 0.6].map((j) => j + (r() - 0.5) * 0.4) }));
  const g = mergeVertices(new THREE.BoxGeometry(2, 1.6, 2, 30, 16, 6).deleteAttribute('uv').deleteAttribute('normal'), 1e-4);
  const p = g.attributes.position as THREE.BufferAttribute;
  const wave = (a: number, b: number) => Math.sin(a * 3.1 + seed) * Math.sin(b * 4.3 + seed * 2) * 0.6 + Math.sin(a * 8.7 + b * 6.1 + seed * 3) * 0.4;
  for (let i = 0; i < p.count; i++) {
    let x = p.getX(i), y = p.getY(i), z = p.getZ(i);
    const h = y + 0.07 * wave(x, z);
    let n = 0;
    while (n < layer.length - 1 && h > cuts[n + 1]) n++;
    const l = layer[n];
    const notch = Math.exp(-((Math.min(Math.abs(h - cuts[1]), Math.abs(h - cuts[2])) / 0.06) ** 2));
    const joint = Math.max(...l.joints.map((j) => Math.exp(-(((x - j - 0.12 * y - 0.03 * wave(y * 3, z * 3)) / 0.05) ** 2))));
    const step = 0.13 * Math.sin(l.joints.filter((j) => x > j).length * 12.9 + n * 4.7 + seed);
    const corner = 1 - 0.18 * Math.abs(x * z) ** 3 - 0.08 * Math.abs(x) ** 6;
    const rough = 0.11 * wave(x * 3.2 + y, z * 1.3 - y) + 0.06 * wave(x * 10 - y * 3, z * 4 + y * 5);
    z *= (l.z + step - 0.12 * notch - 0.3 * joint) * corner * (1 + rough);
    x = x * l.x * (1 - 0.06 * notch) * (1 + rough * 0.5) + l.dx;
    y += 0.05 * wave(z * 1.4, x * 1.4) + step * 0.35 - 0.09 * joint * Math.max(0, y);
    p.setXYZ(i, x, y, z);
  }
  g.computeVertexNormals();
  return g;
}

/** Stone with horizontal bedding, staining and pits from the scanned rock texture. */
function stoneLayerMaterial(kind: SouthKind): THREE.Material {
  const mat = new THREE.MeshLambertMaterial({ flatShading: true });
  const [dark, light] = kind === 'garrigue' ? ['0.16, 0.13, 0.095', '0.5, 0.45, 0.35'] : ['0.2, 0.11, 0.045', '0.58, 0.4, 0.19'];
  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uRockTex = terrainUniforms.uRockTex;
    shader.fragmentShader = shader.fragmentShader.replace('#include <common>', '#include <common>\nuniform sampler2D uRockTex;')
      .replace('#include <map_fragment>', `{
  vec3 q = vAtmoWorld;
  float a = texture2D(uRockTex, vec2(q.x + q.z, q.y) * 0.55).r, b = texture2D(uRockTex, vec2(q.x - q.z, q.y * 2.0) * 0.14).r;
  float bed = q.y * 2.6 + 1.6 * b;
  float line = smoothstep(0.0, 0.16, fract(bed)) * (0.86 + 0.14 * fract(sin(floor(bed) * 91.7) * 4375.5));
  diffuseColor.rgb = mix(vec3(${dark}), vec3(${light}), smoothstep(0.26, 0.68, a * 0.55 + b * 0.45)) * (0.66 + 0.34 * line);
}`);
  };
  return patchMaterial(mat, { key: `southrock:${kind}` });
}

export interface LedgeSite {
  route: { x: ArrayLike<number>; z: ArrayLike<number>; heading: ArrayLike<number>; step: number };
  halfWidth: number;
  groundHeight: (x: number, z: number) => number;
  /** not allowed here: water, another road, too near our own */
  blocked: (x: number, z: number) => boolean;
}

/** Ledges of bedded rock set into the steep banks beside the road, in up to four tiers. */
export class Ledges {
  private blocks = [beds(5), beds(12), beds(23)];
  private rock: THREE.Material;
  private kind: SouthKind;
  constructor(kind: SouthKind) {
    this.kind = kind;
    this.rock = stoneLayerMaterial(kind);
  }

  build(i0: number, i1: number, site: LedgeSite): THREE.InstancedMesh[] {
    const { route, halfWidth, groundHeight, blocked } = site;
    const out: THREE.Matrix4[][] = this.blocks.map(() => []);
    const every = Math.max(1, Math.round(3.4 / route.step));
    for (let i = Math.ceil(i0 / every) * every; i < i1; i += every) {
      const s = i * route.step, h = route.heading[i];
      const r = rng(Math.imul(i + 1, 2654435761));
      // Sydney's headlands (docs/art/sydney.md, 1.5 to 5 km): sandstone breaking through the turf on the slopes
      if (this.kind === 'lawn' && s > 1500 && s < 5200 && r() < 0.6) {
        const side = r() < 0.5 ? -1 : 1, d = halfWidth + 4 + r() * r() * 30, ox = Math.cos(h) * side, oz = Math.sin(h) * side;
        const cx = route.x[i] + ox * d, cz = route.z[i] + oz * d;
        const rise = groundHeight(cx + ox * 2, cz + oz * 2) - groundHeight(cx - ox * 2, cz - oz * 2);
        if (Math.abs(rise) > 0.55 && !blocked(cx, cz)) {
          // a shelf of two or three slabs along the contour, turned to face downhill
          const turn = Math.atan2(-ox, -oz) + (rise < 0 ? Math.PI : 0);
          for (let t = 0, n = 2 + Math.floor(r() * 3); t < n; t++) {
            const x = cx + Math.sin(h) * (t - n / 2) * 1.9 + (r() - 0.5), z = cz - Math.cos(h) * (t - n / 2) * 1.9 + (r() - 0.5);
            const y = groundHeight(x, z), size = 1 + r() * 1.1, thick = 0.4 + r() * 0.75;
            if (!Number.isFinite(y) || blocked(x, z)) continue;
            const q = new THREE.Quaternion().setFromAxisAngle(UP, turn + (r() - 0.5) * 0.5);
            out[Math.floor(r() * 3)].push(new THREE.Matrix4().compose(V(x, y + thick * 0.15, z), q, V(size, thick, size * 0.8)));
          }
        }
      }
      for (const side of [-1, 1]) {
        // gaps between outcrops
        if (Math.sin(s * 0.061 + side * 1.9) + Math.sin(s * 0.0231 + side) < -0.55) continue;
        const ox = Math.cos(h) * side, oz = Math.sin(h) * side, fx = Math.sin(h), fz = -Math.cos(h);
        const at = (d: number, a: number) => [route.x[i] + ox * d + fx * a, route.z[i] + oz * d + fz * a] as const;
        let foot = 0;
        for (let d = halfWidth + 0.5; d < halfWidth + 11 && !foot; d += 0.6) {
          if (groundHeight(...at(d + 1.2, 0)) - groundHeight(...at(d, 0)) > 0.6) foot = d;
        }
        if (!foot) continue;
        let d = foot + 0.1;
        for (let t = 0; t < 4; t++) {
          const len = (1.2 + r() * 1.2) * (1 - t * 0.1), thick = 0.45 + r() * 0.6, deep = 0.8 + r() * 0.6;
          const face = d + (r() - 0.5) * 0.4, a = (r() - 0.5) * 2.4;
          const y = Math.min(...[-0.8, 0, 0.8].map((u) => groundHeight(...at(face, a + u * len))));
          d += 0.8 + r() * 0.7;
          if (!Number.isFinite(y) || blocked(...at(face, a))) continue;
          if (groundHeight(...at(face + 1.3, a)) - y < 0.4) break;
          const q = new THREE.Quaternion().setFromAxisAngle(UP, Math.atan2(-ox, -oz) + (r() - 0.5) * 0.3)
            .multiply(new THREE.Quaternion().setFromEuler(new THREE.Euler((r() - 0.5) * 0.14, 0, (r() - 0.5) * 0.22)));
          const [x, z] = at(face + deep * 0.75, a);
          out[Math.floor(r() * 3)].push(new THREE.Matrix4().compose(V(x, y + thick * 0.4, z), q, V(len, thick, deep)));
        }
      }
    }
    return out.flatMap((ms, k) => {
      if (!ms.length) return [];
      const mesh = new THREE.InstancedMesh(this.blocks[k], this.rock, ms.length);
      ms.forEach((m, j) => mesh.setMatrixAt(j, m));
      mesh.computeBoundingSphere();
      mesh.castShadow = mesh.receiveShadow = true;
      return [mesh];
    });
  }

  dispose() {
    for (const g of this.blocks) g.dispose();
    this.rock.dispose();
  }
}

interface Tile { ground: object | null; meshes: { mesh: THREE.InstancedMesh; n: number; reach: number }[]; cx: number; cz: number }

const noise = (x: number, z: number) => {
  const hash = (a: number, b: number) => {
    const s = Math.sin(a * 127.1 + b * 311.7) * 43758.5453;
    return s - Math.floor(s);
  };
  const i = Math.floor(x), j = Math.floor(z);
  let u = x - i, v = z - j;
  u = u * u * (3 - 2 * u);
  v = v * v * (3 - 2 * v);
  const a = hash(i, j), b = hash(i + 1, j), c = hash(i, j + 1), d = hash(i + 1, j + 1);
  return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
};

export class SouthGround extends THREE.Group {
  private o: HeroGroundOptions;
  private kind: SouthKind;
  private tiles = new Map<string, Tile>();
  private blade = clumpGeometry(18);
  private needles = scatterGeometry('needles');
  private chips = scatterGeometry('chips');
  private clover = scatterGeometry('clover');
  private bladeMat = groundLit(new THREE.MeshLambertMaterial({ side: THREE.DoubleSide }), true);
  private flatMat = groundLit(new THREE.MeshLambertMaterial({ side: THREE.DoubleSide, vertexColors: true }), false);
  private phase = 0;
  density: number;

  constructor(kind: SouthKind, o: HeroGroundOptions, density: number) {
    super();
    this.kind = kind;
    this.o = o;
    this.density = density;
  }

  update(cam: THREE.Vector3) {
    this.phase = (this.phase + 1) % 16;
    const n = Math.ceil(REACH / TILE);
    const tx = Math.floor(cam.x / TILE), tz = Math.floor(cam.z / TILE);
    const missing: [number, number, number][] = [];
    for (let i = -n; i <= n; i++) for (let j = -n; j <= n; j++) {
      const d = Math.hypot((tx + i + 0.5) * TILE - cam.x, (tz + j + 0.5) * TILE - cam.z);
      if (d < REACH && !this.tiles.has(`${tx + i},${tz + j}`)) missing.push([d, tx + i, tz + j]);
    }
    if (missing.length) {
      missing.sort((a, b) => a[0] - b[0]);
      const t0 = performance.now();
      for (const [, i, j] of missing) {
        this.build(i, j);
        if (performance.now() - t0 > (this.tiles.size < 40 ? 30 : 2.5)) break;
      }
    }
    let turn = 0;
    for (const [k, t] of this.tiles) {
      if (turn++ % 16 === this.phase && this.o.drawn.drawnTile(t.cx, t.cz) !== t.ground) t.cx = Infinity;
      const d = Math.hypot(t.cx - cam.x, t.cz - cam.z);
      if (d > REACH + 14) {
        for (const { mesh } of t.meshes) { this.remove(mesh); mesh.dispose(); }
        this.tiles.delete(k);
        continue;
      }
      for (const { mesh, n: full, reach } of t.meshes) {
        const near = Math.max(0, d - TILE * 0.7);
        mesh.count = Math.ceil(full * Math.min(1, 1 / (1 + (near / reach) ** 1.7)));
        mesh.visible = near < REACH && mesh.count > 0;
      }
    }
  }

  private build(ti: number, tj: number) {
    const { drawn, roadEdge, roadHeight, canopyAt, blocked } = this.o;
    const ground = drawn.drawnTile((ti + 0.5) * TILE, (tj + 0.5) * TILE);
    if (!ground) return;
    const tile: Tile = { ground, meshes: [], cx: (ti + 0.5) * TILE, cz: (tj + 0.5) * TILE };
    this.tiles.set(`${ti},${tj}`, tile);
    const r = rng((Math.imul(ti, 73856093) ^ Math.imul(tj, 19349663)) >>> 0);
    const G = TILE + 1, hs = new Float32Array(G * G);
    for (let j = 0; j < G; j++) for (let i = 0; i < G; i++) {
      const x = ti * TILE + i, z = tj * TILE + j;
      hs[j * G + i] = drawn.drawnHeight(drawn.drawnTile(x, z) ?? ground, x, z);
    }
    if (hs.some((h) => !Number.isFinite(h))) return;
    const near = Number.isFinite(roadEdge(tile.cx, tile.cz));
    /** Calls `put` for `per` places per square metre that are open ground. */
    const scatter = (per: number, maxSlope: number, put: (x: number, z: number, edge: number, m: (w: number, h: number, sink?: number) => number[]) => void) => {
      const tries = Math.round(per * TILE * TILE * this.density);
      for (let k = 0; k < tries; k++) {
        const u = r() * TILE, v = r() * TILE, x = ti * TILE + u, z = tj * TILE + v;
        const edge = near ? roadEdge(x, z) : Infinity;
        if (edge < 0.1 + 0.25 * r() * r() || blocked(x, z)) continue;
        const i = Math.min(TILE - 1, Math.floor(u)), j = Math.min(TILE - 1, Math.floor(v)), a = u - i, b = v - j;
        const h00 = hs[j * G + i], h10 = hs[j * G + i + 1], h01 = hs[(j + 1) * G + i], h11 = hs[(j + 1) * G + i + 1];
        const y = edge < 0.55 ? roadHeight(x, z) - 0.02 - 0.2 * edge : (h00 * (1 - a) + h10 * a) * (1 - b) + (h01 * (1 - a) + h11 * a) * b;
        const dx = (h10 - h00) * (1 - b) + (h11 - h01) * b, dz = (h01 - h00) * (1 - a) + (h11 - h10) * a;
        // beaches and the water's edge stay bare
        if (Math.hypot(dx, dz) > maxSlope || y < (this.kind === 'lawn' ? 4 : 1.5)) continue;
        put(x, z, edge, (w, h, sink = 0) => {
          const rot = r() * 6.283, c = Math.cos(rot) * w, s = Math.sin(rot) * w;
          return [c, dx * c + dz * s, s, 0, 0, h, 0, 0, -s, -dx * s + dz * c, c, 0, x, y - sink, z, 1];
        });
      }
    };
    const add = (geo: THREE.BufferGeometry, mat: THREE.Material, m: number[], c: number[], reach: number) => {
      const n = m.length / 16;
      if (!n) return;
      const mesh = new THREE.InstancedMesh(geo, mat, n);
      mesh.instanceMatrix.array.set(m);
      mesh.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(c), 3);
      mesh.boundingSphere = new THREE.Sphere(V(tile.cx, hs[(G * G) >> 1], tile.cz), TILE * 1.3 + 1);
      mesh.receiveShadow = true;
      this.add(mesh);
      tile.meshes.push({ mesh, n, reach });
    };
    const list = () => ({ m: [] as number[], c: [] as number[] });
    const push = (l: { m: number[]; c: number[] }, m: number[], c: RGB) => {
      l.m.push(...m);
      l.c.push(...c);
    };
    if (this.kind === 'lawn') {
      const grass = list(), clover = list();
      scatter(22, 1, (x, z, edge, m) => {
        const t = 0.82 + r() * 0.36, dry = Math.max(0, noise(x * 0.11 + 31, z * 0.11) * 1.7 - 0.85);
        const patch = noise(x * 0.55, z * 0.55);
        // mown couch: low, dense, warm yellow-green with straw where it has dried
        push(grass, m(0.9 + r() * 0.5, (0.045 + 0.04 * r()) * (0.7 + 0.7 * patch) * (edge < 0.9 ? 1.4 : 1), 0.01), [(0.24 + 0.2 * dry) * t, (0.31 + 0.01 * dry) * t, (0.05 + 0.04 * dry) * t]);
      });
      scatter(1.4, 0.7, (x, z, _e, m) => {
        if (noise(x * 0.21 + 5, z * 0.21) > 0.56) push(clover, m(0.9 + r() * 0.7, 1), [1, 1, 1]);
      });
      add(this.blade, this.bladeMat, grass.m, grass.c, 13);
      add(this.clover, this.flatMat, clover.m, clover.c, 14);
    } else {
      const grass = list(), needles = list(), chips = list();
      scatter(9, 1.1, (x, z, edge, m) => {
        // tufts in patches with bare earth between
        if (noise(x * 0.27, z * 0.27) * 0.7 + noise(x * 0.9 + 3, z * 0.9) * 0.3 < 0.5 || edge < 0.45) return;
        const t = 0.8 + r() * 0.45, shade = canopyAt(x, z);
        push(grass, m(0.75 + r() * 0.7, (0.09 + 0.24 * r() * r()) * (1 - 0.35 * shade), 0.015), [0.56 * t, (0.43 + 0.02 * shade) * t, 0.17 * t]);
      });
      scatter(3.2, 1.2, (x, z, edge, m) => {
        if (canopyAt(x, z) + 0.5 * (noise(x * 0.5, z * 0.5) - 0.5) < 0.3 || edge < 0.3) return;
        const t = 0.75 + r() * 0.55;
        push(needles, m(0.9 + r() * 0.7, 1), [t, t, t]);
      });
      scatter(1.1, 0.8, (x, z, edge, m) => {
        if (noise(x * 0.37 + 11, z * 0.37) < 0.5 && !(edge < 1.2)) return;
        const t = 0.7 + r() * 0.55, s = 0.8 + r() * r() * 2.2;
        push(chips, m(s, s * 0.9), [t, t, t * 0.97]);
      });
      add(this.blade, this.bladeMat, grass.m, grass.c, 18);
      add(this.needles, this.flatMat, needles.m, needles.c, 14);
      add(this.chips, this.flatMat, chips.m, chips.c, 24);
    }
  }

  dispose() {
    for (const t of this.tiles.values()) for (const { mesh } of t.meshes) mesh.dispose();
    this.tiles.clear();
    for (const d of [this.blade, this.needles, this.chips, this.clover, this.bladeMat, this.flatMat]) d.dispose();
  }
}
