// Which stretches of a route lie on OSM bridge/tunnel ways, and which bridges cross over it.
//   node scripts/route-structures.mjs <id> [--json]   prints a markdown table (research/<id>/structures.md) or JSON
import { readFileSync } from 'node:fs';

const id = process.argv[2];
const route = JSON.parse(readFileSync(`public/routes/${id}.json`, 'utf8'));
const osm = JSON.parse(readFileSync(`public/osm/${id}.json`, 'utf8'));
const lat0 = route.coords[0][1] * Math.PI / 180, kx = 111320 * Math.cos(lat0), ky = 110574;
const P = (lon, lat) => [(lon - route.coords[0][0]) * kx, (lat - route.coords[0][1]) * ky];

// route resampled every 5 m, with its distance
const pts = [];
let acc = 0, next = 0;
const rc = route.coords.map((c) => P(c[0], c[1]));
pts.push({ s: 0, x: rc[0][0], y: rc[0][1] });
for (let i = 1; i < rc.length; i++) {
  const [ax, ay] = rc[i - 1], [bx, by] = rc[i], L = Math.hypot(bx - ax, by - ay);
  while (next + 5 <= acc + L) { next += 5; const t = (next - acc) / L; pts.push({ s: next, x: ax + (bx - ax) * t, y: ay + (by - ay) * t }); }
  acc += L;
}
const total = acc;

const ways = osm.filter((e) => e.type === 'way' && e.tags.highway && e.geometry).map((e) => ({ e, g: e.geometry.map((p) => P(p.lon, p.lat)) }));
const segDist = (px, py, a, b) => {
  const dx = b[0] - a[0], dy = b[1] - a[1], l2 = dx * dx + dy * dy;
  const t = l2 ? Math.max(0, Math.min(1, ((px - a[0]) * dx + (py - a[1]) * dy) / l2)) : 0;
  return Math.hypot(px - a[0] - t * dx, py - a[1] - t * dy);
};
const distTo = (p, w) => { let d = 1e9; for (let i = 1; i < w.g.length; i++) d = Math.min(d, segDist(p.x, p.y, w.g[i - 1], w.g[i])); return d; };
const isStruct = (t) => (t.tunnel && t.tunnel !== 'no' && t.tunnel !== 'building_passage' ? 'tunnel=' + t.tunnel : t.bridge && t.bridge !== 'no' ? 'bridge=' + t.bridge : '');
const main = (t) => ['motorway', 'trunk', 'primary', 'secondary', 'tertiary', 'unclassified', 'residential', 'service', 'cycleway', 'living_street', 'motorway_link', 'trunk_link', 'primary_link', 'secondary_link', 'tertiary_link'].includes(t.highway);

// for each route point the structure way within 8 m (a footway under a bridge is not the route)
const on = pts.map((p) => {
  let best = null;
  for (const w of ways) {
    if (!isStruct(w.e.tags) || !main(w.e.tags)) continue;
    const d = distTo(p, w);
    if (d < 8 && (!best || d < best.d)) best = { d, w };
  }
  return best;
});
const runs = [];
for (let i = 0; i < pts.length; i++) {
  if (!on[i]) continue;
  const key = on[i].w.e.id;
  const last = runs.at(-1);
  if (last && last.ids.has(key) && i - last.end <= 4) { last.end = i; continue; }
  if (last && i - last.end <= 4 && isStruct(on[i].w.e.tags) === last.kind && (on[i].w.e.tags.name ?? '') === last.name) { last.ids.add(key); last.end = i; continue; }
  runs.push({ start: i, end: i, ids: new Set([key]), kind: isStruct(on[i].w.e.tags), name: on[i].w.e.tags.name ?? '', layer: on[i].w.e.tags.layer ?? '', hw: on[i].w.e.tags.highway });
}
// what it crosses: other named ways or waterways under the span (a lower layer, a waterway, or a culvert)
const under = (r) => {
  const names = new Map();
  for (let i = r.start; i <= r.end; i++) for (const w of [...ways, ...osm.filter((e) => e.type === 'way' && e.tags.waterway && e.geometry).map((e) => ({ e, g: e.geometry.map((p) => P(p.lon, p.lat)) }))]) {
    if (r.ids.has(w.e.id)) continue;
    const t = w.e.tags, lay = parseInt(t.layer ?? '0', 10), mine = parseInt(r.layer || '0', 10);
    if (!(t.waterway || lay < mine) || isStruct(t) && !t.waterway) continue;
    if (distTo(pts[i], w) < 12) names.set(t.name ?? t.waterway ?? t.highway, 1);
  }
  return [...names.keys()].slice(0, 4).join(', ');
};
const out = runs.map((r) => ({ crosses: under(r), from: Math.round(pts[r.start].s), to: Math.round(pts[r.end].s), kind: r.kind, name: r.name, layer: r.layer, highway: r.hw, ways: [...r.ids] }));

// bridges over the route: structure ways that cross the route line but are not what the route rides on
const over = [];
const onIds = new Set(runs.flatMap((r) => [...r.ids]));
for (const w of ways) {
  const t = w.e.tags;
  if (!t.bridge || t.bridge === 'no' || onIds.has(w.e.id)) continue;
  let hit = null;
  for (const p of pts) { const d = distTo(p, w); if (d < 6 && (!hit || d < hit.d)) hit = { d, s: p.s }; }
  if (hit) over.push({ s: Math.round(hit.s), d: Math.round(hit.d), id: w.e.id, name: t.name ?? '', kind: t.highway + ' ' + t.bridge, layer: t.layer ?? '' });
}
over.sort((a, b) => a.s - b.s);
if (process.argv.includes('--json')) console.log(JSON.stringify({ total, on: out, over }, null, 1));
else {
  console.log(`| from m | to m | length | kind | name | layer | highway | crosses (lower layer or water) | OSM ways |\n| ---: | ---: | ---: | --- | --- | --- | --- | --- | --- |`);
  for (const r of out) console.log(`| ${r.from} | ${r.to} | ${r.to - r.from + 5} | ${r.kind} | ${r.name} | ${r.layer} | ${r.highway} | ${r.crosses || '-'} | ${r.ways.join(', ')} |`);
  console.log(`\nOver the route:\n\n| at m | way | name | kind | layer | plan distance m |\n| ---: | --- | --- | --- | --- | ---: |`);
  for (const o of over) console.log(`| ${o.s} | ${o.id} | ${o.name} | ${o.kind} | ${o.layer} | ${o.d} |`);
}
