// The showpiece ground (biome.heroGround): blades of grass up to the asphalt, fallen leaves, beech saplings. World tiles
// of 8 m around the camera; each tile's plants are in random order, so distance only lowers the draw count.

import * as THREE from 'three';
import { mergeVertices } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { patchMaterial } from './atmosphere.ts';
import { terrainUniforms } from './terrainMaterial.ts';
import { leafMaterial, saplingGeometry } from './heroTrees.ts';

const TILE = 8;
const REACH = 58;
const GRASS_PER_M2 = 38;

export interface HeroGroundOptions {
  drawn: { drawnTile(x: number, z: number): object | null; drawnHeight(tile: object, x: number, z: number): number };
  roadHeight: (x: number, z: number) => number;
  /** Metres from the nearest road edge, or Infinity beyond 20 m; negative on the asphalt. */
  roadEdge: (x: number, z: number) => number;
  blocked: (x: number, z: number) => boolean;
  coverAt: (x: number, z: number) => number;
  canopyAt: (x: number, z: number) => number;
  screeAt: (x: number, z: number) => number;
  atlas: THREE.Texture;
  /** Bent, blunt blades on the tiles nearest the camera. */
  soft?: boolean;
  /** Park lawn: mown short and even everywhere, no saplings. */
  lawn?: boolean;
  /** A village whose forecourts are blocked by their own mask: all other built-up ground is closed lawn. */
  builtLawn?: boolean;
  /** biome.heroGrass; absent, the Alpine meadow. */
  grass?: { green: [number, number, number]; straw: [number, number, number]; dry: number; tall: number; saplings: boolean; density?: number };
}

interface Tile { ground: object | null; meshes: { mesh: THREE.InstancedMesh; n: number; reach: number }[]; cx: number; cz: number }

const ALPINE_GRASS: NonNullable<HeroGroundOptions['grass']> = { green: [0.15, 0.235, 0.05], straw: [0.32, 0.27, 0.085], dry: 0, tall: 1, saplings: true };

const hash = (x: number, z: number) => {
  const s = Math.sin(x * 127.1 + z * 311.7) * 43758.5453;
  return s - Math.floor(s);
};
const noise = (x: number, z: number) => {
  const i = Math.floor(x), j = Math.floor(z);
  let u = x - i, v = z - j;
  u = u * u * (3 - 2 * u);
  v = v * v * (3 - 2 * v);
  const a = hash(i, j), b = hash(i + 1, j), c = hash(i, j + 1), d = hash(i + 1, j + 1);
  return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
};

/** A clump of curved blades, 1 unit tall. `position.y` is also the height along the blade (shade at the foot). */
export function clumpGeometry(blades: number, soft = false, broad = 1): THREE.BufferGeometry {
  const pos: number[] = [], idx: number[] = [], side: number[] = [];
  let s = 11;
  const r = () => ((s = (s * 16807) % 2147483647) / 2147483647);
  for (let k = 0; k < blades; k++) {
    const a = r() * 6.283, rr = 0.21 * Math.sqrt(r());
    const x = Math.cos(a) * rr, z = Math.sin(a) * rr;
    const h = 0.55 + r() * 0.5, lean = soft ? 0.04 + r() * 0.13 : 0.02 + r() * 0.1, la = r() * 6.283;
    const w = (soft ? 0.0034 + r() * 0.003 : 0.0048 + r() * 0.004) * broad;
    // soft blades arch over and end blunt
    const droop = soft ? 0.12 + r() * 0.38 : 0;
    const lx = Math.cos(la) * lean, lz = Math.sin(la) * lean;
    const px = -Math.sin(la), pz = Math.cos(la);
    const b = pos.length / 3;
    const rows: [number, number][] = soft ? [[0, 1], [0.45, 0.92], [0.78, 0.7], [1, 0.3]] : [[0, 1], [0.55, 0.8], [1, 0]];
    for (const [t, ww] of rows) {
      const c = t * t;
      for (const q of ww ? [-1, 1] : [0]) {
        pos.push(x + lx * c, h * (t - droop * t * t * t), z + lz * c);
        side.push(px * w * ww * q, pz * w * ww * q);
      }
    }
    for (let k2 = 0; k2 + 1 < rows.length; k2++) {
      const i = b + k2 * 2;
      idx.push(i, i + 1, i + 2);
      if (rows[k2 + 1][1]) idx.push(i + 1, i + 3, i + 2);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(pos.map((_, i) => (i % 3 === 1 ? 1 : 0)), 3));
  g.setAttribute('side', new THREE.Float32BufferAttribute(side, 2));
  g.setIndex(idx);
  return g;
}

const BEECH_TONES = [[0.62, 0.3, 0.09], [0.5, 0.21, 0.07], [0.72, 0.46, 0.13], [0.36, 0.17, 0.08], [0.55, 0.36, 0.16]];
// elm yellow, amber, maple scarlet, oak russet, dry plane tan
const PARK_TONES = [[0.95, 0.66, 0.05], [0.85, 0.4, 0.03], [0.62, 0.06, 0.02], [0.42, 0.14, 0.04], [0.66, 0.45, 0.16], [0.95, 0.72, 0.1]];

/** A handful of fallen leaves, slightly curled, lying within half a metre. */
function litterGeometry(tones = BEECH_TONES, count = 14, size = 1): THREE.BufferGeometry {
  const pos: number[] = [], nor: number[] = [], col: number[] = [], idx: number[] = [];
  let s = 77;
  const r = () => ((s = (s * 16807) % 2147483647) / 2147483647);
  for (let k = 0; k < count; k++) {
    const a = r() * 6.283, rr = 0.5 * Math.sqrt(r()), rot = r() * 6.283, l = (0.02 + r() * 0.014) * size, w = l * 0.55;
    const x = Math.cos(a) * rr, z = Math.sin(a) * rr, y = 0.012 + r() * 0.02, tilt = (r() - 0.5) * 0.7, curl = 0.3 + r() * 0.5;
    const c = Math.cos(rot), sn = Math.sin(rot), t = tones[Math.floor(r() * tones.length)], k2 = (size > 1 ? 0.65 : 0.4) + r() * 0.42;
    const b = pos.length / 3;
    for (const [u, v] of [[-1, 0], [-0.3, 1], [-0.3, -1], [0.45, 0.85], [0.45, -0.85], [1.15, 0], [0, 0]]) {
      const lx = u * l, lz = v * w;
      pos.push(x + lx * c - lz * sn, y + lx * tilt + Math.abs(v) * w * curl, z + lx * sn + lz * c);
      nor.push(-sn * v * -0.3, 1, c * v * -0.3);
      col.push(t[0] * k2, t[1] * k2, t[2] * k2);
    }
    for (const [i, j, m] of [[0, 1, 6], [1, 3, 6], [3, 5, 6], [5, 4, 6], [4, 2, 6], [2, 0, 6]]) idx.push(b + i, b + j, b + m);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  g.setIndex(idx);
  return g;
}

/** A weathered block of bedded limestone, about 2 units across: cut by random joint planes, stepped along its beds. */
export function limestoneGeometry(seed: number): THREE.BufferGeometry {
  let s = seed * 7919;
  const r = () => ((s = (s * 16807) % 2147483647) / 2147483647);
  const joints = Array.from({ length: 24 }, () => {
    const y = (r() - 0.45) * 1.1, a = r() * 6.283, c = Math.sqrt(Math.max(0, 1 - Math.min(1, y * y)));
    return { n: new THREE.Vector3(Math.cos(a) * c, y, Math.sin(a) * c).normalize(), d: 0.66 + r() * 0.3 };
  });
  const g = mergeVertices(new THREE.IcosahedronGeometry(1, 26).deleteAttribute('uv').deleteAttribute('normal'), 1e-4);
  const p = g.attributes.position as THREE.BufferAttribute;
  const v = new THREE.Vector3();
  for (let i = 0; i < p.count; i++) {
    v.fromBufferAttribute(p, i).normalize();
    let R = 1.15;
    for (const j of joints) {
      const k = v.dot(j.n);
      if (k > 0.05) R = Math.min(R, j.d / k);
    }
    v.multiplyScalar(R);
    // beds: each about a fifth of the block, the softer ones worn back
    const bed = v.y * 2.6 + 0.5 * v.x + 0.9 * noise(v.x * 1.7 + 4, v.z * 1.7), f = bed - Math.floor(bed);
    const worn = 0.07 * hash(Math.floor(bed), 3) + 0.05 * noise(v.x * 3, v.z * 3) * Math.exp(-((Math.min(f, 1 - f) / 0.05) ** 2));
    const grain = 0.09 * Math.abs(noise(v.x * 3.4 + v.y * 2, v.z * 3.4 - v.y * 3) - 0.5) + 0.05 * noise(v.x * 9 + v.y * 7, v.z * 9 - v.y * 5) + 0.02 * noise(v.x * 21 + 9, v.z * 21 + v.y * 19);
    const k = 1 - worn - grain;
    p.setXYZ(i, v.x * k * 1.15, v.y * (1 - grain), v.z * k);
  }
  g.computeVertexNormals();
  return g;
}

/** Pale grey, stained dark along the cracks, mossy where it faces up. */
export function limestoneMaterial(weathered = false): THREE.Material {
  const mat = new THREE.MeshLambertMaterial();
  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uRockTex = terrainUniforms.uRockTex;
    shader.vertexShader = shader.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vRn;')
      .replace('#include <beginnormal_vertex>', '#include <beginnormal_vertex>\nvRn = mat3(instanceMatrix) * objectNormal;');
    shader.fragmentShader = shader.fragmentShader.replace('#include <common>', '#include <common>\nuniform sampler2D uRockTex;\nvarying vec3 vRn;')
      .replace('#include <map_fragment>', `{
  vec3 n = normalize(vRn), w = pow(abs(n), vec3(4.0)), q = vAtmoWorld;
  w /= w.x + w.y + w.z;
  float a = texture2D(uRockTex, q.zy * 0.8).r * w.x + texture2D(uRockTex, q.xz * 0.8).r * w.y + texture2D(uRockTex, q.xy * 0.8).r * w.z;
  float b = texture2D(uRockTex, q.zy * 0.23).r * w.x + texture2D(uRockTex, q.xz * 0.23).r * w.y + texture2D(uRockTex, q.xy * 0.23).r * w.z;
  vec3 c = mix(vec3(0.085, 0.085, 0.075), ${weathered ? 'vec3(0.25, 0.25, 0.23)' : 'vec3(0.42, 0.42, 0.39)'}, smoothstep(0.28, 0.66, a * 0.6 + b * 0.4));
  float moss = smoothstep(${weathered ? '0.05, 0.7' : '0.35, 0.85'}, n.y + (b - 0.5) * 1.3);
  diffuseColor.rgb = mix(c, vec3(0.1, 0.135, 0.045) * (0.6 + 0.8 * a), moss * 0.75);
}`);
  };
  return patchMaterial(mat, { key: weathered ? 'limestone:old' : 'limestone' });
}

/** Lit with the ground's normal (from the instance's sheared axes) on both faces, so a slope of grass shades as a slope. */
export function groundLit(mat: THREE.MeshLambertMaterial, blades: boolean) {
  mat.onBeforeCompile = (shader) => {
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `#include <common>\nvarying float vUp;\n${blades ? 'attribute vec2 side;' : ''}`)
      .replace('#include <defaultnormal_vertex>', `#include <defaultnormal_vertex>
vec3 gN = normalize(cross(instanceMatrix[2].xyz, instanceMatrix[0].xyz));
transformedNormal = normalMatrix * normalize(gN + vec3(instanceMatrix * vec4(normal.x, 0.0, normal.z, 0.0)) * 0.4);`)
      .replace('#include <begin_vertex>', `#include <begin_vertex>
vUp = position.y;
float gd = distance(instanceMatrix[3].xyz, cameraPosition);
float keep = 1.0 - smoothstep(${(REACH - 16).toFixed(1)}, ${(REACH - 2).toFixed(1)}, gd);
${blades ? `// further out fewer, wider blades: the same cover, no shimmer
transformed.xz += side * (1.0 + gd * 0.12);
float gust = sin(uTime * 1.7 + instanceMatrix[3].x * 0.35 + instanceMatrix[3].z * 0.22) + 0.5 * sin(uTime * 3.9 + instanceMatrix[3].x * 1.3);
transformed.xz += vec2(0.014, 0.009) * gust * position.y * position.y;
transformed.y *= keep;` : 'transformed *= keep;'}`);
    // uTime is declared by patchMaterial after this chunk
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying float vUp;')
      .replace('#include <color_fragment>', `#include <color_fragment>
// at the rim of a sub-pixel blade MSAA extrapolates the varyings far out of range: one such pixel blooms like a lamp
diffuseColor.rgb = clamp(diffuseColor.rgb, 0.0, 1.0);
${blades ? 'diffuseColor.rgb *= mix(0.55, 1.15, smoothstep(0.0, 0.85, vUp)); diffuseColor.rgb += vec3(0.05, 0.035, 0.0) * smoothstep(0.7, 1.0, vUp);' : ''}`)
      .replace('#include <normal_fragment_begin>', '#include <normal_fragment_begin>\nnormal = normalize(vNormal);')
      .replace('#include <lights_lambert_pars_fragment>', `#include <lights_lambert_pars_fragment>
${blades ? `void RE_Direct_Blade(const in IncidentLight directLight, const in vec3 geometryPosition, const in vec3 geometryNormal, const in vec3 geometryViewDir, const in vec3 geometryClearcoatNormal, const in LambertMaterial material, inout ReflectedLight reflectedLight) {
  float nl = saturate(dot(geometryNormal, directLight.direction));
  float through = pow(saturate(dot(-geometryViewDir, directLight.direction)), 4.0);
  reflectedLight.directDiffuse += directLight.color * BRDF_Lambert(material.diffuseColor) * (nl * 0.85 + 0.18 + through * vec3(1.5, 1.6, 0.7) * saturate(vUp));
}
#undef RE_Direct
#define RE_Direct RE_Direct_Blade` : ''}`);
  };
  return patchMaterial(mat, { key: blades ? 'heroblade' : 'herolitter' });
}

export class HeroGround extends THREE.Group {
  private o: HeroGroundOptions;
  private tiles = new Map<string, Tile>();
  private blade = clumpGeometry(18);
  private soft = clumpGeometry(23, true);
  private litter: THREE.BufferGeometry;
  private sapling = saplingGeometry(4);
  private bladeMat = groundLit(new THREE.MeshLambertMaterial({ side: THREE.DoubleSide }), true);
  private litterMat = groundLit(new THREE.MeshLambertMaterial({ side: THREE.DoubleSide, vertexColors: true }), false);
  private saplingMat: THREE.MeshLambertMaterial;
  density: number;

  constructor(o: HeroGroundOptions, density: number) {
    super();
    this.o = o;
    this.density = density;
    // on a mown lawn the leaves lie on top: fewer per clump, each one larger, so single leaves read
    this.litter = o.lawn ? litterGeometry(PARK_TONES, 9, 1.8) : litterGeometry();
    this.saplingMat = leafMaterial(o.atlas, 'none', 'sapling');
  }

  private phase = 0;

  /** Grass clumps for others to hang over rocks: same blades, same light. */
  get clump(): { geometry: THREE.BufferGeometry; material: THREE.Material } {
    return { geometry: this.soft, material: this.bladeMat };
  }

  update(cam: THREE.Vector3) {
    this.phase = (this.phase + 1) % 16;
    const n = Math.ceil(REACH / TILE);
    const tx = Math.floor(cam.x / TILE), tz = Math.floor(cam.z / TILE);
    const missing: [number, number, number][] = [];
    for (let i = -n; i <= n; i++) for (let j = -n; j <= n; j++) {
      const cx = (tx + i + 0.5) * TILE, cz = (tz + j + 0.5) * TILE;
      const d = Math.hypot(cx - cam.x, cz - cam.z);
      if (d < REACH && !this.tiles.has(`${tx + i},${tz + j}`)) missing.push([d, tx + i, tz + j]);
    }
    if (missing.length) {
      missing.sort((a, b) => a[0] - b[0]);
      // a new place fills at once around the camera, then a few milliseconds per frame
      const t0 = performance.now();
      for (const [, i, j] of missing) {
        this.build(i, j);
        if (performance.now() - t0 > (this.tiles.size < 40 ? 30 : 2.5)) break;
      }
    }
    // finer or coarser ground came in under a tile: its plants stand on the new surface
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
        if (this.o.soft && mesh.material === this.bladeMat) mesh.geometry = near < 7 ? this.soft : this.blade;
      }
    }
  }

  private build(ti: number, tj: number) {
    const { drawn, roadEdge, roadHeight, coverAt, canopyAt, screeAt, blocked, lawn, grass: tone = ALPINE_GRASS } = this.o;
    const ground = drawn.drawnTile((ti + 0.5) * TILE, (tj + 0.5) * TILE);
    if (!ground) return;
    const tile: Tile = { ground, meshes: [], cx: (ti + 0.5) * TILE, cz: (tj + 0.5) * TILE };
    this.tiles.set(`${ti},${tj}`, tile);
    let s = (Math.imul(ti, 73856093) ^ Math.imul(tj, 19349663)) >>> 0 || 1;
    const r = () => {
      s = (s + 0x6d2b79f5) >>> 0;
      let t = s;
      t = Math.imul(t ^ (t >>> 15), t | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
    // heights on a 1 m grid: thousands of plants, 100 lookups
    const G = TILE + 1, hs = new Float32Array(G * G);
    for (let j = 0; j < G; j++) for (let i = 0; i < G; i++) {
      const x = ti * TILE + i, z = tj * TILE + j;
      hs[j * G + i] = drawn.drawnHeight(drawn.drawnTile(x, z) ?? ground, x, z);
    }
    if (hs.some((h) => !Number.isFinite(h))) return;
    const near = Number.isFinite(roadEdge(tile.cx, tile.cz));
    const grass: number[] = [], litter: number[] = [], sap: number[] = [];
    const gc: number[] = [], lc: number[] = [], sc: number[] = [];
    const put = (out: number[], x: number, y: number, z: number, dx: number, dz: number, rot: number, w: number, h: number) => {
      const c = Math.cos(rot) * w, n = Math.sin(rot) * w;
      // sheared onto the slope: the clump's foot follows the ground, the blades still grow upwards
      out.push(c, dx * c + dz * n, n, 0, 0, h, 0, 0, -n, -dx * n + dz * c, c, 0, x, y, z, 1);
    };
    const tries = Math.round(GRASS_PER_M2 * TILE * TILE * this.density);
    // every third try only counts at the road's edge: a closed, low turf where the rider looks most
    for (let k = 0; k < (near ? tries * 1.5 : tries); k++) {
      const u = r() * TILE, v = r() * TILE;
      const x = ti * TILE + u, z = tj * TILE + v;
      const edge = near ? roadEdge(x, z) : Infinity;
      if (edge < 0.05 + 0.2 * r() * r() || (k % 3 === 2 && edge > 1.8)) continue;
      if (blocked(x, z)) continue;
      const cover = coverAt(x, z);
      if (cover === 3 || (cover === 2 && !this.o.builtLawn && r() < 0.6)) continue;
      const i = Math.min(TILE - 1, Math.floor(u)), j = Math.min(TILE - 1, Math.floor(v)), a = u - i, b = v - j;
      const h00 = hs[j * G + i], h10 = hs[j * G + i + 1], h01 = hs[(j + 1) * G + i], h11 = hs[(j + 1) * G + i + 1];
      const y = edge < 0.55 ? roadHeight(x, z) - 0.02 - 0.2 * edge : (h00 * (1 - a) + h10 * a) * (1 - b) + (h01 * (1 - a) + h11 * a) * b;
      const dx = (h10 - h00) * (1 - b) + (h11 - h01) * b, dz = (h01 - h00) * (1 - a) + (h11 - h10) * a;
      const slope = Math.hypot(dx, dz);
      const canopy = canopyAt(x, z);
      // a park's lawn runs on under its trees
      const wood = lawn ? 0 : Math.min(1, Math.max(0, canopy * 1.5 - 0.3)) * Math.min(1, Math.max(0.12, (edge - 0.6) / 3));
      const patch = noise(x * 0.16, z * 0.16) * 0.65 + noise(x * 0.6 + 7, z * 0.6) * 0.35;
      const rot = r() * 6.283;
      const q = r();
      if (screeAt(x, z) > 0.5 || slope > 2) continue;
      if (lawn) {
        // a thin scatter everywhere, drifts below the crowns
        if (q < 0.008 + canopy * (0.035 + 0.11 * Math.max(0, patch - 0.3))) {
          const t = 0.8 + r() * 0.45;
          put(litter, x, y + 0.028, z, dx, dz, rot, 0.8 + r() * 0.6, 1);
          lc.push(t, t, t);
        }
      } else if (q < 0.1 + 0.32 * wood + (edge < 1 ? 0.12 : 0)) {
        if (wood > 0.15 || r() < 0.22) {
          const t = 0.75 + r() * 0.5;
          put(litter, x, y, z, dx, dz, rot, 0.8 + r() * 0.7, 1);
          lc.push(t, t, t);
        }
        continue;
      }
      if (!lawn && tone.saplings && wood > 0.45 && k < 40 && edge > 2 && r() < 0.35) {
        const hh = 0.5 + r() * r() * 1.5;
        put(sap, x, y - 0.03, z, 0, 0, rot, hh, hh);
        const y1 = r();
        sc.push(0.5 + 0.55 * y1, 0.66 + 0.08 * r(), 0.2);
        continue;
      }
      // under the crowns grass keeps to patches where light falls
      if (r() < wood * (patch > 0.55 ? 0.6 : 0.96)) continue;
      const verge = edge < 1.4;
      // mown in autumn: low and even, a little rougher in patches and along the foot of the guard rail
      const h = lawn ? (0.045 + 0.03 * r()) * (0.85 + 0.35 * patch) : (verge ? 0.05 + 0.04 * r() : cover === 1 ? 0.06 + 0.05 * r() : 0.08 + 0.07 * r()) * (0.7 + 0.75 * patch) * (1 + 0.25 * wood);
      // bunch grass stands taller away from the mown verge
      put(grass, x, y - 0.012, z, dx, dz, rot, 0.85 + r() * 0.5, verge ? h : h * (1 + (tone.tall - 1) * Math.min(1, patch * 1.6)));
      const dry = Math.min(1, Math.max(0, noise(x * 0.09 + 31, z * 0.09) * 1.5 - (lawn ? 0.8 : 0.45) + tone.dry + 0.45 * Math.min(1, Math.max(0, (y - 1350) / 450)) + (r() - 0.5) * 0.45)) * (1 - 0.5 * wood);
      const t = 0.8 + r() * 0.4;
      const [g, s2] = [tone.green, tone.straw];
      gc.push((g[0] + (s2[0] - g[0]) * dry) * t, (g[1] + (s2[1] - g[1]) * dry) * t, (g[2] + (s2[2] - g[2]) * dry) * t);
    }
    const add = (geo: THREE.BufferGeometry, mat: THREE.Material, m: number[], c: number[], reach: number, shadow: boolean) => {
      const n = m.length / 16;
      if (!n) return;
      const mesh = new THREE.InstancedMesh(geo, mat, n);
      mesh.instanceMatrix.array.set(m);
      mesh.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(c), 3);
      const mid = hs[(G * G) >> 1];
      mesh.boundingSphere = new THREE.Sphere(new THREE.Vector3(tile.cx, mid, tile.cz), TILE * 1.3 + 1);
      mesh.receiveShadow = true;
      mesh.castShadow = shadow;
      this.add(mesh);
      tile.meshes.push({ mesh, n, reach });
    };
    add(this.blade, this.bladeMat, grass, gc, 13, false);
    add(this.litter, this.litterMat, litter, lc, lawn ? 24 : 16, false);
    add(this.sapling, this.saplingMat, sap, sc, 60, false);
  }

  dispose() {
    for (const t of this.tiles.values()) for (const { mesh } of t.meshes) mesh.dispose();
    this.tiles.clear();
    for (const d of [this.blade, this.soft, this.litter, this.sapling, this.bladeMat, this.litterMat, this.saplingMat]) d.dispose();
  }
}
