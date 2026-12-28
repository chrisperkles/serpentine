// The Marktplatz in St. Wolfgang (biome.lakeChurches, over the biome.paved stretches): setts wall to wall, a fountain,
// benches, geranium tubs and people standing about. Where each thing stands is an estimate.

import { reachesRoad } from './Buildings.ts';
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { patchMaterial } from './atmosphere.ts';
import { PersonKit } from './People.ts';
import { disposeObject } from './dispose.ts';
import type { RouteIndex } from '../geo/route.ts';

export interface SquareSite {
  index: RouteIndex;
  heightAt: (x: number, z: number) => number;
  /** The drawn terrain mesh: the fine heights arrive after the square is laid out, so it is re-draped on it. */
  drawn: { drawnTile(x: number, z: number): object | null; drawnHeight(tile: object, x: number, z: number): number };
  /** half the asphalt width plus a margin, as Buildings gets it */
  clear: number;
  water: (x: number, z: number) => boolean;
  buildings: { ring: Float32Array }[];
  paved: [number, number][];
}

const CELL = 1.1, REACH = 17, ROAD = 3.4;
// quiet tones: a stronger spread read as a chequerboard
const TONES = [0x918b81, 0x8b857b, 0x969086, 0x8e887d].map((h) => new THREE.Color(h));

function inside(ring: Float32Array, x: number, z: number): boolean {
  let hit = false;
  for (let i = 0, j = ring.length - 2; i < ring.length; j = i, i += 2) {
    if (ring[i + 1] > z !== ring[j + 1] > z && x < ((ring[j] - ring[i]) * (z - ring[i + 1])) / (ring[j + 1] - ring[i + 1]) + ring[i]) hit = !hit;
  }
  return hit;
}

function paint(g: THREE.BufferGeometry, hex: number): THREE.BufferGeometry {
  const c = new THREE.Color(hex), n = g.attributes.position.count, col = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) col.set([c.r, c.g, c.b], i * 3);
  g.setAttribute('color', new THREE.BufferAttribute(col, 3));
  g.deleteAttribute('uv');
  return g.index ? g.toNonIndexed() : g;
}
const box = (w: number, h: number, d: number, x: number, y: number, z: number, hex: number) => paint(new THREE.BoxGeometry(w, h, d).translate(x, y, z), hex);
const drum = (r0: number, r1: number, h: number, y: number, hex: number, n = 8) => paint(new THREE.CylinderGeometry(r1, r0, h, n).translate(0, y + h / 2, 0), hex);

/** An eight-sided stone basin, water, a column with a bowl and a gilt knob. */
function fountain() {
  const rim = new THREE.LatheGeometry([[1.75, 0], [1.75, 0.75], [1.62, 0.85], [1.45, 0.78], [1.45, 0.3]].map(([x, y]) => new THREE.Vector2(x, y)), 8);
  return mergeGeometries([paint(rim, 0xb4aea2), drum(1.46, 1.46, 0.1, 0.55, 0x3d5f6c), drum(0.28, 0.2, 1.9, 0.3, 0xaaa498),
    drum(0.3, 0.65, 0.22, 2.05, 0xb4aea2), drum(0.1, 0.1, 0.5, 2.25, 0xaaa498), paint(new THREE.IcosahedronGeometry(0.17, 0).translate(0, 2.85, 0), 0xc9a23c)]);
}

/** A slatted bench facing +z. */
function bench() {
  const parts: THREE.BufferGeometry[] = [];
  for (const z of [-0.14, 0.02, 0.18]) parts.push(box(1.7, 0.05, 0.13, 0, 0.45, z, 0x8a5a32));
  for (const y of [0.66, 0.84]) parts.push(box(1.7, 0.13, 0.05, 0, y, -0.25, 0x8a5a32));
  for (const x of [-0.75, 0.75]) parts.push(box(0.07, 0.45, 0.45, x, 0.22, 0, 0x2c2e31), box(0.07, 0.5, 0.06, x, 0.68, -0.27, 0x2c2e31));
  return mergeGeometries(parts);
}

/** A wooden tub heaped with red geraniums. */
function tub() {
  const parts = [drum(0.3, 0.4, 0.55, 0, 0x6e4a2c)];
  let s = 5;
  const r = () => ((s = (s * 16807) % 2147483647) / 2147483647);
  for (let k = 0; k < 34; k++) {
    const a = r() * 6.283, d = Math.sqrt(r()) * 0.4, red = k % 5 < 3;
    parts.push(paint(new THREE.IcosahedronGeometry(red ? 0.09 : 0.11, 0).translate(Math.cos(a) * d, 0.62 + r() * 0.22 * (1 - d) + (red ? 0.08 : 0), Math.sin(a) * d), red ? 0xc4161c : 0x3f6a26));
  }
  return mergeGeometries(parts);
}

export class Square extends THREE.Group {
  private site: SquareSite;
  private cells: { x: number; z: number; tone: number }[] = [];
  private standing: { o: THREE.Object3D; lift: number }[] = [];
  private samples: [number, number][] = [];
  private drapedOn: (object | null)[] = [];
  private setts = new THREE.BufferGeometry();
  private turn = 0;

  constructor(site: SquareSite) {
    super();
    this.site = site;
    const { index, water, paved } = site;
    const route = index.route;
    const within = (s: number) => paved.some(([a, b]) => s >= a && s <= b);
    // the road through the square, its end loop included
    const line: [number, number][] = [];
    for (let i = 0; i < route.n; i++) if (within(i * route.step)) line.push([route.x[i], route.z[i]]);
    const t = paved.some(([, b]) => b >= (route.n - 1) * route.step - 5) ? route.turnEnd : null;
    if (t) for (let i = 0; i < t.loopN; i++) line.push([t.x[i], t.z[i]]);
    if (!line.length) return;
    const near = (x: number, z: number) => index.nearest(x, z, REACH + 4);
    // boxes first: the crossing test alone claimed long strips of open ground as built over
    // Buildings.ts leaves out houses whose footprint reaches the asphalt: that ground is open, so pave it
    const houses = site.buildings.filter((b) => !reachesRoad(b.ring, index, site.clear)).map((b) => {
      const x = [...b.ring].filter((_, i) => !(i & 1)), z = [...b.ring].filter((_, i) => i & 1);
      return { ring: b.ring, x0: Math.min(...x), x1: Math.max(...x), z0: Math.min(...z), z1: Math.max(...z) };
    });
    const built = (x: number, z: number) => houses.some((h) => x >= h.x0 && x <= h.x1 && z >= h.z0 && z <= h.z1 && inside(h.ring, x, z));
    const onSquare = (x: number, z: number) => {
      const n = near(x, z);
      return n.index >= 0 && n.dist > ROAD && n.dist < REACH && (n.turn || within(n.f * route.step)) && !water(x, z) && !built(x, z);
    };

    const xs = line.map((p) => p[0]), zs = line.map((p) => p[1]);
    const x0 = Math.min(...xs) - REACH, x1 = Math.max(...xs) + REACH, z0 = Math.min(...zs) - REACH, z1 = Math.max(...zs) + REACH;
    const free: [number, number][] = [];
    const nx = Math.ceil((x1 - x0) / CELL), nz = Math.ceil((z1 - z0) / CELL);
    for (let i = 0; i < nx; i++) for (let j = 0; j < nz; j++) {
      const x = x0 + i * CELL, z = z0 + j * CELL;
      if (!onSquare(x + CELL / 2, z + CELL / 2)) continue;
      // rows of setts, offset in bond
      this.cells.push({ x, z, tone: (i * 7 + j * 13 + ((i * j) % 5)) % TONES.length });
      free.push([x + CELL / 2, z + CELL / 2]);
    }
    for (let i = 0; i < line.length; i += 12) this.samples.push(line[i]);
    const mat = patchMaterial(new THREE.MeshLambertMaterial({ vertexColors: true }), { key: 'square' });
    const floor = new THREE.Mesh(this.setts, mat);
    floor.receiveShadow = true;
    floor.frustumCulled = false;
    this.add(floor);

    let seed = 11;
    const r = () => ((seed = (seed * 48271) % 2147483647) / 2147483647);
    const taken: [number, number, number][] = [];
    // a spot on the setts with `clear` metres of paving round it, between lo and hi metres from the road
    const spot = (lo: number, hi: number, clear: number): [number, number] | null => {
      for (let k = 0; k < 400 && free.length; k++) {
        const [x, z] = free[Math.floor(r() * free.length)];
        const d = near(x, z).dist;
        if (d < lo || d > hi || taken.some(([a, b, c]) => Math.hypot(a - x, b - z) < c + clear)) continue;
        if (![[1, 0], [-1, 0], [0, 1], [0, -1]].every(([a, b]) => onSquare(x + a * clear, z + b * clear))) continue;
        taken.push([x, z, clear]);
        return [x, z];
      }
      return null;
    };
    // yaw that turns +z towards the road
    const toRoad = (x: number, z: number) => {
      const i = near(x, z);
      const p = line.reduce((best, q) => (Math.hypot(q[0] - x, q[1] - z) < Math.hypot(best[0] - x, best[1] - z) ? q : best), line[0]);
      return i.index < 0 ? 0 : Math.atan2(p[0] - x, p[1] - z);
    };
    const place = (geo: THREE.BufferGeometry, n: number, lo: number, hi: number, clear: number) => {
      for (let k = 0; k < n; k++) {
        const at = spot(lo, hi, clear);
        if (!at) continue;
        const m = new THREE.Mesh(geo, mat);
        m.position.set(at[0], 0, at[1]);
        this.standing.push({ o: m, lift: 0.05 });
        m.rotation.y = toRoad(at[0], at[1]);
        m.castShadow = m.receiveShadow = true;
        this.add(m);
      }
    };
    place(fountain(), 1, 6, 12, 2.4);
    place(bench(), 10, 4.6, 11, 1.2);
    place(tub(), 26, 4.2, 9, 0.6);

    const kit = PersonKit.forPark();
    for (let k = 0; k < 16; k++) {
      const at = spot(4.4, 12, 1);
      if (!at) continue;
      const n = 1 + Math.floor(r() * 2.6), a0 = r() * 6.283;
      for (let i = 0; i < n; i++) {
        const p = kit.standing(kit.look('walk', r), 0.93 + r() * 0.1);
        const a = a0 + (i / n) * 6.283, rad = n === 1 ? 0 : 0.6;
        const x = at[0] + Math.cos(a) * rad, z = at[1] + Math.sin(a) * rad;
        p.position.set(x, 0, z);
        this.standing.push({ o: p, lift: 0.07 });
        p.rotation.y = n === 1 ? r() * 6.283 : Math.atan2(Math.cos(a), Math.sin(a)) + (r() - 0.5) * 0.6;
        this.add(p);
      }
    }
  }

  /** Lay everything on the ground as it is drawn now; again whenever finer terrain has come in. */
  update() {
    if (this.turn++ % 30) return;
    const { drawn, heightAt } = this.site;
    const under = this.samples.map(([x, z]) => drawn.drawnTile(x, z));
    if (this.drapedOn.length && under.every((t, i) => t === this.drapedOn[i])) return;
    this.drapedOn = under;
    const known = new Map<string, number>();
    const height = (x: number, z: number) => {
      const key = `${x.toFixed(1)},${z.toFixed(1)}`;
      let h = known.get(key);
      if (h === undefined) {
        const t = drawn.drawnTile(x, z);
        h = t ? drawn.drawnHeight(t, x, z) : heightAt(x, z);
        known.set(key, h);
      }
      return h;
    };
    const pos: number[] = [], col: number[] = [];
    for (const { x, z, tone } of this.cells) {
      const q = [[x, z], [x, z + CELL], [x + CELL, z + CELL], [x + CELL, z]].map(([a, b]) => [a, height(a, b) + 0.07, b]);
      if (q.some((p) => !Number.isFinite(p[1]))) continue;
      const c = TONES[tone];
      for (const k of [0, 1, 2, 0, 2, 3]) { pos.push(...q[k]); col.push(c.r, c.g, c.b); }
    }
    this.setts.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    this.setts.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
    this.setts.computeVertexNormals();
    for (const { o, lift } of this.standing) {
      const h = height(o.position.x, o.position.z);
      o.visible = Number.isFinite(h);
      if (o.visible) o.position.y = h + lift;
    }
  }

  dispose() {
    disposeObject(this);
    this.clear();
  }
}
