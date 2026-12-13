// A reading list of a city route: one row per 0.5 km (street, named places within 150 m left/right, what lies left and
// right, building and tree counts within 60 m) and the landmarks listed in research/<id>/landmarks.json (closest
// route metre, distance, bearing, side, height, OSM id, 3D parts). Facts come from the baked public/osm/<id>.json and
// public/trees/<id>.bin, so the table says what the engine will be given.
//   node scripts/km-table-city.mjs <id> > research/<id>/km-table.md
// landmarks.json: [{ "name": "...", "osm": "way/123" | "node/456", "ele": 396, "note": "..." }]  (or "lon"/"lat")
import { readFileSync, existsSync } from 'node:fs';

const id = process.argv[2];
const route = JSON.parse(readFileSync(`public/routes/${id}.json`, 'utf8'));
const osm = JSON.parse(readFileSync(`public/osm/${id}.json`, 'utf8'));
const lat0 = route.coords[0][1], lon0 = route.coords[0][0];
const kx = 111320 * Math.cos((lat0 * Math.PI) / 180), ky = 110574;
const P = (lon, lat) => [(lon - lon0) * kx, (lat - lat0) * ky];
const hav = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);

// route every 25 m with heading
const S = [];
{
  const rc = route.coords.map((c) => P(c[0], c[1]));
  let acc = 0, next = 0;
  S.push({ s: 0, x: rc[0][0], y: rc[0][1] });
  for (let i = 1; i < rc.length; i++) {
    const L = hav(rc[i - 1], rc[i]);
    while (next + 25 <= acc + L) {
      next += 25;
      const t = (next - acc) / L;
      S.push({ s: next, x: rc[i - 1][0] + (rc[i][0] - rc[i - 1][0]) * t, y: rc[i - 1][1] + (rc[i][1] - rc[i - 1][1]) * t });
    }
    acc += L;
  }
  for (let i = 0; i < S.length; i++) {
    const a = S[Math.max(0, i - 1)], b = S[Math.min(S.length - 1, i + 1)];
    const d = Math.hypot(b.x - a.x, b.y - a.y) || 1;
    S[i].dx = (b.x - a.x) / d; S[i].dy = (b.y - a.y) / d;
  }
}
const total = S.at(-1).s;

// ---- geometry helpers
const ringOf = (g) => g.map((p) => P(p.lon, p.lat));
const inRing = (x, y, r) => {
  let c = false;
  for (let i = 0, j = r.length - 1; i < r.length; j = i++) if ((r[i][1] > y) !== (r[j][1] > y) && x < ((r[j][0] - r[i][0]) * (y - r[i][1])) / (r[j][1] - r[i][1]) + r[i][0]) c = !c;
  return c;
};
const bbox = (r) => r.reduce((b, p) => [Math.min(b[0], p[0]), Math.min(b[1], p[1]), Math.max(b[2], p[0]), Math.max(b[3], p[1])], [1e9, 1e9, -1e9, -1e9]);
const CELL = 100;
class Grid {
  constructor() { this.m = new Map(); }
  add(item, b) { for (let cx = Math.floor(b[0] / CELL); cx <= Math.floor(b[2] / CELL); cx++) for (let cy = Math.floor(b[1] / CELL); cy <= Math.floor(b[3] / CELL); cy++) { const k = cx + ',' + cy; (this.m.get(k) ?? this.m.set(k, []).get(k)).push(item); } }
  at(x, y) { return this.m.get(Math.floor(x / CELL) + ',' + Math.floor(y / CELL)) ?? []; }
}

// polygons by class
const classes = { built: new Grid(), beach: new Grid(), water: new Grid(), park: new Grid(), forest: new Grid(), rock: new Grid() };
const coast = [];
const named = []; // {x,y,name,kind,id}
const highways = new Grid();
const buildingsAt = []; // centroids of buildings (not parts)
const treeXY = [];
const partsList = [];
const polyOf = (el) => (el.type === 'way' && el.geometry ? [ringOf(el.geometry)] : el.members ? el.members.filter((m) => m.role !== 'inner' && m.geometry).map((m) => ringOf(m.geometry)) : []);
for (const el of osm) {
  const t = el.tags ?? {};
  if (el.type === 'node') {
    if (el.lat === undefined) continue;
    const [x, y] = P(el.lon, el.lat);
    if (t.natural === 'tree') treeXY.push([x, y]);
    if (t.tourism === "information") continue;
    if (t.name && (t.tourism || t.historic || t.natural === 'peak' || t.man_made || t.aerialway || t.leisure)) named.push({ x, y, name: t.name, kind: t.natural === 'peak' ? 'peak' : t.tourism || t.historic || t.man_made || t.aerialway || t.leisure, id: 'node/' + el.id });
    continue;
  }
  const rings = polyOf(el);
  if (t.natural === 'coastline' && el.geometry) coast.push(ringOf(el.geometry));
  const cls = t.building && t.building !== 'no' ? 'built' : t['building:part'] ? null : t.natural === 'beach' || t.natural === 'sand' ? 'beach' : t.natural === 'water' ? 'water' : t.leisure === 'park' || t.leisure === 'garden' || t.leisure === 'pitch' || t.landuse === 'grass' || t.landuse === 'recreation_ground' ? 'park' : t.landuse === 'forest' || t.natural === 'wood' || t.natural === 'scrub' ? 'forest' : t.natural === 'bare_rock' ? 'rock' : null;
  if (t['building:part']) partsList.push({ el, rings });
  if (cls) for (const r of rings) if (r.length > 3) classes[cls].add({ r, b: bbox(r), name: t.name, water: t.water }, bbox(r));
  if (t.building && t.building !== 'no' && rings[0]?.length > 3) { const b = bbox(rings[0]); buildingsAt.push([(b[0] + b[2]) / 2, (b[1] + b[3]) / 2]); }
  if (t.name && rings[0]?.length > 2 && !t.highway && !t.waterway && (t.tourism || t.historic || t.natural === 'beach' || t.leisure || t.man_made || t.aerialway || (t.building && t.building !== 'yes' && t.building !== 'apartments' && t.building !== 'residential'))) {
    const b = bbox(rings[0]); named.push({ x: (b[0] + b[2]) / 2, y: (b[1] + b[3]) / 2, name: t.name, kind: t.tourism || t.historic || t.natural || t.leisure || t.man_made || t.aerialway || t.building, id: el.type + '/' + el.id, size: Math.max(b[2] - b[0], b[3] - b[1]) });
  }
  if (t.highway && el.geometry && !['footway', 'steps', 'path', 'cycleway', 'pedestrian', 'service', 'track'].includes(t.highway)) {
    const g = ringOf(el.geometry);
    highways.add({ g, name: t.name ?? '(' + t.highway + ')', hw: t.highway }, bbox(g));
  }
}
// trees from the bake
const treeGrid = new Grid();
{
  const f = `public/trees/${id}.bin`;
  if (existsSync(f)) {
    const b = readFileSync(f);
    const n = b.readUInt32LE(4), tlon = b.readDoubleLE(8), tlat = b.readDoubleLE(16);
    for (let i = 0; i < n; i++) { const o = 24 + i * 12; const [x, y] = P(tlon + b.readFloatLE(o), tlat + b.readFloatLE(o + 4)); treeGrid.add([x, y], [x, y, x, y]); }
  }
}
const bGrid = new Grid(); for (const c of buildingsAt) bGrid.add(c, [c[0], c[1], c[0], c[1]]);
const segDist = (px, py, a, b) => { const dx = b[0] - a[0], dy = b[1] - a[1], l2 = dx * dx + dy * dy; const t = l2 ? Math.max(0, Math.min(1, ((px - a[0]) * dx + (py - a[1]) * dy) / l2)) : 0; return [Math.hypot(px - a[0] - t * dx, py - a[1] - t * dy), dx, dy, px - a[0], py - a[1]]; };
function landClass(x, y) {
  for (const k of ['built', 'beach', 'water', 'park', 'forest', 'rock']) for (const p of classes[k].at(x, y)) if (x >= p.b[0] && x <= p.b[2] && y >= p.b[1] && y <= p.b[3] && inRing(x, y, p.r)) return k === 'water' ? (/lagoa|lagoon/i.test(p.name ?? '') || p.water === 'lagoon' ? 'lagoon' : 'water') : k;
  // sea: land lies left of a coastline way, so a point right of its nearest segment is sea
  let best = 1e9, side = 0;
  for (const g of coast) for (let i = 1; i < g.length; i++) {
    const [d, dx, dy, qx, qy] = segDist(x, y, g[i - 1], g[i]);
    if (d < best) { best = d; side = dx * qy - dy * qx; }
  }
  if (best < 1200 && side < 0) return 'sea';
  return 'street';
}
const near = (grid, x, y, r, f) => { const out = []; for (let cx = Math.floor((x - r) / CELL); cx <= Math.floor((x + r) / CELL); cx++) for (let cy = Math.floor((y - r) / CELL); cy <= Math.floor((y + r) / CELL); cy++) for (const it of grid.m.get(cx + ',' + cy) ?? []) { const d = f(it); if (d < r) out.push([it, d]); } return out; };

// ---- rows
const rows = [];
for (let s0 = 0; s0 < total; s0 += 500) {
  const seg = S.filter((p) => p.s >= s0 && p.s < s0 + 500);
  const street = new Map(), L = [new Map(), new Map(), new Map()], Rr = [new Map(), new Map(), new Map()], places = { L: new Map(), R: new Map() };
  const bset = new Set(), tcount = new Set();
  let nb = 0, nt = 0;
  for (const p of seg) {
    // street under the route
    let best = null;
    for (const [w, d] of near(highways, p.x, p.y, 18, (w) => { let m = 1e9; for (let i = 1; i < w.g.length; i++) m = Math.min(m, segDist(p.x, p.y, w.g[i - 1], w.g[i])[0]); return m; })) if (!best || d < best.d) best = { d, n: w.name };
    if (best) street.set(best.n, (street.get(best.n) ?? 0) + 1);
    if (p.s % 50 === 0) [20, 60, 150].forEach((off, k) => {
      const lx = p.x - p.dy * off, ly = p.y + p.dx * off, rx = p.x + p.dy * off, ry = p.y - p.dx * off;
      const a = landClass(lx, ly), b = landClass(rx, ry);
      L[k].set(a, (L[k].get(a) ?? 0) + 1); Rr[k].set(b, (Rr[k].get(b) ?? 0) + 1);
    });
    for (const [c] of near(bGrid, p.x, p.y, 60, (c) => hav(c, [p.x, p.y]))) bset.add(c);
    for (const [c] of near(treeGrid, p.x, p.y, 60, (c) => hav(c, [p.x, p.y]))) tcount.add(c);
    if (p.s % 50 === 0) for (const n of named) {
      const d = hav([n.x, n.y], [p.x, p.y]);
      if (d < 150 + (n.size ?? 0) / 2) { const side = p.dx * (n.y - p.y) - p.dy * (n.x - p.x) > 0 ? 'L' : 'R'; const prev = places[side].get(n.name); if (!prev || d < prev) places[side].set(n.name, d); }
    }
  }
  const top = (m, k = 2) => [...m.entries()].sort((a, b) => b[1] - a[1]).slice(0, k).map(([n]) => n).join(', ');
  const pl = (m) => [...m.entries()].sort((a, b) => a[1] - b[1]).slice(0, 4).map(([n, d]) => `${n} (${Math.round(d)} m)`).join('; ');
  rows.push(`| ${(s0 / 1000).toFixed(1)} | ${top(street, 2) || '-'} | ${pl(places.L) || '-'} | ${pl(places.R) || '-'} | ${L.map((m) => top(m, 1)).join(' / ')} | ${Rr.map((m) => top(m, 1)).join(' / ')} | ${bset.size} | ${tcount.size} |`);
}
console.log(`# ${route.name}: km table\n\nGenerated by \`node scripts/km-table.mjs ${id}\` from \`public/osm/${id}.json\` and \`public/trees/${id}.bin\`. Left and right are the rider's, in the direction of travel. Land use is the most frequent class at 20, 60 and 150 m to each side, sampled every 50 m (sea = right of the nearest OSM coastline); counts are OSM buildings (not parts) and baked trees within 60 m of the route in that half kilometre.\n`);
console.log('| km | street | named places left (150 m) | named places right (150 m) | left at 20 / 60 / 150 m | right at 20 / 60 / 150 m | buildings | trees |\n| ---: | --- | --- | --- | --- | --- | ---: | ---: |');
console.log(rows.join('\n'));

// ---- landmarks
const lmFile = `research/${id}/landmarks.json`;
if (existsSync(lmFile)) {
  const byId = new Map(osm.map((e) => [e.type + '/' + e.id, e]));
  console.log('\n## Landmarks\n\nClosest approach of the route (metre along the route), distance, bearing from the rider at that moment (clock position, 12 = straight ahead) and side, height, OSM element and the number of OSM `building:part` ways inside the footprint (or within 40 m of a point).\n');
  console.log('| landmark | OSM | closest at m | distance m | bearing | side | height m | 3D parts | note |\n| --- | --- | ---: | ---: | --- | --- | ---: | ---: | --- |');
  for (const lm of JSON.parse(readFileSync(lmFile, 'utf8'))) {
    let x, y, ring = null, osmId = lm.osm ?? '-';
    const el = lm.osm ? byId.get(lm.osm) : null;
    if (el?.type === 'node') [x, y] = P(el.lon, el.lat);
    else if (el) { ring = polyOf(el)[0]; const b = bbox(ring); x = (b[0] + b[2]) / 2; y = (b[1] + b[3]) / 2; }
    else if (lm.lon !== undefined) [x, y] = P(lm.lon, lm.lat);
    else { console.log(`| ${lm.name} | not in the baked data | | | | | | | ${lm.note ?? ''} |`); continue; }
    let best = null;
    for (const p of S) { const d = hav([p.x, p.y], [x, y]); if (!best || d < best.d) best = { d, p }; }
    const { p, d } = best;
    const ang = (Math.atan2(x - p.x, y - p.y) - Math.atan2(p.dx, p.dy)) * 180 / Math.PI;
    const rel = ((ang % 360) + 540) % 360 - 180;
    const clock = ((Math.round(rel / 30) + 12 - 1) % 12) + 1;
    let parts = 0;
    for (const { rings } of partsList) { const r = rings[0]; if (!r?.length) continue; const b = bbox(r); const cx = (b[0] + b[2]) / 2, cy = (b[1] + b[3]) / 2; if (ring ? inRing(cx, cy, ring) : hav([cx, cy], [x, y]) < 40) parts++; }
    console.log(`| ${lm.name} | ${osmId} | ${Math.round(p.s)} | ${Math.round(d)} | ${clock} o'clock | ${rel > 0 ? 'right' : 'left'} | ${lm.ele ?? '-'} | ${parts} | ${lm.note ?? ''} |`);
  }
}
