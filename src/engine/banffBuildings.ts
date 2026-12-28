// Banff's townsite and resorts (Buildings.ts style `banff`). OSM maps whole street blocks as one footprint (a mall, a
// hotel with three wings); drawn as one box that reads as a slab. Here a rectangular footprint is cut into bays along
// its street front, each with its own height, roof and wall: two to three storeys of timber, stucco and river stone
// under steep green or brown metal roofs, gable fronts and dormers, and glazed shop fronts with signs and awnings.
// Windows, boards, stones and roof seams are drawn in the facade shader from the surface ids below (BANFF_GLSL).

import * as THREE from 'three';
import type { Building } from '../geo/osm.ts';
import type { Builder } from './Buildings.ts';

/** Surface ids (vertex attribute `surf`): timber / stucco wall, river-stone wall, standing-seam metal roof, shop front. */
// 17-18 are Rio's, 25-27 London's: every style keeps its own surface ids in the one facade shader
export const BANFF_TIMBER = 21, BANFF_STONE = 22, BANFF_METAL = 23, BANFF_SHOP = 24;

const srgb = (r: number, g: number, b: number) => new THREE.Color().setRGB(r, g, b, THREE.SRGBColorSpace);
// siding and stucco: weathered browns, greys, cream, barn red, olive, ochre
const TIMBERS = [
  srgb(0.4, 0.27, 0.17), srgb(0.46, 0.43, 0.39), srgb(0.8, 0.73, 0.58), srgb(0.42, 0.19, 0.14), srgb(0.33, 0.36, 0.25),
  srgb(0.68, 0.53, 0.32), srgb(0.55, 0.4, 0.26), srgb(0.84, 0.8, 0.7), srgb(0.36, 0.3, 0.24),
];
const STONES = [srgb(0.5, 0.46, 0.4), srgb(0.58, 0.54, 0.47), srgb(0.44, 0.42, 0.4)];
// metal roofs: forest green, brown, dark grey, rust red
const ROOFS = [srgb(0.12, 0.27, 0.18), srgb(0.14, 0.3, 0.2), srgb(0.31, 0.18, 0.12), srgb(0.36, 0.22, 0.14), srgb(0.22, 0.23, 0.25), srgb(0.4, 0.17, 0.12)];
const FLAT_ROOF = srgb(0.3, 0.3, 0.31);

function rnd(seed: number) {
  const x = Math.sin(seed * 12.9898) * 43758.5453;
  return x - Math.floor(x);
}

const pick = <T,>(a: T[], r: number) => a[Math.min(a.length - 1, Math.floor(r * a.length))];

type RoofKind = 'front' | 'side' | 'flat';

interface Bay {
  ua: number;
  ub: number;
  /** Front and back of this bay's cross-section of the footprint (v), and its low and high ends. */
  vf: number;
  vb: number;
  lo: number;
  hi: number;
  floors: number;
  roof: RoofKind;
  top: number;
  stoneBase: boolean;
  wall: THREE.Color;
  roofCol: THREE.Color;
}

/** The longest stretch of the footprint's cross-section at u: [low v, high v], or null. */
function crossSection(pts: THREE.Vector2[], dir: THREE.Vector2, perp: THREE.Vector2, u: number): [number, number] | null {
  const vs: number[] = [];
  const n = pts.length;
  for (let i = 0; i < n; i++) {
    const p = pts[i], q = pts[(i + 1) % n];
    const pu = p.x * dir.x + p.y * dir.y, qu = q.x * dir.x + q.y * dir.y;
    if ((pu <= u && qu > u) || (qu <= u && pu > u)) {
      const t = (u - pu) / (qu - pu);
      vs.push((p.x * perp.x + p.y * perp.y) * (1 - t) + (q.x * perp.x + q.y * perp.y) * t);
    }
  }
  vs.sort((a, b) => a - b);
  let best: [number, number] | null = null;
  for (let i = 0; i + 1 < vs.length; i += 2) if (!best || vs[i + 1] - vs[i] > best[1] - best[0]) best = [vs[i], vs[i + 1]];
  return best;
}

/**
 * Draw one OSM building the Banff way. Returns false when the footprint cannot be cut into bays (churches and
 * part-buildings, slivers), so Buildings.ts falls back to its generic house.
 * `streetDist(x, z)`: distance from a world position to the ridden road (large far away), used to find the front.
 */
export function addBanffBuilding(
  bld: Building, b: Builder, heightAt: (x: number, z: number) => number, seed: number, ox: number, oz: number,
  streetDist: (x: number, z: number) => number,
): boolean {
  if (bld.part || bld.minHeight !== undefined) return false;
  const church = ['church', 'chapel', 'cathedral'].includes(bld.kind) || /church|chapel|cathedral/i.test(bld.name ?? '');
  if (church) return false;
  const n = bld.ring.length / 2;
  if (n < 3) return false;
  const pts: THREE.Vector2[] = [];
  for (let i = 0; i < n; i++) pts.push(new THREE.Vector2(bld.ring[i * 2], bld.ring[i * 2 + 1]));
  let gmin = Infinity, gmax = -Infinity;
  for (const p of pts) {
    const h = heightAt(p.x, p.y);
    if (!Number.isFinite(h)) return false;
    gmin = Math.min(gmin, h);
    gmax = Math.max(gmax, h);
  }
  // axes along the longest edge
  let best = 0;
  let dir = new THREE.Vector2(1, 0);
  for (let i = 0; i < n; i++) {
    const e = new THREE.Vector2().subVectors(pts[(i + 1) % n], pts[i]);
    if (e.length() > best) {
      best = e.length();
      dir = e.clone().normalize();
    }
  }
  const perp = new THREE.Vector2(-dir.y, dir.x);
  let u0 = Infinity, u1 = -Infinity, v0 = Infinity, v1 = -Infinity;
  for (const p of pts) {
    const u = p.x * dir.x + p.y * dir.y, v = p.x * perp.x + p.y * perp.y;
    u0 = Math.min(u0, u); u1 = Math.max(u1, u); v0 = Math.min(v0, v); v1 = Math.max(v1, v);
  }
  const L = u1 - u0, D = v1 - v0;
  if (L < 5 || D < 4) return false;

  const name = bld.name ?? '';
  const kind = bld.kind;
  let area = 0;
  for (let i = 0; i < n; i++) {
    const p = pts[i], q = pts[(i + 1) % n];
    area += p.x * q.y - q.x * p.y;
  }
  area = Math.abs(area) / 2;
  const utility = ['shed', 'garage', 'garages', 'roof', 'parking', 'transportation', 'toilets', 'service', 'container', 'carport', 'kiosk', 'industrial'].includes(kind);
  const lodge = ['hotel', 'apartments', 'motel', 'dormitory'].includes(kind) || /hotel|lodge|inn|resort|suites|motel|spa/i.test(name);
  const house = !lodge && ['detached', 'house', 'residential', 'semidetached_house', 'cabin', 'bungalow', 'terrace', 'hut'].includes(kind) && area < 420;

  // the street front: the long face nearer the road
  const um = (u0 + u1) / 2, vm = (v0 + v1) / 2;
  const faceDist = (v: number) => streetDist(dir.x * um + perp.x * v, dir.y * um + perp.y * v);
  const front = faceDist(v1) <= faceDist(v0) ? 1 : -1;
  const nearRoad = Math.min(faceDist(v0), faceDist(v1));

  const r = (k: number) => rnd(seed * 7.13 + k);
  const base = gmin - 0.6;
  // the avenue's hotels have shops at street level too
  const shopFronts = !house && !utility && nearRoad < (lodge ? 30 : 60);
  // a shop's ground floor is taller than the storeys above it
  const gf = utility ? 3 : shopFronts ? 4.0 : 3.2;
  // the townsite's height limit is three storeys
  const lowFloors = Math.min(3, bld.levels ? Math.max(1, bld.levels) : lodge ? 3 : house ? 2 : utility ? 1 : 2);
  const bayW = utility || house ? L : lodge ? 13 + r(1) * 7 : 6.5 + r(1) * 5.5;
  const count = Math.max(1, Math.round(L / bayW));
  const w: number[] = [];
  let cuts = 0;
  for (let i = 0; i < count; i++) {
    w.push(0.75 + r(10 + i) * 0.5);
    cuts += w[i];
  }
  const bays: Bay[] = [];
  let ua = u0;
  let lastTop = -1;
  let skipped = 0;
  for (let i = 0; i < count; i++) {
    const ub = i === count - 1 ? u1 : ua + (L * w[i]) / cuts;
    const bw = ub - ua;
    // cross-section of the footprint over the bay (the narrowest of three cuts, so the bay never leaves the footprint)
    let lo = -Infinity, hi = Infinity, ok = true;
    for (const f of [0.1, 0.5, 0.9]) {
      const cs = crossSection(pts, dir, perp, ua + bw * f);
      if (!cs) { ok = false; break; }
      lo = Math.max(lo, cs[0]);
      hi = Math.min(hi, cs[1]);
    }
    if (!ok || hi - lo < 3) { skipped++; ua = ub; continue; }
    let floors = lowFloors;
    // along the avenue buildings alternate between two and three storeys
    if (!utility && !house && count > 1) {
      const q = r(30 + i);
      floors = q < 0.3 ? lowFloors - 1 : q > 0.75 ? lowFloors + 1 : lowFloors;
      floors = Math.min(3, Math.max(2, floors));
    }
    let top = gmax + gf + (floors - 1) * 3.2 + (utility ? 0 : r(50 + i) * 0.7);
    if (Math.abs(top - lastTop) < 0.5 && !utility) top += 0.9;
    lastTop = top;
    const q2 = r(70 + i);
    let roof: RoofKind = utility ? 'flat' : bw < 11.5 ? (q2 < 0.62 ? 'front' : 'side') : q2 < 0.3 ? 'front' : 'side';
    if (utility && ['shed', 'garage', 'carport', 'roof', 'kiosk'].includes(kind)) roof = bw < 14 ? 'side' : 'flat';
    bays.push({
      ua, ub, lo, hi, vf: front > 0 ? hi : lo, vb: front > 0 ? lo : hi, floors, roof, top,
      stoneBase: lodge ? r(90 + i) < 0.78 : r(90 + i) < 0.35,
      wall: (lodge && r(110 + i) < 0.3 ? pick(STONES, r(120 + i)) : pick(TIMBERS, r(100 + i * 2.1))).clone(),
      roofCol: pick(ROOFS, r(130) * 0.55 + r(140 + i) * 0.45).clone(),
    });
    ua = ub;
  }
  if (!bays.length || skipped > count * 0.5) return false;
  // one roof colour per building so a block reads as a building, a second for the odd annex
  const mainRoof = pick(ROOFS, r(150));
  bays.forEach((bay, i) => { if (r(160 + i) < 0.78) bay.roofCol.copy(mainRoof); });

  // (u, v) are measured in the world frame; vertices are local to the bucket origin (ox, oz)
  const Q = (u: number, v: number, y: number) => new THREE.Vector3(dir.x * u + perp.x * v - ox, y, dir.y * u + perp.y * v - oz);

  bays.forEach((bay, i) => {
    const { ua, ub, top, vf, vb } = bay;
    const bmid = (vf + vb) / 2;
    const mid = Q((ua + ub) / 2, bmid, (base + top) / 2);
    b.setBase(gmax, top);
    b.setAux(gf);
    const sh = shopFronts && bay.floors >= 2;
    // On a deep lot it is the short end that faces the avenue. Test the
    // outward direction of each exposed wall before adding its shop windows.
    const facingStreet = (u: number, v: number, du: number, dv: number) => {
      const x = dir.x * u + perp.x * v, z = dir.y * u + perp.y * v;
      const d = streetDist(x, z);
      return d > 7 && d < 29 && streetDist(x + dir.x * du + perp.x * dv, z + dir.y * du + perp.y * dv) < d - 1.3;
    };
    const stone = STONES[(i + seed) % STONES.length];
    // one wall face from (u, v) a to b between heights; the ground floor is stone or a shop front
    const face = (pa: [number, number], pb: [number, number], isFront: boolean, from: number, to: number) => {
      if (to <= from + 0.01) return;
      const gTop = Math.min(to, gmax + gf);
      const shopHere = isFront && sh;
      const lowSurf = shopHere ? BANFF_SHOP : bay.stoneBase ? BANFF_STONE : BANFF_TIMBER;
      const lowCol = bay.stoneBase ? stone : bay.wall;
      if (from < gTop) b.quad(Q(pa[0], pa[1], from), Q(pb[0], pb[1], from), Q(pb[0], pb[1], gTop), Q(pa[0], pa[1], gTop), lowCol, lowSurf, mid);
      if (to > gTop) {
        const y0 = Math.max(from, gTop);
        b.quad(Q(pa[0], pa[1], y0), Q(pb[0], pb[1], y0), Q(pb[0], pb[1], to), Q(pa[0], pa[1], to), bay.wall, BANFF_TIMBER, mid);
      }
    };
    if ((sh || lodge) && top - gmax > 5 && facingStreet((ua + ub) / 2, vf, 0, front * 2)) {
      // Exposed timber brackets, a deep fascia and a standing-seam canopy.
      const w = ub - ua - 0.32;
      const centre = (ua + ub) / 2, y = gmax + gf - 0.35;
      const inset = vf - front * 0.05, lip = vf + front * 1.36;
      const a = centre - w / 2, c = centre + w / 2;
      b.quad(Q(a, inset, y), Q(c, inset, y), Q(c, lip, y - 0.5), Q(a, lip, y - 0.5), bay.roofCol, BANFF_METAL, Q(centre, vf, y - 2));
      const beam = Q(centre, lip, y);
      b.box(beam.x, beam.z, dir, w / 2, 0.08, y - 0.71, y - 0.48, TIMBERS[0], 3);
      for (const u of [a + 0.24, c - 0.24]) {
        const bracket = Q(u, vf + front * 0.65, y);
        b.box(bracket.x, bracket.z, perp, 0.73, 0.095, y - 0.71, y - 0.52, TIMBERS[1], 3);
      }
    }
    // a hotel's long front gets depth: a gabled pavilion stands out of the middle, timber balconies run beside it
    // (both long faces: a block lying across the avenue shows either)
    if ((lodge || area > 600) && !house && !utility && nearRoad < 90 && ub - ua > 8 && bay.floors >= 2) for (const [vw, out1] of [[vf, front], [vb, -front]] as const) {
      const uc = (ua + ub) / 2, hw = Math.min(2.8, (ub - ua) * 0.2), out = vw + out1 * 1.3;
      const inner = Q(uc, vw, (base + top) / 2), ridge = top + hw * 0.75;
      const light = TIMBERS[2 + ((seed + i) % 2) * 5];
      const wallQ = (u1: number, v1: number, u2: number, v2: number) => {
        b.quad(Q(u1, v1, base), Q(u2, v2, base), Q(u2, v2, gmax + gf), Q(u1, v1, gmax + gf), stone, BANFF_STONE, inner);
        b.quad(Q(u1, v1, gmax + gf), Q(u2, v2, gmax + gf), Q(u2, v2, top), Q(u1, v1, top), light, BANFF_TIMBER, inner);
      };
      wallQ(uc - hw, out, uc + hw, out);
      wallQ(uc - hw, vw, uc - hw, out);
      wallQ(uc + hw, out, uc + hw, vw);
      b.tri(Q(uc - hw, out, top), Q(uc + hw, out, top), Q(uc, out, ridge), light, BANFF_TIMBER, inner);
      const eave = top - 0.25, lip = out + out1 * 0.4, back = vw - out1 * 1.5, under = Q(uc, vw, top - 50);
      for (const s of [-1, 1]) b.quad(Q(uc + s * (hw + 0.4), lip, eave), Q(uc + s * (hw + 0.4), back, eave), Q(uc, back, ridge + 0.1), Q(uc, lip, ridge + 0.1), bay.roofCol, BANFF_METAL, under);
      for (let k = 0; k < bay.floors - 1; k++) {
        const y = gmax + gf + k * 3.2;
        for (const [a, c] of [[ua + 0.5, uc - hw - 0.3], [uc + hw + 0.3, ub - 0.5]] as const) {
          if (c - a < 1.6) continue;
          const half = (c - a) / 2;
          const slab = Q((a + c) / 2, vw + out1 * 0.55, 0), rail = Q((a + c) / 2, vw + out1 * 1.05, 0);
          b.box(slab.x, slab.z, dir, half, 0.55, y - 0.08, y + 0.1, TIMBERS[0], 3);
          b.box(rail.x, rail.z, dir, half, 0.05, y + 0.95, y + 1.08, TIMBERS[8], 3);
          b.box(rail.x, rail.z, dir, half, 0.025, y + 0.45, y + 0.53, TIMBERS[8], 3);
          for (let u = a; u <= c + 0.01; u += (c - a) / Math.max(1, Math.round((c - a) / 1.5))) {
            const post = Q(u, vw + out1 * 1.05, 0);
            b.box(post.x, post.z, dir, 0.055, 0.055, y, y + 0.98, TIMBERS[8], 3);
          }
        }
      }
    }
    face([ua, vf], [ub, vf], true, base, top);
    face([ua, vb], [ub, vb], false, base, top);
    // side walls: full height where there is no neighbour or the neighbour does not reach this far across, else only above the lower neighbour
    for (const [nb, u] of [[bays[i - 1], ua], [bays[i + 1], ub]] as const) {
      if (!nb || Math.abs(nb.ub - nb.ua) < 0.01 || (nb.ub !== ua && nb.ua !== ub)) {
        face([u, bay.lo], [u, bay.hi], sh && facingStreet(u, bmid, u === ua ? -2 : 2, 0), base, top);
        continue;
      }
      const a = Math.max(bay.lo, nb.lo), c = Math.min(bay.hi, nb.hi);
      if (a < c) face([u, a], [u, c], false, Math.min(top, nb.top), top);
      if (bay.lo < a) face([u, bay.lo], [u, Math.min(a, bay.hi)], false, base, top);
      if (bay.hi > c) face([u, Math.max(c, bay.lo)], [u, bay.hi], false, base, top);
    }
    const left = bays[i - 1] && bays[i - 1].ub === ua ? bays[i - 1] : undefined;
    const right = bays[i + 1] && bays[i + 1].ua === ub ? bays[i + 1] : undefined;
    // roof
    const rc = Q((ua + ub) / 2, bmid, top - 50);
    const ovF = 0.55, ovS = 0.45;
    const uL = left ? ua : ua - ovS, uR = right ? ub : ub + ovS;
    const pitch = THREE.MathUtils.degToRad(utility ? 18 : lodge ? 36 + r(170 + i) * 6 : 40 + r(170 + i) * 8);
    const bw = ub - ua, depth = Math.abs(vf - vb);
    if (bay.roof === 'flat') {
      b.quad(Q(ua, vf, top), Q(ub, vf, top), Q(ub, vb, top), Q(ua, vb, top), FLAT_ROOF, BANFF_METAL, rc);
      b.quad(Q(ua, vf, top), Q(ub, vf, top), Q(ub, vf, top + 0.5), Q(ua, vf, top + 0.5), bay.wall, BANFF_TIMBER, mid);
    } else if (bay.roof === 'front') {
      // ridge runs from front to back over the bay's middle; the gable faces the street
      const rise = Math.min(bw / 2 * Math.tan(pitch), 5.6);
      const um2 = (ua + ub) / 2;
      const eave = top - ovS * (rise / (bw / 2));
      const vF = vf + front * ovF, vB = vb - front * 0.3;
      const rF = Q(um2, vF, top + rise), rB = Q(um2, vB, top + rise);
      b.quad(Q(uL, vF, eave), Q(uL, vB, eave), rB, rF, bay.roofCol, BANFF_METAL, rc);
      b.quad(Q(uR, vF, eave), Q(uR, vB, eave), rB, rF, bay.roofCol, BANFF_METAL, rc);
      b.tri(Q(ua, vf, top), Q(ub, vf, top), Q(um2, vf, top + rise), bay.wall, BANFF_TIMBER, mid);
      b.tri(Q(ua, vb, top), Q(ub, vb, top), Q(um2, vb, top + rise), bay.wall, BANFF_TIMBER, mid);
    } else {
      // ridge parallel to the street; a deep block gets a flat top between the slopes
      const half = depth / 2;
      const rise = Math.min(half * Math.tan(pitch), 5.2);
      const run = Math.max(0.5, Math.min(half - 0.6, rise / Math.tan(pitch)));
      const vr1 = vf - front * run, vr2 = vb + front * run;
      const eave = top - ovF * (rise / run);
      const eF = Q(uL, vf + front * ovF, eave), eF2 = Q(uR, vf + front * ovF, eave);
      const eB = Q(uL, vb - front * ovF, eave), eB2 = Q(uR, vb - front * ovF, eave);
      const rF = Q(uL, vr1, top + rise), rF2 = Q(uR, vr1, top + rise);
      const rB = Q(uL, vr2, top + rise), rB2 = Q(uR, vr2, top + rise);
      b.quad(eF, eF2, rF2, rF, bay.roofCol, BANFF_METAL, rc);
      b.quad(eB, eB2, rB2, rB, bay.roofCol, BANFF_METAL, rc);
      if (run < half - 0.7) b.quad(rF, rF2, rB2, rB, FLAT_ROOF, BANFF_METAL, rc);
      // gable end triangles where the building ends or the neighbour is lower
      const endTri = (u: number) => b.quad(Q(u, vf, top), Q(u, vb, top), Q(u, vr2, top + rise), Q(u, vr1, top + rise), bay.wall, BANFF_TIMBER, mid);
      if (!left || left.top < top - 0.3) endTri(ua);
      if (!right || right.top < top - 0.3) endTri(ub);
      // dormers on the front slope: a small box with its own gable, one every ~5 m on wide bays
      if (bw > 7 && !utility && run > 1.8) {
        const nd = Math.max(1, Math.floor(bw / 5.2));
        for (let d = 0; d < nd; d++) {
          const du = ua + (bw * (d + 0.5)) / nd;
          const dw = 0.8;
          const vS = vf - front * run * 0.38;
          const yS = eave + (top + rise - eave) * 0.46;
          const yW = yS + 1.7;
          const vFront = vS + front * 0.1;
          const vBack = vS - front * 1.4;
          const dc = Q(du, vS, yS + 1);
          b.quad(Q(du - dw, vFront, yS - 0.4), Q(du + dw, vFront, yS - 0.4), Q(du + dw, vFront, yW), Q(du - dw, vFront, yW), bay.wall, BANFF_TIMBER, dc);
          for (const s of [-dw, dw]) b.quad(Q(du + s, vFront, yS - 0.4), Q(du + s, vBack, yS - 0.4), Q(du + s, vBack, yW), Q(du + s, vFront, yW), bay.wall, BANFF_TIMBER, dc);
          const dr = 0.75;
          const dRoof = Q(du, vS, yW + 1.5);
          b.quad(Q(du - dw - 0.2, vFront + front * 0.25, yW - 0.05), Q(du - dw - 0.2, vBack, yW + 0.2), Q(du, vBack, yW + dr), Q(du, vFront + front * 0.25, yW + dr), bay.roofCol, BANFF_METAL, dRoof);
          b.quad(Q(du + dw + 0.2, vFront + front * 0.25, yW - 0.05), Q(du + dw + 0.2, vBack, yW + 0.2), Q(du, vBack, yW + dr), Q(du, vFront + front * 0.25, yW + dr), bay.roofCol, BANFF_METAL, dRoof);
          b.tri(Q(du - dw, vFront, yW), Q(du + dw, vFront, yW), Q(du, vFront, yW + dr), bay.wall, BANFF_TIMBER, dc);
        }
      }
    }
  });
  // a stone chimney on houses
  if (house) {
    const bay = bays[0];
    const cu = bay.ua + (bay.ub - bay.ua) * (0.3 + r(200) * 0.4);
    b.box(dir.x * cu + perp.x * vm - ox, dir.y * cu + perp.y * vm - oz, dir, 0.45, 0.45, bay.top - 1, bay.top + 4.4, STONES[0], BANFF_STONE);
  }
  return true;
}

/**
 * Fragment code for the Banff surfaces, spliced into the facade shader: 21 timber or stucco wall with windows,
 * 22 river stone, 23 standing-seam metal roof, 24 glazed shop front with sign band and awning.
 * `vAux` carries the ground-floor height.
 */
export const BANFF_GLSL = /* glsl */ `
    float uc = dot(wp.xz, vec2(-n.z, n.x)) / max(length(n.xz), 0.001);
    float bid = fHash(floor(vec2(vBaseY * 7.31, vTopY * 3.17)));
    float total = vTopY - vBaseY;
    float gf = max(vAux, 2.6);
    vec3 v = normalize(wp - cameraPosition);
    vec3 r = reflect(v, n);
    vec3 sky = atmoSky(normalize(vec3(r.x, abs(r.y) * 0.6 + 0.05, r.z)));
    float fres = pow(max(1.0 - abs(dot(-v, n)), 0.0), 3.0);
    float near = 1.0 - smoothstep(20.0, 80.0, camD);
    vec3 base = diffuseColor.rgb;
    if (sid == 23) {
      // standing seams every 0.55 m down the slope, a little streaking panel to panel
      float us = length(n.xz) < 0.08 ? wp.x : uc;
      float panel = floor(us / 0.55);
      float f = fract(us / 0.55);
      float seam = smoothstep(0.0, 0.07, f) * smoothstep(1.0, 0.93, f);
      base *= (0.9 + 0.2 * fHash(vec2(panel, bid * 7.0))) * mix(1.0, 0.7 + 0.3 * seam, near * 0.9 + 0.1);
      diffuseColor.rgb = base;
    } else {
      float fh = 3.2;
      float colW = 2.5 + 0.5 * bid;
      float fine = wallF * (1.0 - smoothstep(0.22, 0.6, max(fwidth(uc) / colW, fwidth(hy) / fh)));
      if (sid == 22) {
        // river stone: rows 0.25-0.4 m high, rounded stones of different lengths
        float row = floor(hy / 0.2);
        float len = 0.24 + 0.26 * fHash(vec2(row, 1.0));
        float sx = uc / len + fHash(vec2(row, 2.0)) * 9.0;
        float st = fHash(vec2(floor(sx), row));
        float fx2 = fract(sx), fy2 = fract(hy / 0.2);
        float joint = smoothstep(0.0, 0.14, fx2) * smoothstep(1.0, 0.86, fx2) * smoothstep(0.0, 0.16, fy2) * smoothstep(1.0, 0.84, fy2);
        float k = 1.0 - smoothstep(0.1, 0.4, max(fwidth(uc) / len, fwidth(hy) / 0.2));
        base *= (0.62 + 0.75 * st) * mix(1.0, 0.7 + 0.3 * joint, k);
        base = mix(base, base * vec3(1.05, 0.98, 0.9), step(0.7, st) * k);
      } else {
        // timber siding: horizontal boards, a darker joint every 0.17 m
        float bd = fract(hy / 0.17);
        float jt = smoothstep(0.0, 0.18, bd);
        float k = 1.0 - smoothstep(0.1, 0.45, fwidth(hy) / 0.17);
        base *= (0.9 + 0.1 * fHash(vec2(floor(hy / 0.17), floor(uc / 3.0)))) * mix(1.0, 0.8 + 0.2 * jt, k * (0.4 + 0.6 * near));
      }
      vec3 col = base;
      float inWall = step(0.0, hy) * step(hy, total + 0.05);
      // ground floor of a shop front: piers, glazing, sign band, awning
      if (sid == 24) {
        float shopW = 3.4 + 1.6 * bid;
        float sseg = floor(uc / shopW);
        float sf = fract(uc / shopW);
        float sh = fHash(vec2(sseg, bid * 13.0));
        float glass = step(0.07, sf) * step(sf, 0.93) * step(0.35, hy) * step(hy, gf - 1.1);
        vec3 inside = mix(vec3(0.05, 0.045, 0.04), vec3(0.85, 0.62, 0.35) * 0.55, step(0.45, sh) * 0.7 * (1.0 - fres));
        vec3 glassCol = mix(inside, sky * 0.8, 0.12 + 0.55 * fres);
        // Three timber-framed panes, a transom and a recessed entrance.
        float panel = (sf - 0.07) / 0.86 * 3.0;
        float jamb = step(abs(fract(panel + 0.5) - 0.5), 0.032);
        float mull = glass * max(jamb, step(abs(hy - 1.86), 0.045));
        float entrance = step(abs(panel - mix(0.5, 2.5, step(0.5, sh))), 0.47) * step(hy, 1.84);
        float shelf = step(abs(hy - 0.87), 0.04) * (1.0 - entrance);
        float stock = fHash(vec2(floor(uc * 3.6), sseg));
        glassCol *= 0.82 + 0.24 * stock;
        glassCol += vec3(0.24,0.12,0.045) * step(hy, 0.91 + 0.62 * stock) * (1.0 - entrance);
        glassCol *= (1.0 - 0.55 * shelf) * (1.0 - 0.52 * entrance);
        float signB = step(0.03, sf) * step(sf, 0.97) * step(gf - 1.05, hy) * step(hy, gf - 0.2);
        float ah = fHash(vec2(sseg, bid * 5.0));
        vec3 signCol = mix(vec3(0.1, 0.08, 0.07), ah < 0.3 ? vec3(0.08, 0.2, 0.14) : ah < 0.6 ? vec3(0.22, 0.08, 0.07) : ah < 0.8 ? vec3(0.07, 0.12, 0.2) : vec3(0.42, 0.3, 0.1), step(0.4, sh));
        // Painted trim and occasional mountain crests on the fascia.
        float badgeY = hy - gf + 0.63;
        float crest = max(0.24 - abs(sf - 0.46) * 2.8, 0.11 - abs(sf - 0.56) * 2.4);
        float peak = step(abs(badgeY - crest), 0.047) * step(-0.2, badgeY) * step(0.48, ah);
        float rim = step(abs(abs(badgeY) - 0.34), 0.025);
        float trimW = signB * max(peak, rim) * near;
        float awning = step(0.35, fHash(vec2(sseg + 7.0, bid * 3.0))) * step(0.04, sf) * step(sf, 0.96) * step(gf - 1.9, hy) * step(hy, gf - 1.0);
        float ch = fHash(vec2(sseg, bid * 11.0));
        // plain canvas awnings in dark green, wine, navy and ochre: a little lighter at the lip
        vec3 stripe = (ch < 0.3 ? vec3(0.09, 0.22, 0.15) : ch < 0.55 ? vec3(0.26, 0.09, 0.08) : ch < 0.8 ? vec3(0.07, 0.11, 0.2) : vec3(0.45, 0.33, 0.12)) * (0.85 + 0.3 * smoothstep(gf - 1.9, gf - 1.0, hy));
        // river-stone piers between the shop windows
        float pier = 1.0 - step(0.075, sf) * step(sf, 0.925);
        float st = fHash(floor(vec2(uc * 4.0 + floor(hy * 5.0) * 0.5, hy * 5.0)));
        vec3 g = mix(base, vec3(0.3, 0.27, 0.23) * (0.55 + 0.9 * st), pier * step(hy, gf - 1.05));
        g = mix(g, glassCol, glass);
        g = mix(g, vec3(0.095, 0.063, 0.043), mull);
        g = mix(g, signCol, signB);
        g = mix(g, vec3(0.9, 0.82, 0.62), trimW * 0.84);
        g = mix(g, stripe * 0.9, awning);
        col = mix(base, g, step(hy, gf + 0.01) * fine * inWall);
      }
      // upper floors: window pairs with frames and a sill, centred in each column
      // window rows start at the shop's first floor; plain walls have a row on the ground floor too
      float ug = hy - gf;
      float fy = fract(ug / fh);
      float fx = fract(uc / colW + bid);
      float up = (sid == 24 ? step(0.0, ug) : step(0.5, hy + 0.0) * step(0.0, ug + fh - 0.3)) * step(hy, total - 0.5);
      float ww = 0.27;
      float inX = step(0.5 - ww, fx) * step(fx, 0.5 + ww);
      float win = inX * step(0.3, fy) * step(fy, 0.84) * up;
      float frame = win * (1.0 - step(0.5 - ww + 0.035, fx) * step(fx, 0.5 + ww - 0.035) * step(0.34, fy) * step(fy, 0.8));
      float mullion = win * step(abs(fx - 0.5), 0.025);
      float sill = inX * step(0.27, fy) * step(fy, 0.3) * up;
      vec3 pane = mix(vec3(0.07, 0.09, 0.11), sky * 0.85, 0.25 + 0.5 * fres);
      vec3 trim = fHash(vec2(bid, 3.0)) > 0.4 ? vec3(0.88, 0.86, 0.8) : vec3(0.2, 0.15, 0.11);
      float room = fHash(vec2(floor(uc / colW + bid), floor(ug / fh) + bid));
      float shade = step(0.64, room) * step(0.68 - 0.27 * fract(room * 11.0), fy);
      pane = mix(pane, vec3(0.48, 0.4, 0.3), shade * 0.76);
      pane *= (0.78 + room * 0.32) * (1.0 - 0.34 * smoothstep(0.7, 0.83, fy));
      float k2 = fine * inWall;
      col = mix(col, pane, win * k2);
      col = mix(col, trim, max(max(frame, mullion), sill) * k2);
      // timber framing on the board walls: a floor beam at every storey and a post between each pair of windows
      if (sid != 22 && fHash(vec2(bid, 9.0)) > 0.35) {
        float beam = step(abs(fy - 0.03), 0.04) * up + step(abs(fx - 0.5), 0.5) * step(0.94, fx) * up + step(fx, 0.06) * up;
        col = mix(col, vec3(0.13, 0.085, 0.05), clamp(beam, 0.0, 1.0) * k2);
      }
      // dark eaves line under the roof edge
      col *= 1.0 - 0.18 * smoothstep(0.9, 0.0, total - hy) * step(hy, total + 0.05);
      col = mix(col, base * 0.85 + sky * 0.02, (1.0 - fine) * wallF * 0.7);
      diffuseColor.rgb = mix(diffuseColor.rgb, col, wallF);
    }
`;
