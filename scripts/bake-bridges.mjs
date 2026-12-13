// Bakes the bridges that matter for a route into public/bridges/<id>.json: every OSM way with bridge=* (roads, paths,
// railways) that comes within MAXD metres of the route line, i.e. the bridges the route rides on and the ones that
// pass over (or under) it. The route loader (src/geo/bridges.ts) matches them to the route in world space.
// Run: node scripts/bake-bridges.mjs <id>... | --all      [--from=<overpass dump.json>] [--from-osm]
// A local dump skips Overpass; --from-osm reads the bridge ways already in public/osm/<id>.json (older bakes lack
// bridge:structure and railways, so a fresh Overpass bake is better). Be polite: the script pauses between requests and tries the mirrors in turn.
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';

const MAXD = 90; // metres from the route line
const BOX = 400; // box margin round each 1.5 km stretch of route
const ENDPOINTS = [
  'https://maps.mail.ru/osm/tools/overpass/api/interpreter',
  'https://overpass-api.de/api/interpreter',
  'https://overpass.kumi.systems/api/interpreter',
];
const KEEP = [
  'highway', 'railway', 'bridge', 'bridge:structure', 'bridge:movable', 'layer', 'width', 'lanes', 'oneway', 'name', 'surface',
  'tracks', 'service', 'usage', 'maxheight', 'colour', 'material', 'bridge:material', 'man_made', 'height', 'sidewalk', 'cycleway',
  'foot', 'bicycle', 'waterway', 'tunnel', 'electrified', 'embankment', 'cutting',
];

const R = Math.PI / 180;
const hav = (a, b) => {
  const dLat = (b[1] - a[1]) * R, dLon = (b[0] - a[0]) * R;
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(a[1] * R) * Math.cos(b[1] * R) * Math.sin(dLon / 2) ** 2;
  return 2 * 6371008.8 * Math.asin(Math.sqrt(h));
};

function boxes(coords) {
  const out = [];
  let start = 0, acc = 0;
  const flush = (a, b) => {
    let s = 90, w = 180, n = -90, e = -180;
    for (let i = a; i <= b; i++) { s = Math.min(s, coords[i][1]); n = Math.max(n, coords[i][1]); w = Math.min(w, coords[i][0]); e = Math.max(e, coords[i][0]); }
    const dLat = BOX / 111320, dLon = BOX / (111320 * Math.cos(coords[a][1] * R));
    out.push(`${(s - dLat).toFixed(5)},${(w - dLon).toFixed(5)},${(n + dLat).toFixed(5)},${(e + dLon).toFixed(5)}`);
  };
  for (let i = 1; i < coords.length; i++) {
    acc += hav(coords[i - 1], coords[i]);
    if (acc >= 1500) { flush(start, i); start = i; acc = 0; }
  }
  if (start < coords.length - 1) flush(start, coords.length - 1);
  return out;
}

async function overpass(q) {
  let last;
  for (let attempt = 0; attempt < 8; attempt++) {
    for (const url of ENDPOINTS) {
      try {
        const res = await fetch(url, { method: 'POST', body: new URLSearchParams({ data: q }), headers: { 'User-Agent': 'serpentine-bake/0.1 (personal indoor cycling app)' }, signal: AbortSignal.timeout(120000) });
        // an overloaded mirror answers 200 with an XML error page: read as text, accept only JSON
        const text = await res.text();
        if (!res.ok || !text.trimStart().startsWith('{')) throw new Error(`${url} ${res.status} ${text.slice(0, 60).replace(/\s+/g, ' ')}`);
        return JSON.parse(text).elements;
      } catch (e) { last = e; await new Promise((r) => setTimeout(r, 2000)); }
    }
    await new Promise((r) => setTimeout(r, 5000 * (attempt + 1)));
  }
  throw last;
}

/** Distance (m) from a point to a polyline, in a local flat frame around the point. */
function distToLine(p, line) {
  const kx = 111320 * Math.cos(p[1] * R), ky = 111320;
  let best = Infinity;
  for (let i = 0; i + 1 < line.length; i++) {
    const ax = (line[i][0] - p[0]) * kx, ay = (line[i][1] - p[1]) * ky;
    const bx = (line[i + 1][0] - p[0]) * kx, by = (line[i + 1][1] - p[1]) * ky;
    const dx = bx - ax, dy = by - ay;
    const t = Math.max(0, Math.min(1, -(ax * dx + ay * dy) / (dx * dx + dy * dy || 1)));
    best = Math.min(best, Math.hypot(ax + dx * t, ay + dy * t));
  }
  return best;
}

const args = process.argv.slice(2);
const fromOsm = args.includes('--from-osm');
const dump = args.find((a) => a.startsWith('--from='))?.slice(7);
const ids = args.includes('--all') ? JSON.parse(readFileSync('public/routes/index.json', 'utf8')).map((r) => r.id) : args.filter((a) => !a.startsWith('--'));
mkdirSync('public/bridges', { recursive: true });
for (const id of ids) {
  const route = JSON.parse(readFileSync(`public/routes/${id}.json`, 'utf8'));
  const line = [...(route.leadIn?.coords ?? []), ...route.coords];
  const seen = new Map();
  if (fromOsm) {
    for (const el of JSON.parse(readFileSync(`public/osm/${id}.json`, 'utf8'))) if (el.type === 'way' && el.geometry && el.tags?.bridge && el.tags.bridge !== 'no' && (el.tags.highway || el.tags.railway)) seen.set(el.id, el);
  } else if (dump) {
    for (const el of JSON.parse(readFileSync(dump, 'utf8')).elements) if (el.type === 'way' && el.tags?.bridge) seen.set(el.id, el);
  } else {
    const bs = boxes(line);
    for (let i = 0; i < bs.length; i += 4) {
      const q = `[out:json][timeout:120];(${bs.slice(i, i + 4).map((b) => `way["bridge"]["bridge"!="no"]["highway"](${b});way["bridge"]["bridge"!="no"]["railway"](${b});`).join('')});out geom qt;`;
      for (const el of await overpass(q)) seen.set(el.id, el);
      process.stdout.write('.');
      await new Promise((r) => setTimeout(r, 1500));
    }
  }
  // keep what lies near the route; thin the route line to ~20 m for the distance test
  const thin = [];
  let acc = 1e9;
  for (let i = 0; i < line.length; i++) {
    if (i && (acc += hav(line[i - 1], line[i])) < 20 && i < line.length - 1) continue;
    acc = 0;
    thin.push(line[i]);
  }
  const out = [];
  for (const el of seen.values()) {
    if (!el.geometry || el.geometry.length < 2) continue;
    if (el.tags.highway && /^(proposed|construction|raceway)$/.test(el.tags.highway)) continue;
    const pts = el.geometry.map((p) => [p.lon, p.lat]);
    // every vertex of the way against the route's nearest 20 m samples would be slow; the way's own vertices (plus midpoints) are enough
    const probe = [];
    for (let i = 0; i < pts.length; i++) {
      probe.push(pts[i]);
      if (i + 1 < pts.length) probe.push([(pts[i][0] + pts[i + 1][0]) / 2, (pts[i][1] + pts[i + 1][1]) / 2]);
    }
    const near = probe.some((p) => distToLine(p, thin) < MAXD);
    // a way can also cross the route between two far-apart vertices: test the route samples against the way
    const cross = !near && thin.some((p) => distToLine(p, pts) < 12);
    if (!near && !cross) continue;
    const tags = {};
    for (const k of KEEP) if (el.tags[k] !== undefined) tags[k] = el.tags[k];
    out.push({ id: el.id, tags, geometry: pts.map(([lon, lat]) => [Math.round(lon * 1e6) / 1e6, Math.round(lat * 1e6) / 1e6]) });
  }
  // a hand-written structure list (bridges/overpasses/bridgesAuto) in the old file survives a re-bake
  let extras = null;
  try { const old = JSON.parse(readFileSync(`public/bridges/${id}.json`, 'utf8')); if (!Array.isArray(old)) extras = old; } catch { /* first bake */ }
  writeFileSync(`public/bridges/${id}.json`, JSON.stringify(extras ? { ...extras, ways: out } : out));
  console.log(`\n${id}: ${out.length} bridge ways of ${seen.size} in the corridor`);
}
