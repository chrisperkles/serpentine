// London street wall: which kind of front a footprint gets (London stock brick, red brick, Portland stone, cream
// stucco) from where it stands along the route and from its OSM tags, and the facade-shader branch that draws the
// sash windows, stone bands and shop fronts (surfaces 17 to 19). The geometry itself is ViennaBlock.ts with the
// options built here: five to seven storeys of about 3.5 m, a cornice, a parapet or a slate mansard.

import * as THREE from 'three';
import type { Building } from '../geo/osm.ts';
import type { RouteIndex } from '../geo/route.ts';
import { rnd, simplify, type Builder } from './Buildings.ts';
import { addViennaBlock, outNormals, post, type ViennaOpts } from './ViennaBlock.ts';
import { addPalaceFront, isPalacePart, LPALACE, PALACE_STONE, setPalaceFront } from './londonPalace.ts';

/** Surface ids of the London facade shader: brick, Portland stone, stucco. */
export const LBRICK = 25, LSTONE = 26, LSTUCCO = 27;

const srgb = (r: number, g: number, b: number) => new THREE.Color().setRGB(r, g, b, THREE.SRGBColorSpace);

// London stock (yellow-brown, sooty), red brick, dark purple-brown engineering brick
const STOCK = [srgb(0.62, 0.53, 0.38), srgb(0.58, 0.49, 0.36), srgb(0.66, 0.57, 0.42), srgb(0.55, 0.47, 0.35), srgb(0.6, 0.5, 0.4)];
const RED = [srgb(0.45, 0.25, 0.2), srgb(0.5, 0.28, 0.22), srgb(0.42, 0.24, 0.2), srgb(0.53, 0.32, 0.25), srgb(0.38, 0.23, 0.2)];
const DARK = [srgb(0.33, 0.25, 0.22), srgb(0.38, 0.28, 0.24)];
// Portland stone weathers from cream to a sooty grey-buff
const PORTLAND = [srgb(0.88, 0.82, 0.68), srgb(0.84, 0.78, 0.66), srgb(0.9, 0.85, 0.72), srgb(0.78, 0.73, 0.62), srgb(0.86, 0.8, 0.67)];
const STUCCO = [srgb(0.9, 0.86, 0.74), srgb(0.92, 0.88, 0.77), srgb(0.88, 0.83, 0.7), srgb(0.93, 0.9, 0.8)];
const SLATE = [srgb(0.2, 0.22, 0.25), srgb(0.25, 0.26, 0.29), srgb(0.17, 0.18, 0.2), srgb(0.3, 0.3, 0.32)];

type Zone = 'park' | 'brick' | 'stucco' | 'stone' | 'city' | 'south';

/** Where in London the route is, by metres along it (the zones follow research/london/km-table.md). */
function zoneAt(s: number): Zone {
  if (s < 1200) return 'stone'; // The Mall, the Palace, Constitution Hill
  if (s < 5000) return 'brick'; // Hyde Park: embassies and mansion blocks on Knightsbridge, Bayswater
  if (s < 7000) return 'brick'; // Marylebone: Georgian and Victorian brick
  if (s < 11300) return 'stucco'; // Regent's Park Outer Circle
  if (s < 14300) return 'stone'; // Portland Place, Regent Street, the Quadrant, Haymarket, Trafalgar
  if (s < 15600) return 'stone'; // the Strand, the Embankment
  if (s < 18200) return 'city'; // Fleet Street, Ludgate Hill, Cannon Street, Eastcheap
  if (s < 22800) return 'south'; // Tooley Street to Waterloo: warehouses, mansion blocks, glass
  return 'stone'; // Westminster, Whitehall, The Mall
}

/** A tagged colour kept honest: OSM's `light_brown`, `darkbrown`, `yellow-brown` and the like are not CSS names. */
export function londonColour(c: string | undefined): THREE.Color | null {
  if (!c) return null;
  const k = c.toLowerCase().replace(/[\s_-]+/g, '');
  const table: Record<string, string> = {
    lightbrown: '#a8896a', darkbrown: '#5a4636', brown: '#7a5a42', yellowbrown: '#a89466', red: '#8a4636', darkred: '#6a3228',
    beige: '#cdbd9e', cream: '#e4dcc4', buff: '#c9b88e', white: '#e6e1d4', grey: '#9a9892', gray: '#9a9892', lightgrey: '#b8b6ae',
    lightgray: '#b8b6ae', darkgrey: '#6a6966', darkgray: '#6a6966', black: '#3a3836', yellow: '#cdb877', orange: '#b9754a',
    sandstone: '#c4b08a', stone: '#bdb59f', tan: '#bda47a', pink: '#c59a8a',
  };
  const css = table[k] ?? (/^#[0-9a-f]{3,8}$/i.test(c) ? c : null);
  if (!css) return null;
  try {
    const col = new THREE.Color().setStyle(css, THREE.SRGBColorSpace);
    const hsl = { h: 0, s: 0, l: 0 };
    col.getHSL(hsl, THREE.SRGBColorSpace);
    // a tagged green wall reads as mint paint on a tower block: leave it to the district's brick and stone
    if (hsl.h > 0.155 && hsl.h < 0.5 && hsl.s > 0.05) return null;
    // keep hue, tame the extremes: pure black, pure white and garish orange were all in the data
    return col.setHSL(hsl.h, Math.min(hsl.s, 0.5), Math.min(Math.max(hsl.l, 0.3), 0.8), THREE.SRGBColorSpace);
  } catch {
    return null;
  }
}

// the public buildings that get monument treatment (columns, pediments, balustrade): by name, or a tagged stone part
const LMONUMENT = /palace|cathedral|abbey|gallery|museum|hall\b|church|chapel|bank of england|mansion house|somerset|treasury|admiralty|parliament|college|theatre|opera|station|memorial|county|courts?\b|temple|synagogue|st\.? [a-z]+'?s|royal|institution|library|guildhall|exchange/i;
const pick = <T>(a: T[], seed: number) => a[Math.floor(rnd(seed) * a.length) % a.length];

/** Sets up the module for one route: the metre of the nearest route sample decides the district. */
let metreAt: ((x: number, z: number) => number) | null = null;
let routeIndex: RouteIndex | null = null;
export function setLondonRoute(index: RouteIndex) {
  routeIndex = index;
  setPalaceFront(index.route.frame);
  const step = index.route.step;
  metreAt = (x, z) => {
    const h = index.nearest(x, z, 700);
    return h.index < 0 ? -1 : h.index * step;
  };
}

function footprint(r: ArrayLike<number>): number {
  let a = 0;
  for (let i = 0; i < r.length; i += 2) a += r[i] * r[(i + 3) % r.length] - r[(i + 2) % r.length] * r[i + 1];
  return Math.abs(a) / 2;
}

/** Everything the facade of one London footprint needs, chosen from district, tags and a hash of its id. */
export function addLondonBlock(
  bld: Building, b: Builder, heightAt: (x: number, z: number) => number, seed: number, ox: number, oz: number,
) {
  const s = metreAt ? metreAt(bld.ring[0], bld.ring[1]) : 12000;
  const zone: Zone = s < 0 ? 'city' : zoneAt(s);
  const r = rnd(seed + 71);
  const mat = bld.material;
  let surf = LBRICK;
  let wall: THREE.Color;
  const opts: ViennaOpts = { storey: 3.55 };
  if (zone === 'stone' || zone === 'city') {
    // Portland stone fronts; the City is half stone, half brick and glass
    surf = zone === 'city' && r < 0.4 ? LBRICK : LSTONE;
    wall = surf === LSTONE ? pick(PORTLAND, seed) : pick(rnd(seed + 5) < 0.6 ? STOCK : RED, seed + 1);
  } else if (zone === 'stucco') {
    // the terraces round the park are stucco; the odd brick mansion block among them
    surf = r < 0.78 || (s > 9800 && s < 10800) ? LSTUCCO : LBRICK;
    wall = surf === LSTUCCO ? pick(STUCCO, seed) : pick(STOCK, seed);
  } else if (zone === 'south') {
    surf = r < 0.2 ? LSTONE : LBRICK;
    wall = surf === LSTONE ? pick(PORTLAND, seed) : pick(rnd(seed + 5) < 0.55 ? STOCK : r < 0.5 ? RED : DARK, seed + 1);
  } else {
    // Hyde Park to Marylebone: stock brick above all, red brick mansion blocks, some stucco and stone
    surf = r < 0.1 ? LSTUCCO : r < 0.22 ? LSTONE : LBRICK;
    wall = surf === LSTUCCO ? pick(STUCCO, seed) : surf === LSTONE ? pick(PORTLAND, seed) : pick(rnd(seed + 5) < 0.6 ? STOCK : RED, seed + 1);
  }
  if (mat === 'brick') {
    surf = LBRICK;
    if (!wall) wall = pick(STOCK, seed);
  }
  const tagged = londonColour(bld.wallColour);
  if (tagged && !(mat === 'glass')) wall = tagged;
  // a very pale tag (the Shell Centre's beige) is stone: in the brick shader it came out lime-washed
  if (surf === LBRICK && /^#f[0-9a-f]f[0-9a-f]/i.test(bld.wallColour ?? '')) {
    surf = LSTONE;
    wall = pick(PORTLAND, seed);
  }
  wall = wall!.clone().multiplyScalar(0.94 + rnd(seed + 5) * 0.12);
  opts.monument = LMONUMENT.test(bld.name ?? '') || (!!bld.part && !!bld.wallColour && mat !== 'glass' && mat !== 'metal');
  opts.surf = surf;
  opts.wall = wall;
  // a tower mapped as parts stacks one full block per stage: a deep cornice on each read as a pile of slabs
  if (bld.part) opts.cornice = 0.35;
  // Regent Street and the Quadrant: one warm cream stone front, which read as grey render in the street's shade
  if (s > 11900 && s < 13250 && surf === LSTONE && mat !== 'glass') {
    opts.wall = new THREE.Color().setStyle('#d8c9a6', THREE.SRGBColorSpace).multiplyScalar(0.94 + rnd(seed + 9) * 0.12);
  }
  // the Palace of Westminster and its neighbours on Parliament Square are honey-coloured limestone, not Portland
  if (s > 22800 && s < 23450 && (bld.part || opts.monument) && mat !== 'glass') {
    opts.surf = LSTONE;
    opts.wall = new THREE.Color().setStyle('#c7a873', THREE.SRGBColorSpace).multiplyScalar(0.94 + rnd(seed + 9) * 0.12);
  }
  // lodges, kiosks and huts beside Hyde Park and St James's Park stood as tall white towers with steep hats
  if (((s > 1500 && s < 5200) || s > 23450) && (!bld.part || bld.height < 8) && !LMONUMENT.test(bld.name ?? '') && footprint(bld.ring) < 320) {
    // a hipped slate roof over stock brick: flat-topped they read as toy boxes beside the lake
    bld = { ...bld, height: Math.min(bld.height, 4.6), heightTagged: true, roofTag: 'hipped' };
    opts.surf = LBRICK;
    opts.wall = pick(STOCK, seed).clone();
    opts.banded = false;
    opts.monument = false;
  }
  // the single-storey shops and workshops built against taller blocks: in stucco they were a blank white wall with
  // doors and windows adrift in it
  if (bld.height <= 5 && zone === 'south' && !bld.part) {
    opts.surf = LBRICK;
    opts.wall = pick(STOCK, seed).clone();
    opts.monument = false;
  }
  // south of the river the terraces end in parapets; pitched roofs on each narrow footprint cut into one another
  if (zone === 'south' && !bld.part && !opts.monument && footprint(bld.ring) < 160) bld = { ...bld, roofTag: 'flat' };
  // a cupola mapped with a roof taller than itself (Horse Guards) was drawn as a great black cone: a small lead dome
  if (bld.part && (bld.roofHeight ?? 0) >= bld.height) bld = { ...bld, roofHeight: 4.5, roofColour: '#8a9093' };
  opts.roof = pick(SLATE, seed + 7);
  opts.banded = surf !== LBRICK;
  // OSM maps many terraces at their eaves or as two floors; a Nash terrace is three floors and an attic
  if (surf === LSTUCCO && !bld.part && zone === 'stucco') bld = { ...bld, height: Math.max(bld.height, 16), heightTagged: true };
  if (mat === 'glass') {
    // the towers' tagged blues are saturated ultramarine: London glass is grey-green and silver (City Hall's egg is
    // tagged glass without a colour, and the Vienna glass palette's blue made it a blue ball on the skyline)
    const gc = londonColour(bld.wallColour) ?? new THREE.Color().setStyle('#8f9d98', THREE.SRGBColorSpace);
    if (gc) {
      const hsl = { h: 0, s: 0, l: 0 };
      gc.getHSL(hsl, THREE.SRGBColorSpace);
      bld = { ...bld, wallColour: '#' + gc.setHSL(hsl.h, Math.min(hsl.s, 0.22), Math.max(hsl.l, 0.42), THREE.SRGBColorSpace).getHexString(THREE.SRGBColorSpace) };
    }
  }
  if (mat === 'glass') b.setAux(-1);
  const palace = isPalacePart(bld);
  if (palace) Object.assign(opts, { surf: LPALACE, wall: PALACE_STONE.clone().multiplyScalar(0.95 + rnd(seed) * 0.08), monument: false, banded: true });
  // Shopfronts along Baker Street, Regent Street, the Strand and the City.
  const shops = (s > 5550 && s < 6670) || (s > 11900 && s < 13600) ||
    (s > 14100 && s < 16000) || (s > 16500 && s < 18000) || (s > 19100 && s < 21600);
  if (!palace && shops && !/church|school|house|garage|roof|shed|religious/.test(bld.kind)) {
    opts.frontage = (ring, sign, ground) => streetFront(b, ring, sign, ground, ox, oz, wall, seed);
  }
  // the height model holds roofs: one high sample under a big footprint lifted the storeys off the street, leaving a
  // blank plinth. London is flat, so no corner may stand much above the lowest one
  let low = Infinity;
  for (let i = 0; i < bld.ring.length; i += 2) {
    const h = heightAt(bld.ring[i], bld.ring[i + 1]);
    if (Number.isFinite(h)) low = Math.min(low, h);
  }
  const street = (x: number, z: number) => Math.min(heightAt(x, z), low + 1.2);
  addViennaBlock(bld, b, street, seed, ox, oz, opts);
  if (palace) addPalaceFront(b, street, ox, oz);
  if (surf === LSTUCCO && !bld.part) colonnade(bld, b, street, ox, oz, wall);
}

const PAINT = ['#264439', '#612932', '#24374b', '#494c4d', '#37342d'].map(c => new THREE.Color(c));
const BRASS = new THREE.Color('#c49e60');
const LINEN = new THREE.Color('#e3daca');

/** Projecting shop fittings go only on street-facing walls close to the route.
 * All solids are batched with the building, including the folded canvas valance. */
function streetFront(b: Builder, ring: THREE.Vector2[], sign: number, y: number, ox: number, oz: number, wall: THREE.Color, seed: number) {
  if (!routeIndex) return;
  const normals = outNormals(ring, sign);
  const light = wall.clone().lerp(LINEN, 0.46);
  const shade = wall.clone().multiplyScalar(0.52);
  let budget = 10;
  for (let i = 0; i < ring.length && budget; i++) {
    const p = ring[i], q = ring[(i + 1) % ring.length], len = p.distanceTo(q);
    if (len < 5) continue;
    const mx = (p.x + q.x) / 2 + ox, mz = (p.y + q.y) / 2 + oz;
    const hit = routeIndex.nearest(mx, mz, 37);
    if (hit.index < 0 || hit.dist < 7.5) continue;
    const o = normals[i], e = q.clone().sub(p).divideScalar(len);
    const facing = (routeIndex.route.x[hit.index] - mx) * o.x + (routeIndex.route.z[hit.index] - mz) * o.y;
    if (facing < 0.65 * hit.dist) continue;
    const P = (u: number, v: number, h: number) => new THREE.Vector3(p.x + e.x * u + o.x * v, y + h, p.y + e.y * u + o.y * v);
    const trim = (u: number, v: number, w: number, d: number, h: number, rise: number, c: THREE.Color) => {
      const a = P(u, v, h);
      b.box(a.x, a.z, e, w / 2, d / 2, a.y, a.y + rise, c, 3);
    };
    trim(len / 2, 0.11, len, 0.32, 3.92, 0.17, shade);
    trim(len / 2, 0.18, len, 0.46, 4.09, 0.16, light);
    const count = Math.max(1, Math.round(len / 5.7)), step = len / count;
    for (let j = 0; j < count && budget; j++, budget--) {
      const key = seed + i * 19 + j * 7, mid = (j + 0.5) * step;
      const c = pick(PAINT, key);
      const centre = P(mid, 1.65, 0);
      if (routeIndex.nearest(centre.x + ox, centre.z + oz, 5).index >= 0) continue;
      trim(mid - step / 2 + 0.19, 0.085, 0.32, 0.24, -0.5, 4.42, light);
      trim(mid - step / 2 + 0.19, 0.14, 0.45, 0.32, 3.56, 0.35, light);
      if (rnd(key + 11) < 0.48) {
        const a = mid - step * 0.42, z = mid + step * 0.42;
        const inside = P(mid, 0.3, 2.2);
        b.quad(P(a,-0.02,3.47), P(z,-0.02,3.47), P(z,1.52,2.88), P(a,1.52,2.88), c, 3, inside);
        trim(mid, 1.49, z - a, 0.085, 2.64, 0.25, c);
        trim(mid, 1.54, z - a, 0.025, 2.68, 0.04, LINEN);
      } else if (rnd(key + 17) < 0.48) {
        const u = mid - step * 0.35;
        trim(u, 0.62, 0.07, 1.4, 3.61, 0.065, BRASS);
        trim(u, 0.89, 0.13, 0.85, 2.69, 0.92, BRASS);
        trim(u, 0.89, 0.16, 0.74, 2.76, 0.78, c);
      }
    }
  }
}

/**
 * The giant order of a Nash terrace (Cumberland, Chester, Cornwall): Ionic columns standing clear of the wall across
 * the front that looks at the road, with a deep entablature over them (the shadow under it is what makes the order
 * read), a balustraded roof line, a portico that steps further out in the middle under a pediment with a blue
 * tympanum and white figures, and the pavilions at the ends.
 */
function colonnade(bld: Building, b: Builder, heightAt: (x: number, z: number) => number, ox: number, oz: number, wall: THREE.Color) {
  const ring = simplify(bld.ring);
  if (ring.length < 3 || !routeIndex) return;
  let gmax = -Infinity;
  for (const p of ring) gmax = Math.max(gmax, heightAt(p.x, p.y));
  if (!Number.isFinite(gmax)) return;
  const local = ring.map((p) => new THREE.Vector2(p.x - ox, p.y - oz));
  let a2 = 0;
  for (let i = 0; i < local.length; i++) { const p = local[i], q = local[(i + 1) % local.length]; a2 += p.x * q.y - q.x * p.y; }
  const sgn = Math.sign(a2);
  const nor = outNormals(local, sgn);
  const top = gmax + bld.height - 2.6, bot = gmax + 4.6;
  if (top - bot < 5) return;
  const col = wall.clone().lerp(new THREE.Color().setRGB(0.96, 0.94, 0.88, THREE.SRGBColorSpace), 0.7);
  const shade = wall.clone().multiplyScalar(0.6);
  const blue = new THREE.Color().setRGB(0.36, 0.58, 0.8, THREE.SRGBColorSpace);
  const white = new THREE.Color().setRGB(0.95, 0.95, 0.93, THREE.SRGBColorSpace);
  const rt = routeIndex;
  let budget = 160;
  for (let i = 0; i < local.length && budget > 0; i++) {
    const p = local[i], q = local[(i + 1) % local.length];
    const len = p.distanceTo(q);
    if (len < 16) continue;
    const e = new THREE.Vector2().subVectors(q, p).divideScalar(len);
    const o = nor[i];
    // only the front that looks at a road: the nearest route sample is out in front of it, within 110 m
    const mx = (p.x + q.x) / 2 + ox, mz = (p.y + q.y) / 2 + oz;
    const h = routeIndex.nearest(mx + o.x * 30, mz + o.y * 30, 110);
    if (h.index < 0 || (rt.route.x[h.index] - mx) * o.x + (rt.route.z[h.index] - mz) * o.y < 8) continue;
    // a column every 3.8 m, stopping 3 m short of each end (the end pavilions stay plain, stepped out a little)
    const m = Math.max(2, Math.floor((len - 6) / 3.8));
    const step = (len - 6) / m;
    const mid = len / 2, half = Math.min(len * 0.22, 12);
    const out = (t: number) => (Math.abs(t - mid) < half ? 3.2 : 1.9);
    // the portico block behind the central columns, and the end pavilions
    const cc = new THREE.Vector2((p.x + q.x) / 2, (p.y + q.y) / 2).addScaledVector(o, 0.9);
    b.setBase(gmax, top + 2.6);
    b.box(cc.x, cc.y, e, half + 0.8, 0.9, gmax - 0.4, top, wall, LSTUCCO);
    for (const t0 of [1.5, len - 1.5]) {
      const pc = new THREE.Vector2().copy(p).addScaledVector(e, t0).addScaledVector(o, 0.8);
      b.box(pc.x, pc.y, e, 2.2, 0.8, gmax - 0.4, top + 1.6, wall, LSTUCCO);
    }
    for (let k = 0; k <= m && budget-- > 0; k++) {
      const t = 3 + k * step;
      const d = out(t);
      const x = p.x + e.x * t + o.x * d, z = p.y + e.y * t + o.y * d;
      post(b, x, z, e, 0.6, 0.6, bot, bot + 0.6, col, 3);
      post(b, x, z, e, 0.46, 0.46, bot + 0.6, top - 0.9, col, 3);
      post(b, x, z, e, 0.62, 0.62, top - 0.9, top, col, 3);
    }
    // entablature: a deep band over the columns that reaches back to the wall, a cornice, a balustrade above
    b.setBase(gmax, top + 2.6);
    const bandD = 1.7, back = 0.9;
    for (const [t0, t1, d] of [[0, mid - half, 1.9], [mid - half, mid + half, 3.2], [mid + half, len, 1.9]] as const) {
      if (t1 - t0 < 1) continue;
      const c = new THREE.Vector2().copy(p).addScaledVector(e, (t0 + t1) / 2).addScaledVector(o, (d + 0.6 + back) / 2);
      b.box(c.x, c.y, e, (t1 - t0) / 2 - 0.2, (d + 0.6 - back) / 2, top, top + 1.4, col, 3);
      b.box(c.x, c.y, e, (t1 - t0) / 2 - 0.1, (d + 0.9 - back) / 2, top + 1.4, top + 1.7, wall, 3);
      b.box(c.x, c.y, e, (t1 - t0) / 2 - 0.6, 0.2 + (d - 0.3) / 2, top + 1.7, top + 2.6, wall.clone().lerp(col, 0.5), 3);
    }
    void bandD; void shade;
    // pediment over the portico, blue tympanum, white figures
    const c = new THREE.Vector2((p.x + q.x) / 2, (p.y + q.y) / 2).addScaledVector(o, 3.4);
    const wHalf = half + 0.9, rise = wHalf * 0.3, yb = top + 1.7;
    const A = c.clone().addScaledVector(e, -wHalf), B = c.clone().addScaledVector(e, wHalf);
    const inside = new THREE.Vector3(c.x - o.x * 20, yb + 1, c.y - o.y * 20);
    b.tri(new THREE.Vector3(A.x, yb, A.y), new THREE.Vector3(B.x, yb, B.y), new THREE.Vector3(c.x, yb + rise, c.y), col, 3, inside);
    const cf = c.clone().addScaledVector(o, 0.12);
    const A2 = cf.clone().addScaledVector(e, -wHalf * 0.86), B2 = cf.clone().addScaledVector(e, wHalf * 0.86);
    b.tri(new THREE.Vector3(A2.x, yb + 0.25, A2.y), new THREE.Vector3(B2.x, yb + 0.25, B2.y), new THREE.Vector3(cf.x, yb + rise * 0.8, cf.y), blue, 3, inside);
    for (let f = -6; f <= 6; f++) {
      const fh = 1.0 + 0.8 * Math.max(0, 1 - Math.abs(f) / 6) + 0.25 * rnd(i * 13 + f);
      const fx = cf.x + e.x * f * wHalf * 0.12, fz = cf.y + e.y * f * wHalf * 0.12;
      post(b, fx + o.x * 0.1, fz + o.y * 0.1, e, 0.28, 0.2, yb + 0.25, yb + 0.25 + fh, white, 3);
    }
    post(b, c.x, c.y, e, 0.4, 0.4, yb + rise, yb + rise + 1.8, white, 3);
  }
}

/** The facade branch for surfaces 17 to 19 (Buildings.ts splices it into the fragment shader). */
export const LONDON_GLSL = /* glsl */ `
    // London. 17: brick (stock or red) with white sashes, stone sills and flat-arch heads; 18: Portland stone with a
    // rusticated base, a tall first floor under pediments and a plain attic; 19: stucco with a giant order of columns.
    float kind = float(sid - 25);
    float uc = dot(wp.xz, vec2(-n.z, n.x)) / max(length(n.xz), 0.001);
    // The stone base and upper storeys use different colours on the same
    // building. Hash the shared elevations so the window grid spans the seam.
    float bid = fHash(vec2(vBaseY * 7.31, vTopY * 3.17));
    float total = vTopY - vBaseY;
    float h2 = fHash(vec2(bid, 2.0)), h3 = fHash(vec2(bid, 3.0)), h4 = fHash(vec2(bid, 4.0));
    float h5 = fHash(vec2(bid, 5.0)), h6 = fHash(vec2(bid, 6.0)), h7 = fHash(vec2(bid, 7.0));
    vec3 v = normalize(wp - cameraPosition);
    vec3 r = reflect(v, n);
    vec3 sky = atmoSky(normalize(vec3(r.x, abs(r.y) * 0.6 + 0.05, r.z)));
    float fres = pow(max(1.0 - abs(dot(-v, n)), 0.0), 3.0);
    float fwU = fwidth(uc), fwY = fwidth(hy);
    float near = 1.0 - smoothstep(25.0, 90.0, camD);
    float isBrick = step(kind, 0.5);
    float isPalace = step(2.5, kind);
    float isStone = step(0.5, kind) * step(kind, 1.5) + isPalace;
    float isStucco = step(1.5, kind) * step(kind, 2.5);
    // bays: a terrace house is two or three windows of about 2.6 m; stone fronts are wider and taller
    float bay = mix(mix(2.7, 3.2, h2), mix(3.2, 4.0, h2), isStone);
    bay = mix(bay, mix(3.5, 4.2, h2), isStucco);
    bay = mix(bay, 4.7, isPalace);
    float gfh = mix(mix(3.6, 4.4, h3), mix(4.4, 5.4, h3), isStone);
    gfh = mix(gfh, 4.6, isStucco);
    gfh = mix(gfh, 9.2, isPalace);
    float cz = total >= 14.0 ? 2.2 : 1.4;
    // stone and stucco: a taller first floor (piano nobile) over the base
    float pnh = (isStone + isStucco) * 4.4 * step(12.0, total) + isPalace * 0.9;
    float rem = max(total - cz - gfh - pnh, 0.0);
    float nUp = max(floor(rem / 3.4 + 0.5), 0.0);
    float fhu = rem / max(nUp, 1.0);
    float zone = 0.0, y0 = 0.0, fh = gfh;
    if (hy >= gfh && hy < gfh + pnh) { zone = 1.0; y0 = gfh; fh = pnh; }
    else if (hy >= gfh + pnh && hy < total - cz) { zone = 2.0; y0 = gfh + pnh; fh = fhu; }
    else if (hy >= total - cz) { zone = 3.0; y0 = total - cz; fh = cz; }
    float rawY = (hy - y0) / fh;
    float fIdx = zone > 1.5 ? floor(rawY) : 0.0;
    float fy = zone > 1.5 ? rawY - fIdx : clamp(rawY, 0.0, 1.0);
    float bi = floor(uc / bay);
    float fx = fract(uc / bay);
    float cell = fHash(vec2(bi, fIdx + zone * 7.0 + bid * 31.0));
    float fine = wallF * (1.0 - smoothstep(0.22, 0.6, max(fwU / bay, fwY / fh)));
    vec3 base = diffuseColor.rgb;
    // soot under the cornice and splash from the street, and a loose drift over patches of wall
    float calm = 1.0 - smoothstep(0.2, 0.6, max(fwU / 3.0, fwY / 3.0));
    base *= 1.0 + (0.9 + 0.2 * fHash(floor(vec2(uc / 3.0, hy / 3.0)) + bid) - 1.0) * calm;
    base *= 1.0 - 0.14 * smoothstep(8.0, 0.0, total - hy) - 0.1 * smoothstep(2.5, 0.0, hy);
    // brick: courses with a running bond, each brick a little different, only from close by
    float bcourse = 0.075;
    float bk = fHash(floor(vec2(uc / 0.225 + 0.5 * floor(hy / bcourse), hy / bcourse)));
    float mortar = (1.0 - smoothstep(0.0, 0.14, fract(hy / bcourse))) * (1.0 - smoothstep(0.1, 0.3, fwY / bcourse));
    base *= mix(1.0, 1.0 + (bk - 0.5) * 0.3 - 0.1 * mortar, isBrick * near);
    // stone and stucco coursing: wide joints in the stone, hair lines in the stucco
    float cj = (1.0 - smoothstep(0.0, 0.05, fract(hy / 0.62))) * (1.0 - smoothstep(0.12, 0.4, fwY / 0.62));
    base *= 1.0 - (isStone * 0.08 + isStucco * 0.02) * cj * near;
    vec3 stone = mix(base, vec3(0.9, 0.88, 0.8), 0.45);
    vec3 pane = mix(vec3(0.07, 0.08, 0.1), sky * 0.9, 0.2 + 0.6 * fres);
    vec3 col = base;
    if (zone < 0.5) {
      // street floor. Brick and stone blocks on the big streets: shop fronts with a dark fascia and a sign band;
      // terrace houses: a black door in a white surround, a window beside it, a stone plinth
      float shopW = mix(3.6, 5.4, h4);
      // some shops are two units wide, so neighbours differ in width as well as in colour
      float wide = step(0.55, fHash(vec2(floor(uc / (shopW * 2.0)), bid * 5.0)));
      float seg = wide > 0.5 ? floor(uc / (shopW * 2.0)) * 2.0 + 100.0 : floor(uc / shopW);
      float sf = wide > 0.5 ? fract(uc / (shopW * 2.0)) : fract(uc / shopW);
      float sh = fHash(vec2(seg, bid * 13.0));
      float sh2 = fHash(vec2(seg, bid * 29.0 + 3.0));
      // stucco terraces are houses: a part share of the shop front showed through them as ghost windows
      float retail = step(0.3, h5) * (1.0 - isStucco) * (1.0 - isPalace);
      float gy = hy / gfh;
      // fascia paint: black, racing green, oxblood, navy, cream, slate, mustard; every shop its own
      vec3 paint = vec3(0.035, 0.035, 0.04);
      paint = mix(paint, vec3(0.04, 0.12, 0.08), step(0.14, sh2));
      paint = mix(paint, vec3(0.2, 0.05, 0.06), step(0.28, sh2));
      paint = mix(paint, vec3(0.05, 0.08, 0.18), step(0.42, sh2));
      paint = mix(paint, vec3(0.62, 0.57, 0.44), step(0.56, sh2));
      paint = mix(paint, vec3(0.2, 0.23, 0.27), step(0.7, sh2));
      paint = mix(paint, vec3(0.5, 0.38, 0.12), step(0.84, sh2));
      vec3 shopGlass = mix(vec3(0.07, 0.065, 0.06), sky * 0.8, 0.15 + 0.5 * fres);
      // lit interiors: warm light, a shelf line, now and then a pale one
      float lit = step(0.35, sh);
      shopGlass = mix(shopGlass, mix(vec3(0.95, 0.74, 0.46), vec3(0.8, 0.82, 0.78), step(0.8, sh)) * (0.55 + 0.35 * gy), lit * 0.6 * (1.0 - 0.7 * fres));
      // glass between stone pilasters, a bulkhead below, a transom bar, a painted fascia with a cream sign band
      float pil = 1.0 - step(0.045, sf) * step(sf, 0.955);
      float glassY = step(0.13, gy) * step(gy, 0.64);
      float mull = step(fract(uc / 1.35), 0.03) * near;
      float transom = step(abs(gy - 0.5), 0.015) * near;
      float fascia = step(0.64, gy) * step(gy, 0.9);
      // Brass pinstripes and a recessed entrance between two display windows.
      float signLine = step(abs(abs(gy - 0.77) - 0.09), 0.009);
      float doorX = abs(sf - mix(0.21, 0.79, step(0.5, sh)));
      float recess = (1.0 - smoothstep(0.094, 0.12, doorX)) * step(gy, 0.635);
      float shelf = step(0.91, fract(gy * 6.0)) * step(gy, 0.45);
      float display = fHash(vec2(floor(uc * 4.0), floor(gy * 6.0) + bid));
      shopGlass *= 0.84 + 0.28 * display * step(gy, 0.45);
      shopGlass = mix(shopGlass, paint, shelf * 0.75 * near);
      vec3 shopCol = mix(base * 0.95, paint, step(gy, 0.13) * (1.0 - pil));
      shopCol = mix(shopCol, shopGlass, glassY * (1.0 - pil));
      shopCol = mix(shopCol, paint * 1.3, clamp(mull + transom, 0.0, 1.0) * glassY * (1.0 - pil));
      shopCol *= 1.0 - 0.57 * recess * near;
      shopCol = mix(shopCol, vec3(0.69, 0.48, 0.22), near * step(abs(doorX - 0.07), 0.009) * step(0.23,gy) * step(gy,0.36));
      shopCol = mix(shopCol, paint, fascia * (1.0 - pil));
      shopCol = mix(shopCol, vec3(0.82, 0.76, 0.58) * (0.7 + 0.3 * sh), signLine * (1.0 - pil) * near);
      // an awning over some shops: stripes in the shop's own colour and cream, a dark underside
      float awn = step(0.62, fHash(vec2(seg, bid * 17.0))) * step(0.5, gy) * step(gy, 0.7) * (1.0 - pil);
      float stripe = step(0.5, fract(uc / 0.4)) * near;
      vec3 awnC = mix(paint * 1.8 + 0.05, vec3(0.8, 0.77, 0.68), stripe);
      awnC = mix(awnC, paint * 0.5, step(gy, 0.54));
      shopCol = mix(shopCol, awnC, awn);
      shopCol = mix(shopCol, stone * 0.98, step(0.9, gy));
      // terrace house: door and window per bay
      float door = step(abs(fx - 0.5), 0.17) * step(0.0, hy - 0.5) * step(gy, 0.72) * step(mod(bi, 2.0), 0.5);
      float doorRim = step(abs(fx - 0.5), 0.22) * step(gy, 0.8) * step(mod(bi, 2.0), 0.5) - door;
      float fan = step(abs(fx - 0.5), 0.14) * step(0.72, gy) * step(gy, 0.9) * step(mod(bi, 2.0), 0.5);
      float gw = step(abs(fx - 0.5), 0.2) * step(0.3, gy) * step(gy, 0.84) * (1.0 - step(mod(bi, 2.0), 0.5));
      vec3 houseCol = base;
      houseCol = mix(houseCol, vec3(0.62, 0.6, 0.55), step(gy, 0.2) * 0.8);
      houseCol = mix(houseCol, vec3(0.9, 0.88, 0.82), clamp(doorRim + fan * 0.3, 0.0, 1.0));
      houseCol = mix(houseCol, vec3(0.04, 0.05, 0.06) + 0.04 * step(0.5, h7), door);
      float gwF = step(abs(fx - 0.5), 0.25) * step(0.26, gy) * step(gy, 0.88) * (1.0 - step(mod(bi, 2.0), 0.5)) - gw;
      houseCol = mix(houseCol, vec3(0.9, 0.88, 0.82), clamp(gwF, 0.0, 1.0));
      houseCol = mix(houseCol, pane * 0.9, gw);
      houseCol = mix(houseCol, vec3(0.9, 0.88, 0.82), gw * step(abs(fx - 0.5), 0.012) * near);
      col = mix(houseCol, shopCol, retail * step(14.0, total));
      // rusticated base of stone fronts
      col = mix(col, col * 0.9, isStone * 0.5);
      // plinth
      col = mix(col, col * 0.75, (1.0 - step(0.35, hy)) * 0.5);
      // the palace: deep-jointed rustication, two rows of small windows, no shops
      float gro = (1.0 - smoothstep(0.0, 0.07, fract(hy / 0.9))) * (1.0 - smoothstep(0.1, 0.4, fwY / 0.9));
      float pw = step(abs(fx - 0.5), 0.12) * (step(0.16, gy) * step(gy, 0.4) + step(0.58, gy) * step(gy, 0.84));
      vec3 pal = stone * (0.97 - 0.22 * gro * near);
      pal = mix(pal, pane * 0.85, pw * fine);
      col = mix(col, pal, isPalace);
    } else if (zone < 2.5) {
      // window row of this floor
      float ww = mix(0.2, 0.2 + 0.04 * h4, step(1.5, zone));
      float wy0 = 0.16, wy1 = 0.8;
      // brick terraces: tall sashes on the first floor, shorter above; the top floor of a mansard-less house is plain
      if (zone > 1.5) { wy0 = mix(0.2, 0.26, isBrick); wy1 = mix(0.78, 0.8, isBrick); }
      else { wy0 = 0.1; wy1 = 0.82; ww = 0.2; }
      float frameW = 0.045;
      float inX = step(abs(fx - 0.5), ww);
      float win = inX * step(wy0, fy) * step(fy, wy1);
      float frame = step(abs(fx - 0.5), ww + frameW) * step(wy0 - 0.04, fy) * step(fy, wy1 + 0.035) - win;
      float sillB = step(abs(fx - 0.5), ww + frameW + 0.05) * step(wy0 - 0.09, fy) * step(fy, wy0 - 0.03);
      // brick: a pale flat-arch head over each window; stone: a pediment over the first floor windows
      float head = isBrick * step(abs(fx - 0.5), ww + 0.045) * step(wy1 + 0.035, fy) * step(fy, wy1 + 0.1);
      float pt = 1.0 - (fy - wy1 - 0.035) / 0.16;
      float ped = (isStone + isStucco) * step(0.5, zone) * step(zone, 1.5) * step(mod(bi, 2.0), 0.5) * step(abs(fx - 0.5), (ww + 0.07) * clamp(pt, 0.0, 1.0)) * step(wy1 + 0.035, fy) * step(fy, wy1 + 0.195);
      float rx = (fx - (0.5 - ww)) / (2.0 * ww);
      float ry = (wy1 - fy) / (wy1 - wy0);
      float reveal = 1.0 - 0.45 * smoothstep(0.2, 0.0, ry) - 0.3 * smoothstep(0.15, 0.0, rx);
      // sashes: a meeting rail at the middle and glazing bars (2 over 2, 3 over 3 on Georgian fronts)
      float rail = win * step(abs(fy - mix(wy0, wy1, 0.5)), 0.012);
      float bars = win * (step(abs(fx - 0.5), 0.01) + step(abs(fx - 0.5 + ww * 0.5), 0.008) * step(0.5, h6) + step(abs(fx - 0.5 - ww * 0.5), 0.008) * step(0.5, h6)) * step(0.0, fy);
      float blind = step(0.58, cell) * step(0.78 - 0.5 * fract(cell * 7.3), (fy - wy0) / (wy1 - wy0));
      vec3 pn = mix(pane, vec3(0.7, 0.66, 0.58), blind * 0.8);
      pn = mix(pn, vec3(0.9, 0.72, 0.42) * 0.5, step(0.94, cell) * (1.0 - blind));
      // stucco: the giant order, columns on the bay joints rising over the first floor and the one above
      float dj = min(fx, 1.0 - fx);
      float colm = isStucco * step(1.0, zone) * step(zone, 2.5) * step(fIdx, 1.5) * step(dj, 0.07);
      float cc = clamp(dj / 0.07, 0.0, 1.0);
      float cyl = 0.62 + 0.38 * sqrt(max(1.0 - cc * cc, 0.0));
      // balcony rail across the first floor of brick and stucco terraces
      float baluster = (1.0 - smoothstep(0.065, 0.15, abs(fract(uc / 0.155) - 0.5))) * (1.0 - smoothstep(0.025, 0.11, fwU));
      float iron = max(step(abs(fy - 0.21), 0.012), baluster * step(0.045,fy) * step(fy,0.21));
      float rail2 = (isBrick + isStucco) * step(0.5, zone) * step(zone, 1.5) * iron * step(0.5, h5);
      col = base;
      col = mix(col, stone, clamp(sillB + head + ped, 0.0, 1.0) * fine);
      col = mix(col, vec3(0.92, 0.9, 0.84), frame * fine);
      col = mix(col, pn * reveal, win * fine);
      col = mix(col, vec3(0.92, 0.9, 0.84), clamp(rail + bars, 0.0, 1.0) * fine * near);
      col = mix(col, vec3(0.03, 0.03, 0.035), rail2 * fine);
      col = mix(col, stone * 1.04 * cyl, colm * fine);
      // a string course between the floors of brick houses
      col = mix(col, stone, isBrick * step(fy, 0.045) * step(1.5, zone) * 0.7 * fine);
    } else {
      // cornice zone: a stone band under a parapet
      col = mix(base, stone * 1.05, 0.8);
      col *= 1.0 - 0.25 * smoothstep(0.35, 0.0, (total - hy) / cz - 0.0) * 0.0;
    }
    col = mix(col, base * mix(0.84, 0.76, step(zone, 0.5)) + sky * 0.03, (1.0 - fine) * wallF * 0.9);
    diffuseColor.rgb = mix(diffuseColor.rgb, col, wallF);
`;
