// Rio de Janeiro's apartment walls: ten to fourteen storeys of pale render and pastel paint standing shoulder to
// shoulder, a balcony band on every floor, shopfronts and hotel awnings at street level, flat roofs with a
// set-back penthouse and a water tank; dark glass slabs for the big towers; low town houses in strong colours.
// Geometry here, windows and bands in the facade shader (Buildings.ts, surfaces 17 and 18, RIO_GLSL below).

import * as THREE from 'three';
import type { Building } from '../geo/osm.ts';
import type { RouteIndex } from '../geo/route.ts';
import { parseColour, rnd, simplify, type Builder } from './Buildings.ts';
import { outNormals } from './ViennaBlock.ts';

/** Surface ids: the facade, and the balcony slab-and-rail boxes in front of it. */
export const RIO_FACADE = 17, RIO_BALCONY = 18;
const TRIM = 3;

const srgb = (r: number, g: number, b: number) => new THREE.Color().setRGB(r, g, b, THREE.SRGBColorSpace);

// whites, creams and sand are most of the seafront; a few pastel yellows, greens, salmons and blue-greys break the row
const FRONT = [
  srgb(0.93, 0.92, 0.88), srgb(0.93, 0.92, 0.88), srgb(0.9, 0.89, 0.85), srgb(0.95, 0.9, 0.78), srgb(0.95, 0.9, 0.78),
  srgb(0.88, 0.82, 0.68), srgb(0.9, 0.84, 0.55), srgb(0.78, 0.84, 0.72), srgb(0.9, 0.76, 0.68), srgb(0.8, 0.82, 0.84),
  srgb(0.76, 0.84, 0.9), srgb(0.85, 0.8, 0.74),
];
const HOUSE = [
  srgb(0.9, 0.74, 0.32), srgb(0.82, 0.46, 0.36), srgb(0.52, 0.7, 0.8), srgb(0.9, 0.9, 0.85), srgb(0.62, 0.76, 0.52),
  srgb(0.86, 0.62, 0.7), srgb(0.95, 0.85, 0.5), srgb(0.78, 0.68, 0.55),
];
const DARK_GLASS = [srgb(0.13, 0.19, 0.23), srgb(0.2, 0.28, 0.32), srgb(0.1, 0.12, 0.14), srgb(0.28, 0.36, 0.38)];
const DECK = srgb(0.5, 0.49, 0.46);
const ROOF_TILE = [srgb(0.68, 0.36, 0.24), srgb(0.6, 0.32, 0.22), srgb(0.55, 0.52, 0.5)];
const TANK = srgb(0.86, 0.87, 0.88);
const TANK_BLUE = srgb(0.2, 0.42, 0.7);

/** The route being built around: balconies face the street the rider rides along. */
let street: RouteIndex | null = null;
export function setRioStreet(index: RouteIndex | null) {
  street = index;
}

function area2(r: THREE.Vector2[]): number {
  let a = 0;
  for (let i = 0; i < r.length; i++) {
    const p = r[i], q = r[(i + 1) % r.length];
    a += p.x * q.y - q.x * p.y;
  }
  return a;
}

/** One Rio building or 3D part: walls from the ground (or min_height) to the roof, a parapet, roof clutter and balconies. */
export function addRioBuilding(bld: Building, b: Builder, heightAt: (x: number, z: number) => number, seed: number, ox: number, oz: number) {
  const ring = simplify(bld.ring);
  if (ring.length < 3) return;
  let gmin = Infinity, gmax = -Infinity;
  for (const p of ring) {
    const h = heightAt(p.x, p.y);
    if (!Number.isFinite(h)) return;
    gmin = Math.min(gmin, h);
    gmax = Math.max(gmax, h);
  }
  const local = ring.map((p) => new THREE.Vector2(p.x - ox, p.y - oz));
  const a2 = area2(local);
  const area = Math.abs(a2) / 2;
  if (area < 1) return;
  const sgn = Math.sign(a2);
  let cx = 0, cz = 0;
  for (let i = 0; i < local.length; i++) {
    const p = local[i], q = local[(i + 1) % local.length];
    const w = p.x * q.y - q.x * p.y;
    cx += (p.x + q.x) * w;
    cz += (p.y + q.y) * w;
  }
  cx /= 3 * a2;
  cz /= 3 * a2;

  let height = Math.max(bld.height, 3.5);
  // a block-sized footprint with no height in OSM near the route is an apartment block, not a shed: seafront and
  // side-street blocks are 8 to 12 storeys (research/rio/facts.md, board photos). Mapped heights are never touched.
  const untagged = !bld.heightTagged && bld.levels === undefined && !bld.part;
  if (untagged && area > 320 && ['yes', 'apartments', 'residential', 'hotel'].includes(bld.kind) && street && street.nearest(bld.ring[0], bld.ring[1], 130).index >= 0) {
    height = Math.max(height, (8 + Math.floor(rnd(seed + 3) * 5)) * 3.05);
  }
  const top = gmax + height;
  const elevated = bld.minHeight !== undefined && bld.minHeight > 2;
  const bottom = elevated ? gmax + Math.min(bld.minHeight!, height - 1) : gmin - 0.6;
  const low = height < 8.5 && !bld.part;
  const floors = Math.max(1, bld.levels && bld.levels < 70 ? bld.levels : Math.round(height / (low ? 3.2 : 3.05)));

  // character: 0 balcony tower, 1 ribbon-window block, 2 dark glass slab, 3 low house
  const name = bld.name ?? '';
  const palace = /copacabana palace/i.test(name);
  let ty = 0;
  if (low) ty = 3;
  else if (palace) ty = 1;
  else if (height > 95 && !bld.wallColour) ty = 2;
  else {
    const r = rnd(seed + 5);
    ty = r < 0.62 ? 0 : r < 0.9 ? 1 : floors >= 7 ? 2 : 0;
  }
  const pick = <T,>(a: T[], k: number) => a[Math.floor(rnd(seed + k) * a.length)];
  let wall: THREE.Color;
  if (palace) wall = srgb(0.95, 0.94, 0.88);
  else if (ty === 2) wall = pick(DARK_GLASS, 6).clone();
  else if (ty === 3) wall = pick(HOUSE, 7).clone();
  else wall = pick(FRONT, 8).clone();
  if (bld.wallColour && ty !== 2 && !palace) {
    // OSM colours are loose: keep them pale and inside what paint can be
    const c = parseColour(bld.wallColour, wall).clone();
    const hsl = { h: 0, s: 0, l: 0 };
    c.getHSL(hsl, THREE.SRGBColorSpace);
    wall = c.setHSL(hsl.h, Math.min(hsl.s, 0.5), Math.min(Math.max(hsl.l, 0.5), 0.88), THREE.SRGBColorSpace);
  }
  const aux = ty * 100 + floors + (elevated ? 1000 : 0);
  b.setBase(elevated ? gmax + Math.min(bld.minHeight!, height - 1) : gmax, top);
  b.setAux(aux);

  // walls: each edge faces away from a point just inside it
  const nor = outNormals(local, sgn);
  const mid = new THREE.Vector3((0), 0, 0);
  for (let i = 0; i < local.length; i++) {
    const p = local[i], q = local[(i + 1) % local.length];
    if (p.distanceTo(q) < 1e-3) continue;
    const inside = mid.set((p.x + q.x) / 2 - nor[i].x * 30, (bottom + top) / 2, (p.y + q.y) / 2 - nor[i].y * 30).clone();
    b.quad(new THREE.Vector3(p.x, bottom, p.y), new THREE.Vector3(q.x, bottom, q.y), new THREE.Vector3(q.x, top, q.y), new THREE.Vector3(p.x, top, p.y), wall, RIO_FACADE, inside);
  }

  // roof: a deck, a parapet round it, and what stands on Rio roofs
  const roofLow = new THREE.Vector3(cx, top - 50, cz);
  const pitched = low && area < 260 && rnd(seed + 9) < 0.3;
  b.setAux(0);
  if (pitched) {
    // a low hip of terracotta over a small town house
    const apex = new THREE.Vector3(cx, top + 1.6, cz);
    const tile = pick(ROOF_TILE, 10);
    for (let i = 0; i < local.length; i++) {
      const p = local[i], q = local[(i + 1) % local.length];
      b.tri(new THREE.Vector3(p.x, top, p.y), new THREE.Vector3(q.x, top, q.y), apex, tile, TRIM, roofLow);
    }
    return;
  }
  const par = low ? 0.5 : 0.9;
  for (let i = 0; i < local.length; i++) {
    const p = local[i], q = local[(i + 1) % local.length];
    if (p.distanceTo(q) < 1e-3) continue;
    const inside = new THREE.Vector3((p.x + q.x) / 2 - nor[i].x * 30, top + par / 2, (p.y + q.y) / 2 - nor[i].y * 30);
    b.quad(new THREE.Vector3(p.x, top, p.y), new THREE.Vector3(q.x, top, q.y), new THREE.Vector3(q.x, top + par, q.y), new THREE.Vector3(p.x, top + par, p.y), wall, TRIM, inside);
  }
  for (const [i, j, k] of THREE.ShapeUtils.triangulateShape(local.map((p) => p.clone()), [])) {
    b.tri(new THREE.Vector3(local[i].x, top + 0.05, local[i].y), new THREE.Vector3(local[j].x, top + 0.05, local[j].y), new THREE.Vector3(local[k].x, top + 0.05, local[k].y), DECK, TRIM, roofLow);
  }
  if (!low && !bld.part && area > 140) {
    // longest edge as the roof's axes
    let best = 0;
    let dir = new THREE.Vector2(1, 0);
    for (let i = 0; i < local.length; i++) {
      const e = new THREE.Vector2().subVectors(local[(i + 1) % local.length], local[i]);
      if (e.length() > best) { best = e.length(); dir = e.clone().normalize(); }
    }
    const perp = new THREE.Vector2(-dir.y, dir.x);
    const inRing = (x: number, z: number) => {
      let inside = false;
      for (let i = 0, j = local.length - 1; i < local.length; j = i++) {
        const A = local[i], C = local[j];
        if (A.y > z !== C.y > z && x < ((C.x - A.x) * (z - A.y)) / (C.y - A.y) + A.x) inside = !inside;
      }
      return inside;
    };
    const spot = (du: number, dv: number, c: number) => {
      const x = cx + dir.x * du + perp.x * dv, z = cz + dir.y * du + perp.y * dv;
      for (const [ax, az] of [[0, 0], [c, 0], [-c, 0], [0, c], [0, -c]]) if (!inRing(x + ax, z + az)) return null;
      return [x, z] as const;
    };
    const span = Math.sqrt(area);
    // the set-back penthouse and stair block
    const s1 = spot((rnd(seed + 11) - 0.5) * span * 0.2, (rnd(seed + 12) - 0.5) * span * 0.15, 4);
    if (s1) b.box(s1[0], s1[1], dir, 3 + rnd(seed + 13) * 2.5, 2.4 + rnd(seed + 14), top + par, top + par + 2.9 + rnd(seed + 15), wall, TRIM);
    // a white or blue water tank on legs
    const s2 = spot((rnd(seed + 16) > 0.5 ? 1 : -1) * span * 0.25, (rnd(seed + 17) - 0.5) * span * 0.2, 2);
    if (s2) b.tank(s2[0], s2[1], 1.3, top + par + 0.4, top + par + 2.9, 0.35, rnd(seed + 18) > 0.5 ? TANK : TANK_BLUE, TRIM);
  }

  // balconies: a slab and rail on every floor of the walls that face the street, as real relief
  if (ty === 0 && floors >= 5 && !bld.part && street) {
    const gH = 4.2;
    const uh = (height - gH) / (floors - 1);
    if (uh < 2.6 || uh > 4.2) return;
    const slabCol = wall.clone().multiplyScalar(1.04);
    for (let i = 0; i < local.length; i++) {
      const p = local[i], q = local[(i + 1) % local.length];
      const L = p.distanceTo(q);
      if (L < 7) continue;
      const mx = (p.x + q.x) / 2 + ox, mz = (p.y + q.y) / 2 + oz;
      const o = street.nearest(mx + nor[i].x * 4, mz + nor[i].y * 4, 140);
      const n = street.nearest(mx - nor[i].x * 4, mz - nor[i].y * 4, 140);
      if (o.index < 0 || (n.index >= 0 && n.dist <= o.dist)) continue;
      const d = new THREE.Vector2().subVectors(q, p).divideScalar(L);
      const depth = 1.25;
      const len = L * 0.82;
      const bx = (p.x + q.x) / 2 + nor[i].x * (depth / 2 - 0.04);
      const bz = (p.y + q.y) / 2 + nor[i].y * (depth / 2 - 0.04);
      for (let f = 1; f < floors; f++) {
        const y = gmax + gH + (f - 1) * uh;
        b.setAux(y - 0.2);
        b.box(bx, bz, d, len / 2, depth / 2, y - 0.2, y + 1.0, slabCol, RIO_BALCONY);
      }
    }
  }
}

/**
 * Fragment code for surfaces 17 (facade) and 18 (balcony box), spliced into the facade shader like the Sydney
 * chunk. aux of 17 = type * 100 + storeys (+1000 on an elevated part); type 0 balcony tower, 1 ribbon windows,
 * 2 dark glass slab, 3 town house. Storeys are measured from the wall's own height, so the roof line always closes
 * on a floor. Windows smaller than a pixel fade to the mean of wall and glass.
 */
export const RIO_GLSL = /* glsl */ `
    float uc = dot(wp.xz, vec2(-n.z, n.x)) / max(length(n.xz), 0.001);
    float bid = fHash(floor(vec2(vBaseY * 7.31, vTopY * 3.17)));
    float bid2 = fHash(vec2(bid * 91.7, 3.0));
    vec3 v = normalize(wp - cameraPosition);
    vec3 r = reflect(v, n);
    vec3 sky = atmoSky(normalize(vec3(r.x, abs(r.y) * 0.6 + 0.05, r.z)));
    float fres = pow(max(1.0 - abs(dot(-v, n)), 0.0), 3.0);
    vec3 base = diffuseColor.rgb;
    vec3 pane = mix(vec3(0.07, 0.09, 0.11), sky * 0.85, 0.22 + 0.5 * fres);
    vec3 railCol = bid2 > 0.55 ? vec3(0.62, 0.64, 0.64) : vec3(0.1, 0.24, 0.26);
    if (sid == 18) {
      float t = wp.y - vAux;
      vec3 c18 = base;
      if (n.y < 0.5) {
        float post = step(0.9, fract(uc / 1.15)) ;
        vec3 rail = mix(railCol * 0.9, sky * 0.55 + railCol * 0.3, (bid2 > 0.55 ? 0.1 : 0.5) * (0.4 + fres));
        c18 = t < 0.2 ? base * 1.06 : mix(rail, base * 1.1, post * 0.8 * step(0.55, bid2));
      }
      diffuseColor.rgb = c18;
    } else {
      float aux0 = vAux;
      float elev = step(1000.0, aux0);
      aux0 -= elev * 1000.0;
      float ty = floor(aux0 / 100.0 + 0.001);
      float fl = max(aux0 - ty * 100.0, 1.0);
      float total = vTopY - vBaseY;
      float gH = ty > 2.5 ? 3.2 : (fl >= 5.0 ? 4.2 : 3.2);
      float uh = max((total - gH) / max(fl - 1.0, 1.0), 2.6);
      float inWall = step(hy, total + 0.2);
      float near = 1.0 - smoothstep(25.0, 90.0, camD);
      base *= 0.95 + 0.1 * fHash(floor(vec2(uc / 3.0, hy / 2.5)) + bid);
      float up = (hy - gH) / uh;
      float fy = fract(up);
      float bay = (ty > 1.5 && ty < 2.5) ? 1.6 : 3.2 + 0.8 * bid;
      float fx = fract(uc / bay);
      float fine = wallF * (1.0 - smoothstep(0.22, 0.6, max(fwidth(uc) / bay, fwidth(hy) / uh)));
      float k = fine * inWall;
      float gf = (1.0 - step(gH, hy)) * (1.0 - elev);
      vec3 col = base;
      // soot under the parapet and a stained plinth
      col *= 1.0 - 0.12 * smoothstep(1.2, 0.0, total - hy) - 0.14 * (1.0 - step(0.8, hy));
      if (ty < 0.5) {
        // balcony tower: slab edge, a rail band in front of a dark glazed door, wall above
        float slab = step(fy, 0.06);
        float inD = step(0.07, fx) * step(fx, 0.93);
        float zone = step(0.06, fy) * step(fy, 0.84);
        float door = inD * zone * step(gH, hy);
        vec3 recess = mix(vec3(0.045, 0.045, 0.05), pane * 0.7, step(0.46, fy) * 0.55);
        float railBand = door * step(fy, 0.34);
        col = mix(col, recess, door * k);
        col = mix(col, railCol * (0.8 + 0.4 * fres), railBand * k);
        col = mix(col, base * 1.08, slab * step(gH, hy) * k);
        float mull = door * step(abs(fx - 0.5), 0.025) * step(0.34, fy);
        col = mix(col, base * 1.1, mull * k);
        col *= 1.0 - 0.3 * smoothstep(0.84, 1.0, fy) * step(gH, hy) * k;
      } else if (ty < 1.5) {
        // ribbon windows: a band of sliding glass per floor between pale spandrels
        float inD = step(0.06, fx) * step(fx, 0.94);
        float win = inD * step(0.27, fy) * step(fy, 0.76) * step(gH, hy);
        float mull = win * step(abs(fx - 0.5), 0.02);
        col = mix(col, pane, win * k);
        col = mix(col, base * 1.08, mull * k);
        col = mix(col, base * 0.9, step(fy, 0.1) * step(gH, hy) * k * 0.6);
      } else if (ty < 2.5) {
        // dark glass slab: curtain wall with a spandrel at every floor and a mullion grid
        float spandrel = step(fy, 0.18) + step(0.93, fy);
        float grid = step(abs(fx - 0.5), 0.45) ;
        vec3 glassC = mix(base * 1.3, sky * 0.7, 0.3 + 0.55 * fres);
        col = mix(glassC, base * 1.5 + 0.03, min(spandrel, 1.0) * 0.8 * k + (1.0 - k) * 0.0);
        col = mix(col, base * 2.0 + 0.04, (1.0 - grid) * k * 0.7);
        col = mix(base * 1.25 + sky * 0.08, col, k);
      } else {
        // town house: framed windows and a door, strong paint
        float fh = 3.2;
        float fyh = fract(hy / fh);
        float ww = 0.17;
        float inX = step(0.5 - ww, fx) * step(fx, 0.5 + ww);
        float win = inX * step(0.3, fyh) * step(fyh, 0.8) * step(0.5, hy);
        float frame = win * (1.0 - step(0.5 - ww + 0.03, fx) * step(fx, 0.5 + ww - 0.03) * step(0.34, fyh) * step(fyh, 0.76));
        float door = step(0.84, fHash(vec2(floor(uc / bay), bid * 9.0))) * step(0.36, fx) * step(fx, 0.64) * step(hy, 2.2) * step(0.0, hy);
        col = mix(col, pane, win * (1.0 - door) * k);
        col = mix(col, vec3(0.92, 0.9, 0.85), frame * (1.0 - door) * k);
        col = mix(col, vec3(0.2, 0.12, 0.08), door * k);
      }
      if (ty < 2.5 && ty > -0.5) {
        // street level: shopfront glass, awnings, a lobby door; houses keep their plain ground floor
        float shopW = 4.0 + 1.5 * bid;
        float sseg = floor(uc / shopW);
        float sf = fract(uc / shopW);
        float sh = fHash(vec2(sseg, bid * 13.0));
        float glassF = step(0.06, sf) * step(sf, 0.94) * step(0.35, hy) * step(hy, gH * 0.7);
        vec3 shopGlass = mix(vec3(0.05, 0.045, 0.04), sky * 0.6, 0.1 + 0.5 * fres);
        shopGlass = mix(shopGlass, vec3(0.85, 0.66, 0.4) * 0.5, step(0.5, sh) * 0.45 * (1.0 - fres));
        float awning = step(0.04, sf) * step(sf, 0.96) * step(gH * 0.72, hy) * step(hy, gH * 0.94) * step(0.4, sh);
        vec3 ac = awnCol(fHash(vec2(sseg, bid * 5.0)));
        vec3 stripe = mix(ac, ac * 1.6 + 0.05, step(0.5, fract(uc / 0.45)) * near);
        vec3 gcol = base * 0.92;
        gcol = mix(gcol, shopGlass, glassF);
        gcol = mix(gcol, stripe * (0.75 + 0.25 * smoothstep(gH * 0.72, gH * 0.94, hy)), awning);
        col = mix(col, gcol, gf * fine * inWall);
      }
      col = mix(col, base * 0.82 + sky * 0.03, (1.0 - fine) * wallF * 0.9 * (ty > 1.5 && ty < 2.5 ? 0.3 : 1.0));
      diffuseColor.rgb = mix(diffuseColor.rgb, col, wallF);
    }
`;
