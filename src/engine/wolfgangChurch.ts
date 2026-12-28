// The lake's churches and chapels (biome.lakeChurches), and the fronts of the Marktplatz in St. Wolfgang: what the
// plain footprint extrusion could not show. Heights and details are estimates from the brief (docs/art/wolfgangsee.md).

import * as THREE from 'three';
import type { Building } from '../geo/osm.ts';
import type { RouteIndex } from '../geo/route.ts';
import { Builder, simplify } from './Buildings.ts';

// the facade shader's surfaces (Buildings.ts): tiled roof, plain painted
const ROOF = 2, TRIM = 3;

const c = (r: number, g: number, b: number) => new THREE.Color().setRGB(r, g, b, THREE.SRGBColorSpace);
const WHITE = c(0.93, 0.91, 0.86), STONE = c(0.66, 0.64, 0.6), SLATE = c(0.34, 0.36, 0.39), GLASS = c(0.13, 0.15, 0.2), PANE = c(0.3, 0.37, 0.43),
  DOOR = c(0.28, 0.17, 0.1), GOLD = c(0.85, 0.68, 0.28), DIAL = c(0.95, 0.93, 0.85), IRON = c(0.1, 0.1, 0.11);
const AWNING = [c(0.62, 0.1, 0.09), c(0.7, 0.16, 0.1), c(0.55, 0.08, 0.12)];
const SHUTTER = c(0.2, 0.32, 0.23), GERANIUM = c(0.78, 0.09, 0.11), LEAF = c(0.25, 0.42, 0.16), PLINTH = c(0.74, 0.7, 0.62);

type V3 = THREE.Vector3;
const V = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);

export interface LakeSite {
  b: Builder;
  heightAt: (x: number, z: number) => number;
  ox: number;
  oz: number;
  index: RouteIndex;
  /** route stretches (metres) that are paved squares */
  paved: [number, number][];
}

/** A polygon fan facing away from `centre`. */
function face(b: Builder, pts: V3[], col: THREE.Color, surf: number, centre: V3) {
  for (let i = 1; i + 1 < pts.length; i++) b.tri(pts[0], pts[i], pts[i + 1], col, surf, centre);
}

/** A pointed or round-headed opening on a wall: `at` its foot, `t` along the wall, `n` out of it. */
function lancet(b: Builder, at: V3, t: V3, n: V3, w: number, h: number, col: THREE.Color, frame = true) {
  const inside = at.clone().addScaledVector(n, -3).setY(at.y + h / 2);
  const shape = (grow: number, off: number) => {
    const p = (u: number, y: number) => at.clone().addScaledVector(n, off).addScaledVector(t, u).setY(at.y + y);
    const hw = w / 2 + grow, sh = h - w * 0.8;
    return [p(-hw, -grow), p(hw, -grow), p(hw, sh), p(hw * 0.65, sh + w * 0.5 + grow * 0.5), p(0, h + grow), p(-hw * 0.65, sh + w * 0.5 + grow * 0.5), p(-hw, sh)];
  };
  if (frame) face(b, shape(0.22, 0.05), STONE, TRIM, inside);
  face(b, shape(0, 0.09), col, TRIM, inside);
}

/** A clock: stone ring, pale dial, two hands. */
function clock(b: Builder, at: V3, t: V3, n: V3, r: number) {
  const inside = at.clone().addScaledVector(n, -3);
  const disc = (rad: number, off: number, col: THREE.Color) =>
    face(b, Array.from({ length: 16 }, (_, i) => at.clone().addScaledVector(n, off).addScaledVector(t, Math.cos(i * 0.3927) * rad).setY(at.y + Math.sin(i * 0.3927) * rad)), col, TRIM, inside);
  disc(r * 1.18, 0.06, IRON);
  disc(r, 0.1, DIAL);
  for (const [a, len, wd] of [[1.05, 0.55, 0.11], [2.75, 0.82, 0.07]]) {
    const d = t.clone().multiplyScalar(Math.cos(a)).add(V(0, Math.sin(a), 0));
    const s = t.clone().multiplyScalar(-Math.sin(a) * wd).add(V(0, Math.cos(a) * wd, 0));
    const p = (k: number, side: number) => at.clone().addScaledVector(n, 0.14).addScaledVector(d, k * r).addScaledVector(s, side);
    face(b, [p(-0.1, -1), p(len, -0.5), p(len, 0.5), p(-0.1, 1)], IRON, TRIM, inside);
  }
}

/** A body of revolution with `n` flat sides: rings of [radius, height]. */
function turned(b: Builder, x: number, z: number, y: number, rings: [number, number][], n: number, col: THREE.Color, surf: number) {
  const p = (i: number, [r, h]: [number, number]) => V(x + Math.cos(((i + 0.5) / n) * Math.PI * 2) * r, y + h, z + Math.sin(((i + 0.5) / n) * Math.PI * 2) * r);
  for (let k = 0; k + 1 < rings.length; k++) {
    const inside = V(x, y + (rings[k][1] + rings[k + 1][1]) / 2, z);
    for (let i = 0; i < n; i++) face(b, [p(i, rings[k]), p(i + 1, rings[k]), p(i + 1, rings[k + 1]), p(i, rings[k + 1])], col, surf, inside);
  }
}

function cross(b: Builder, x: number, y: number, z: number, s: number) {
  const dir = new THREE.Vector2(1, 0);
  turned(b, x, z, y, [[0.02, 0], [s * 0.35, s * 0.35], [0.02, s * 0.7]], 6, GOLD, TRIM);
  b.box(x, z, dir, s * 0.07, s * 0.07, y + s * 0.6, y + s * 2.2, GOLD, TRIM);
  b.box(x, z, dir, s * 0.5, s * 0.06, y + s * 1.55, y + s * 1.72, GOLD, TRIM);
}

/** A small wayside chapel: white walls, a steep shingle pyramid, an arched door towards the road. */
function chapel(s: LakeSite, ring: THREE.Vector2[], cx: number, cz: number, gmin: number, gmax: number) {
  const { b } = s;
  const top = gmax + 3.3, mid = V(cx, gmax + 1.5, cz);
  const near = s.index.nearest(cx + s.ox, cz + s.oz, 120);
  let doorEdge = 0, best = Infinity, radius = 0;
  for (let i = 0; i < ring.length; i++) {
    const p = ring[i], q = ring[(i + 1) % ring.length];
    radius = Math.max(radius, Math.hypot(p.x - cx, p.y - cz));
    const mx = (p.x + q.x) / 2, mz = (p.y + q.y) / 2;
    const d = near.index < 0 ? i : s.index.nearest(mx + s.ox, mz + s.oz, 120).dist - p.distanceTo(q) * 0.2;
    if (d < best) { best = d; doorEdge = i; }
    b.quad(V(p.x, gmin - 0.4, p.y), V(q.x, gmin - 0.4, q.y), V(q.x, top, q.y), V(p.x, top, p.y), WHITE, TRIM, mid);
  }
  const apex = V(cx, top + radius * 1.5 + 0.8, cz);
  for (let i = 0; i < ring.length; i++) {
    const out = (p: THREE.Vector2) => V(cx + (p.x - cx) * 1.25, top - 0.15, cz + (p.y - cz) * 1.25);
    face(b, [out(ring[i]), out(ring[(i + 1) % ring.length]), apex], SLATE, ROOF, V(cx, top - 3, cz));
  }
  const p = ring[doorEdge], q = ring[(doorEdge + 1) % ring.length];
  const t = V(q.x - p.x, 0, q.y - p.y).normalize();
  const n = V(t.z, 0, -t.x);
  if (n.dot(V((p.x + q.x) / 2 - cx, 0, (p.y + q.y) / 2 - cz)) < 0) n.negate();
  lancet(b, V((p.x + q.x) / 2, gmax, (p.y + q.y) / 2), t, n, Math.min(1.2, p.distanceTo(q) * 0.55), 2.3, DOOR);
  cross(b, cx, apex.y - 0.15, cz, 0.45);
}

/** A parish church: long nave under a steep slate roof with apse, lancets and buttresses, and its tower at the west end. */
function church(s: LakeSite, ring: THREE.Vector2[], gmin: number, gmax: number, onion: boolean) {
  const { b } = s;
  // long axis from points along the outline (the footprints are far from rectangles)
  const pts: THREE.Vector2[] = [];
  ring.forEach((p, i) => {
    const q = ring[(i + 1) % ring.length], n = Math.ceil(p.distanceTo(q));
    for (let k = 0; k < n; k++) pts.push(p.clone().lerp(q, k / n));
  });
  const m = pts.reduce((a, p) => a.add(p), new THREE.Vector2()).divideScalar(pts.length);
  let xx = 0, zz = 0, xz = 0;
  for (const p of pts) { xx += (p.x - m.x) ** 2; zz += (p.y - m.y) ** 2; xz += (p.x - m.x) * (p.y - m.y); }
  const ang = 0.5 * Math.atan2(2 * xz, xx - zz);
  // +u runs east, towards the apse
  const u = new THREE.Vector2(Math.cos(ang), Math.sin(ang));
  if (u.x < 0) u.negate();
  const v = new THREE.Vector2(-u.y, u.x);
  let u0 = 0, u1 = 0, v0 = 0, v1 = 0;
  for (const p of ring) {
    const a = p.clone().sub(m).dot(u), w = p.clone().sub(m).dot(v);
    u0 = Math.min(u0, a); u1 = Math.max(u1, a); v0 = Math.min(v0, w); v1 = Math.max(v1, w);
  }
  const vm = (v0 + v1) / 2;
  const P = (a: number, w: number, y: number) => V(m.x + u.x * a + v.x * (w + vm), y, m.y + u.y * a + v.y * (w + vm));
  const U = V(u.x, 0, u.y), W = V(v.x, 0, v.y);
  const length = u1 - u0;
  const hv = THREE.MathUtils.clamp((v1 - v0) * 0.31, 4.5, 8.5);
  const big = length > 40;
  const H = gmax + (big ? 14 : 11);
  const th = big ? 3.9 : 3.1;
  const a0 = u0 + th * 1.6, a1 = u1 - hv * 0.9;
  const base = gmin - 0.6;

  // side chapels and sacristy: the whole outline, low, under a slate lid
  const low = gmax + 4.6, mid = V(m.x, gmax + 2, m.y);
  let turn = 0;
  ring.forEach((p, i) => { const q = ring[(i + 1) % ring.length]; turn += p.x * q.y - q.x * p.y; });
  turn = Math.sign(turn);
  for (let i = 0; i < ring.length; i++) {
    const p = ring[i], q = ring[(i + 1) % ring.length];
    b.quad(V(p.x, base, p.y), V(q.x, base, q.y), V(q.x, low, q.y), V(p.x, low, p.y), WHITE, TRIM, mid);
    const len = p.distanceTo(q);
    if (len < 0.5) continue;
    const t = V(q.x - p.x, 0, q.y - p.y).divideScalar(len);
    const n = V(t.z, 0, -t.x).multiplyScalar(turn);
    const at = (d: number, off: number, y: number) => V(p.x + t.x * d + n.x * off, y, p.y + t.z * d + n.z * off);
    const floor = (d: number) => s.heightAt(p.x + t.x * d + s.ox, p.y + t.z * d + s.oz);
    b.quad(at(0, 0.08, base), at(len, 0.08, base), at(len, 0.08, floor(len) + 0.7), at(0, 0.08, floor(0) + 0.7), PLINTH, TRIM, mid);
    b.quad(at(0, 0.2, low - 0.45), at(len, 0.2, low - 0.45), at(len, 0.2, low), at(0, 0.2, low), STONE, TRIM, mid);
    const bays = Math.floor(len / 3.2);
    for (let k = 0; k < bays; k++) {
      const d = ((k + 0.5) * len) / bays;
      // arched windows in as many storeys as the slope leaves wall for
      for (let y = low - 3.4; y > floor(d) + 1.2; y -= 4) lancet(b, at(d, 0, y), t, n, 1, 2.3, GLASS);
    }
  }
  for (const [i, j, k] of THREE.ShapeUtils.triangulateShape(ring, [])) b.tri(V(ring[i].x, low, ring[i].y), V(ring[j].x, low, ring[j].y), V(ring[k].x, low, ring[k].y), SLATE, ROOF, V(m.x, low - 50, m.y));

  // nave
  const rise = hv * 1.3, nc = P((a0 + a1) / 2, 0, gmax + 4);
  for (const side of [-1, 1]) {
    b.quad(P(a0, side * hv, base), P(a1, side * hv, base), P(a1, side * hv, H), P(a0, side * hv, H), WHITE, TRIM, nc);
    b.quad(P(a0, side * (hv + 0.7), H - 0.45), P(a1, side * (hv + 0.7), H - 0.45), P(a1, 0, H + rise), P(a0, 0, H + rise), SLATE, ROOF, V(nc.x, H - 40, nc.z));
    b.quad(P(a0, side * (hv + 0.3), H - 0.7), P(a1, side * (hv + 0.3), H - 0.7), P(a1, side * (hv + 0.3), H), P(a0, side * (hv + 0.3), H), STONE, TRIM, nc);
    const bays = Math.max(3, Math.round((a1 - a0) / 5.5)), bw = (a1 - a0) / bays;
    for (let k = 0; k <= bays; k++) {
      const a = a0 + k * bw;
      // buttress, stepped back with a sloping stone cap
      const q = P(a, side * (hv + 0.6), 0);
      b.box(q.x, q.z, u, 0.45, 0.65, base, H - 3.4, WHITE, TRIM);
      face(b, [P(a - 0.55, side * (hv + 1.35), H - 3.4), P(a + 0.55, side * (hv + 1.35), H - 3.4), P(a + 0.55, side * hv, H - 1.8), P(a - 0.55, side * hv, H - 1.8)], STONE, TRIM, P(a, side * hv, H - 6));
      if (k < bays) lancet(b, P(a + bw / 2, side * hv, gmax + 5.6), U, W.clone().multiplyScalar(side), Math.min(1.7, bw * 0.34), H - gmax - 7.2, GLASS);
    }
  }
  for (const a of [a0, a1]) face(b, [P(a, -hv, H), P(a, hv, H), P(a, 0, H + rise)], WHITE, TRIM, nc);

  // polygonal apse
  const apse: [number, number][] = [[a1, -hv * 0.86], [a1 + hv * 0.55, -hv * 0.72], [a1 + hv * 0.9, -hv * 0.28], [a1 + hv * 0.9, hv * 0.28], [a1 + hv * 0.55, hv * 0.72], [a1, hv * 0.86]];
  const ac = P(a1, 0, gmax + 4);
  for (let k = 0; k + 1 < apse.length; k++) {
    const p = P(apse[k][0], apse[k][1], 0), q = P(apse[k + 1][0], apse[k + 1][1], 0);
    b.quad(p.clone().setY(base), q.clone().setY(base), q.clone().setY(H - 1), p.clone().setY(H - 1), WHITE, TRIM, ac);
    face(b, [p.clone().setY(H - 1.2), q.clone().setY(H - 1.2), P(a1, 0, H + rise * 0.82)], SLATE, ROOF, V(ac.x, H - 30, ac.z));
    const t = q.clone().sub(p).normalize(), n = V(t.z, 0, -t.x);
    if (n.dot(p.clone().add(q).multiplyScalar(0.5).sub(ac).setY(0)) < 0) n.negate();
    if (k % 2 === 0) lancet(b, p.clone().lerp(q, 0.5).setY(gmax + 5.4), t, n, 1.1, H - gmax - 8, GLASS);
  }

  // tower
  const tc = P(u0 + th, 0, 0), top = gmax + (big ? 33 : 26);
  b.box(tc.x, tc.z, u, th, th, base, top, WHITE, TRIM);
  for (const y of [H, top - 9.5, top - 0.5]) b.box(tc.x, tc.z, u, th + 0.25, th + 0.25, y, y + 0.45, STONE, TRIM);
  for (const [n, t] of [[U, W], [U.clone().negate(), W], [W, U], [W.clone().negate(), U]]) {
    const on = (y: number) => tc.clone().addScaledVector(n, th).setY(y);
    lancet(b, on(top - 4.8), t, n, th * 0.42, 3.8, GLASS);
    clock(b, on(top - 7), t, n, th * 0.4);
  }
  if (onion) {
    const R = th * 1.12;
    turned(b, tc.x, tc.z, top, [[R * 1.05, 0], [R * 0.8, 0.7], [R * 1.08, 2.4], [R * 1.1, 3.4], [R * 0.85, 4.8], [R * 0.4, 6.2], [R * 0.24, 7]], 8, SLATE, ROOF);
    turned(b, tc.x, tc.z, top + 7, [[R * 0.3, 0], [R * 0.3, 1.8]], 8, WHITE, TRIM);
    turned(b, tc.x, tc.z, top + 8.8, [[R * 0.3, 0], [R * 0.5, 0.9], [R * 0.34, 1.8], [R * 0.06, 2.9], [0.02, 4.2]], 8, SLATE, ROOF);
    cross(b, tc.x, top + 12.8, tc.z, 0.8);
  } else {
    // a gable over each clock side, then the tall grey octagonal spire
    for (const [n, t] of [[U, W], [U.clone().negate(), W], [W, U], [W.clone().negate(), U]]) {
      const p = tc.clone().addScaledVector(n, th);
      face(b, [p.clone().addScaledVector(t, -th).setY(top), p.clone().addScaledVector(t, th).setY(top), p.clone().setY(top + th * 1.15)], WHITE, TRIM, tc.clone().setY(top));
    }
    const h = big ? 21 : 17;
    turned(b, tc.x, tc.z, top + 0.3, [[th * 1.1, 0], [th * 0.62, h * 0.3], [0.08, h]], 8, SLATE, ROOF);
    cross(b, tc.x, top + h, tc.z, 0.9);
  }
  // west door
  lancet(b, P(u0 + th - th, 0, gmax), W, U.clone().negate(), 2.2, 3.9, DOOR);
}

/** Plinth, windows, flower boxes and small awnings on the walls that face the square. */
function front(s: LakeSite, ring: THREE.Vector2[], gmax: number, seed: number) {
  const { b, index, heightAt, ox, oz } = s;
  const near = (x: number, z: number) => index.nearest(x + ox, z + oz, 40);
  let area = 0;
  for (let i = 0; i < ring.length; i++) area += ring[i].x * ring[(i + 1) % ring.length].y - ring[(i + 1) % ring.length].x * ring[i].y;
  for (let i = 0; i < ring.length; i++) {
    const p = ring[i], q = ring[(i + 1) % ring.length], len = p.distanceTo(q);
    if (len < 3.5) continue;
    const t = V(q.x - p.x, 0, q.y - p.y).divideScalar(len);
    const n = V(t.z, 0, -t.x).multiplyScalar(Math.sign(area));
    const mx = (p.x + q.x) / 2, mz = (p.y + q.y) / 2;
    const here = near(mx, mz), out = near(mx + n.x * 2, mz + n.z * 2);
    // only walls that look at the road, within reach of it
    if (here.index < 0 || here.dist > 20 || out.dist > here.dist - 0.6) continue;
    const at = (k: number, off: number, y: number) => V(p.x + t.x * k + n.x * off, y, p.y + t.z * k + n.z * off);
    const inside = at(len / 2, -4, gmax + 2);
    const red = AWNING[seed % AWNING.length];
    const bays = Math.max(1, Math.floor((len - 0.6) / 2.4)), bw = (len - 0.6) / bays;
    const pane = (l: number, r: number, y0: number, y1: number, off: number, col: THREE.Color) =>
      b.quad(at(l, off, y0), at(r, off, y0), at(r, off, y1), at(l, off, y1), col, TRIM, inside);
    // a stone plinth, and on the street below the house's own floor an ordinary wall: windows with shutters and geraniums
    // one straight floor line from end to end: a level of its own for every bay gave a sawtooth plinth
    const ground = (k: number) => heightAt(p.x + t.x * k + ox, p.y + t.z * k + oz);
    const y0 = ground(0), y1 = ground(len), line = (k: number) => y0 + ((y1 - y0) * k) / len;
    b.quad(at(0, 0.05, y0 - 1.5), at(len, 0.05, y1 - 1.5), at(len, 0.05, y1 + 0.7), at(0, 0.05, y0 + 0.7), PLINTH, TRIM, inside);
    for (let k = 0; k < bays; k++) {
      const c = 0.3 + (k + 0.5) * bw;
      const floor = line(c);
      for (let y = floor + 1.15; y + 1.2 < gmax + 0.3; y += 2.8) {
        pane(c - 0.58, c + 0.58, y - 0.08, y + 1.28, 0.06, WHITE);
        pane(c - 0.48, c - 0.04, y, y + 1.2, 0.1, PANE);
        pane(c + 0.04, c + 0.48, y, y + 1.2, 0.1, PANE);
        for (const [l, r] of [[c - 0.95, c - 0.62], [c + 0.62, c + 0.95]]) if (bw > 2.1) pane(l, r, y, y + 1.2, 0.08, SHUTTER);
        pane(c - 0.62, c + 0.62, y - 0.3, y - 0.08, 0.2, DOOR);
        for (let q = 0; q < 7; q++) {
          const x = c - 0.55 + q * 0.17;
          pane(x, x + 0.13, y - 0.12, y + 0.07 + (q % 3) * 0.05, 0.22, q % 3 === 2 ? LEAF : GERANIUM);
        }
        // a short red awning over every other ground-floor window
        if (y < floor + 2 && k % 2 === 0) {
          b.quad(at(c - 0.8, 0.1, y + 1.75), at(c + 0.8, 0.1, y + 1.75), at(c + 0.8, 0.7, y + 1.45), at(c - 0.8, 0.7, y + 1.45), red, TRIM, at(c, 0.2, floor));
          pane(c - 0.8, c + 0.8, y + 1.33, y + 1.45, 0.7, red);
        }
      }
    }
  }
}

/** Draws `bld` itself and returns true for a church or chapel; otherwise at most dresses its front on the square. */
export function addLakeBuilding(bld: Building, site: LakeSite, seed: number): boolean {
  const ring = simplify(bld.ring).map((p) => new THREE.Vector2(p.x - site.ox, p.y - site.oz));
  if (ring.length < 3) return false;
  const hs = ring.map((p) => site.heightAt(p.x + site.ox, p.y + site.oz));
  if (hs.some((h) => !Number.isFinite(h))) return false;
  const gmin = Math.min(...hs), gmax = Math.max(...hs);
  site.b.setBase(gmax, gmax + 14);
  site.b.setAux(0);
  if (/^(church|chapel|wayside_chapel)$/.test(bld.kind) || /kirche|kapelle/i.test(bld.name ?? '')) {
    const area = Math.abs(THREE.ShapeUtils.area(ring));
    const cx = ring.reduce((s, p) => s + p.x, 0) / ring.length, cz = ring.reduce((s, p) => s + p.y, 0) / ring.length;
    if (area < 140) chapel(site, ring, cx, cz, gmin, gmax);
    else church(site, ring, gmin, gmax, /gilgen/i.test(bld.name ?? ''));
    return true;
  }
  const n = site.index.nearest(bld.ring[0], bld.ring[1], 40);
  if (n.index >= 0 && site.paved.some(([a, z]) => n.f * site.index.route.step >= a && n.f * site.index.route.step <= z)) front(site, ring, gmax, seed);
  return false;
}
