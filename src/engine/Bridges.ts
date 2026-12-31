// Bridge geometry (docs/bridges.md). Route bridges (route.bridges) are decks the road rides on: a slab with the
// profile geo/bridges.ts gave the road, parapets or railings, piers or arches down to the water or the valley floor,
// abutments and wing walls where it meets the banks. Overpasses (route.overpasses) are other bridges crossing over the
// road: a concrete or steel deck on piers either side of the carriageway, or a brick viaduct with an arch over it.
// The terrain under a route bridge keeps its natural shape (Terrain.flatten), so the river continues below the deck.
// Everything is merged into a handful of meshes (one per material) built once from vertex-coloured quads.

import * as THREE from 'three';
import { pointAt, type Route, type RoutePoint } from '../geo/route.ts';
import type { Overpass, RouteBridge } from '../geo/bridges.ts';
import { patchMaterial } from './atmosphere.ts';
import type { Biome } from './biome.ts';
import { londonViaduct } from './londonViaduct.ts';
import { markShared, WorldGroup } from './dispose.ts';
import { Frame, towerBridge, triumphalGate } from './londonBridges.ts';

type V3 = [number, number, number];
type RGB = [number, number, number];

const col = (hex: string): RGB => {
  const c = new THREE.Color(hex);
  return [c.r, c.g, c.b];
};

const PALETTE = {
  deck: col('#8d8f8c'),
  under: col('#7b7d7a'),
  asphalt: col('#2c2d2f'),
  pave: col('#9a9a95'),
  concrete: col('#a4a5a1'),
  stone: col('#b3a78f'),
  stoneDark: col('#8d8473'),
  brick: col('#8e4a3a'),
  brickYellow: col('#a9895b'),
  stock: col('#97805a'),
  coping: col('#9a9384'),
  steel: col('#4b5258'),
  earth: col('#4f5c36'),
  ballast: col('#6c675f'),
  line: col('#d8d8d2'),
  wire: col('#6d7378'),
  rail: col('#5a4a3f'),
};

/** Metres of texture per repeat (u, v) for each material. */
const TILE: Record<string, [number, number]> = { concrete: [3, 3], brick: [0.9, 0.6], stone: [1.8, 0.9] };

type Kind = 'concrete' | 'brick' | 'stone' | 'steel' | 'earth';

/** Vertex-coloured quads in one buffer; normals come from the winding, the material is double-sided. */
class Quads {
  pos: number[] = [];
  nor: number[] = [];
  col: number[] = [];
  uv: number[] = [];
  private tile: [number, number];
  constructor(tile: [number, number]) {
    this.tile = tile;
  }

  quad(a: V3, b: V3, c: V3, d: V3, color: RGB, jitter = 0.06) {
    const ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2];
    const vx = d[0] - a[0], vy = d[1] - a[1], vz = d[2] - a[2];
    let nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
    const l = Math.hypot(nx, ny, nz);
    if (l < 1e-7) return;
    nx /= l; ny /= l; nz /= l;
    const h = Math.sin((a[0] + c[0]) * 12.9898 + (a[2] + c[2]) * 78.233 + (a[1] + c[1]) * 37.719) * 43758.5453;
    const k = 1 + (h - Math.floor(h) - 0.5) * 2 * jitter;
    const flat = Math.abs(ny) > 0.6;
    // horizontal tangent of a wall, so brick courses run level along it
    const tx = -nz, tz = nx;
    for (const p of [a, b, c, a, c, d]) {
      this.pos.push(p[0], p[1], p[2]);
      this.nor.push(nx, ny, nz);
      this.col.push(color[0] * k, color[1] * k, color[2] * k);
      this.uv.push(
        (flat ? p[0] : p[0] * tx + p[2] * tz) / this.tile[0],
        (flat ? p[2] : p[1]) / this.tile[1],
      );
    }
  }

  /** An axis-aligned-in-its-own-frame box: centre (x, z), forward/right unit vectors, half sizes, y from y0 to y1. */
  box(x: number, z: number, fx: number, fz: number, hl: number, hw: number, y0: number, y1: number, color: RGB, topColor?: RGB) {
    const rx = -fz, rz = fx;
    const P = (l: number, w: number, y: number): V3 => [x + fx * l + rx * w, y, z + fz * l + rz * w];
    this.quad(P(-hl, -hw, y1), P(hl, -hw, y1), P(hl, hw, y1), P(-hl, hw, y1), topColor ?? color);
    this.quad(P(-hl, -hw, y0), P(-hl, hw, y0), P(hl, hw, y0), P(hl, -hw, y0), color);
    this.quad(P(-hl, -hw, y0), P(hl, -hw, y0), P(hl, -hw, y1), P(-hl, -hw, y1), color);
    this.quad(P(hl, hw, y0), P(-hl, hw, y0), P(-hl, hw, y1), P(hl, hw, y1), color);
    this.quad(P(hl, -hw, y0), P(hl, hw, y0), P(hl, hw, y1), P(hl, -hw, y1), color);
    this.quad(P(-hl, hw, y0), P(-hl, -hw, y0), P(-hl, -hw, y1), P(-hl, hw, y1), color);
  }

  get empty() {
    return this.pos.length === 0;
  }

  geometry(): THREE.BufferGeometry {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.pos, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(this.nor, 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute(this.col, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(this.uv, 2));
    g.computeBoundingSphere();
    return g;
  }
}

// ---------------------------------------------------------------------------------------------------------------------
// materials: one per kind, textures made once and kept for the session

const textures = new Map<string, THREE.Texture>();

function canvasTexture(name: string, size: [number, number], draw: (g: CanvasRenderingContext2D, w: number, h: number) => void): THREE.Texture {
  let t = textures.get(name);
  if (t) return t;
  const c = document.createElement('canvas');
  [c.width, c.height] = size;
  draw(c.getContext('2d')!, c.width, c.height);
  t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.anisotropy = 8;
  markShared(t);
  textures.set(name, t);
  return t;
}

function rnd(seed: number) {
  const s = Math.sin(seed * 127.1) * 43758.5453;
  return s - Math.floor(s);
}

/** Courses of bricks (0.225 x 0.075 m) in running bond; the vertex colour tints them. */
function brickTexture() {
  return canvasTexture('brick', [256, 256], (g, w, h) => {
    g.fillStyle = '#9d9a92';
    g.fillRect(0, 0, w, h);
    const rows = 8, cols = 4;
    const bh = h / rows, bw = w / cols;
    for (let r = 0; r < rows; r++) {
      for (let c = 0; c <= cols; c++) {
        const x = c * bw + (r % 2 ? bw / 2 : 0) - bw / 2 * 0;
        const v = 0.72 + rnd(r * 17 + c * 5 + 1) * 0.28;
        const warm = rnd(r * 3 + c * 11);
        g.fillStyle = `rgb(${Math.round(255 * v)},${Math.round(236 * v - warm * 14)},${Math.round(226 * v - warm * 16)})`;
        g.fillRect(x + 2, r * bh + 2, bw - 4, bh - 4);
      }
    }
  });
}

/** Ashlar: two courses of dressed blocks with fine joints. */
function stoneTexture() {
  return canvasTexture('stone', [256, 128], (g, w, h) => {
    g.fillStyle = '#85827b';
    g.fillRect(0, 0, w, h);
    for (let r = 0; r < 2; r++) {
      const n = r ? 3 : 2;
      for (let c = 0; c <= n; c++) {
        const bw = w / n;
        const x = c * bw + (r ? -bw / 2 : 0);
        const v = 0.8 + rnd(r * 9 + c * 4 + 2) * 0.2;
        g.fillStyle = `rgb(${Math.round(255 * v)},${Math.round(252 * v)},${Math.round(246 * v)})`;
        g.fillRect(x + 1.5, r * (h / 2) + 1.5, bw - 3, h / 2 - 3);
      }
    }
  });
}

/** Cast concrete: soft blotches and shuttering lines, nearly uniform. */
function concreteTexture() {
  return canvasTexture('concrete', [256, 256], (g, w, h) => {
    g.fillStyle = '#d9d9d6';
    g.fillRect(0, 0, w, h);
    for (let i = 0; i < 160; i++) {
      const v = 190 + Math.round(rnd(i) * 56);
      g.fillStyle = `rgba(${v},${v},${v - 4},0.25)`;
      g.beginPath();
      g.arc(rnd(i * 3 + 1) * w, rnd(i * 7 + 2) * h, 6 + rnd(i * 5) * 26, 0, Math.PI * 2);
      g.fill();
    }
    g.strokeStyle = 'rgba(90,90,90,0.18)';
    g.lineWidth = 1;
    for (const y of [0, h / 2]) {
      g.beginPath();
      g.moveTo(0, y + 0.5);
      g.lineTo(w, y + 0.5);
      g.stroke();
    }
  });
}

function material(kind: Kind): THREE.Material {
  const mat = new THREE.MeshStandardMaterial({
    vertexColors: true,
    roughness: kind === 'steel' ? 0.45 : kind === 'earth' ? 1 : 0.93,
    metalness: kind === 'steel' ? 0.55 : 0,
    side: THREE.DoubleSide,
    map: kind === 'brick' ? brickTexture() : kind === 'stone' ? stoneTexture() : kind === 'concrete' ? concreteTexture() : null,
  });
  return patchMaterial(mat, { key: `bridge:${kind}` });
}

// ---------------------------------------------------------------------------------------------------------------------

interface Station {
  s: number;
  x: number;
  z: number;
  /** Top of the deck (walking surface). */
  y: number;
  fx: number;
  fz: number;
  /** Underside of the body. */
  yb: number;
  /** Below this height the faces are pier colour (arches). */
  split: number;
  /** The body stands on the ground (abutment, embankment, a viaduct's wall): faces go down to yb. */
  solid: boolean;
  /** An earth slope falls from the deck edge to the ground beside it (abutments and approach embankments). */
  batter?: boolean;
}

const inRanges = (s: number, r?: [number, number][]) => !!r?.some(([a, b]) => s >= a && s <= b);

export class Bridges extends WorldGroup {
  private q: Record<Kind, Quads> = {
    concrete: new Quads(TILE.concrete),
    brick: new Quads(TILE.brick),
    stone: new Quads(TILE.stone),
    steel: new Quads([1, 1]),
    earth: new Quads([1, 1]),
  };
  private lamps: V3[] = [];
  private lampDirs: number[] = [];
  private tmp: Partial<RoutePoint> = {};
  private deckExtra: number;
  private london: boolean;
  private route: Route;
  private hw: number;
  private groundAt: (x: number, z: number) => number;
  private rawAt: (x: number, z: number) => number;

  /**
   * `groundAt` is the rendered ground (road cuts included), `rawAt` the natural terrain under a span, NaN where it is
   * not loaded. Both are looked up once, here.
   */
  constructor(
    route: Route,
    hw: number,
    groundAt: (x: number, z: number) => number,
    rawAt: (x: number, z: number) => number,
    biome: Biome,
  ) {
    super();
    this.route = route;
    this.hw = hw;
    this.groundAt = groundAt;
    this.rawAt = rawAt;
    this.london = biome.id === 'london';
    this.deckExtra = biome.streets ? 2.2 : biome.suburb || biome.lawn ? 1.6 : 1.0;
    for (const b of route.bridges) this.routeBridge(b);
    // a route that passes under the same bridge twice (out and back) gets one deck, not two on top of each other
    const seen = new Set<string>();
    for (const o of route.overpasses) {
      const sig = o.ways.length ? [...o.ways].sort().join(',') : '';
      if (sig && seen.has(sig)) continue;
      if (sig) seen.add(sig);
      this.overpass(o);
    }
    for (const k of Object.keys(this.q) as Kind[]) {
      const quads = this.q[k];
      if (quads.empty) continue;
      const mesh = new THREE.Mesh(quads.geometry(), material(k));
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      this.add(mesh);
    }
    if (this.lamps.length) this.add(this.lampMesh());
  }

  /** Deck half width of a route bridge. */
  deckHalf(b: RouteBridge): number {
    return b.halfWidth ?? this.hw + this.deckExtra;
  }

  private floor(x: number, z: number, rx: number, rz: number, hw: number, fallback: number): number {
    let f = Infinity;
    for (const w of [-hw, 0, hw]) {
      const h = this.rawAt(x + rx * w, z + rz * w);
      if (Number.isFinite(h)) f = Math.min(f, h);
    }
    return Number.isFinite(f) ? f - 0.7 : fallback;
  }

  // ------------------------------------------------------------------------------------------------ route bridges

  private routeBridge(b: RouteBridge) {
    const { route } = this;
    const hw = this.deckHalf(b);
    const L = b.b - b.a;
    const step = b.style === 'arch' ? 1 : 2;
    const n = Math.max(2, Math.ceil(L / step));
    const stations: Station[] = [];
    const tops: number[] = [];
    for (let k = 0; k <= n; k++) {
      const s = b.a + (L * k) / n;
      const p = pointAt(route, s, this.tmp);
      const fx = Math.sin(p.heading), fz = -Math.cos(p.heading);
      const y = p.ele - 0.05;
      const f = this.floor(p.x, p.z, -fz, fx, hw, y - 8);
      tops.push(f);
      stations.push({ s, x: p.x, z: p.z, y, fx, fz, yb: y - 0.6, split: -1e9, solid: false });
    }
    const thick = Math.min(2.2, Math.max(0.9, 0.8 + L * 0.012));
    const abut = Math.min(3, L / 4);
    const skipDeck = b.without.deck;
    // body profile
    if (b.style === 'arch') this.archProfile(b, stations, tops, abut);
    else {
      const spans = b.style === 'girder' && b.piers ? Math.max(1, Math.round(L / 34)) : 1;
      for (let k = 0; k < stations.length; k++) {
        const st = stations[k];
        st.yb = st.y - (b.style === 'plain' ? 0.6 : thick);
        if (st.s - b.a < abut || b.b - st.s < abut) {
          st.yb = Math.min(tops[k], st.yb);
          st.solid = true;
        }
      }
      if (spans > 1) this.piers(b, spans, hw, thick);
    }
    const kind: Kind = b.style === 'arch' ? 'stone' : 'concrete';
    const body = b.colour ? col(b.colour) : b.style === 'arch' ? PALETTE.stone : PALETTE.deck;
    const pier = b.pierColour ? col(b.pierColour) : b.style === 'arch' ? PALETTE.stoneDark : PALETTE.concrete;
    const live = stations.filter((st) => !inRanges(st.s, skipDeck));
    // contiguous runs between the ranges that are left out
    let run: Station[] = [];
    const runs: Station[][] = [];
    for (const st of stations) {
      if (inRanges(st.s, skipDeck)) {
        if (run.length > 1) runs.push(run);
        run = [];
      } else run.push(st);
    }
    if (run.length > 1) runs.push(run);
    if (!live.length) return;
    for (const r of runs) {
      this.sweep(this.q[kind], r, hw, { top: this.deckTop(b, hw), body, under: PALETTE.under, pier, batter: false });
    }
    // wing walls hold the approach fill back at both ends
    for (const end of [-1, 1] as const) {
      for (const side of [-1, 1] as const) {
        for (let d = 0; d < 8; d += 2) {
          const p = pointAt(route, end < 0 ? b.a - d : b.b + d, this.tmp);
          const fx = Math.sin(p.heading), fz = -Math.cos(p.heading);
          const ox = -fz * side * (hw - 0.3), oz = fx * side * (hw - 0.3);
          const g = this.groundAt(p.x + ox, p.z + oz);
          const top = p.ele - 0.05;
          if (!Number.isFinite(g) || g > top - 0.3) continue;
          this.q[kind].box(p.x + ox, p.z + oz, fx, fz, 1.05, 0.3, g - 0.4, top, body);
        }
      }
    }
    this.parapets(b, stations, hw, body);
    if (b.lamps) this.addLamps(b, stations, hw);
    if (b.landmark === 'tower' && b.towers?.length === 2) {
      // Tower Bridge: the deck above is the roadway; towers, walkways and chains are drawn round it
      const at = (s: number) => {
        const p = pointAt(route, s, this.tmp);
        return { f: new Frame(p.x, p.z, Math.sin(p.heading), -Math.cos(p.heading)), y: p.ele - 0.05 };
      };
      towerBridge({ stone: this.q.stone, steel: this.q.steel, concrete: this.q.concrete }, {
        at, a: b.a, b: b.b, towers: [b.towers[0], b.towers[1]], waterY: b.floor, half: hw, height: b.height, groundAt: this.groundAt,
      });
    }
  }

  /** Strips of the walking surface across the deck: pavement, asphalt, pavement. */
  private deckTop(b: RouteBridge, hw: number): { x0: number; x1: number; color: RGB }[] {
    const walk = Math.min(1.6, Math.max(0.35, hw - this.hw - 0.2));
    const top = b.colour && b.style === 'plain' ? col(b.colour) : PALETTE.pave;
    return [
      { x0: -hw, x1: -hw + walk + 0.6, color: top },
      { x0: -hw + walk + 0.6, x1: hw - walk - 0.6, color: PALETTE.pave },
      { x0: hw - walk - 0.6, x1: hw, color: top },
    ];
  }

  /** Segmental arches between piers: the body's underside follows them, the piers stand on the ground. */
  private archProfile(b: RouteBridge, st: Station[], floors: number[], abut: number) {
    const L = b.b - b.a;
    const spans = b.spans ?? Math.max(1, Math.round(L / 34));
    const pitch = L / spans;
    const pw = Math.min(4.5, Math.max(1.8, pitch * 0.13));
    const crownThick = 1.0;
    for (let k = 0; k < st.length; k++) {
      const s = st[k];
      const u = s.s - b.a;
      const j = Math.min(spans - 1, Math.floor(u / pitch));
      const c0 = j * pitch + pw / 2, c1 = (j + 1) * pitch - pw / 2;
      const ell = c1 - c0;
      const floor = floors[k];
      const crown = s.y - crownThick;
      // lowest ground under this opening sets how low the arch can spring
      let low = Infinity;
      for (let m = 0; m < st.length; m++) if (st[m].s - b.a >= c0 && st[m].s - b.a <= c1) low = Math.min(low, floors[m]);
      const water = Number.isFinite(low) ? low + 0.9 : crown - 3;
      let rise = Math.min(ell * 0.2, crown - water);
      if (!(rise > 0.4)) rise = 0.4;
      const spring = crown - rise;
      s.split = spring + 0.1;
      if (u <= abut || L - u <= abut || u < c0 || u > c1 || ell < 3) {
        s.yb = Math.min(s.y - 0.9, floor);
        s.solid = true;
        continue;
      }
      // circle through the chord ends with the given rise
      const R = (ell * ell / 4 + rise * rise) / (2 * rise);
      const x = u - (c0 + c1) / 2;
      const yArch = spring + Math.sqrt(Math.max(0, R * R - x * x)) - (R - rise);
      s.yb = Math.min(Math.max(yArch, floor), s.y - 0.5);
    }
  }

  /** Crossbeams and columns under a girder deck. */
  private piers(b: RouteBridge, spans: number, hw: number, thick: number) {
    const L = b.b - b.a;
    for (let k = 1; k < spans; k++) {
      const s = b.a + (L * k) / spans;
      if (inRanges(s, b.without.piers)) continue;
      const p = pointAt(this.route, s, this.tmp);
      const fx = Math.sin(p.heading), fz = -Math.cos(p.heading);
      const y = p.ele - 0.05 - thick;
      const cols = hw > 7 ? 3 : 2;
      const span = hw * 0.62;
      this.q.concrete.box(p.x, p.z, fx, fz, 1.2, hw - 0.5, y - 1.2, y, b.pierColour ? col(b.pierColour) : PALETTE.concrete);
      for (let c = 0; c < cols; c++) {
        const lat = -span + (2 * span * c) / (cols - 1);
        const cx = p.x - fz * lat, cz = p.z + fx * lat;
        const g = this.floor(cx, cz, 0, 0, 0, y - 8);
        this.q.concrete.box(cx, cz, fx, fz, 0.8, 0.65, g, y - 1.2, b.pierColour ? col(b.pierColour) : PALETTE.concrete);
      }
    }
  }

  private parapets(b: RouteBridge, st: Station[], hw: number, body: RGB) {
    const solid = b.style !== 'girder';
    const colour = b.railColour ? col(b.railColour) : solid ? (b.colour ? body : PALETTE.stone) : PALETTE.steel;
    const q = solid ? this.q[b.style === 'arch' ? 'stone' : 'concrete'] : this.q.steel;
    const h = b.style === 'plain' ? 0.95 : 1.1;
    for (const side of [-1, 1] as const) {
      let last: Station | null = null;
      let nextPost = 0;
      for (const s of st) {
        if (inRanges(s.s, b.without.parapets)) {
          last = null;
          continue;
        }
        const rx = -s.fz, rz = s.fx;
        const lat = side * (hw - 0.22);
        const px = s.x + rx * lat, pz = s.z + rz * lat;
        if (last) {
          const lx = last.x + -last.fz * lat, lz = last.z + last.fx * lat;
          const mx = (px + lx) / 2, mz = (pz + lz) / 2;
          const len = Math.hypot(px - lx, pz - lz);
          if (len > 1e-3) {
            const fx = (px - lx) / len, fz = (pz - lz) / len;
            const y0 = (last.y + s.y) / 2;
            if (b.name === 'Westminster Bridge') {
              // green cast iron, pierced: a stone plinth, slim uprights and a broad rail, not a solid green wall
              q.box(mx, mz, fx, fz, len / 2 + 0.02, 0.26, y0, y0 + 0.28, PALETTE.stone);
              for (const k of [-0.375, -0.125, 0.125, 0.375]) q.box(mx + fx * len * k, mz + fz * len * k, fx, fz, 0.035, 0.07, y0 + 0.28, y0 + h - 0.12, colour);
              q.box(mx, mz, fx, fz, len / 2 + 0.02, 0.09, y0 + 0.62, y0 + 0.7, colour);
              q.box(mx, mz, fx, fz, len / 2 + 0.02, 0.2, y0 + h - 0.12, y0 + h, colour);
            } else if (solid && b.balustrade) {
              // a stone balustrade: plinth, square balusters two to a metre, a deep coping on top
              q.box(mx, mz, fx, fz, len / 2 + 0.02, 0.25, y0, y0 + 0.42, colour);
              for (const k of [-0.25, 0.25]) q.box(mx + fx * len * k, mz + fz * len * k, fx, fz, 0.09, 0.09, y0 + 0.42, y0 + h - 0.2, colour);
              q.box(mx, mz, fx, fz, len / 2 + 0.02, 0.3, y0 + h - 0.2, y0 + h, colour, PALETTE.concrete);
            } else if (solid) {
              q.box(mx, mz, fx, fz, len / 2 + 0.02, 0.21, y0, y0 + h - 0.12, colour);
              q.box(mx, mz, fx, fz, len / 2 + 0.02, 0.3, y0 + h - 0.12, y0 + h, colour, PALETTE.concrete);
            } else {
              q.box(mx, mz, fx, fz, len / 2 + 0.02, 0.14, y0, y0 + 0.3, PALETTE.concrete);
              q.box(mx, mz, fx, fz, len / 2 + 0.02, 0.045, y0 + h - 0.1, y0 + h, colour);
              q.box(mx, mz, fx, fz, len / 2 + 0.02, 0.035, y0 + 0.62, y0 + 0.69, colour);
              q.box(mx, mz, fx, fz, len / 2 + 0.02, 0.03, y0 + 0.32, y0 + 0.37, colour);
              if (s.s >= nextPost) {
                q.box(px, pz, fx, fz, 0.045, 0.06, y0, y0 + h, colour);
                nextPost = s.s + 2;
              }
            }
          }
        }
        last = s;
      }
    }
  }

  // --------------------------------------------------------------------------------------------------------- lamps

  private addLamps(b: RouteBridge, st: Station[], hw: number) {
    let next = b.a + 6;
    for (const s of st) {
      if (s.s < next || s.s > b.b - 3 || inRanges(s.s, b.without.lamps)) continue;
      next = s.s + 22;
      const lat = hw - 0.3;
      for (const side of [-1, 1]) {
        this.lamps.push([s.x - s.fz * lat * side, s.y, s.z + s.fx * lat * side]);
        this.lampDirs.push(0);
      }
    }
  }

  private lampMesh(): THREE.Object3D {
    const parts: THREE.BufferGeometry[] = [];
    const paint = (g: THREE.BufferGeometry, c: RGB) => {
      const geo = g.index ? g.toNonIndexed() : g;
      const n = geo.getAttribute('position').count;
      const colors = new Float32Array(n * 3);
      for (let i = 0; i < n; i++) colors.set(c, i * 3);
      geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
      geo.deleteAttribute('uv');
      parts.push(geo);
    };
    const iron: RGB = col('#2f3b34');
    paint(new THREE.CylinderGeometry(0.16, 0.22, 0.9, 8).translate(0, 0.45, 0), iron);
    paint(new THREE.CylinderGeometry(0.07, 0.1, 3.4, 8).translate(0, 2.4, 0), iron);
    paint(new THREE.CylinderGeometry(0.13, 0.07, 0.3, 8).translate(0, 4.2, 0), iron);
    paint(new THREE.SphereGeometry(0.26, 10, 8).scale(1, 1.15, 1).translate(0, 4.55, 0), col('#f1e8c9'));
    paint(new THREE.ConeGeometry(0.28, 0.25, 8).translate(0, 4.95, 0), iron);
    let total = 0;
    for (const g of parts) total += g.getAttribute('position').count;
    const pos = new Float32Array(total * 3), nor = new Float32Array(total * 3), colr = new Float32Array(total * 3);
    let o = 0;
    for (const g of parts) {
      pos.set(g.getAttribute('position').array as Float32Array, o * 3);
      nor.set(g.getAttribute('normal').array as Float32Array, o * 3);
      colr.set(g.getAttribute('color').array as Float32Array, o * 3);
      o += g.getAttribute('position').count;
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    geo.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
    geo.setAttribute('color', new THREE.BufferAttribute(colr, 3));
    const mat = patchMaterial(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.55, metalness: 0.5 }), { key: 'bridge:lamp' });
    const mesh = new THREE.InstancedMesh(geo, mat, this.lamps.length);
    const m = new THREE.Matrix4();
    const q = new THREE.Quaternion();
    const up = new THREE.Vector3(0, 1, 0);
    this.lamps.forEach((p, i) => {
      m.compose(new THREE.Vector3(...p), q.setFromAxisAngle(up, this.lampDirs[i]), new THREE.Vector3(1, 1, 1));
      mesh.setMatrixAt(i, m);
    });
    mesh.castShadow = true;
    mesh.computeBoundingSphere();
    return mesh;
  }

  // --------------------------------------------------------------------------------------------------- the sweep

  /**
   * Body of a deck along a run of stations: walking surface in strips, underside, both faces (pier colour below
   * `split`), and where a station is solid the faces go down to the ground with a batter slope beside them.
   */
  private sweep(
    q: Quads, st: Station[], hw: number,
    o: { top: { x0: number; x1: number; color: RGB }[]; body: RGB; under: RGB; pier: RGB; batter: boolean },
  ) {
    const P = (s: Station, lat: number, y: number): V3 => [s.x - s.fz * lat, y, s.z + s.fx * lat];
    for (let i = 0; i + 1 < st.length; i++) {
      const a = st[i], b = st[i + 1];
      for (const t of o.top) q.quad(P(a, t.x0, a.y), P(b, t.x0, b.y), P(b, t.x1, b.y), P(a, t.x1, a.y), t.color, 0.03);
      q.quad(P(a, -hw, a.yb), P(a, hw, a.yb), P(b, hw, b.yb), P(b, -hw, b.yb), o.under);
      for (const side of [-1, 1] as const) {
        const lat = side * hw;
        const sa = Math.min(Math.max(a.split, a.yb), a.y), sb = Math.min(Math.max(b.split, b.yb), b.y);
        // below the split: pier colour; above: the body
        if (sa > a.yb + 0.01 || sb > b.yb + 0.01) q.quad(P(a, lat, a.yb), P(b, lat, b.yb), P(b, lat, sb), P(a, lat, sa), o.pier);
        q.quad(P(a, lat, sa), P(b, lat, sb), P(b, lat, b.y), P(a, lat, a.y), o.body);
        if (o.batter && !this.london && a.batter && b.batter) {
          // earth slope from the deck edge down to the ground, 1:1.6
          const edge = (s: Station) => {
            const ex = P(s, lat, 0);
            let g = this.groundAt(ex[0], ex[2]);
            if (!Number.isFinite(g)) g = s.yb;
            const drop = Math.max(0, s.y - g);
            const tx = ex[0] + (-s.fz * side) * drop * 1.6, tz = ex[2] + (s.fx * side) * drop * 1.6;
            const g2 = this.groundAt(tx, tz);
            const drop2 = Number.isFinite(g2) ? Math.max(0, s.y - g2) : drop;
            return [ex[0] + (-s.fz * side) * drop2 * 1.6, g2, ex[2] + (s.fx * side) * drop2 * 1.6, Number.isFinite(g2) ? g2 : g] as const;
          };
          const ea = edge(a), eb = edge(b);
          this.q.earth.quad(P(a, lat, a.y), P(b, lat, b.y), [eb[0], eb[3] - 0.2, eb[2]], [ea[0], ea[3] - 0.2, ea[2]], PALETTE.earth, 0.1);
        }
      }
    }
    // closing faces at the two ends of the run
    for (const s of [st[0], st[st.length - 1]]) q.quad(P(s, -hw, s.yb), P(s, hw, s.yb), P(s, hw, s.y), P(s, -hw, s.y), o.body);
  }

  // ------------------------------------------------------------------------------------------------------ overpasses

  /** Is (x, z) within `r` m of the route near route metre `s` (the road's own carriageway)? */
  private nearRoute(x: number, z: number, s: number, r: number): boolean {
    const route = this.route;
    void s; // every pass counts: one deck can stand over both directions of a route
    for (let i = 0; i < route.n; i++) if (Math.abs(route.x[i] - x) < r && Math.abs(route.z[i] - z) < r && Math.hypot(route.x[i] - x, route.z[i] - z) < r) return true;
    return false;
  }

  /** Does the route pass through a piece of embankment at `s`, reaching `side` metres to either side of its axis? */
  private roadIn(s: { x: number; z: number; fx: number; fz: number }, side: number): boolean {
    const { x, z, n } = this.route;
    for (let i = 0; i < n; i++) {
      const dx = x[i] - s.x, dz = z[i] - s.z;
      if (Math.abs(dx * s.fx + dz * s.fz) < this.hw + 3 && Math.abs(dz * s.fx - dx * s.fz) < side + 1.5) return true;
    }
    return false;
  }

  /**
   * The highway beyond an overpass's embankments: a plain ribbon on the ground with edge lines, and a wildlife fence
   * (posts and wires) beside it, so the bridge carries a road that comes from somewhere.
   */
  private runOut(o: Overpass, from: Station, dir: -1 | 1, hw: number, real: boolean) {
    if (!real) return;
    const out: Station[] = [];
    let prev = this.groundAt(from.x + from.fx * dir * 4, from.z + from.fz * dir * 4);
    if (!Number.isFinite(prev)) return;
    prev += 0.08;
    out.push({ ...from, y: Math.min(from.y, prev), yb: prev - 0.5, solid: false, batter: false });
    for (let d = 4; d <= o.run; d += 4) {
      const x = from.x + from.fx * dir * d, z = from.z + from.fz * dir * d;
      const g = this.groundAt(x, z);
      if (!Number.isFinite(g)) break;
      // the ribbon follows the ground, no faster than 6 % so a ditch or a bank does not kink it
      const y = prev + Math.max(-0.24, Math.min(0.24, g + 0.08 - prev));
      prev = y;
      out.push({ s: from.s + dir * d, x, z, y, fx: from.fx, fz: from.fz, yb: y - 0.5, split: -1e9, solid: false });
    }
    if (out.length < 2) return;
    const st = dir < 0 ? out.reverse() : out;
    const l = 0.18;
    this.sweep(this.q.concrete, st, hw, {
      top: [
        { x0: -hw, x1: -hw + 0.4, color: PALETTE.pave },
        { x0: -hw + 0.4, x1: -hw + 0.4 + l, color: PALETTE.line },
        { x0: -hw + 0.4 + l, x1: hw - 0.4 - l, color: PALETTE.asphalt },
        { x0: hw - 0.4 - l, x1: hw - 0.4, color: PALETTE.line },
        { x0: hw - 0.4, x1: hw, color: PALETTE.pave },
      ],
      body: PALETTE.under, under: PALETTE.under, pier: PALETTE.under, batter: false,
    });
    if (!o.fence) return;
    // wildlife fence: 2.4 m posts every 5 m and four wires, a metre outside the shoulder
    const off = hw + 1.4;
    for (const side of [-1, 1] as const) {
      let last: { x: number; z: number; g: number } | null = null;
      for (let i = 0; i < st.length; i += 1) {
        const s = st[i];
        if (i % 1) continue;
        const px = s.x - s.fz * off * side, pz = s.z + s.fx * off * side;
        const g = this.groundAt(px, pz);
        if (!Number.isFinite(g)) { last = null; continue; }
        this.q.steel.box(px, pz, s.fx, s.fz, 0.07, 0.07, g - 0.2, g + 2.4, PALETTE.wire);
        if (last) {
          const len = Math.hypot(px - last.x, pz - last.z);
          if (len > 1e-3) {
            const fx = (px - last.x) / len, fz = (pz - last.z) / len;
            for (const h of [0.5, 1.1, 1.7, 2.3]) {
              const y0 = (g + last.g) / 2 + h;
              this.q.steel.box((px + last.x) / 2, (pz + last.z) / 2, fx, fz, len / 2, 0.012, y0, y0 + 0.03, PALETTE.wire);
            }
          }
        }
        last = { x: px, z: pz, g };
      }
    }
  }

  /** A triumphal gate over the road (style 'gate'): the road runs through its arch. */
  private gate(o: Overpass) {
    const p = pointAt(this.route, o.s, this.tmp);
    const f = new Frame(o.x, o.z, Math.sin(p.heading), -Math.cos(p.heading));
    let total = 0;
    for (let i = 1; i < o.axis.length / 2; i++) total += Math.hypot(o.axis[i * 2] - o.axis[i * 2 - 2], o.axis[i * 2 + 1] - o.axis[i * 2 - 1]);
    triumphalGate({ stone: this.q.stone, steel: this.q.steel, concrete: this.q.concrete }, {
      f, y: p.ele - 0.05, opening: o.opening, halfL: o.width / 2, halfW: total / 2, height: o.height ?? 17, quadriga: o.quadriga ?? true,
    });
  }

  private overpass(o: Overpass) {
    if (o.style === 'gate') {
      this.gate(o);
      return;
    }
    if (o.style === 'brick-arch' && this.london) {
      londonViaduct(o, this.q, this.groundAt, this.route, this.hw);
      return;
    }
    const hw = o.width / 2;
    const rail = o.kind === 'rail';
    const arch = o.style === 'brick-arch';
    const axis = o.axis;
    // stations along the axis every 1.5 m, with distance u from where the road passes under
    const cum: number[] = [0];
    for (let i = 1; i < axis.length / 2; i++) cum.push(cum[i - 1] + Math.hypot(axis[i * 2] - axis[i * 2 - 2], axis[i * 2 + 1] - axis[i * 2 - 1]));
    const total = cum[cum.length - 1];
    const u0 = cum[o.at];
    const at = (d: number): { x: number; z: number; fx: number; fz: number } => {
      let i = 1;
      while (i < cum.length - 1 && cum[i] < d) i++;
      const t = (d - cum[i - 1]) / (cum[i] - cum[i - 1] || 1);
      const dx = axis[i * 2] - axis[i * 2 - 2], dz = axis[i * 2 + 1] - axis[i * 2 - 1];
      const l = Math.hypot(dx, dz) || 1;
      return { x: axis[i * 2 - 2] + dx * t, z: axis[i * 2 - 1] + dz * t, fx: dx / l, fz: dz / l };
    };
    const kind: Kind = arch ? 'brick' : 'concrete';
    const q = this.q[kind];
    const y = o.deckY;
    const stations: Station[] = [];
    // 1.5 m apart, 0.5 m inside a viaduct's arch so the opening is round
    const O = o.opening;
    for (let d = 0; ; ) {
      const p = at(Math.min(d, total));
      stations.push({ s: Math.min(d, total) - u0, x: p.x, z: p.z, y, fx: p.fx, fz: p.fz, yb: y - 1.1, split: -1e9, solid: false });
      if (d >= total) break;
      d += arch && Math.abs(d - u0) < O + 1.5 ? 0.5 : 1.5;
    }
    // under the road: the clear opening; elsewhere piers (concrete) or a wall (viaduct) down to the ground
    const crown = y - 1.1;
    const rise = Math.min(O, 4.4);
    const spring = crown - rise;
    const R = (O * O + rise * rise) / (2 * rise);
    const ground = (st: Station) => {
      const g = this.groundAt(st.x, st.z);
      return Number.isFinite(g) ? g : crown - 6;
    };
    for (const st of stations) {
      const u = Math.abs(st.s);
      const endDist = Math.min(st.s - stations[0].s, stations[stations.length - 1].s - st.s);
      const real = st.s < 0 ? o.startEnd : o.endEnd;
      if (arch) {
        if (u < O) st.yb = Math.max(spring + Math.sqrt(Math.max(0, R * R - u * u)) - (R - rise), crown - 7.5);
        else {
          // the viaduct's wall beyond the arch, down to the ground
          st.yb = Math.min(ground(st) - 0.4, crown);
          st.solid = true;
          st.batter = real && endDist < 2.5;
        }
        st.split = -1e9;
      } else {
        st.yb = y - (rail ? 1.5 : 1.1);
        if (real && endDist < 2.5) {
          // a way that runs on beside the road comes back over it: no earth where the route passes
          if (this.roadIn(st, hw + 0.5)) continue;
          const g = ground(st);
          st.yb = Math.min(g - 0.4, st.yb);
          st.solid = true;
          st.batter = !this.roadIn(st, hw + (y - g) * 1.6 + 0.5);
        }
      }
    }
    // extend with an embankment where the way really ends: the deck's own road comes down to the ground
    const ramp = (dir: -1 | 1) => {
      const real = dir < 0 ? o.startEnd : o.endEnd;
      if (!real) return [] as Station[];
      const end = dir < 0 ? stations[0] : stations[stations.length - 1];
      const out: Station[] = [];
      for (let d = 3; d <= 150; d += 3) {
        const x = end.x + end.fx * dir * d, z = end.z + end.fz * dir * d;
        const yy = y - 0.04 * d;
        const g = this.groundAt(x, z);
        if (!Number.isFinite(g) || yy - g < 0.2) break;
        const here = { x, z, fx: end.fx, fz: end.fz };
        if (this.roadIn(here, hw + 0.5)) break;
        out.push({ s: end.s + dir * d, ...here, y: yy, yb: g - 0.3, split: -1e9, solid: true, batter: !this.roadIn(here, hw + (yy - g) * 1.6 + 0.5) });
      }
      return dir < 0 ? out.reverse() : out;
    };
    const rampA = ramp(-1), rampB = ramp(1);
    const all = [...rampA, ...stations, ...rampB];
    // London stands its abutments and approaches in stock brick, like the viaducts, not on earth slopes
    const walled = (a: Station, b: Station) => this.london && a.solid && b.solid;
    if (this.london) {
      for (const s of all) {
        if (!s.solid) continue;
        // the wall's foot follows the lower of its two edges, or a gap opens under it on a cross slope
        for (const side of [-1, 1]) {
          const g = this.groundAt(s.x - s.fz * hw * side, s.z + s.fx * hw * side);
          if (Number.isFinite(g)) s.yb = Math.min(s.yb, g - 0.4);
        }
      }
    }
    if (o.run > 0 && !rail) {
      this.runOut(o, rampA.length ? rampA[0] : stations[0], -1, hw, o.startEnd);
      this.runOut(o, rampB.length ? rampB[rampB.length - 1] : stations[stations.length - 1], 1, hw, o.endEnd);
    }
    const top = rail
      ? [{ x0: -hw, x1: hw, color: PALETTE.ballast }]
      : (() => {
          const walk = hw > 4 ? 1.3 : 0.3;
          return [
            { x0: -hw, x1: -hw + walk, color: PALETTE.pave },
            { x0: -hw + walk, x1: hw - walk, color: PALETTE.asphalt },
            { x0: hw - walk, x1: hw, color: PALETTE.pave },
          ];
        })();
    const body = o.colour ? col(o.colour) : arch ? (o.style === 'brick-arch' && !rail ? PALETTE.stone : PALETTE.brick) : o.style === 'steel' ? PALETTE.steel : PALETTE.deck;
    const span = { top, body, under: arch ? PALETTE.brick : PALETTE.under, pier: body, batter: true };
    if (!this.london) this.sweep(q, all, hw, span);
    else {
      // runs of like stations share their end station, so deck and wall meet without a gap
      for (let i = 0, j = 1; j < all.length; j++) {
        const solid = walled(all[i], all[i + 1]);
        if (j + 1 < all.length && walled(all[j], all[j + 1]) === solid) continue;
        const run = all.slice(i, j + 1);
        if (solid) this.sweep(this.q.brick, run, hw, { ...span, body: PALETTE.stock, pier: PALETTE.stock });
        else this.sweep(q, run, hw, span);
        i = j;
      }
    }
    // columns and crossbeams of a concrete or steel deck: first pair just outside the opening, then every 26 m
    if (!arch) {
      const base = Math.max(O, 4);
      for (const side of [-1, 1] as const) {
        for (let k = 0; k < 6; k++) {
          const u = side * (base + k * 26);
          const st = stations.find((s) => Math.abs(s.s - u) < 0.8);
          if (!st) break;
          const real = side < 0 ? o.startEnd : o.endEnd;
          if (real && Math.abs(u) > Math.abs(side < 0 ? stations[0].s : stations[stations.length - 1].s) - 5) break;
          const by = st.yb;
          const cols = hw > 7 ? 3 : 2;
          const span = Math.max(1.2, hw - 1.6);
          q.box(st.x, st.z, st.fx, st.fz, 1.1, hw - 0.4, by - 1.1, by, PALETTE.concrete);
          for (let c = 0; c < cols; c++) {
            const lat = -span + (2 * span * c) / (cols - 1);
            const cx = st.x - st.fz * lat, cz = st.z + st.fx * lat;
            // a skewed deck puts a column where the road passes (a carriageway beside the one we ride): leave it out
            if (this.nearRoute(cx, cz, o.s, this.hw + 1.4)) continue;
            q.box(cx, cz, st.fx, st.fz, 0.7, 0.6, Math.min(this.groundAt(cx, cz) - 0.4, by - 1.1), by - 1.1, PALETTE.concrete);
          }
        }
      }
    }
    // parapets: brick or concrete wall; a steel railing on a concrete road deck
    const wall = this.q[arch ? 'brick' : 'concrete'];
    for (const side of [-1, 1] as const) {
      let last: Station | null = null;
      for (const s of all) {
        const lat = side * (hw - 0.25);
        const px = s.x - s.fz * lat, pz = s.z + s.fx * lat;
        if (last) {
          const lx = last.x - last.fz * lat, lz = last.z + last.fx * lat;
          const len = Math.hypot(px - lx, pz - lz);
          if (len > 1e-3) {
            const fx = (px - lx) / len, fz = (pz - lz) / len;
            const mx = (px + lx) / 2, mz = (pz + lz) / 2;
            const y0 = (last.y + s.y) / 2;
            if (walled(last, s)) {
              this.q.brick.box(mx, mz, fx, fz, len / 2 + 0.02, 0.22, y0, y0 + 1.0, PALETTE.stock);
              this.q.stone.box(mx, mz, fx, fz, len / 2 + 0.02, 0.29, y0 + 1.0, y0 + 1.15, PALETTE.coping);
            } else wall.box(mx, mz, fx, fz, len / 2 + 0.02, 0.22, y0, y0 + (rail || arch ? 0.95 : 0.85), arch ? PALETTE.brick : PALETTE.concrete, arch ? PALETTE.stone : undefined);
            if (!arch && !rail && !walled(last, s)) this.q.steel.box(mx, mz, fx, fz, len / 2 + 0.02, 0.04, y0 + 0.85, y0 + 1.25, PALETTE.steel);
          }
        }
        last = s;
      }
    }
    // a string course under the parapet of a viaduct, and the track on a railway deck
    if (arch) {
      for (const side of [-1, 1] as const) {
        let last: Station | null = null;
        for (const s of stations) {
          const lat = side * (hw + 0.06);
          const px = s.x - s.fz * lat, pz = s.z + s.fx * lat;
          if (last) {
            const lx = last.x - last.fz * lat, lz = last.z + last.fx * lat;
            const len = Math.hypot(px - lx, pz - lz);
            if (len > 1e-3) this.q.brick.box((px + lx) / 2, (pz + lz) / 2, (px - lx) / len, (pz - lz) / len, len / 2 + 0.02, 0.14, s.y - 1.0, s.y - 0.75, PALETTE.stone);
          }
          last = s;
        }
      }
      // the arch ring: a band of lighter stone round the opening on both faces
      const ring: Station[] = stations.filter((s) => Math.abs(s.s) <= O + 0.05);
      for (const side of [-1, 1] as const) {
        const lat = side * (hw + 0.1);
        for (let i = 0; i + 1 < ring.length; i++) {
          const a = ring[i], b = ring[i + 1];
          const pa: V3 = [a.x - a.fz * lat, a.yb, a.z + a.fx * lat], pb: V3 = [b.x - b.fz * lat, b.yb, b.z + b.fx * lat];
          const w = 0.55;
          this.q.stone.quad(pa, pb, [pb[0], pb[1] + w, pb[2]], [pa[0], pa[1] + w, pa[2]], PALETTE.stone, 0.05);
        }
      }
    }
    if (rail) {
      const tracks = Math.max(1, o.tracks);
      const first = -((tracks - 1) * 4.2) / 2;
      for (let t = 0; t < tracks; t++) {
        for (const g of [-0.72, 0.72]) {
          const lat = first + t * 4.2 + g;
          let last: Station | null = null;
          for (const s of all) {
            const px = s.x - s.fz * lat, pz = s.z + s.fx * lat;
            if (last) {
              const lx = last.x - last.fz * lat, lz = last.z + last.fx * lat;
              const len = Math.hypot(px - lx, pz - lz);
              if (len > 1e-3) this.q.steel.box((px + lx) / 2, (pz + lz) / 2, (px - lx) / len, (pz - lz) / len, len / 2 + 0.01, 0.035, s.y, s.y + 0.16, PALETTE.rail);
            }
            last = s;
          }
        }
      }
    }
  }
}
