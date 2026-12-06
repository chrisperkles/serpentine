// London street wall: which kind of front a footprint gets (London stock brick, red brick, Portland stone, cream
// stucco) from where it stands along the route and from its OSM tags, and the facade-shader branch that draws the
// sash windows, stone bands and shop fronts (surfaces 17 to 19). The geometry itself is ViennaBlock.ts with the
// options built here: five to seven storeys of about 3.5 m, a cornice, a parapet or a slate mansard.

import * as THREE from 'three';
import type { Building } from '../geo/osm.ts';
import type { RouteIndex } from '../geo/route.ts';
import { rnd, simplify, type Builder } from './Buildings.ts';
import { addViennaBlock, outNormals, post, type ViennaOpts } from './ViennaBlock.ts';

/** Surface ids of the London facade shader: brick, Portland stone, stucco. */
export const LBRICK = 17, LSTONE = 18, LSTUCCO = 19;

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
  const step = (index as unknown as { route: { step: number } })['route'].step;
  metreAt = (x, z) => {
    const h = index.nearest(x, z, 700);
    return h.index < 0 ? -1 : h.index * step;
  };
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
  wall = wall!.clone().multiplyScalar(0.94 + rnd(seed + 5) * 0.12);
  opts.monument = LMONUMENT.test(bld.name ?? '') || (!!bld.part && !!bld.wallColour && mat !== 'glass' && mat !== 'metal');
  opts.surf = surf;
  opts.wall = wall;
  opts.roof = pick(SLATE, seed + 7);
  opts.banded = surf !== LBRICK;
  // OSM maps many terraces at their eaves or as two floors; a Nash terrace is three floors and an attic
  if (surf === LSTUCCO && !bld.part && zone === 'stucco') bld = { ...bld, height: Math.max(bld.height, 16), heightTagged: true };
  if (mat === 'glass' && bld.wallColour) {
    // the towers' tagged blues are saturated ultramarine: London glass is grey-green and silver
    const gc = londonColour(bld.wallColour);
    if (gc) {
      const hsl = { h: 0, s: 0, l: 0 };
      gc.getHSL(hsl, THREE.SRGBColorSpace);
      bld = { ...bld, wallColour: '#' + gc.setHSL(hsl.h, Math.min(hsl.s, 0.22), Math.max(hsl.l, 0.42), THREE.SRGBColorSpace).getHexString(THREE.SRGBColorSpace) };
    }
  }
  addViennaBlock(bld, b, heightAt, seed, ox, oz, opts);
  if (surf === LSTUCCO && !bld.part) colonnade(bld, b, heightAt, ox, oz, wall);
}

/**
 * The giant order of a Nash terrace: free-standing columns across the street-facing front from the first floor to the
 * entablature, a projecting band above them, and a pediment over the middle of a long front.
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
  const col = wall.clone().lerp(new THREE.Color().setRGB(0.95, 0.93, 0.86, THREE.SRGBColorSpace), 0.55);
  let budget = 60;
  for (let i = 0; i < local.length && budget > 0; i++) {
    const p = local[i], q = local[(i + 1) % local.length];
    const len = p.distanceTo(q);
    if (len < 16) continue;
    const e = new THREE.Vector2().subVectors(q, p).divideScalar(len);
    const o = nor[i];
    const mx = (p.x + q.x) / 2 + ox + o.x * 25, mz = (p.y + q.y) / 2 + oz + o.y * 25;
    if (routeIndex.nearest(mx, mz, 28).index < 0) continue;
    // a column every 3.6 m, stopping 2.5 m short of each end (the end pavilions stay plain)
    const m = Math.max(2, Math.floor((len - 5) / 3.6));
    const step = (len - 5) / m;
    for (let k = 0; k <= m && budget-- > 0; k++) {
      const t = 2.5 + k * step;
      post(b, p.x + e.x * t + o.x * 0.9, p.y + e.y * t + o.y * 0.9, e, 0.36, 0.36, bot, top, col);
    }
    // entablature band over the columns, and a shallow pediment over the centre
    const c = new THREE.Vector2((p.x + q.x) / 2, (p.y + q.y) / 2).addScaledVector(o, 0.9);
    b.box(c.x, c.y, e, (len - 4) / 2, 0.55, top, top + 0.8, col, 3);
    const wHalf = Math.min(len * 0.2, 9);
    const A = c.clone().addScaledVector(e, -wHalf), B = c.clone().addScaledVector(e, wHalf);
    const apex = new THREE.Vector3(c.x, top + 0.8 + wHalf * 0.22, c.y);
    const centre = new THREE.Vector3(c.x - o.x * 20, top + 0.9, c.y - o.y * 20);
    b.tri(new THREE.Vector3(A.x, top + 0.8, A.y), new THREE.Vector3(B.x, top + 0.8, B.y), apex, col, 3, centre);
  }
}

/** The facade branch for surfaces 17 to 19 (Buildings.ts splices it into the fragment shader). */
export const LONDON_GLSL = /* glsl */ `
    // London. 17: brick (stock or red) with white sashes, stone sills and flat-arch heads; 18: Portland stone with a
    // rusticated base, a tall first floor under pediments and a plain attic; 19: stucco with a giant order of columns.
    float kind = float(sid - 17);
    float uc = dot(wp.xz, vec2(-n.z, n.x)) / max(length(n.xz), 0.001);
    float bid = fHash(vec2(vBaseY * 7.31 + diffuseColor.r * 91.0, vTopY * 3.17 + diffuseColor.g * 57.0));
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
    float isStone = step(0.5, kind) * step(kind, 1.5);
    float isStucco = step(1.5, kind);
    // bays: a terrace house is two or three windows of about 2.6 m; stone fronts are wider and taller
    float bay = mix(mix(2.7, 3.2, h2), mix(3.2, 4.0, h2), isStone);
    bay = mix(bay, mix(3.5, 4.2, h2), isStucco);
    float gfh = mix(mix(3.6, 4.4, h3), mix(4.4, 5.4, h3), isStone);
    gfh = mix(gfh, 4.6, isStucco);
    float cz = total >= 14.0 ? 2.2 : 1.4;
    // stone and stucco: a taller first floor (piano nobile) over the base
    float pnh = (isStone + isStucco) * 4.4 * step(12.0, total);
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
      float shopW = mix(4.2, 6.0, h4);
      float seg = floor(uc / shopW);
      float sf = fract(uc / shopW);
      float sh = fHash(vec2(seg, bid * 13.0));
      float retail = step(0.3, h5) * (1.0 - isStucco * 0.7);
      float gy = hy / gfh;
      vec3 paint = mix(vec3(0.035, 0.035, 0.04), mix(vec3(0.04, 0.09, 0.07), mix(vec3(0.14, 0.04, 0.05), vec3(0.05, 0.07, 0.12), step(0.66, sh)), step(0.33, sh)), step(0.35, h6));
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
      float signLine = step(0.7, gy) * step(gy, 0.84) * step(0.1, sf) * step(sf, 0.9) * step(0.3, sh);
      vec3 shopCol = mix(base * 0.95, paint, step(gy, 0.13) * (1.0 - pil));
      shopCol = mix(shopCol, shopGlass, glassY * (1.0 - pil));
      shopCol = mix(shopCol, paint * 1.3, clamp(mull + transom, 0.0, 1.0) * glassY * (1.0 - pil));
      shopCol = mix(shopCol, paint, fascia * (1.0 - pil));
      shopCol = mix(shopCol, vec3(0.82, 0.76, 0.58) * (0.7 + 0.3 * sh), signLine * (1.0 - pil) * near);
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
      float rail2 = (isBrick + isStucco) * step(0.5, zone) * step(zone, 1.5) * step(abs(fy - 0.12), 0.05) * step(0.5, h5);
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
