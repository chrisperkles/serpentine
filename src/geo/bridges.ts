// Bridges, the data side (docs/bridges.md). Two kinds, both found from OpenStreetMap bridge ways baked into
// public/bridges/<id>.json (scripts/bake-bridges.mjs) and corrected per route by public/scenes/<id>.json:
//  - route bridges: the route rides on a deck over water, a valley, a road or a railway. buildRoute() gives the
//    deck its own profile (the DEM under the span is the river, not the road), Terrain stops flattening under it
//    and Bridges.ts builds the deck, parapets and piers;
//  - overpasses: another bridge crosses over the route. buildRoute() lowers the road under the crossing (the DEM there
//    is the other road's embankment) and Bridges.ts builds the deck above.
// Everything in this file is plain data and arithmetic, so scripts/test-bridges.ts can run it in node.

import { lonLatToWorld, type WorldFrame } from './mercator.ts';

export type BridgeStyle = 'girder' | 'arch' | 'plain';
export type OverpassStyle = 'concrete' | 'brick-arch' | 'steel' | 'gate';

/** A baked OSM way with bridge=*: [lon, lat] vertices and the tags the renderer reads. */
export interface BridgeWay {
  id: number;
  tags: Record<string, string>;
  geometry: [number, number][];
}

/** Stretches [from, to] (m along the route) where a bridge leaves a part out because a landmark model brings its own. */
export interface Without {
  parapets?: [number, number][];
  piers?: [number, number][];
  lamps?: [number, number][];
  deck?: [number, number][];
}

/** One entry of scenes/<id>.json "bridges". Metres along the route, as the route is without any lead-in. */
export interface SceneBridge {
  from?: number;
  to?: number;
  /** Alternatively a point and a length (m), centred on the point. */
  lon?: number;
  lat?: number;
  length?: number;
  /** Selects the detected span that contains this OSM way. */
  way?: number;
  skip?: boolean;
  name?: string;
  style?: BridgeStyle;
  /** Metres from the water or valley floor to the deck's underside at mid-span, where the DEM has no valley. */
  clearance?: number;
  /** Deck half width (m); default is the road's half width plus a pavement. */
  halfWidth?: number;
  colour?: string;
  railColour?: string;
  pierColour?: string;
  lamps?: boolean;
  piers?: boolean;
  /** Crest of the deck over the span (m); default 0.25 % of its length. */
  camber?: number;
  /** Steepest grade (%) of the ramps up to the deck; default 4.5. */
  maxGrade?: number;
  without?: Without;
  /** A hand-built landmark round the deck (engine/londonBridges.ts): 'tower' = Tower Bridge. */
  landmark?: string;
  /** Route metres of the landmark's towers. */
  towers?: number[];
  /** Height of the landmark above its deck (m). */
  height?: number;
  /** Route-metre ranges where the DEM holds the bridge's own piers and towers: the terrain there is lowered to the water. */
  lower?: [number, number][];
  /** How far from the route (m) that lowering reaches; default 45. */
  lowerReach?: number;
  /** Route-metre ranges (the approaches on solid ground) where the terrain beside the deck is levelled like any road verge. */
  level?: [number, number][];
  /** Number of arches under an `arch` deck (default one per 34 m). */
  spans?: number;
  /** Stone balusters under the coping instead of a solid parapet. */
  balustrade?: boolean;
}

/** One entry of scenes/<id>.json "overpasses". */
export interface SceneOverpass {
  /** Near the crossing (within 40 m); with `heading` and `length` an overpass the OSM data lacks is added there. */
  lon: number;
  lat: number;
  skip?: boolean;
  style?: OverpassStyle;
  name?: string;
  /** Road surface of the route to the deck's underside (m); default 5.5. */
  clearance?: number;
  /** Deck width across the bridge (m). */
  width?: number;
  /** Half width of the clear opening along the bridge's axis (m); default the road plus a verge. */
  opening?: number;
  heading?: number;
  length?: number;
  tracks?: number;
  colour?: string;
  kind?: 'road' | 'rail';
  /** A gate's height above the road (m) and whether it carries a bronze quadriga. */
  height?: number;
  quadriga?: boolean;
  /** Metres of plain road drawn beyond each embankment, so a highway does not stop in the meadow (default 320 for a motorway). */
  run?: number;
  /** Wildlife fence along that road (default on for a motorway). */
  fence?: boolean;
}

export interface RouteBridge {
  /** Deck ends (abutment faces) in metres along the route. */
  a: number;
  b: number;
  style: BridgeStyle;
  name?: string;
  clearance: number;
  halfWidth?: number;
  colour?: string;
  railColour?: string;
  pierColour?: string;
  lamps: boolean;
  piers: boolean;
  camber: number;
  maxGrade: number;
  without: Without;
  landmark?: string;
  towers?: number[];
  height?: number;
  lower?: [number, number][];
  lowerReach: number;
  level?: [number, number][];
  spans?: number;
  balustrade?: boolean;
  /** Where it came from: the OSM ways it follows, or the scene file alone. */
  ways: number[];
  /** What the OSM tags say (highway class, `bridge:structure`, layer, material). */
  tags: Record<string, string>;
  /** Filled in by shapeDeck: how far the profile eases into the approach roads before a and after b (m). */
  rampA: number;
  rampB: number;
  /** Lowest raw ground under the span (m above sea level): the water or the valley floor. */
  floor: number;
}

export interface Overpass {
  /** Route metres where the route passes under the middle of the deck. */
  s: number;
  x: number;
  z: number;
  /** The deck's centre line, x/z pairs. */
  axis: Float32Array;
  /** Index (in pairs) of the vertex of the axis where the route passes under it, and the position along it. */
  at: number;
  /** Deck width across the axis (m), parapets not included. */
  width: number;
  /** Half width of the clear opening below, measured along the axis (m). */
  opening: number;
  /** Angle between the axis and the route at the crossing (radians, 0 to pi/2). */
  angle: number;
  kind: 'road' | 'rail';
  tracks: number;
  style: OverpassStyle;
  name?: string;
  colour?: string;
  clearance: number;
  /** Top of the deck, metres above sea level; set by finishOverpasses. */
  deckY: number;
  /** The ways ends of the axis are real ends (abutments with an approach), not cut at the distance limit. */
  startEnd: boolean;
  endEnd: boolean;
  ways: number[];
  layer: number;
  /** Plain road drawn beyond the embankments (m) and whether it carries a wildlife fence. */
  run: number;
  fence: boolean;
  height?: number;
  quadriga?: boolean;
}

const MATCH = 6.5;
const JOIN_GAP = 16;
const MIN_SPAN = 8;
/** Overpass decks are drawn this far either side of the crossing (m). */
export const OVERPASS_CLIP = 140;
const DECK_THICK = 1.1;

const HIGHWAY_RANK: Record<string, number> = {
  motorway: 9, trunk: 8, primary: 7, secondary: 6, tertiary: 5, unclassified: 4, residential: 4, living_street: 3,
  service: 3, track: 2, cycleway: 2, path: 1, footway: 1, pedestrian: 2, bridleway: 1, steps: 0,
  motorway_link: 8, trunk_link: 7, primary_link: 6, secondary_link: 5, tertiary_link: 4,
};

function rank(w: BridgeWay): number {
  return w.tags.railway ? 5.5 : (HIGHWAY_RANK[w.tags.highway] ?? 2);
}

interface Pt {
  x: number;
  z: number;
}

function project(w: BridgeWay, frame: WorldFrame): Pt[] {
  return w.geometry.map(([lon, lat]) => {
    const [x, z] = lonLatToWorld(frame, lon, lat);
    return { x, z };
  });
}

function segDist2(px: number, pz: number, ax: number, az: number, bx: number, bz: number): number {
  const dx = bx - ax, dz = bz - az;
  const t = Math.max(0, Math.min(1, ((px - ax) * dx + (pz - az) * dz) / (dx * dx + dz * dz || 1)));
  return (px - ax - dx * t) ** 2 + (pz - az - dz * t) ** 2;
}

class SampleGrid {
  private cell = 40;
  private g = new Map<number, number[]>();
  constructor(x: ArrayLike<number>, z: ArrayLike<number>) {
    for (let i = 0; i < x.length; i++) {
      const k = this.key(Math.floor(x[i] / this.cell), Math.floor(z[i] / this.cell));
      let l = this.g.get(k);
      if (!l) this.g.set(k, (l = []));
      l.push(i);
    }
  }
  private key(cx: number, cz: number) {
    return (cx + 32768) * 65536 + (cz + 32768);
  }
  /** Sample indices in the box (x0, z0)–(x1, z1). */
  box(x0: number, z0: number, x1: number, z1: number, out: number[] = []): number[] {
    for (let cz = Math.floor(z0 / this.cell); cz <= Math.floor(z1 / this.cell); cz++) {
      for (let cx = Math.floor(x0 / this.cell); cx <= Math.floor(x1 / this.cell); cx++) {
        const l = this.g.get(this.key(cx, cz));
        if (l) for (const i of l) out.push(i);
      }
    }
    return out;
  }
}

function headingVec(x: ArrayLike<number>, z: ArrayLike<number>, i: number): [number, number] {
  const a = Math.max(0, i - 1), b = Math.min(x.length - 1, i + 1);
  const dx = x[b] - x[a], dz = z[b] - z[a];
  const l = Math.hypot(dx, dz) || 1;
  return [dx / l, dz / l];
}

interface RawSpan {
  a: number;
  b: number;
  way: BridgeWay;
}

/** Stretches of the route that run along a bridge way (within a few metres, in its direction). */
function detectSpans(ways: BridgeWay[], frame: WorldFrame, x: ArrayLike<number>, z: ArrayLike<number>, step: number): RawSpan[] {
  const grid = new SampleGrid(x, z);
  const out: RawSpan[] = [];
  const near: number[] = [];
  for (const w of ways) {
    if (w.tags.tunnel && w.tags.tunnel !== 'no') continue;
    if (w.tags.highway === 'steps') continue;
    const P = project(w, frame);
    const hit = new Map<number, number>(); // sample → |cos| of the angle to the way
    for (let k = 0; k + 1 < P.length; k++) {
      const A = P[k], B = P[k + 1];
      const L = Math.hypot(B.x - A.x, B.z - A.z) || 1;
      const ux = (B.x - A.x) / L, uz = (B.z - A.z) / L;
      near.length = 0;
      grid.box(Math.min(A.x, B.x) - MATCH, Math.min(A.z, B.z) - MATCH, Math.max(A.x, B.x) + MATCH, Math.max(A.z, B.z) + MATCH, near);
      for (const i of near) {
        if (segDist2(x[i], z[i], A.x, A.z, B.x, B.z) > MATCH * MATCH) continue;
        // past the way's own ends the road is no longer on the bridge (the match radius would add 6 m to each end)
        const along = (x[i] - A.x) * ux + (z[i] - A.z) * uz;
        if ((k === 0 && along < -1.5) || (k === P.length - 2 && along > L + 1.5)) continue;
        const [hx, hz] = headingVec(x, z, i);
        hit.set(i, Math.max(hit.get(i) ?? 0, Math.abs(hx * ux + hz * uz)));
      }
    }
    const idx = [...hit.keys()].sort((p, q) => p - q);
    let start = 0;
    for (let k = 1; k <= idx.length; k++) {
      if (k < idx.length && idx[k] - idx[k - 1] <= 3) continue;
      const run = idx.slice(start, k);
      start = k;
      const len = (run[run.length - 1] - run[0]) * step;
      if (len < MIN_SPAN) continue;
      // a road passing under the route crosses it at an angle in 2–3 samples: the route must run along the way
      const along = run.filter((i) => hit.get(i)! > 0.8).length / run.length;
      if (along < 0.75) continue;
      out.push({ a: run[0] * step, b: run[run.length - 1] * step, way: w });
    }
  }
  return out;
}

function guessStyle(tags: Record<string, string>, length: number): BridgeStyle {
  const st = `${tags['bridge:structure'] ?? ''} ${tags.bridge ?? ''} ${tags['bridge:material'] ?? ''} ${tags.material ?? ''}`;
  if (/arch|masonry|stone|brick/.test(st)) return length < 12 ? 'plain' : 'arch';
  if (length < 22) return 'plain';
  return 'girder';
}

function guessClearance(style: BridgeStyle, length: number, tags: Record<string, string>): number {
  const layer = parseInt(tags.layer ?? '1', 10);
  if (style === 'plain') return 1.5;
  const base = length < 60 ? 3 : length < 200 ? 5.5 : 7.5;
  return base + (Number.isFinite(layer) && layer >= 2 ? 3 * (layer - 1) : 0);
}

function makeBridge(a: number, b: number, ways: BridgeWay[], over?: SceneBridge): RouteBridge {
  const best = [...ways].sort((p, q) => rank(q) - rank(p))[0];
  const tags = best?.tags ?? {};
  const length = b - a;
  const style = over?.style ?? guessStyle(tags, length);
  return {
    a, b, style,
    name: over?.name ?? tags.name,
    clearance: over?.clearance ?? guessClearance(style, length, tags),
    halfWidth: over?.halfWidth,
    colour: over?.colour,
    railColour: over?.railColour,
    pierColour: over?.pierColour,
    lamps: over?.lamps ?? false,
    piers: over?.piers ?? style !== 'plain',
    camber: over?.camber ?? Math.min(1.2, length * 0.0025),
    maxGrade: over?.maxGrade ?? 4.5,
    without: over?.without ?? {},
    landmark: over?.landmark,
    towers: over?.towers,
    height: over?.height,
    lower: over?.lower,
    lowerReach: over?.lowerReach ?? 45,
    level: over?.level,
    spans: over?.spans,
    balustrade: over?.balustrade,
    ways: ways.map((w) => w.id),
    tags,
    rampA: 0, rampB: 0, floor: 0,
  };
}

/**
 * The bridges the route rides on: detected from the OSM ways, then corrected by the scene's entries.
 * `shift` is added to the scene's metres (the lead-in in front of the route).
 */
export function findRouteBridges(
  ways: BridgeWay[], frame: WorldFrame, x: ArrayLike<number>, z: ArrayLike<number>, step: number, scene: SceneBridge[] = [], shift = 0,
  auto = true,
): RouteBridge[] {
  // a railway never carries a road route; a shallow crossing under one must not read as riding on it
  const raw = auto ? detectSpans(ways.filter((w) => !w.tags.railway), frame, x, z, step) : [];
  raw.sort((p, q) => p.a - q.a);
  // ways of one bridge, and a road bridge with a cycle path beside it, make one span
  const groups: { a: number; b: number; ways: BridgeWay[] }[] = [];
  for (const r of raw) {
    const g = groups[groups.length - 1];
    if (g && r.a <= g.b + JOIN_GAP) {
      g.b = Math.max(g.b, r.b);
      g.ways.push(r.way);
    } else groups.push({ a: r.a, b: r.b, ways: [r.way] });
  }
  const length = (x.length - 1) * step;
  let bridges: RouteBridge[] = groups.map((g) => makeBridge(g.a, g.b, g.ways));
  for (const e0 of scene) {
    // metres in the scene file are without the lead-in
    const e: SceneBridge = { ...e0, towers: e0.towers?.map((t) => t + shift), lower: e0.lower?.map(([p, q]) => [p + shift, q + shift] as [number, number]), level: e0.level?.map(([p, q]) => [p + shift, q + shift] as [number, number]) };
    let from = e.from !== undefined ? e.from + shift : undefined;
    let to = e.to !== undefined ? e.to + shift : undefined;
    if (from === undefined && e.lon !== undefined && e.lat !== undefined) {
      const [px, pz] = lonLatToWorld(frame, e.lon, e.lat);
      let bi = 0, bd = Infinity;
      for (let i = 0; i < x.length; i++) {
        const d = (x[i] - px) ** 2 + (z[i] - pz) ** 2;
        if (d < bd) { bd = d; bi = i; }
      }
      const len = e.length ?? 60;
      from = bi * step - len / 2;
      to = bi * step + len / 2;
    }
    const target = e.way !== undefined
      ? bridges.find((b) => b.ways.includes(e.way!))
      : from !== undefined && to !== undefined
        ? bridges.find((b) => Math.min(b.b, to!) - Math.max(b.a, from!) > 0.4 * Math.min(b.b - b.a, to! - from!))
        : undefined;
    if (e.skip) {
      if (target) bridges = bridges.filter((b) => b !== target);
      continue;
    }
    if (target) {
      // the entry's options win over what the tags suggested; its extent only when it gives one
      const a = from ?? target.a, b = to ?? target.b;
      const made = makeBridge(a, b, [], { ...e, style: e.style ?? target.style });
      made.ways = target.ways;
      made.tags = target.tags;
      if (e.clearance === undefined) made.clearance = target.clearance;
      if (e.name === undefined) made.name = target.name;
      if (e.camber === undefined) made.camber = Math.min(1.2, (b - a) * 0.0025);
      bridges[bridges.indexOf(target)] = made;
    } else if (from !== undefined && to !== undefined) {
      bridges.push(makeBridge(from, to, [], e));
    }
  }
  return bridges
    .map((b) => ({ ...b, a: Math.max(0, b.a), b: Math.min(length, b.b) }))
    .filter((b) => b.b - b.a >= 4)
    .sort((p, q) => p.a - q.a);
}

function smooth01(t: number) {
  const x = Math.min(Math.max(t, 0), 1);
  return x * x * (3 - 2 * x);
}

/**
 * Give every bridge its deck profile on the raw DEM profile `ele` (before it is smoothed). Under the span the DEM is the
 * river or the valley floor, so the deck runs between the abutment heights with a gentle crest instead. Where that would
 * leave it lower than `clearance` over the lowest ground (a river crossed from flat banks), the whole deck is lifted, and
 * the lift eases out into the approach roads over a ramp no steeper than maxGrade.
 */
export function shapeDeck(ele: Float32Array, step: number, bridges: RouteBridge[]) {
  const n = ele.length;
  for (const br of bridges) {
    const ia = Math.max(1, Math.round(br.a / step)), ib = Math.min(n - 2, Math.round(br.b / step));
    if (ib <= ia) continue;
    const avg = (i0: number, i1: number) => {
      let s = 0, c = 0;
      for (let i = Math.max(0, i0); i <= Math.min(n - 1, i1); i++) { s += ele[i]; c++; }
      return s / Math.max(1, c);
    };
    const ea = avg(ia - 3, ia - 1), eb = avg(ib + 1, ib + 3);
    let floor = Infinity;
    for (let i = ia; i <= ib; i++) floor = Math.min(floor, ele[i]);
    br.floor = Math.min(floor, ea, eb);
    const crest = (t: number) => br.camber * 4 * t * (1 - t);
    const lin = (t: number) => ea + (eb - ea) * t;
    // how far the middle of the deck is short of the clearance over the floor (0 when the road is already high above it)
    const lack = Math.max(0, br.floor + br.clearance - (lin(0.5) + crest(0.5)));
    // the lift is a smoothstep over 2 x ramp, whose steepest slope is 0.75 * lift / ramp; the crest and the abutments'
    // own slope use the rest of the grade budget
    const ramp = lack > 0.2 ? Math.max(30, (lack * 0.75) / ((br.maxGrade * 0.78) / 100)) : 0;
    br.rampA = br.rampB = ramp;
    const lift = (s: number) => {
      if (!ramp) return 0;
      return smooth01((s - (br.a - ramp)) / (2 * ramp)) * smooth01((br.b + ramp - s) / (2 * ramp));
    };
    // short spans never reach the full lift: scale it so the middle does
    const mid = lift((br.a + br.b) / 2) || 1;
    const H = lack / mid;
    for (let i = ia; i <= ib; i++) {
      const t = (i - ia) / (ib - ia);
      ele[i] = lin(t) + crest(t) + H * lift(i * step);
    }
    if (ramp) {
      for (let i = Math.max(0, Math.floor((br.a - ramp) / step)); i < ia; i++) ele[i] += H * lift(i * step);
      for (let i = ib + 1; i <= Math.min(n - 1, Math.ceil((br.b + ramp) / step)); i++) ele[i] += H * lift(i * step);
    }
  }
}

// ---------------------------------------------------------------------------------------------------------------------
// overpasses

const ROAD_DECK: Record<string, number> = {
  motorway: 13, trunk: 11, primary: 9, secondary: 8.5, tertiary: 8, unclassified: 7, residential: 7, living_street: 6,
  service: 5, track: 4, cycleway: 3.6, path: 3, footway: 3, pedestrian: 5, bridleway: 3, motorway_link: 8, trunk_link: 8,
  primary_link: 7, secondary_link: 7, tertiary_link: 6,
};

function deckWidth(tags: Record<string, string>): number {
  const w = parseFloat(tags.width ?? '');
  if (Number.isFinite(w) && w > 1) return w + 1.2;
  if (tags.railway) return Math.max(1, parseInt(tags.tracks ?? '1', 10) || 1) * 4.2 + 2.6;
  const lanes = parseInt(tags.lanes ?? '', 10);
  const base = ROAD_DECK[tags.highway] ?? 6;
  if (Number.isFinite(lanes) && lanes > 0 && base > 5) return lanes * 3.5 + 2.8;
  return base;
}

function guessOverpassStyle(tags: Record<string, string>): OverpassStyle {
  const st = `${tags['bridge:structure'] ?? ''} ${tags.bridge ?? ''} ${tags['bridge:material'] ?? ''} ${tags.material ?? ''}`;
  if (/arch|viaduct|brick|masonry|stone/.test(st)) return 'brick-arch';
  if (tags.railway && /steel|girder|truss/.test(st)) return 'steel';
  return 'concrete';
}

interface Crossing {
  way: BridgeWay;
  P: Pt[];
  /** Route position (m), crossing point, the way's segment index and the parameter along it. */
  s: number;
  x: number;
  z: number;
  seg: number;
  t: number;
  angle: number;
}

/** Where bridge ways pass over the route (not the ways the route rides on). */
function detectCrossings(
  ways: BridgeWay[], frame: WorldFrame, x: ArrayLike<number>, z: ArrayLike<number>, step: number, bridges: RouteBridge[],
): Crossing[] {
  const grid = new SampleGrid(x, z);
  const ridden = new Set(bridges.flatMap((b) => b.ways));
  const out: Crossing[] = [];
  const near: number[] = [];
  for (const w of ways) {
    if (ridden.has(w.id) || (w.tags.tunnel && w.tags.tunnel !== 'no') || w.tags.highway === 'steps') continue;
    const P = project(w, frame);
    for (let k = 0; k + 1 < P.length; k++) {
      const A = P[k], B = P[k + 1];
      near.length = 0;
      grid.box(Math.min(A.x, B.x) - 8, Math.min(A.z, B.z) - 8, Math.max(A.x, B.x) + 8, Math.max(A.z, B.z) + 8, near);
      near.sort((p, q) => p - q);
      let lastS = -1e9;
      for (const i of near) {
        if (i + 1 >= x.length) continue;
        const rx = x[i + 1] - x[i], rz = z[i + 1] - z[i];
        const qx = B.x - A.x, qz = B.z - A.z;
        const den = rx * qz - rz * qx;
        if (Math.abs(den) < 1e-9) continue;
        const u = ((A.x - x[i]) * qz - (A.z - z[i]) * qx) / den;
        const t = ((A.x - x[i]) * rz - (A.z - z[i]) * rx) / den;
        if (u < 0 || u >= 1 || t < 0 || t > 1) continue;
        const s = (i + u) * step;
        if (s - lastS < 20) continue;
        lastS = s;
        const sin = Math.abs(den) / (Math.hypot(rx, rz) * Math.hypot(qx, qz));
        out.push({ way: w, P, s, x: x[i] + rx * u, z: z[i] + rz * u, seg: k, t, angle: Math.asin(Math.min(1, sin)) });
      }
    }
  }
  return out;
}

function wayLength(P: Pt[]): number {
  let l = 0;
  for (let i = 1; i < P.length; i++) l += Math.hypot(P[i].x - P[i - 1].x, P[i].z - P[i - 1].z);
  return l;
}

/** The way's polyline clipped to ±clip metres of the point at (seg, t), as x/z pairs; tells which ends are the way's own. */
function clipAxis(P: Pt[], seg: number, t: number, clip: number): { axis: number[]; at: number; startEnd: boolean; endEnd: boolean } {
  const cx = P[seg].x + (P[seg + 1].x - P[seg].x) * t, cz = P[seg].z + (P[seg + 1].z - P[seg].z) * t;
  const back: number[] = [];
  let startEnd = true, endEnd = true;
  let acc = 0, px = cx, pz = cz;
  for (let i = seg; i >= 0; i--) {
    const d = Math.hypot(P[i].x - px, P[i].z - pz);
    if (acc + d >= clip) {
      const f = (clip - acc) / (d || 1);
      back.push(px + (P[i].x - px) * f, pz + (P[i].z - pz) * f);
      startEnd = false;
      break;
    }
    acc += d;
    px = P[i].x;
    pz = P[i].z;
    back.push(px, pz);
  }
  const fwd: number[] = [];
  acc = 0;
  px = cx;
  pz = cz;
  for (let i = seg + 1; i < P.length; i++) {
    const d = Math.hypot(P[i].x - px, P[i].z - pz);
    if (acc + d >= clip) {
      const f = (clip - acc) / (d || 1);
      fwd.push(px + (P[i].x - px) * f, pz + (P[i].z - pz) * f);
      endEnd = false;
      break;
    }
    acc += d;
    px = P[i].x;
    pz = P[i].z;
    fwd.push(px, pz);
  }
  const axis: number[] = [];
  for (let i = back.length - 2; i >= 0; i -= 2) axis.push(back[i], back[i + 1]);
  const at = axis.length / 2;
  axis.push(cx, cz, ...fwd);
  return { axis, at, startEnd, endEnd };
}

/**
 * Bridges over the route: every bridge way that crosses it at an angle and does not just end on it. Parallel ways close
 * together (the two carriageways of a motorway, several tracks) become one deck.
 */
export function findOverpasses(
  ways: BridgeWay[], frame: WorldFrame, x: ArrayLike<number>, z: ArrayLike<number>, step: number, bridges: RouteBridge[],
  scene: SceneOverpass[] = [], roadHalf = 3.1,
): Overpass[] {
  const crossings = detectCrossings(ways, frame, x, z, step, bridges).filter((c) => {
    // under the route's own bridge deck, or a way that only touches the road at its end (a ramp joining it)
    if (bridges.some((b) => c.s > b.a - 2 && c.s < b.b + 2)) return false;
    if (c.angle < 0.3) return false;
    const len = wayLength(c.P);
    let before = 0;
    for (let i = 1; i <= c.seg; i++) before += Math.hypot(c.P[i].x - c.P[i - 1].x, c.P[i].z - c.P[i - 1].z);
    before += c.t * Math.hypot(c.P[c.seg + 1].x - c.P[c.seg].x, c.P[c.seg + 1].z - c.P[c.seg].z);
    return before > 6 && len - before > 6;
  });
  crossings.sort((p, q) => p.s - q.s);
  const used = new Set<Crossing>();
  const out: Overpass[] = [];
  for (const c of crossings) {
    if (used.has(c)) continue;
    used.add(c);
    // parallel partners: another crossing within 45 m of the route at nearly the same angle to it
    const group = [c];
    const dir = (cc: Crossing): [number, number] => {
      const dx = cc.P[cc.seg + 1].x - cc.P[cc.seg].x, dz = cc.P[cc.seg + 1].z - cc.P[cc.seg].z;
      const l = Math.hypot(dx, dz) || 1;
      return [dx / l, dz / l];
    };
    const [dx, dz] = dir(c);
    for (const o of crossings) {
      if (used.has(o) || Math.abs(o.s - c.s) > 45) continue;
      const [ox, oz] = dir(o);
      if (Math.abs(dx * ox + dz * oz) < 0.96) continue;
      const lat = (o.x - c.x) * -dz + (o.z - c.z) * dx;
      if (Math.abs(lat) > 40) continue;
      used.add(o);
      group.push(o);
    }
    const best = [...group].sort((p, q) => rank(q.way) - rank(p.way))[0];
    // one deck: the first way's axis moved to the middle between them, as wide as both plus the gap
    const nx = -dz, nz = dx;
    const lats = group.map((g) => (g.x - c.x) * nx + (g.z - c.z) * nz);
    const lo = Math.min(...lats), hi = Math.max(...lats);
    const widths = group.map((g) => deckWidth(g.way.tags));
    const width = hi - lo + Math.max(...widths);
    const shift = (lo + hi) / 2;
    const cl = clipAxis(c.P, c.seg, c.t, OVERPASS_CLIP);
    // clipAxis measured from the crossing point of the first way: move the axis sideways to the middle of the group
    const axis = Float32Array.from(cl.axis);
    for (let i = 0; i < axis.length; i += 2) {
      axis[i] += nx * shift;
      axis[i + 1] += nz * shift;
    }
    const sMid = group.reduce((a, g) => a + g.s, 0) / group.length;
    const tags = best.way.tags;
    const layer = parseInt(tags.layer ?? '1', 10);
    const rail = !!tags.railway;
    const motorway = /^(motorway|trunk)$/.test(tags.highway ?? '');
    out.push({
      s: sMid, x: c.x + nx * shift, z: c.z + nz * shift, axis, at: cl.at, width, angle: c.angle,
      opening: (roadHalf + 2.4) / Math.max(0.4, Math.sin(c.angle)) + Math.abs(Math.cos(c.angle)) * 0.5,
      kind: rail ? 'rail' : 'road', tracks: rail ? group.length : 1, style: guessOverpassStyle(tags), name: tags.name,
      clearance: 5.5 + (Number.isFinite(layer) && layer >= 2 ? 3 * (layer - 1) : 0),
      deckY: 0, startEnd: cl.startEnd, endEnd: cl.endEnd, ways: group.map((g) => g.way.id), layer: Number.isFinite(layer) ? layer : 1,
      run: motorway ? 320 : 0, fence: motorway,
    });
  }
  return applySceneOverpasses(out, scene, frame, x, z, step, roadHalf);
}

function applySceneOverpasses(
  found: Overpass[], scene: SceneOverpass[], frame: WorldFrame, x: ArrayLike<number>, z: ArrayLike<number>, step: number, roadHalf: number,
): Overpass[] {
  let out = found;
  for (const e of scene) {
    const [px, pz] = lonLatToWorld(frame, e.lon, e.lat);
    const hit = out.find((o) => Math.hypot(o.x - px, o.z - pz) < 40);
    if (e.skip) {
      if (hit) out = out.filter((o) => o !== hit);
      continue;
    }
    if (hit) {
      if (e.style) hit.style = e.style;
      if (e.name !== undefined) hit.name = e.name;
      if (e.clearance !== undefined) hit.clearance = e.clearance;
      if (e.run !== undefined) hit.run = e.run;
      if (e.fence !== undefined) hit.fence = e.fence;
      if (e.width !== undefined) hit.width = e.width;
      if (e.opening !== undefined) hit.opening = e.opening;
      if (e.colour) hit.colour = e.colour;
      if (e.kind) hit.kind = e.kind;
      if (e.tracks) hit.tracks = e.tracks;
      continue;
    }
    if (e.heading === undefined) continue;
    // an overpass OSM does not have: a straight deck through the point at the given heading
    let bi = 0, bd = Infinity;
    for (let i = 0; i < x.length; i++) {
      const d = (x[i] - px) ** 2 + (z[i] - pz) ** 2;
      if (d < bd) { bd = d; bi = i; }
    }
    const h = (e.heading * Math.PI) / 180;
    const fx = Math.sin(h), fz = -Math.cos(h);
    const half = Math.min(OVERPASS_CLIP, (e.length ?? 80) / 2);
    const [rx, rz] = [x[Math.min(x.length - 1, bi + 1)] - x[Math.max(0, bi - 1)], z[Math.min(x.length - 1, bi + 1)] - z[Math.max(0, bi - 1)]];
    const sin = Math.abs(rx * fz - rz * fx) / (Math.hypot(rx, rz) || 1);
    const angle = Math.asin(Math.min(1, sin));
    const rail = e.kind === 'rail';
    out = [...out, {
      s: bi * step, x: px, z: pz, axis: Float32Array.of(px - fx * half, pz - fz * half, px, pz, px + fx * half, pz + fz * half), at: 1,
      width: e.width ?? (rail ? (e.tracks ?? 2) * 4.2 + 2.6 : 9), angle,
      opening: e.opening ?? (roadHalf + 2.4) / Math.max(0.4, Math.sin(angle)),
      kind: rail ? 'rail' : 'road', tracks: e.tracks ?? 2, style: e.style ?? (rail ? 'brick-arch' : 'concrete'), name: e.name, colour: e.colour,
      clearance: e.clearance ?? 5.5, deckY: 0, startEnd: half < OVERPASS_CLIP, endEnd: half < OVERPASS_CLIP, ways: [], layer: 1,
      run: e.run ?? 0, fence: e.fence ?? false, height: e.height, quadriga: e.quadriga,
    }];
  }
  return out.sort((p, q) => p.s - q.s);
}

/** Lower the raw profile under the crossings: the DEM there is the other road's embankment, not the road below. */
export function cutUnderOverpasses(ele: Float32Array, step: number, overpasses: Overpass[], lowerHull: (e: Float32Array, step: number, a: number, b: number) => void) {
  for (const o of overpasses) {
    const i = Math.round(o.s / step), k = Math.round(45 / step);
    const a = ele[Math.max(0, i - k)], b = ele[Math.min(ele.length - 1, i + k)];
    const base = (a + b) / 2;
    if (ele[i] - base > 1.2) lowerHull(ele, step, o.s - 30, o.s + 30);
  }
}

/** Height of each deck above sea level, from the smoothed road profile under it. */
export function finishOverpasses(overpasses: Overpass[], ele: Float32Array, step: number) {
  for (const o of overpasses) {
    const f = Math.min(Math.max(o.s / step, 0), ele.length - 1.001);
    const i = Math.floor(f);
    const road = ele[i] + (ele[i + 1] - ele[i]) * (f - i);
    o.deckY = road + o.clearance + DECK_THICK;
  }
}

/** Index of the nearest route sample to (px, pz); used for scene points. */
export function nearestSample(x: ArrayLike<number>, z: ArrayLike<number>, px: number, pz: number): number {
  let bi = 0, bd = Infinity;
  for (let i = 0; i < x.length; i++) {
    const d = (x[i] - px) ** 2 + (z[i] - pz) ** 2;
    if (d < bd) { bd = d; bi = i; }
  }
  return bi;
}

// ---------------------------------------------------------------------------------------------------------------------
// loading

export interface BridgeInput {
  ways: BridgeWay[];
  bridges: SceneBridge[];
  overpasses: SceneOverpass[];
  auto: boolean;
  /** Places (lon, lat, radius m) where OSM buildings are left out: a landmark brings its own. */
  clear: { lon: number; lat: number; r: number }[];
  /** 'lined': tunnels are tiled city bores with built portals instead of bare rock (Tunnel.ts). */
  tunnelStyle?: string;
}

/** The baked bridge ways and the scene's corrections for a preset route; empty for anything else. */
export async function loadBridgeInput(id: string): Promise<BridgeInput> {
  const empty: BridgeInput = { ways: [], bridges: [], overpasses: [], auto: true, clear: [] };
  if (!id || typeof fetch === 'undefined') return empty;
  const get = async (url: string) => {
    try {
      const res = await fetch(url);
      if (!res.ok || !(res.headers.get('content-type') ?? '').includes('json')) return null;
      return await res.json();
    } catch {
      return null;
    }
  };
  const [ways, scene] = await Promise.all([get(`/bridges/${id}.json`), get(`/scenes/${id}.json`)]);
  // public/bridges/<id>.json is either the baked way array, or { ways, bridges, overpasses, bridgesAuto } so a route's
  // structures can live next to its data; the scene file (owned by the look agents) may add to or override them.
  const own = ways && !Array.isArray(ways) ? ways : {};
  const tunnelStyle: string | undefined = typeof own.tunnelStyle === 'string' ? own.tunnelStyle : undefined;
  const list = (k: 'bridges' | 'overpasses' | 'clear') => [...(Array.isArray(own[k]) ? own[k] : []), ...(Array.isArray(scene?.[k]) ? scene[k] : [])];
  return {
    ways: Array.isArray(ways) ? (ways as BridgeWay[]) : Array.isArray(own.ways) ? own.ways : [],
    bridges: list('bridges'),
    overpasses: list('overpasses'),
    auto: scene?.bridgesAuto !== false && own.bridgesAuto !== false,
    tunnelStyle,
    clear: list('clear'),
  };
}
