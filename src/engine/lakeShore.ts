// The lake's edge along the road (biome.lakeShore): shingle, reed beds, timber jetties and moored boats on the waterline
// of the OSM outline. The sources show jetties and moored boats in the bays; where each one lies is an estimate.

import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { patchMaterial } from './atmosphere.ts';
import type { RouteIndex } from '../geo/route.ts';

export interface LakeShoreSite {
  index: RouteIndex;
  halfWidth: number;
  groundHeight: (x: number, z: number) => number;
  water: (x: number, z: number) => boolean;
  /** route metres with more boats (bathing places, landings) */
  moorings: number[];
}

const SEGMENT = 500;
const Y = new THREE.Vector3(0, 1, 0);

function reedGeometry(): THREE.BufferGeometry {
  const pos: number[] = [], col: number[] = [];
  let s = 7;
  const r = () => ((s = (s * 16807) % 2147483647) / 2147483647);
  for (let k = 0; k < 26; k++) {
    const x = (r() - 0.5) * 0.9, z = (r() - 0.5) * 0.9, h = 0.8 + r() * 0.8, a = r() * 6.283, w = 0.018;
    const lx = (r() - 0.5) * 0.35, lz = (r() - 0.5) * 0.35, px = Math.cos(a) * w, pz = Math.sin(a) * w;
    pos.push(x - px, 0, z - pz, x + px, 0, z + pz, x + lx, h, z + lz);
    // olive at the foot, straw at the tip (October)
    col.push(0.09, 0.1, 0.03, 0.09, 0.1, 0.03, 0.5, 0.36, 0.13);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(pos.map((_, i) => (i % 3 === 1 ? 1 : 0)), 3));
  return g;
}

function paint(g: THREE.BufferGeometry, hex: number): THREE.BufferGeometry {
  const c = new THREE.Color(hex), n = g.attributes.position.count;
  const col = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) col.set([c.r, c.g, c.b], i * 3);
  g.setAttribute('color', new THREE.BufferAttribute(col, 3));
  g.deleteAttribute('uv');
  return g.index ? g.toNonIndexed() : g;
}

const box = (w: number, h: number, d: number, x: number, y: number, z: number, hex: number) => paint(new THREE.BoxGeometry(w, h, d).translate(x, y, z), hex);

/** A grey boardwalk on posts from the shore (z = 0) out over the water (+z). */
function jettyGeometry(): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  for (let z = -1.2; z < 9; z += 0.34) parts.push(box(1.7, 0.08, 0.3, 0, 0.55, z, z % 1.02 < 0.34 ? 0x77706a : 0x8b847b));
  for (let z = 0.3; z < 9; z += 2.1) for (const x of [-0.8, 0.8]) parts.push(box(0.16, 1.6, 0.16, x, 0, z, 0x4a4038));
  return mergeGeometries(parts);
}

/** An open boat, 4 m, pointed bow (+z), flat stern; the sailing dinghy carries a bare mast and a furled boom. */
function boatGeometry(mast: boolean): THREE.BufferGeometry {
  const pos: number[] = [];
  // sections from stern to bow: z, half beam at the gunwale, keel depth
  const S: [number, number, number][] = [[-2, 0.55, -0.02], [-1, 0.78, -0.16], [0.3, 0.8, -0.18], [1.4, 0.5, -0.1], [2.15, 0, 0.22]];
  const ring = ([z, b, k]: [number, number, number]) => [[-b, 0.42, z], [-b * 0.8, 0.08, z], [0, k, z], [b * 0.8, 0.08, z], [b, 0.42, z]];
  for (let i = 0; i + 1 < S.length; i++) {
    const a = ring(S[i]), c = ring(S[i + 1]);
    for (let j = 0; j < 4; j++) pos.push(...a[j], ...c[j], ...c[j + 1], ...a[j], ...c[j + 1], ...a[j + 1]);
  }
  const stern = ring(S[0]);
  for (let j = 1; j < 4; j++) pos.push(...stern[0], ...stern[j], ...stern[j + 1]);
  const hull = new THREE.BufferGeometry();
  hull.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  hull.computeVertexNormals();
  const parts = [paint(hull, mast ? 0xe9e7e0 : 0x6b3f22), box(1.45, 0.05, 0.28, 0, 0.3, -0.9, 0x8a6236), box(1.45, 0.05, 0.28, 0, 0.3, 0.4, 0x8a6236)];
  if (mast) parts.push(box(1.1, 0.14, 1.5, 0, 0.36, 0.2, 0x2a4a72), box(0.09, 5.6, 0.09, 0, 3, 0.5, 0xc9ccd0), box(0.16, 0.16, 2.2, 0, 1.15, -0.55, 0xd8d4c8));
  return mergeGeometries(parts);
}

export class LakeShore extends THREE.Group {
  private disposables: { dispose(): void }[] = [];

  constructor(site: LakeShoreSite) {
    super();
    const { index, halfWidth, groundHeight, water, moorings } = site;
    const route = index.route;
    const mat = (side: THREE.Side) => patchMaterial(new THREE.MeshLambertMaterial({ vertexColors: true, side }), { key: 'lakeshore' });
    const painted = mat(THREE.DoubleSide);
    const stone = patchMaterial(new THREE.MeshLambertMaterial({ flatShading: true }), { key: 'shingle' });
    const geos = [reedGeometry(), paint(new THREE.IcosahedronGeometry(1, 0), 0xffffff), jettyGeometry(), boatGeometry(false), boatGeometry(true)];
    this.disposables.push(painted, stone, ...geos);
    const [reed, pebble, jetty, rowing, dinghy] = [0, 1, 2, 3, 4];
    const lists = new Map<string, { kind: number; m: THREE.Matrix4[]; tint: number[] }>();
    const put = (kind: number, s: number, at: THREE.Vector3, yaw: number, sx: number, sy = sx, sz = sx, shade = 1) => {
      const key = `${kind}:${Math.floor(s / SEGMENT)}`;
      let l = lists.get(key);
      if (!l) lists.set(key, (l = { kind, m: [], tint: [] }));
      l.m.push(new THREE.Matrix4().compose(at, new THREE.Quaternion().setFromAxisAngle(Y, yaw), new THREE.Vector3(sx, sy, sz)));
      l.tint.push(shade);
    };
    let seed = 1;
    const r = () => ((seed = (seed * 48271) % 2147483647) / 2147483647);
    // grid of what is already planted, so bends and the two sides never double up
    const done = new Set<string>();
    let lastJetty = -1e4;
    const every = Math.max(1, Math.round(2.5 / route.step));
    for (let i = 0; i < route.n; i += every) {
      const s = i * route.step, h = route.heading[i];
      for (const side of [-1, 1]) {
        const ox = Math.cos(h) * side, oz = Math.sin(h) * side;
        const at = (d: number) => [route.x[i] + ox * d, route.z[i] + oz * d] as const;
        let d = halfWidth + 1;
        while (d < 110 && !water(...at(d))) d += 2;
        if (d >= 110 || d <= halfWidth + 1) continue;
        // refine to the waterline
        let dry = d - 2;
        for (let k = 0; k < 4; k++) {
          const mid = (dry + d) / 2;
          if (water(...at(mid))) d = mid; else dry = mid;
        }
        const [x, z] = at(d);
        const cell = `${Math.round(x / 2)},${Math.round(z / 2)}`;
        if (done.has(cell) || index.nearest(x, z, halfWidth + 2).index >= 0) continue;
        done.add(cell);
        const level = groundHeight(...at(d + 3));
        if (!Number.isFinite(level)) continue;
        const out = Math.atan2(ox, oz);
        for (let k = 0; k < 16; k++) {
          const [px, pz] = [x - ox * (r() * 2.4 - 0.7) + Math.sin(h) * (r() - 0.5) * 3, z - oz * (r() * 2.4 - 0.7) - Math.cos(h) * (r() - 0.5) * 3];
          const size = 0.07 + r() * r() * 0.3;
          put(pebble, s, new THREE.Vector3(px, groundHeight(px, pz) + size * 0.2, pz), r() * 6.283, size * 1.3, size * 0.6, size, 0.6 + r() * 0.6);
        }
        // reed beds in patches
        if (Math.sin(s * 0.061 + side) + Math.sin(s * 0.023) > 0.35) {
          for (let k = 0; k < 4; k++) {
            const off = r() * 3.4 - 0.6, along = (r() - 0.5) * 3;
            const px = x + ox * off + Math.sin(h) * along, pz = z + oz * off - Math.cos(h) * along;
            put(reed, s, new THREE.Vector3(px, Math.min(groundHeight(px, pz), level + 0.3) - 0.05, pz), r() * 6.283, 0.8 + r() * 0.6, 0.7 + r() * 0.7, undefined, 0.8 + r() * 0.35);
          }
          continue;
        }
        const busy = moorings.some((m) => Math.abs(m - s) < 140);
        if (s - lastJetty > (busy ? 45 : 190) && d < 80 && water(...at(d + 9))) {
          lastJetty = s;
          put(jetty, s, new THREE.Vector3(x, level - 0.15, z), out, 1);
          const along = new THREE.Vector3(oz, 0, -ox);
          const boats = busy ? 4 : 1 + Math.floor(r() * 2);
          for (let k = 0; k < boats; k++) {
            const bow = k % 2 ? 1 : -1, reach = 3 + Math.floor(k / 2) * 3.4 + r();
            const p = new THREE.Vector3(x + ox * reach + along.x * bow * 2, level - 0.08, z + oz * reach + along.z * bow * 2);
            if (water(p.x, p.z)) put(r() < 0.55 ? dinghy : rowing, s, p, out + Math.PI + (r() - 0.5) * 0.25, 1);
          }
          // one riding at a buoy further out
          const far = new THREE.Vector3(x + ox * (24 + r() * 30), level - 0.08, z + oz * (24 + r() * 30));
          if (water(far.x, far.z)) put(dinghy, s, far, r() * 6.283, 1.25);
        }
      }
    }
    const colour = new THREE.Color();
    for (const { kind, m, tint } of lists.values()) {
      const mesh = new THREE.InstancedMesh(geos[kind], kind === pebble ? stone : painted, m.length);
      m.forEach((v, k) => {
        mesh.setMatrixAt(k, v);
        mesh.setColorAt(k, kind === pebble ? colour.setRGB(0.27 * tint[k], 0.26 * tint[k], 0.23 * tint[k]) : colour.setScalar(tint[k]));
      });
      mesh.computeBoundingSphere();
      mesh.castShadow = kind >= jetty;
      mesh.receiveShadow = true;
      this.add(mesh);
      this.disposables.push(mesh);
    }
  }

  dispose() {
    for (const d of this.disposables) d.dispose();
    this.clear();
  }
}
