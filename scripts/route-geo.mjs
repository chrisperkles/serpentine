// Shared by km-table.mjs and structures.mjs: a baked route and its OSM file in local metres (x east, y north).
import { readFileSync } from 'node:fs';

export function load(id) {
  const route = JSON.parse(readFileSync(`public/routes/${id}.json`, 'utf8'));
  const osm = JSON.parse(readFileSync(`public/osm/${id}.json`, 'utf8'));
  const lat0 = route.coords.reduce((a, c) => a + c[1], 0) / route.coords.length;
  const lon0 = route.coords.reduce((a, c) => a + c[0], 0) / route.coords.length;
  const ky = 111320, kx = 111320 * Math.cos((lat0 * Math.PI) / 180);
  const xy = (lon, lat) => [(lon - lon0) * kx, (lat - lat0) * ky];
  const line = route.coords.map((c) => xy(c[0], c[1]));
  const cum = [0];
  for (let i = 1; i < line.length; i++) cum.push(cum[i - 1] + Math.hypot(line[i][0] - line[i - 1][0], line[i][1] - line[i - 1][1]));
  // samples every `step` metres: position and unit heading
  const samples = (step) => {
    const out = [];
    let j = 0;
    for (let s = 0; s <= cum[cum.length - 1]; s += step) {
      while (j < line.length - 2 && cum[j + 1] < s) j++;
      const seg = cum[j + 1] - cum[j] || 1, t = (s - cum[j]) / seg;
      const dx = (line[j + 1][0] - line[j][0]) / seg, dy = (line[j + 1][1] - line[j][1]) / seg;
      out.push({ s, x: line[j][0] + (line[j + 1][0] - line[j][0]) * t, y: line[j][1] + (line[j + 1][1] - line[j][1]) * t, dx, dy });
    }
    return out;
  };
  const rings = (el) => (el.geometry ? [el.geometry] : (el.members ?? []).map((m) => m.geometry)).filter((g) => g?.length).map((g) => g.map((p) => xy(p.lon, p.lat)));
  return { route, osm, xy, line, cum, length: cum[cum.length - 1], samples, rings, lat0, lon0 };
}

/** Closest point of segment ab to p: [distance, t]. */
export function segDist(px, py, ax, ay, bx, by) {
  const vx = bx - ax, vy = by - ay, l2 = vx * vx + vy * vy;
  const t = l2 ? Math.max(0, Math.min(1, ((px - ax) * vx + (py - ay) * vy) / l2)) : 0;
  return [Math.hypot(px - ax - vx * t, py - ay - vy * t), t];
}

export function polyDist(px, py, pts) {
  let best = Infinity, bi = 0, bt = 0;
  for (let i = 0; i + 1 < pts.length; i++) {
    const [d, t] = segDist(px, py, pts[i][0], pts[i][1], pts[i + 1][0], pts[i + 1][1]);
    if (d < best) { best = d; bi = i; bt = t; }
  }
  return { d: best, i: bi, t: bt };
}

export function inRing(x, y, pts) {
  let c = false;
  for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
    const [xi, yi] = pts[i], [xj, yj] = pts[j];
    if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) c = !c;
  }
  return c;
}

/** Intersection of segments p1p2 and p3p4: [x, y, t along p1p2] or null. */
export function segCross(p1, p2, p3, p4) {
  const d = (p2[0] - p1[0]) * (p4[1] - p3[1]) - (p2[1] - p1[1]) * (p4[0] - p3[0]);
  if (!d) return null;
  const t = ((p3[0] - p1[0]) * (p4[1] - p3[1]) - (p3[1] - p1[1]) * (p4[0] - p3[0])) / d;
  const u = ((p3[0] - p1[0]) * (p2[1] - p1[1]) - (p3[1] - p1[1]) * (p2[0] - p1[0])) / d;
  return t >= 0 && t <= 1 && u >= 0 && u <= 1 ? [p1[0] + (p2[0] - p1[0]) * t, p1[1] + (p2[1] - p1[1]) * t, t] : null;
}
