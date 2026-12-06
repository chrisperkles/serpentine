// node scripts/km-table-london.mjs <id> [--landmarks=<json of {label, re}>] > research/<id>/km-table.md
// One row per 0.5 km: street, named places within 150 m, land use left and right, buildings and trees within 60 m.
// Reads public/osm/<id>.json, public/trees/<id>.bin and the route; no network.
import { readFileSync, existsSync } from 'node:fs';
import { load, polyDist, inRing } from './route-geo.mjs';

const id = process.argv[2];
const G = load(id);
const STEP = 25, ROW = 500;
const S = G.samples(STEP);
const left = (p, x, y) => p.dx * (y - p.y) - p.dy * (x - p.x) > 0;

// spatial hash of samples: nearest sample (and side) for a point
const H = 100, hash = new Map();
S.forEach((p, i) => { const k = `${Math.floor(p.x / H)},${Math.floor(p.y / H)}`; (hash.get(k) ?? hash.set(k, []).get(k)).push(i); });
function nearest(x, y, r) {
  let best = null;
  const n = Math.ceil(r / H);
  for (let a = -n; a <= n; a++) for (let b = -n; b <= n; b++) for (const i of hash.get(`${Math.floor(x / H) + a},${Math.floor(y / H) + b}`) ?? []) {
    const d = Math.hypot(S[i].x - x, S[i].y - y);
    if (d <= r && (!best || d < best.d)) best = { i, d };
  }
  return best;
}
const rowOf = (s) => Math.min(Math.floor(s / ROW), Math.ceil(G.length / ROW) - 1);
const rows = Array.from({ length: Math.ceil(G.length / ROW) }, () => ({ streets: new Map(), pois: new Map(), L: new Map(), R: new Map(), bld: 0, parts: 0, osmTrees: 0, binTrees: 0 }));
const bump = (m, k) => m.set(k, (m.get(k) ?? 0) + 1);

// street: nearest named road way running the same way
const roads = G.osm.filter((e) => e.type === 'way' && e.tags.highway && e.tags.name && !['footway', 'steps', 'path', 'corridor', 'cycleway', 'pedestrian'].includes(e.tags.highway) && !e.tags.tunnel).map((e) => ({ e, pts: G.rings(e)[0] })).filter((r) => r.pts);
const rh = new Map();
roads.forEach((r, ri) => { for (const [x, y] of r.pts) { const k = `${Math.floor(x / 200)},${Math.floor(y / 200)}`; const l = rh.get(k) ?? rh.set(k, new Set()).get(k); l.add(ri); } });
for (const p of S) {
  const cand = new Set();
  for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) for (const ri of rh.get(`${Math.floor(p.x / 200) + a},${Math.floor(p.y / 200) + b}`) ?? []) cand.add(ri);
  let best = null;
  for (const ri of cand) {
    const r = polyDist(p.x, p.y, roads[ri].pts);
    if (r.d > 14) continue;
    const a = roads[ri].pts[r.i], b = roads[ri].pts[r.i + 1], l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
    if (Math.abs(((b[0] - a[0]) * p.dx + (b[1] - a[1]) * p.dy) / l) < 0.8) continue;
    if (!best || r.d < best.d) best = { d: r.d, n: roads[ri].e.tags.name };
  }
  bump(rows[rowOf(p.s)].streets, best?.n ?? '(unnamed way)');
}

// polygons for land use and counting
const centroid = (pts) => [pts.reduce((a, p) => a + p[0], 0) / pts.length, pts.reduce((a, p) => a + p[1], 0) / pts.length];
const areas = [];
for (const e of G.osm) {
  const t = e.tags;
  let cls = null;
  if (t.natural === 'water' && !t.amenity) cls = 'water';
  else if (t.building && !t['building:part']) cls = 'building';
  else if (/^(park|garden|pitch|playground|nature_reserve|common)$/.test(t.leisure ?? '') || /^(grass|meadow|recreation_ground|village_green|cemetery|forest)$/.test(t.landuse ?? '')) cls = t.leisure ? `park (${t.leisure})` : `${t.landuse}`;
  else if (/^(commercial|retail|residential|industrial|railway|religion)$/.test(t.landuse ?? '')) cls = t.landuse;
  if (!cls) continue;
  for (const ring of G.rings(e)) {
    if (ring.length < 4) continue;
    let x0 = 1e9, y0 = 1e9, x1 = -1e9, y1 = -1e9;
    for (const [x, y] of ring) { x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y); }
    areas.push({ cls, ring, x0, y0, x1, y1, order: cls === 'water' ? 0 : cls === 'building' ? 1 : cls.startsWith('park') || /grass|meadow|recreation|green|cemetery|forest/.test(cls) ? 2 : 3 });
  }
}
const ah = new Map();
areas.forEach((a, ai) => { for (let gx = Math.floor(a.x0 / 200); gx <= Math.floor(a.x1 / 200); gx++) for (let gy = Math.floor(a.y0 / 200); gy <= Math.floor(a.y1 / 200); gy++) (ah.get(`${gx},${gy}`) ?? ah.set(`${gx},${gy}`, []).get(`${gx},${gy}`)).push(ai); });
const classAt = (x, y) => {
  let best = null;
  for (const ai of ah.get(`${Math.floor(x / 200)},${Math.floor(y / 200)}`) ?? []) {
    const a = areas[ai];
    if (x < a.x0 || x > a.x1 || y < a.y0 || y > a.y1 || !inRing(x, y, a.ring)) continue;
    if (!best || a.order < best.order) best = a;
  }
  return best?.cls ?? 'street / pavement';
};
for (const p of S) {
  const r = rows[rowOf(p.s)];
  // 38 m to the side: past the kerb and the first strip of verge
  bump(r.L, classAt(p.x - p.dy * 38, p.y + p.dx * 38));
  bump(r.R, classAt(p.x + p.dy * 38, p.y - p.dx * 38));
}

// counts within 60 m
for (const e of G.osm) {
  const t = e.tags;
  if ((t.building && !t['building:part']) || t['building:part'] || t.natural === 'tree') {
    const g = e.lat !== undefined ? [G.xy(e.lon, e.lat)] : G.rings(e)[0];
    if (!g) continue;
    const [x, y] = g.length === 1 ? g[0] : centroid(g);
    const n = nearest(x, y, 60);
    if (!n) continue;
    const r = rows[rowOf(S[n.i].s)];
    if (t.natural === 'tree') r.osmTrees++; else if (t['building:part']) r.parts++; else r.bld++;
  }
}
let binTotal = 0;
if (existsSync(`public/trees/${id}.bin`)) {
  const b = readFileSync(`public/trees/${id}.bin`);
  const n = b.readUInt32LE(4), lon0 = b.readDoubleLE(8), lat0 = b.readDoubleLE(16);
  for (let i = 0; i < n; i++) {
    const o = 24 + i * 12;
    const [x, y] = G.xy(lon0 + b.readFloatLE(o), lat0 + b.readFloatLE(o + 4));
    const q = nearest(x, y, 60);
    if (q) { rows[rowOf(S[q.i].s)].binTrees++; binTotal++; }
  }
}

// named places within 150 m, left or right of the direction of travel
const NOT = (t) => t.highway || t.waterway || t.railway || t.barrier || t.power || t.natural === 'tree' || t.amenity === 'bench';
const poiOf = (t) => t.tourism || t.historic || t.man_made === 'tower' || t.man_made === 'bridge' || /^(place_of_worship|theatre|museum|arts_centre|cinema|library|townhall|courthouse|university|college|hospital|embassy|fountain)$/.test(t.amenity ?? '') || /^(park|garden|nature_reserve)$/.test(t.leisure ?? '') || t.building;
const near = [];
for (const e of G.osm) {
  const t = e.tags;
  if (!t.name || NOT(t) || !poiOf(t)) continue;
  const rings = e.lat !== undefined ? [[G.xy(e.lon, e.lat)]] : G.rings(e);
  let best = null;
  for (const ring of rings) for (const [x, y] of ring) {
    const n = nearest(x, y, 150);
    if (n && (!best || n.d < best.d)) best = { d: n.d, i: n.i, x, y };
  }
  if (best) near.push({ e, ...best, side: left(S[best.i], best.x, best.y) ? 'L' : 'R' });
}
near.sort((a, b) => a.d - b.d);
for (const n of near) { const m = rows[rowOf(S[n.i].s)].pois; if (!m.has(n.e.tags.name)) m.set(n.e.tags.name, `${n.e.tags.name} ${n.side}${Math.round(n.d)}`); }

const top = (m, k = 1) => [...m.entries()].sort((a, b) => b[1] - a[1]).slice(0, k).map((x) => x[0]).join(' / ');
const out = [];
out.push(`# ${id}: km table\n`);
out.push(`Generated by \`node scripts/km-table-london.mjs ${id}\` from public/osm/${id}.json, public/trees/${id}.bin and public/routes/${id}.json (route ${G.length.toFixed(0)} m). One row per 0.5 km along the route. Land use = what lies 38 m to the left or right of the route line (modal over the row). Places = named OSM objects within 150 m, \`L\`/\`R\` for the side in the direction of travel and the distance in metres. Counts are within 60 m of the route: OSM buildings (parts in brackets) and trees (OSM nodes / canopy-height bake).\n`);
out.push('| km | street | places within 150 m | left | right | bld (parts) | trees OSM / bake |\n|---|---|---|---|---|---|---|');
rows.forEach((r, i) => out.push(`| ${(i * ROW / 1000).toFixed(1)}-${Math.min((i + 1) * ROW, G.length) / 1000 > 99 ? '' : (Math.min((i + 1) * ROW, G.length) / 1000).toFixed(1)} | ${top(r.streets, 2)} | ${[...r.pois.values()].slice(0, 6).join('; ')} | ${top(r.L)} | ${top(r.R)} | ${r.bld} (${r.parts}) | ${r.osmTrees} / ${r.binTrees} |`));

// landmarks: the 25 most recognisable, by name pattern
const LM = process.argv.find((a) => a.startsWith('--landmarks='))?.slice(12);
const marks = LM ? JSON.parse(readFileSync(LM, 'utf8')) : [];
if (marks.length) {
  const parts = G.osm.filter((e) => e.tags['building:part']).map((e) => ({ e, c: centroid(G.rings(e)[0] ?? [[0, 0]]) }));
  out.push('\n## Landmarks\n');
  out.push('| landmark | OSM element | route m (closest) | dist m | side | height tag | 3D parts inside |\n|---|---|---|---|---|---|---|');
  for (const m of marks) {
    const re = new RegExp(m.re, 'i');
    const cands = G.osm.filter((e) => e.tags.name && re.test(e.tags.name) && (e.tags.building || e.tags['building:part'] || e.tags.historic || e.tags.tourism || e.tags.man_made || e.tags.leisure || e.tags.amenity || e.tags.railway) && !e.tags.highway).filter((e) => !m.kind || e.tags[m.kind]);
    let best = null;
    for (const e of cands) {
      const rings = e.lat !== undefined ? [[G.xy(e.lon, e.lat)]] : G.rings(e);
      for (const ring of rings) for (const [x, y] of ring) for (const p of S) {
        const d = Math.hypot(p.x - x, p.y - y);
        if (!best || d < best.d) best = { e, d, p, x, y, ring };
      }
    }
    if (!best) { out.push(`| ${m.label} | not in the baked file | | | | | |`); continue; }
    const ring = G.rings(best.e).sort((a, b) => b.length - a.length)[0] ?? [];
    const inside = ring.length > 3 ? parts.filter((q) => inRing(q.c[0], q.c[1], ring)) : [];
    const hs = inside.map((q) => parseFloat(q.e.tags.height ?? '0')).filter(Boolean);
    out.push(`| ${m.label} | ${best.e.type}/${best.e.id} ${best.e.tags.name} | ${best.p.s.toFixed(0)} | ${best.d.toFixed(0)} | ${left(best.p, best.x, best.y) ? 'left' : 'right'} | ${best.e.tags.height ? best.e.tags.height + ' m' : best.e.tags['building:levels'] ? 'levels ' + best.e.tags['building:levels'] : '-'} | ${inside.length ? `${inside.length} parts, max ${hs.length ? Math.max(...hs) + ' m' : 'no height'}` : 'none'} |`);
  }
}
console.log(out.join('\n'));
