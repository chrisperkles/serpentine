// People and their companions for the city routes: one figure built from rounded sections, in pieces hinged at the
// shoulders, elbows, hips and knees so it can run, walk, stand, sit or pedal, dressed from a large pool of looks
// (height, build, skin, face, hair, hat, top, sleeves, trousers, shorts, tights, skirts, coats, shoes) so a crowd reads
// as individuals; folds and self-shade are baked into the vertex colours; geometry is built once per look and shared.
// Dogs and strollers are built from boxes.

import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { patchMaterial } from './atmosphere.ts';
import { markShared } from './dispose.ts';

/** Height of the hip joint above the soles in the source model (m); the knee, elbow and shoulder joints of the mesh. */
const HIP = 0.9;
const KNEE = 0.49;
const ELBOW = 1.17;
const SHOULDER_Y = 1.42;
const SHOULDER_X = 0.21;

const SKINS = ['#eac6ad', '#e3bb9e', '#d8ab8c', '#c99a7a', '#b58262', '#9a6a4d', '#80563d', '#66432f', '#4a3025'];
const HAIRS = ['#0d0805', '#0d0805', '#2a1a0f', '#3a2616', '#4b2f1b', '#6b4426', '#7a5230', '#b99a63', '#c9a45e', '#dcc58a', '#8a3a1c', '#8d8d90', '#d8d6d0'];
const SHOES = ['#f1f1ee', '#f1f1ee', '#1b1d20', '#1b1d20', '#ff5d2e', '#25d5ff', '#e8ff3a', '#ff3d8b', '#5a4630', '#2d3a55'];
const PACKS = ['#1b3a2a', '#1a1c20', '#8c2a1e', '#2d4a6b', '#6b5a3a', '#4a2f5c'];
const RUN_TOPS = ['#ff5d2e', '#e8ff3a', '#25d5ff', '#ff3d8b', '#7bff5a', '#f4f4f2', '#1b1d20', '#2e5bff', '#ff9f1c', '#c0392b', '#8e44ad', '#16a085', '#f1c40f', '#7f8c8d'];
const RUN_BOTTOMS = ['#16181b', '#16181b', '#1d2a4a', '#2b2d33', '#3a3b3f', '#1b4fd8', '#8c1c13', '#2c4a38'];
const JEANS = ['#2a3a5c', '#3d4f73', '#1d2a4a', '#16181b', '#3a3b3f', '#b39b72', '#6b4f3a', '#d9d4c7', '#2c4a38'];
const COATS = ['#1d1f24', '#2b2e36', '#3a3d44', '#5a4a3a', '#6b6f78', '#7a1f2b', '#2d3a55', '#a8a092', '#4a5a4a', '#d9d4c7'];
const SUITS = ['#16181b', '#1d2a4a', '#2b2e36', '#3a3b3f', '#4a3f35'];
// autumn in the park: wool, waxed cotton and denim
const AUTUMN = ['#3b4250', '#2f3a2c', '#5b5a3c', '#7a4a2e', '#6e2c28', '#9a7b52', '#b5a68a', '#24272d', '#4d4a48', '#2c3f55', '#8a6a2c', '#43564e'];
const SHIRTS = ['#e6e2d8', '#c9c4b8', '#8fa0b5', '#a8584a', '#d8c9a4', '#5d6b73'];
const BEACH_TOPS = ['#f1f1ee', '#ff5d2e', '#25d5ff', '#ff3d8b', '#f1c40f', '#2e86de', '#16a085', '#e8776b', '#f4e8c8', '#8e44ad', '#ff9f1c', '#7bff5a', '#c0392b'];
const BEACH_SHORTS = ['#1d2a4a', '#2e86de', '#d9d4c7', '#f1f1ee', '#c0392b', '#16a085', '#2b2d33', '#ff9f1c', '#b39b72'];
const HAT_COLOURS = ['#1b1d20', '#f1f1ee', '#2d4a6b', '#8c1c13', '#3f6b4f', '#7f8c8d', '#d9b43a', '#ff5d2e'];

function rng(seed: number) {
  let s = seed >>> 0 || 1;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** What a look is for: runners in sportswear, park walkers in autumn clothes, city pavements, a summer beach. */
export type LookKind = 'run' | 'walk' | 'city' | 'beach';
type Hair = 'short' | 'long' | 'pony' | 'bun' | 'cap' | 'beanie' | 'sunhat' | 'bald';
type Bottom = 'long' | 'shorts' | 'tights' | 'skirt';

interface Look {
  kind: LookKind;
  top: THREE.Color;
  sleeve: 'long' | 'short' | 'none';
  bottom: Bottom;
  pants: THREE.Color;
  /** Bare legs or tights under shorts and skirts. */
  legs: THREE.Color;
  shoe: THREE.Color;
  skin: THREE.Color;
  hair: THREE.Color;
  style: Hair;
  hat: THREE.Color;
  /** A coat, dress or skirt hanging from the waist: colour and length (m). */
  hem: { col: THREE.Color; len: number } | null;
  pack: THREE.Color | null;
  /** Narrower shoulders and waist, wider hips. */
  fem: boolean;
  /** The shirt showing under an open jacket. */
  shirt: THREE.Color | null;
  scarf: THREE.Color | null;
  /** Body height and width factors. */
  h: number;
  w: number;
}

function makeLook(kind: LookKind, r: () => number): Look {
  const pick = (a: readonly string[]) => new THREE.Color(a[Math.floor(r() * a.length)]);
  const share = <T,>(p: [number, T][]): T => {
    let x = r();
    for (const [w, v] of p) if ((x -= w) < 0) return v;
    return p[p.length - 1][1];
  };
  // runners and the beach wear bright trainers, everyone else leather and plain sneakers
  const skin = pick(SKINS), hair = pick(HAIRS), hat = pick(HAT_COLOURS), shoe = pick(kind === 'run' || kind === 'beach' ? SHOES.slice(0, 8) : SHOES);
  const dark = new THREE.Color('#1b1d20');
  let top: THREE.Color, sleeve: Look['sleeve'], bottom: Bottom, pants: THREE.Color, style: Hair;
  const fem = r() < 0.5;
  let hem: Look['hem'] = null, pack: THREE.Color | null = null, h = (fem ? 0.89 : 0.95) + r() * 0.14, w = 0.86 + r() * 0.26;
  let shirt: THREE.Color | null = null, scarf: THREE.Color | null = null;
  let legs = skin;
  if (kind === 'run') {
    top = pick(RUN_TOPS);
    sleeve = share<Look['sleeve']>([[0.25, 'none'], [0.6, 'short'], [0.15, 'long']]);
    bottom = share<Bottom>([[0.55, 'shorts'], [0.45, 'tights']]);
    pants = pick(RUN_BOTTOMS);
    style = share<Hair>([[0.3, 'short'], [0.3, 'pony'], [0.2, 'cap'], [0.08, 'bun'], [0.06, 'bald'], [0.06, 'beanie']]);
    if (r() < 0.1) pack = pick(PACKS);
    w = 0.88 + r() * 0.18;
    // tights under shorts are not a thing here; bare legs below the shorts
  } else if (kind === 'walk') {
    top = pick(AUTUMN);
    sleeve = share<Look['sleeve']>([[0.92, 'long'], [0.08, 'short']]);
    if (r() < 0.45) shirt = pick(SHIRTS);
    if (r() < 0.25) scarf = pick(AUTUMN).lerp(pick(SHIRTS), 0.35);
    bottom = share<Bottom>([[0.72, 'long'], [0.1, 'shorts'], [0.12, 'skirt'], [0.06, 'tights']]);
    pants = pick(JEANS);
    style = share<Hair>([[0.33, 'short'], [0.25, 'long'], [0.12, 'pony'], [0.05, 'bun'], [0.1, 'cap'], [0.12, 'beanie'], [0.03, 'bald']]);
    if (r() < 0.25) pack = pick(PACKS);
    if (r() < 0.22) hem = { col: top.clone().multiplyScalar(0.8), len: 0.34 };
  } else if (kind === 'city') {
    const suit = r() < 0.3;
    top = pick(suit ? SUITS : COATS);
    sleeve = 'long';
    if (suit || r() < 0.3) shirt = pick(SHIRTS);
    if (!suit && r() < 0.2) scarf = pick(AUTUMN);
    bottom = share<Bottom>([[0.74, 'long'], [0.2, 'skirt'], [0.06, 'tights']]);
    pants = pick(suit ? SUITS : JEANS);
    style = share<Hair>([[0.38, 'short'], [0.3, 'long'], [0.1, 'pony'], [0.06, 'bun'], [0.06, 'cap'], [0.07, 'beanie'], [0.03, 'bald']]);
    if (r() < 0.2) pack = pick(PACKS);
    if (r() < 0.5) hem = { col: top.clone(), len: 0.5 };
    if (bottom === 'skirt') legs = r() < 0.6 ? dark : skin;
  } else {
    // a summer beach: shirtless, tank tops, tees, shorts, sundresses and sunhats
    const bare = r() < 0.12;
    top = bare ? skin : pick(BEACH_TOPS);
    sleeve = bare ? 'none' : share<Look['sleeve']>([[0.35, 'none'], [0.55, 'short'], [0.1, 'long']]);
    bottom = share<Bottom>([[0.62, 'shorts'], [0.14, 'long'], [0.18, 'skirt'], [0.06, 'tights']]);
    pants = pick(BEACH_SHORTS);
    style = share<Hair>([[0.28, 'short'], [0.2, 'long'], [0.12, 'pony'], [0.06, 'bun'], [0.2, 'cap'], [0.12, 'sunhat'], [0.02, 'bald']]);
    if (r() < 0.14) pack = pick(PACKS);
    if (bottom === 'skirt' && !bare) hem = { col: pick(BEACH_TOPS), len: 0.42 };
  }
  // long hair, tails and buns are mostly hers, cropped and bald mostly his
  if (fem && (style === 'short' || style === 'bald') && r() < 0.7) style = r() < 0.55 ? 'long' : r() < 0.6 ? 'pony' : 'bun';
  else if (!fem && (style === 'long' || style === 'pony' || style === 'bun') && r() < 0.8) style = 'short';
  if (!fem && bottom === 'skirt') bottom = 'long';
  if (!fem && bottom !== 'skirt') hem = hem && kind === 'city' ? hem : null;
  if (bottom === 'skirt' && !hem) hem = { col: pants.clone(), len: 0.4 };
  if (bottom === 'skirt' && kind === 'walk') legs = r() < 0.5 ? dark : skin;
  if (bottom === 'tights') legs = pants;
  return { kind, top, sleeve, bottom, pants, legs, shoe, skin, hair, style, hat, hem, pack, fem, shirt, scarf, h, w };
}

interface Raw {
  /** Torso shell without the arms, one arm per side, the head and neck, the hands per side. */
  torso: THREE.BufferGeometry;
  armL: THREE.BufferGeometry;
  armR: THREE.BufferGeometry;
  head: THREE.BufferGeometry;
  handL: THREE.BufferGeometry;
  handR: THREE.BufferGeometry;
  pack: THREE.BufferGeometry;
  pantsL: THREE.BufferGeometry;
  pantsR: THREE.BufferGeometry;
  bootL: THREE.BufferGeometry;
  bootR: THREE.BufferGeometry;
}

/** A baked tone for a vertex: folds and the self-shade a flat colour lacks (position, then the normal's height). */
type Shade = (x: number, y: number, z: number, ny: number) => number;

const soft: Shade = (_x, _y, _z, ny) => 1 - 0.2 * Math.max(0, -ny);
const near = (y: number, at: number, span: number) => Math.max(0, 1 - Math.abs(y - at) / span);
/** A top: lighter over the shoulders, a soft gather at the waist (per-vertex noise here read as a check pattern). */
const cloth: Shade = (x, y, z, ny) => soft(x, y, z, ny) * (0.82 + 0.18 * THREE.MathUtils.smoothstep(y, 1.0, 1.4)) * (1 - 0.1 * near(y, 1.12, 0.1));
/** Trousers: darker between the legs, creases behind the knee and over the shoe. */
const trouser: Shade = (x, y, z, ny) => soft(x, y, z, ny) * (Math.abs(x) < 0.07 ? 0.78 : 1)
  * (1 + 0.16 * Math.sin(y * 95 + x * 60) * Math.max(near(y, KNEE, 0.1), near(y, 0.16, 0.1))) * (0.88 + 0.12 * THREE.MathUtils.smoothstep(y, 0.1, 0.8));
const strands: Shade = (x, y, z, ny) => (1 + 0.22 * Math.sin(x * 190 + z * 130) * Math.sin(y * 45)) * (0.85 + 0.2 * Math.max(0, ny));

/** Paint a geometry with one colour times a baked tone (non-indexed, position, normal and colour only), moved down by `dy`. */
function paint(g: THREE.BufferGeometry, c: THREE.Color, dy = 0, shade: Shade = soft): THREE.BufferGeometry {
  const src = g.index ? g.toNonIndexed() : g;
  const out = new THREE.BufferGeometry();
  const p = src.getAttribute('position'), nrm = src.getAttribute('normal');
  out.setAttribute('position', p.clone());
  out.setAttribute('normal', nrm.clone());
  const col = new Float32Array(p.count * 3);
  for (let i = 0; i < p.count; i++) {
    const k = shade(p.getX(i), p.getY(i), p.getZ(i), nrm.getY(i));
    col[i * 3] = c.r * k;
    col[i * 3 + 1] = c.g * k;
    col[i * 3 + 2] = c.b * k;
  }
  out.setAttribute('color', new THREE.BufferAttribute(col, 3));
  if (dy) out.translate(0, dy, 0);
  return out;
}

/** Keep the triangles of a non-indexed geometry for which `keep` (given the nine coordinates) says yes. */
function pick(g: THREE.BufferGeometry, keep: (v: number[]) => boolean): THREE.BufferGeometry {
  const p = g.getAttribute('position'), nrm = g.getAttribute('normal');
  const pos: number[] = [], nn: number[] = [];
  const v = new Array<number>(9);
  for (let i = 0; i + 2 < p.count; i += 3) {
    for (let k = 0; k < 3; k++) {
      v[k * 3] = p.getX(i + k);
      v[k * 3 + 1] = p.getY(i + k);
      v[k * 3 + 2] = p.getZ(i + k);
    }
    if (!keep(v)) continue;
    for (let k = 0; k < 3; k++) {
      pos.push(p.getX(i + k), p.getY(i + k), p.getZ(i + k));
      nn.push(nrm.getX(i + k), nrm.getY(i + k), nrm.getZ(i + k));
    }
  }
  const out = new THREE.BufferGeometry();
  out.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  out.setAttribute('normal', new THREE.Float32BufferAttribute(nn, 3));
  return out;
}

const cy = (v: number[]) => (v[1] + v[4] + v[7]) / 3;

/** Cut a non-indexed geometry at height y: [the part below, the part above] (triangles are split, so a hem or a sleeve end is a clean line). */
function splitY(g: THREE.BufferGeometry, y: number): [THREE.BufferGeometry, THREE.BufferGeometry] {
  const p = g.getAttribute('position'), nrm = g.getAttribute('normal');
  const out: [number[], number[]][] = [[[], []], [[], []]];
  type Vert = { p: number[]; n: number[] };
  const clip = (poly: Vert[], above: boolean): Vert[] => {
    const res: Vert[] = [];
    for (let i = 0; i < poly.length; i++) {
      const a = poly[i], b = poly[(i + 1) % poly.length];
      const da = a.p[1] - y, db = b.p[1] - y;
      const ina = above ? da >= 0 : da <= 0, inb = above ? db >= 0 : db <= 0;
      if (ina) res.push(a);
      if (ina !== inb) {
        const t = da / (da - db);
        res.push({ p: a.p.map((x, k) => x + (b.p[k] - x) * t), n: a.n.map((x, k) => x + (b.n[k] - x) * t) });
      }
    }
    return res;
  };
  for (let i = 0; i + 2 < p.count; i += 3) {
    const tri: Vert[] = [0, 1, 2].map((k) => ({ p: [p.getX(i + k), p.getY(i + k), p.getZ(i + k)], n: [nrm.getX(i + k), nrm.getY(i + k), nrm.getZ(i + k)] }));
    [false, true].forEach((above, side) => {
      const poly = clip(tri, above);
      for (let k = 1; k + 1 < poly.length; k++) {
        for (const q of [poly[0], poly[k], poly[k + 1]]) {
          out[side][0].push(...q.p);
          out[side][1].push(...q.n);
        }
      }
    });
  }
  const mk = ([pos, nn]: [number[], number[]]) => {
    const o = new THREE.BufferGeometry();
    o.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    o.setAttribute('normal', new THREE.Float32BufferAttribute(nn, 3));
    return o;
  };
  return [mk(out[0]), mk(out[1])];
}

/** Rotate a geometry about the X axis through (y0, z = 0): bends a forearm at the elbow or a shin at the knee. */
function bendAt(g: THREE.BufferGeometry, y0: number, ang: number): THREE.BufferGeometry {
  if (!ang) return g;
  return g.clone().translate(0, -y0, 0).rotateX(ang).translate(0, y0, 0);
}

const box = (w: number, h: number, d: number, x: number, y: number, z: number) => new THREE.BoxGeometry(w, h, d).translate(x, y, z);

/** A person made of rigid pieces hinged at the shoulders, hips and (for runners) knees: torso with arms, two legs. */
export class Person extends THREE.Group {
  readonly torso = new THREE.Group();
  readonly armL = new THREE.Group();
  readonly armR = new THREE.Group();
  readonly legL = new THREE.Group();
  readonly legR = new THREE.Group();
  readonly shinL: THREE.Group | null;
  readonly shinR: THREE.Group | null;
  /** A one-piece stand-in for when the person is far away: seven draw calls for a speck are too many. */
  far: THREE.Mesh | null = null;
  private away = false;

  constructor(m: { torso: THREE.Mesh; armL: THREE.Mesh; armR: THREE.Mesh; legL: THREE.Mesh; legR: THREE.Mesh; shinL?: THREE.Mesh; shinR?: THREE.Mesh }) {
    super();
    this.torso.position.y = HIP;
    this.torso.add(m.torso);
    this.armL.position.set(-SHOULDER_X, SHOULDER_Y - HIP, 0);
    this.armR.position.set(SHOULDER_X, SHOULDER_Y - HIP, 0);
    this.armL.add(m.armL);
    this.armR.add(m.armR);
    this.torso.add(this.armL, this.armR);
    this.legL.position.y = this.legR.position.y = HIP;
    this.legL.add(m.legL);
    this.legR.add(m.legR);
    this.shinL = m.shinL ? new THREE.Group() : null;
    this.shinR = m.shinR ? new THREE.Group() : null;
    if (this.shinL && m.shinL) {
      this.shinL.position.y = KNEE - HIP;
      this.shinL.add(m.shinL);
      this.legL.add(this.shinL);
    }
    if (this.shinR && m.shinR) {
      this.shinR.position.y = KNEE - HIP;
      this.shinR.add(m.shinR);
      this.legR.add(this.shinR);
    }
    this.add(this.torso, this.legL, this.legR);
  }

  /** Swap the jointed figure for its stand-in (or back): beyond ~100 m no one sees the legs move. */
  setFar(far: boolean) {
    if (!this.far || far === this.away) return;
    this.away = far;
    this.far.visible = far;
    this.torso.visible = this.legL.visible = this.legR.visible = !far;
  }

  get isFar() {
    return this.away;
  }

  /** Stride at `phase` (rad): legs and arms swing against each other, runners lean into it and bend the knee. */
  gait(phase: number, run: boolean) {
    const a = run ? 0.85 : 0.42, aa = run ? 0.85 : 0.4;
    const s = Math.sin(phase);
    this.legL.rotation.x = s * a;
    this.legR.rotation.x = -s * a;
    this.armL.rotation.x = -s * aa;
    this.armR.rotation.x = s * aa;
    this.torso.rotation.x = run ? -0.2 - 0.03 * Math.cos(phase * 2) : -0.04;
    if (this.shinL && this.shinR) {
      // the knee folds while the leg swings forward and nearly straightens under the body
      const k = (c: number) => -(0.25 + 1.05 * Math.max(0, c));
      this.shinL.rotation.x = k(Math.cos(phase));
      this.shinR.rotation.x = k(-Math.cos(phase));
    }
  }

  /** Legs on the pedals of a pedicab (the leg meshes already carry a bent knee). */
  pedal(phase: number) {
    this.legL.rotation.x = 1.0 + Math.sin(phase) * 0.45;
    this.legR.rotation.x = 1.0 - Math.sin(phase) * 0.45;
  }

  /** Standing about: a little weight on one leg, arms not quite level. */
  stand(seed: number) {
    const q = Math.sin(seed * 12.9898) * 0.5;
    this.legL.rotation.x = 0.1 * q;
    this.legR.rotation.x = -0.1 * q;
    this.armL.rotation.x = 0.1 * q;
    this.armR.rotation.x = -0.1 * q;
    this.armL.rotation.z = 0.04;
    this.armR.rotation.z = -0.04;
    this.torso.rotation.x = 0.02 * q;
  }

  /** Sat down, on a bench (thighs forward, shins down) or on the ground (legs stretched out). */
  sit(pose: 'bench' | 'ground', lean: number) {
    const bench = pose === 'bench';
    this.legL.rotation.x = this.legR.rotation.x = bench ? 1.2 : 1.4;
    this.legL.rotation.z = bench ? -0.07 : -0.14;
    this.legR.rotation.z = bench ? 0.07 : 0.14;
    if (this.shinL && this.shinR) this.shinL.rotation.x = this.shinR.rotation.x = bench ? -1.1 : -0.15;
    this.armL.rotation.x = this.armR.rotation.x = bench ? 0.5 : 0.3;
    this.torso.rotation.x = lean;
  }
}

/** A ring of a rounded section: height, half width, half depth, centre forward (-) or back (+). */
type Ring = [number, number, number, number?];

/** A smooth shell through elliptical rings; `warp` may move a vertex (hair falls, clothes drape). */
function shell(x: number, rings: Ring[], sides = 8, warp?: (p: number[], a: number, ring: number) => void): THREE.BufferGeometry {
  const pos: number[] = [], idx: number[] = [];
  for (const [j, [y, w, d, z = 0]] of rings.entries()) {
    for (let k = 0; k < sides; k++) {
      const a = k * 2 * Math.PI / sides;
      const p = [x + w * Math.cos(a), y, z + d * Math.sin(a)];
      warp?.(p, a, j);
      pos.push(p[0], p[1], p[2]);
      if (j === 0) continue;
      const i = j * sides + k, next = j * sides + (k + 1) % sides;
      idx.push(i - sides, i, next, i - sides, next, next - sides);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g.toNonIndexed();
}

/** Skull and jaw from the chin up (the neck is the first two rings), facing -Z. */
const HEAD: Ring[] = [
  [1.47, 0.052, 0.05, 0.006], [1.548, 0.042, 0.043, 0.006], [1.562, 0.037, 0.05, -0.024], [1.59, 0.062, 0.077, -0.012],
  [1.632, 0.073, 0.089, -0.006], [1.676, 0.077, 0.092, -0.002], [1.712, 0.079, 0.097, 0.002], [1.748, 0.072, 0.092, 0.006],
  [1.776, 0.05, 0.064, 0.008], [1.79, 0, 0, 0.008],
];

/** A flat facet through `pts` (counter-clockwise seen from -Z). */
function facet(pts: number[][]): THREE.BufferGeometry {
  const pos: number[] = [];
  for (let k = 1; k + 1 < pts.length; k++) pos.push(...pts[0], ...pts[k], ...pts[k + 1]);
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.computeVertexNormals();
  return g;
}

/** Depth of the face at x across it (the chords of the 12-sided head), a hair's breadth proud. */
function faceZ(x: number, y: number): number {
  let i = 1;
  while (i < HEAD.length - 2 && HEAD[i + 1][0] < y) i++;
  const [y0, w0, d0, z0 = 0] = HEAD[i], [y1, w1, d1, z1 = 0] = HEAD[i + 1], t = (y - y0) / (y1 - y0);
  const w = w0 + (w1 - w0) * t, d = d0 + (d1 - d0) * t, z = z0 + (z1 - z0) * t;
  const u = Math.min(1, Math.abs(x) / (w * 0.5));
  return z - d * (1 - 0.134 * u) - 0.0022;
}

/** Eyes, brows, nose and mouth: a few facets, enough to read as a face from the saddle. */
function face(skin: THREE.Color, hair: THREE.Color): THREE.BufferGeometry[] {
  const quad = (x: number, y: number, w: number, h: number, c: THREE.Color) => paint(facet([
    [x - w, y - h, faceZ(x - w, y - h)], [x - w, y + h, faceZ(x - w, y + h)], [x + w, y + h, faceZ(x + w, y + h)], [x + w, y - h, faceZ(x + w, y - h)],
  ]), c, 0, () => 1);
  const eye = new THREE.Color(0.02, 0.015, 0.012), brow = hair.clone().lerp(skin, 0.25).multiplyScalar(0.7);
  const lip = skin.clone().multiply(new THREE.Color(0.82, 0.5, 0.5));
  const out: THREE.BufferGeometry[] = [];
  for (const s of [-1, 1]) {
    out.push(quad(s * 0.029, 1.672, 0.011, 0.0055, eye), quad(s * 0.03, 1.694, 0.018, 0.004, brow));
  }
  out.push(quad(0, 1.614, 0.019, 0.0045, lip));
  const tip = [0, 1.64, faceZ(0, 1.64) - 0.017], top = [0, 1.678, faceZ(0, 1.678)];
  const l = [-0.014, 1.634, faceZ(-0.014, 1.634)], r = [0.014, 1.634, faceZ(0.014, 1.634)];
  out.push(paint(facet([top, tip, l]), skin, 0, () => 0.94), paint(facet([top, r, tip]), skin, 0, () => 1.04), paint(facet([l, tip, r]), skin, 0, () => 0.68));
  return out;
}

/** Hair as a shell over the skull: the face stays clear below the hairline, and long hair falls behind the shoulders. */
function hairGeometry(long: boolean): THREE.BufferGeometry {
  const skull = HEAD.slice(3, 9).map(([y, w, d, z = 0]): Ring => [y, w * 1.1 + 0.004, d * 1.09 + 0.004, z + 0.004]);
  const rings: Ring[] = [...(long ? [[1.43, 0.06, 0.03, 0.09], [1.47, 0.115, 0.06, 0.07], [1.54, 0.1, 0.08, 0.035]] as Ring[] : []), ...skull, [1.803, 0, 0, 0.012]];
  const low = long ? 3 : 0;
  return shell(0, rings, 10, (p, a, j) => {
    const front = -Math.sin(a), y = p[1];
    // the hairline: high on the forehead, lower at the temples, down to the nape behind
    const line = front > 0.8 ? 1.735 : front > 0.3 ? 1.7 : front > -0.3 ? (long ? 1.4 : 1.66) : 0;
    if (y < line) {
      p[0] *= 0.78;
      p[2] = j < low ? 0.04 : p[2] * 0.78 + 0.008;
    } else if (!long && j === low && front <= -0.3) p[1] += 0.03;
  });
}

function body(): Raw {
  const leg = (s: number) => shell(s * 0.092, [
    [0.07, 0.04, 0.043], [0.22, 0.045, 0.052, 0.006], [0.36, 0.058, 0.068, 0.012], [KNEE, 0.05, 0.054],
    [0.66, 0.068, 0.076], [0.85, 0.085, 0.093], [1.01, 0.062, 0.076],
  ], 7);
  const shoe = (s: number) => shell(s * 0.092, [
    [0, 0, 0, -0.04], [0.004, 0.052, 0.126, -0.045], [0.032, 0.056, 0.132, -0.045], [0.07, 0.049, 0.108, -0.03],
    [0.108, 0.044, 0.058, -0.002], [0.116, 0, 0],
  ], 6);
  const arm = (s: number) => shell(s * SHOULDER_X, [
    [0.915, 0.022, 0.027], [1.09, 0.041, 0.045], [ELBOW, 0.037, 0.041],
    [1.26, 0.039, 0.047], [1.35, 0.04, 0.049], [1.4, 0.033, 0.043], [1.425, 0, 0],
  ], 6);
  const hand = (s: number) => new THREE.SphereGeometry(1, 6, 4).scale(0.025, 0.06, 0.037).translate(s * SHOULDER_X, 0.87, -0.006);
  return {
    torso: shell(0, [
      [0.915, 0, 0], [0.97, 0.17, 0.118], [1.04, 0.156, 0.106], [1.12, 0.146, 0.098], [1.22, 0.163, 0.112, -0.008],
      [1.32, 0.182, 0.124, -0.012], [1.385, 0.186, 0.108, -0.004], [1.432, 0.15, 0.09], [1.468, 0.092, 0.072], [1.502, 0.054, 0.054],
    ], 10),
    head: shell(0, HEAD, 12),
    // a rucksack: flat against the back, squared at the bottom, rounded at the top
    pack: shell(0, [[1.075, 0, 0, 0.14], [1.085, 0.11, 0.05, 0.155], [1.2, 0.125, 0.068, 0.165], [1.34, 0.115, 0.062, 0.158], [1.405, 0.08, 0.045, 0.14], [1.42, 0, 0, 0.13]], 10),
    armL: arm(-1), armR: arm(1), handL: hand(-1), handR: hand(1),
    pantsL: leg(-1), pantsR: leg(1), bootL: shoe(-1), bootR: shoe(1),
  };
}

/** Narrower shoulders and waist, a little chest, wider hips. */
function shapeTorso(g: THREE.BufferGeometry, fem: boolean): THREE.BufferGeometry {
  if (!fem) return g;
  const out = g.clone(), p = out.getAttribute('position') as THREE.BufferAttribute;
  for (let i = 0; i < p.count; i++) {
    const y = p.getY(i);
    p.setX(i, p.getX(i) * (1 + 0.1 * near(y, 0.96, 0.12) - 0.13 * near(y, 1.14, 0.14) - 0.08 * near(y, 1.42, 0.14)));
    if (p.getZ(i) < 0) p.setZ(i, p.getZ(i) - 0.012 * near(y, 1.3, 0.09));
  }
  out.computeVertexNormals();
  return out;
}

/** Loose cloth round a leg: trousers below the knee stand off the shin. */
function loosen(g: THREE.BufferGeometry, x: number): THREE.BufferGeometry {
  const out = g.clone(), p = out.getAttribute('position') as THREE.BufferAttribute;
  for (let i = 0; i < p.count; i++) {
    const k = 1 + 0.3 * near(p.getY(i), 0.11, 0.4);
    p.setXYZ(i, x + (p.getX(i) - x) * k, p.getY(i), p.getZ(i) * k);
  }
  return out;
}

export class PersonKit {
  static forPark() {
    return new PersonKit(body());
  }

  private raw: Raw;
  private looks: Look[] = [];
  private byKind: Record<LookKind, number[]> = { run: [], walk: [], city: [], beach: [] };
  private cache = new Map<string, THREE.BufferGeometry>();
  private mat = patchMaterial(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.78, metalness: 0 }), { key: 'parkperson' });
  readonly material = this.mat;

  private constructor(raw: Raw, seed = 31) {
    this.raw = raw;
    const r = rng(seed);
    const sizes: [LookKind, number][] = [['run', 44], ['walk', 44], ['city', 36], ['beach', 36]];
    for (const [kind, n] of sizes) {
      for (let i = 0; i < n; i++) {
        this.byKind[kind].push(this.looks.length);
        this.looks.push(makeLook(kind, r));
      }
    }
  }

  /** The same figure (Rio's callers wait for it). */
  static async load(): Promise<PersonKit> {
    return PersonKit.forPark();
  }

  /** A look of this kind for whoever is being placed (callers pass their own generator so a spot's crowd is repeatable). */
  look(kind: LookKind, r: () => number): number {
    const l = this.byKind[kind];
    return l[Math.floor(r() * l.length)];
  }

  private memo(key: string, make: () => THREE.BufferGeometry) {
    let g = this.cache.get(key);
    if (!g) this.cache.set(key, (g = make()));
    return g;
  }

  /** Trunk, head, hair or hat, and the hem of a coat or skirt, with the hips at the origin. */
  private torsoGeo(i: number) {
    return this.memo(`t${i}`, () => {
      const lk = this.looks[i], r = this.raw;
      const waist = lk.shirt || lk.kind === 'city' ? 0.945 : 1.0;
      const bare = lk.top.equals(lk.skin);
      const [hips, chest] = splitY(shapeTorso(r.torso, lk.fem), waist);
      const parts = [
        paint(hips, lk.pants, 0, trouser), paint(chest, lk.top, 0, bare ? soft : cloth),
        // chin and jaw throw the neck into shade
        paint(r.head, lk.skin, 0, (_x, y, _z, ny) => (y < 1.558 ? 0.76 : 1 - 0.18 * Math.max(0, -ny))),
        ...face(lk.skin, lk.hair),
      ];
      const hair = (g: THREE.BufferGeometry) => parts.push(paint(g, lk.hair, 0, strands));
      const hat = (g: THREE.BufferGeometry) => parts.push(paint(g, lk.hat));
      for (const s of [-1, 1]) parts.push(paint(new THREE.SphereGeometry(1, 5, 3).scale(0.011, 0.026, 0.017).translate(s * 0.079, 1.657, 0.006), lk.skin, 0, () => 0.9));
      if (lk.style !== 'bald') hair(hairGeometry(lk.style === 'long'));
      if (lk.style === 'pony') {
        hair(shell(0, [[1.5, 0, 0, 0.13], [1.56, 0.028, 0.03, 0.145], [1.64, 0.04, 0.042, 0.135], [1.7, 0.03, 0.032, 0.11], [1.725, 0.012, 0.012, 0.085]], 7));
      } else if (lk.style === 'bun') {
        hair(new THREE.SphereGeometry(0.048, 8, 6).translate(0, 1.745, 0.105));
      } else if (lk.style === 'cap') {
        hat(new THREE.SphereGeometry(0.097, 12, 5, 0, Math.PI * 2, 0, Math.PI / 2).scale(1, 0.82, 1.14).translate(0, 1.737, 0.004));
        hat(new THREE.SphereGeometry(1, 9, 3).scale(0.07, 0.008, 0.062).rotateX(-0.12).translate(0, 1.737, -0.13));
      } else if (lk.style === 'beanie') {
        hat(new THREE.SphereGeometry(0.098, 12, 6, 0, Math.PI * 2, 0, Math.PI * 0.55).scale(1, 1.06, 1.16).translate(0, 1.722, 0.012));
      } else if (lk.style === 'sunhat') {
        hat(new THREE.CylinderGeometry(0.2, 0.215, 0.014, 14).translate(0, 1.742, 0));
        hat(new THREE.CylinderGeometry(0.088, 0.102, 0.072, 12).translate(0, 1.778, 0.004));
      }
      if (!bare) {
        // collar, and the shirt in the open front of a jacket
        parts.push(paint(new THREE.CylinderGeometry(0.052, 0.066, 0.03, 7, 1, true).translate(0, 1.498, 0.002), lk.shirt ?? lk.top, 0, () => (lk.shirt ? 1 : 0.7)));
        if (lk.shirt) {
          const f = lk.fem ? -0.018 : 0;
          parts.push(paint(facet([[0, 1.2, -0.128 + f], [-0.024, 1.33, -0.137 + f], [-0.046, 1.448, -0.087], [0.046, 1.448, -0.087], [0.024, 1.33, -0.137 + f]]), lk.shirt, 0, (_x, y) => 0.75 + (y - 1.2)));
        }
      }
      if (lk.scarf) parts.push(paint(new THREE.TorusGeometry(0.058, 0.022, 4, 8).rotateX(Math.PI / 2).translate(0, 1.492, -0.004), lk.scarf, 0, strands));
      if (lk.hem) {
        const len = lk.hem.len;
        const skirt = new THREE.CylinderGeometry(0.162, 0.175 + len * 0.22, len, 14, 2, true).scale(1, 1, 0.76);
        parts.push(paint(skirt.translate(0, 1.04 - len / 2, 0), lk.hem.col, 0, (x, y, z) => (0.86 + 0.14 * Math.sin(Math.atan2(z, x) * 9) * (1.04 - y) * 2.4) * (y < 1.06 - len ? 0.78 : 1)));
      }
      if (lk.pack) {
        parts.push(paint(r.pack, lk.pack));
        for (const s of [-1, 1]) parts.push(paint(box(0.026, 0.23, 0.02, 0, 0, 0).rotateX(0.24).translate(s * 0.095, 1.315, -0.102), lk.pack, 0, () => 0.8));
      }
      return mergeGeometries(parts.map((g) => (g.index ? g.toNonIndexed() : g)))!.translate(0, -HIP, 0);
    });
  }

  /** One arm, hinged at the shoulder (origin), with the forearm bent forward by `bend`. */
  private armGeo(i: number, side: -1 | 1, bend: number) {
    return this.memo(`a${i}:${side}:${bend}`, () => {
      const lk = this.looks[i], r = this.raw;
      const [fore, upper] = splitY(side < 0 ? r.armL : r.armR, ELBOW);
      // the inner side of an arm sits in the body's shade
      const inner: Shade = (x, y, z, ny) => soft(x, y, z, ny) * (side * x < SHOULDER_X - 0.02 ? 0.78 : 1) * (1 + 0.12 * Math.sin(y * 80 + z * 40) * near(y, ELBOW, 0.08));
      const up: THREE.BufferGeometry[] = [];
      const lower: THREE.BufferGeometry[] = [];
      const long = lk.sleeve === 'long';
      if (long) {
        up.push(paint(upper, lk.top, 0, inner));
        // the cuff stands off the wrist
        lower.push(paint(new THREE.CylinderGeometry(0.035, 0.033, 0.04, 6, 1, true).translate(side * SHOULDER_X, 0.945, 0), lk.top, 0, () => 0.72));
      } else {
        const end = lk.sleeve === 'short' ? 1.29 : 1.4;
        const [lo, hi] = splitY(upper, end);
        up.push(paint(hi, lk.top, 0, inner), paint(lo, lk.skin, 0, inner));
        if (!lk.top.equals(lk.skin)) up.push(paint(new THREE.CylinderGeometry(0.046, 0.048, 0.026, 6, 1, true).translate(side * SHOULDER_X, end, 0), lk.top, 0, () => 0.8));
      }
      lower.push(paint(fore, long ? lk.top : lk.skin, 0, inner), paint(side < 0 ? r.handL : r.handR, lk.skin));
      const lowerBent = bendAt(mergeGeometries(lower.map((g) => (g.index ? g.toNonIndexed() : g)))!, ELBOW, bend);
      const joint = paint(new THREE.SphereGeometry(0.038, 5, 3).translate(side * SHOULDER_X, ELBOW, 0), long ? lk.top : lk.skin, 0, inner);
      const arm = mergeGeometries([...up, lowerBent, joint].map((g) => (g.index ? g.toNonIndexed() : g)))!;
      // the shoulder sits inside the trunk and the upper arm runs out of it; her arms hang closer all the way down
      const p = arm.getAttribute('position') as THREE.BufferAttribute;
      for (let v = 0; v < p.count; v++) {
        const y = p.getY(v), k = THREE.MathUtils.clamp((y - ELBOW) / (SHOULDER_Y - ELBOW), 0, 1);
        p.setX(v, p.getX(v) - side * (0.008 * THREE.MathUtils.smoothstep(y, 0.95, ELBOW) + 0.034 * k ** 0.6 + (lk.fem ? 0.004 + 0.022 * THREE.MathUtils.smoothstep(y, 0.9, 1.4) : 0)));
      }
      return arm.translate(-side * SHOULDER_X, -SHOULDER_Y, 0);
    });
  }

  /** A leg in absolute coordinates: thigh (hip to knee) and shin with shoe (knee down), clothed by the look. */
  private legParts(i: number, side: -1 | 1): [THREE.BufferGeometry, THREE.BufferGeometry] {
    const lk = this.looks[i], r = this.raw;
    const key = `lp${i}:${side}`;
    const hit = this.cache.get(key + 't');
    if (hit) return [hit, this.cache.get(key + 's')!];
    const long = lk.bottom === 'long';
    const pants = long ? loosen(side < 0 ? r.pantsL : r.pantsR, side * 0.092) : side < 0 ? r.pantsL : r.pantsR;
    const tight = long || lk.bottom === 'tights';
    const bareShade: Shade = (x, y, z, ny) => soft(x, y, z, ny) * (Math.abs(x) < 0.07 ? 0.84 : 1);
    const dress = (g: THREE.BufferGeometry) => {
      if (tight) return paint(g, lk.pants, 0, trouser);
      if (lk.bottom === 'skirt') return paint(g, lk.legs, 0, bareShade);
      const [lo, hi] = splitY(g, 0.66);
      return mergeGeometries([paint(hi, lk.pants, 0, trouser), paint(lo, lk.legs, 0, bareShade)])!;
    };
    const thigh = dress(pick(pants, (v) => cy(v) >= KNEE));
    const kneeCol = tight ? lk.pants : lk.legs;
    const boot = side < 0 ? r.bootL : r.bootR;
    // a sole under the shoe: pale on trainers, dark on boots
    const sole = lk.kind === 'run' || lk.kind === 'beach' ? new THREE.Color(0.75, 0.74, 0.7) : new THREE.Color(0.03, 0.022, 0.018);
    const [under, upper] = splitY(boot, 0.026);
    const shin = mergeGeometries([
      dress(pick(pants, (v) => cy(v) < KNEE)), paint(upper, lk.shoe), paint(under, sole),
      paint(new THREE.SphereGeometry(long ? 0.056 : 0.05, 5, 3).translate(side * 0.092, KNEE, 0), kneeCol, 0, tight ? trouser : bareShade),
    ].map((g) => (g.index ? g.toNonIndexed() : g)))!;
    this.cache.set(key + 't', thigh);
    this.cache.set(key + 's', shin);
    return [thigh, shin];
  }

  /** A whole leg hinged at the hip (origin) with the knee bent by `bend` (negative folds the shin back). */
  private legGeo(i: number, side: -1 | 1, bend: number) {
    return this.memo(`l${i}:${side}:${bend}`, () => {
      const [thigh, shin] = this.legParts(i, side);
      return mergeGeometries([thigh, bendAt(shin, KNEE, bend)])!.translate(0, -HIP, 0);
    });
  }

  private mesh(g: THREE.BufferGeometry, shadow = true) {
    const m = new THREE.Mesh(g, this.mat);
    m.castShadow = shadow;
    return m;
  }

  private assemble(look: number, armBend: number, legBend: number, split: boolean): Person {
    const legs = ([-1, 1] as const).map((sd) => {
      if (!split) return { leg: this.mesh(this.legGeo(look, sd, legBend)), shin: undefined };
      const [thigh, shin] = this.legParts(look, sd);
      const th = this.memo(`th${look}:${sd}`, () => thigh.clone().translate(0, -HIP, 0));
      const sh = this.memo(`sh${look}:${sd}`, () => shin.clone().translate(0, -KNEE, 0));
      return { leg: this.mesh(th), shin: this.mesh(sh, false) };
    });
    return new Person({
      torso: this.mesh(this.torsoGeo(look)),
      armL: this.mesh(this.armGeo(look, -1, armBend), false), armR: this.mesh(this.armGeo(look, 1, armBend), false),
      legL: legs[0].leg, legR: legs[1].leg, shinL: legs[0].shin, shinR: legs[1].shin,
    });
  }

  /**
   * A person who moves, in the look `look`. Walkers are five pieces (torso, two arms, two legs with a straight
   * knee); runners also fold their knees and bend their elbows (seven); a pedicab rider's knees are already bent.
   */
  rigged(look: number, scale = 1, mode: 'walk' | 'run' | 'pedal' = 'walk'): Person {
    const lk = this.looks[look];
    const p = mode === 'run' ? this.assemble(look, 1.45, 0, true) : this.assemble(look, 0.25, mode === 'pedal' ? -1.05 : 0, false);
    p.scale.set(scale * lk.w, scale * lk.h, scale * lk.w);
    if (mode !== 'pedal') {
      // the stand-in is the figure caught mid-stride
      const run = mode === 'run';
      const far = new THREE.Mesh(this.baked(`${run ? 'fr' : 'fw'}${look}`, look, run ? 1.45 : 0.25, (q) => q.gait(0.9, run)), this.mat);
      far.visible = false;
      p.far = far;
      p.add(far);
    }
    return p;
  }

  /** The pose of a person as one merged mesh (1 draw call), feet or seat where the figure's origin is. */
  private baked(key: string, look: number, armBend: number, pose: (p: Person) => void) {
    return this.memo(key, () => {
      const p = this.assemble(look, armBend, 0, true);
      pose(p);
      p.updateMatrixWorld(true);
      const gs: THREE.BufferGeometry[] = [];
      p.traverse((o) => {
        const m = o as THREE.Mesh;
        if (m.isMesh) gs.push(m.geometry.clone().applyMatrix4(m.matrixWorld));
      });
      return mergeGeometries(gs)!;
    });
  }

  private place(g: THREE.BufferGeometry, look: number, scale: number) {
    const lk = this.looks[look];
    const m = new THREE.Mesh(g, this.mat);
    m.castShadow = true;
    m.scale.set(scale * lk.w, scale * lk.h, scale * lk.w);
    return m;
  }

  /** One merged mesh (1 draw call) for someone who just stands. */
  standing(look: number, scale = 1): THREE.Mesh {
    return this.place(this.baked(`st${look}`, look, 0.2, (p) => p.stand(look)), look, scale);
  }

  /** One merged mesh for someone sitting on a bench (knees bent, hands in the lap) or on the ground (legs out). */
  seated(look: number, scale = 1, pose: 'bench' | 'ground' = 'bench', lean = 0.1): THREE.Mesh {
    const l = Math.round(lean * 20) / 20;
    return this.place(this.baked(`se${look}:${pose}:${l}`, look, 0.9, (p) => p.sit(pose, l)), look, scale);
  }
}


function merged(parts: [THREE.BufferGeometry, THREE.Color][]): THREE.BufferGeometry {
  return mergeGeometries(parts.map(([g, c]) => paint(g.index ? g.toNonIndexed() : g, c)))!;
}

let accessoryMat: THREE.MeshStandardMaterial | null = null;
/** Vertex-coloured material shared by dogs, strollers and the like; freed with the world that holds it. */
export function accessoryMaterial() {
  return (accessoryMat ??= markShared(patchMaterial(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.8, metalness: 0.05 }), { key: 'parkacc' })));
}

/** A medium dog trotting along -Z: body, head, snout, ears, four legs, tail. */
export function dogGeometry(coat: string, dark: string): THREE.BufferGeometry {
  const c = new THREE.Color(coat), d = new THREE.Color(dark);
  return merged([
    [box(0.24, 0.26, 0.62, 0, 0.5, 0), c],
    [box(0.2, 0.2, 0.22, 0, 0.66, -0.4), c],
    [box(0.12, 0.1, 0.14, 0, 0.62, -0.55), d],
    [box(0.06, 0.12, 0.05, 0.08, 0.78, -0.35), d],
    [box(0.06, 0.12, 0.05, -0.08, 0.78, -0.35), d],
    [box(0.07, 0.38, 0.07, 0.08, 0.19, -0.22), c],
    [box(0.07, 0.38, 0.07, -0.08, 0.19, -0.22), c],
    [box(0.07, 0.38, 0.07, 0.08, 0.19, 0.24), c],
    [box(0.07, 0.38, 0.07, -0.08, 0.19, 0.24), c],
    [box(0.05, 0.05, 0.3, 0, 0.62, 0.42).rotateX(0.5), c],
  ]);
}

/** A pushchair seen from behind: frame, hood, canvas body, four wheels, handle. Front toward -Z. */
export function strollerGeometry(canvas: string): THREE.BufferGeometry {
  const c = new THREE.Color(canvas), frame = new THREE.Color(0.06, 0.06, 0.07), hood = c.clone().multiplyScalar(0.8);
  const wheel = (x: number, z: number, r: number) => new THREE.CylinderGeometry(r, r, 0.04, 10).rotateZ(Math.PI / 2).translate(x, r, z);
  return merged([
    [box(0.46, 0.2, 0.7, 0, 0.5, -0.08), c],
    [box(0.46, 0.3, 0.05, 0, 0.7, 0.26).rotateX(-0.35), c],
    [new THREE.SphereGeometry(0.26, 10, 6, 0, Math.PI * 2, 0, Math.PI / 2).scale(1, 0.9, 1.1).rotateX(-0.2).translate(0, 0.65, 0.05), hood],
    [box(0.04, 0.05, 0.8, 0.22, 0.32, -0.05), frame],
    [box(0.04, 0.05, 0.8, -0.22, 0.32, -0.05), frame],
    [box(0.5, 0.04, 0.04, 0, 0.98, 0.42), frame],
    [box(0.04, 0.6, 0.04, 0.22, 0.7, 0.4).rotateX(-0.3), frame],
    [box(0.04, 0.6, 0.04, -0.22, 0.7, 0.4).rotateX(-0.3), frame],
    [wheel(0.26, 0.32, 0.14), frame], [wheel(-0.26, 0.32, 0.14), frame],
    [wheel(0.26, -0.34, 0.1), frame], [wheel(-0.26, -0.34, 0.1), frame],
  ]);
}

/** A pedicab seen side-on moving along -Z: bicycle in front, passenger bench and canopy behind. */
export function pedicabGeometry(body: string, canopy: string): THREE.BufferGeometry {
  const b = new THREE.Color(body), cp = new THREE.Color(canopy), frame = new THREE.Color(0.07, 0.07, 0.08), seat = new THREE.Color(0.12, 0.1, 0.1);
  const wheel = (x: number, z: number, r: number) => new THREE.CylinderGeometry(r, r, 0.05, 14).rotateZ(Math.PI / 2).translate(x, r, z);
  return merged([
    [wheel(0, -1.5, 0.34), frame],
    [wheel(0.62, 0.15, 0.34), frame], [wheel(-0.62, 0.15, 0.34), frame],
    [box(0.05, 0.05, 1.5, 0, 0.62, -0.78).rotateX(0.15), frame],
    [box(0.4, 0.06, 0.2, 0, 0.82, -1.0), seat],
    [box(0.5, 0.05, 0.05, 0, 1.0, -1.5), frame],
    [box(1.35, 0.1, 1.05, 0, 0.5, 0.45), b],
    [box(1.2, 0.34, 0.06, 0, 0.78, 0.98), b],
    [box(1.0, 0.12, 0.72, 0, 0.62, 0.45), seat],
    [box(0.05, 1.0, 0.05, 0.64, 1.1, 0.0), frame], [box(0.05, 1.0, 0.05, -0.64, 1.1, 0.0), frame],
    [box(0.05, 1.0, 0.05, 0.64, 1.1, 0.95), frame], [box(0.05, 1.0, 0.05, -0.64, 1.1, 0.95), frame],
    [box(1.5, 0.06, 1.25, 0, 1.64, 0.48), cp],
  ]);
}

/** A thin leash from a hand to a collar, in the frame of whatever it is added to. */
export function leashGeometry(a: THREE.Vector3, b: THREE.Vector3): THREE.BufferGeometry {
  const d = b.clone().sub(a);
  const g = new THREE.BoxGeometry(0.015, 0.015, d.length());
  g.applyMatrix4(new THREE.Matrix4().lookAt(new THREE.Vector3(), d, new THREE.Vector3(0, 1, 0)));
  g.translate((a.x + b.x) / 2, (a.y + b.y) / 2, (a.z + b.z) / 2);
  return merged([[g, new THREE.Color(0.35, 0.05, 0.05)]]);
}

/** A beach towel or picnic rug lying flat: a coloured slab with a pale stripe, centred, 0.8 × 1.8 m. */
export function towelGeometry(colour: string, stripe: string): THREE.BufferGeometry {
  const c = new THREE.Color(colour), s = new THREE.Color(stripe);
  return merged([
    [box(0.85, 0.02, 1.8, 0, 0.012, 0), c],
    [box(0.85, 0.022, 0.16, 0, 0.013, -0.45), s],
    [box(0.85, 0.022, 0.16, 0, 0.013, 0.45), s],
  ]);
}

/** A surfboard standing on its tail in the sand: a flat ellipsoid, 2.1 m tall, with a stripe down the middle. */
export function surfboardGeometry(colour: string, stripe: string): THREE.BufferGeometry {
  const c = new THREE.Color(colour), s = new THREE.Color(stripe);
  const body = new THREE.SphereGeometry(1, 12, 10).scale(0.27, 1.05, 0.04).translate(0, 1.0, 0);
  const rail = new THREE.SphereGeometry(1, 8, 8).scale(0.04, 0.95, 0.045).translate(0, 1.02, 0);
  return merged([[body, c], [rail, s]]);
}

/** A taxi's roof sign: a pale lit box on a short foot, centred on the origin (set it on the roof of a car 1.48 m tall). */
export function taxiSignGeometry(): THREE.BufferGeometry {
  return merged([
    [box(0.16, 0.05, 0.08, 0, 0.025, 0), new THREE.Color(0.1, 0.1, 0.11)],
    [box(0.5, 0.15, 0.17, 0, 0.125, 0), new THREE.Color('#f4d35e')],
  ]);
}
