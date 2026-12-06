// Fact tables for a route, generated from its baked data (routes, osm, trees) so they can be redone after any re-bake.
//   node scripts/km-table.mjs <id>              -> research/<id>/km-table.md (one row per 0.5 km, peaks in forward view)
//   node scripts/km-table.mjs <id> --structures -> research/<id>/structures.md (bridges, tunnels, passes, shared road)
// Peaks come from research/<id>/peaks.json ([{ name, ele, lat, lon }]); without it the peak sections are skipped.
import { existsSync, readFileSync, writeFileSync } from 'node:fs';

const id = process.argv[2];
const structuresMode = process.argv.includes('--structures');
const route = JSON.parse(readFileSync(`public/routes/${id}.json`, 'utf8'));
const osm = JSON.parse(readFileSync(`public/osm/${id}.json`, 'utf8'));
const lon0 = route.coords[0][0], lat0 = route.coords[0][1];
const KX = 111195 * Math.cos((lat0 * Math.PI) / 180), KY = 111195; // spherical, like the route bake's lengths
const proj = (lon, lat) => [(lon - lon0) * KX, (lat - lat0) * KY];

// route densified to 5 m: x, y, z, cumulative metres, heading (rad from north, clockwise)
const R = [];
{
  let d = 0;
  const pts = route.coords.map((c) => [...proj(c[0], c[1]), c[2]]);
  for (let i = 1; i < pts.length; i++) {
    const [ax, ay, az] = pts[i - 1], [bx, by, bz] = pts[i];
    const len = Math.hypot(bx - ax, by - ay);
    const k = Math.max(1, Math.round(len / 5));
    for (let j = 0; j < k; j++) {
      const t = j / k;
      R.push({ x: ax + (bx - ax) * t, y: ay + (by - ay) * t, z: az + (bz - az) * t, s: d + len * t, h: Math.atan2(bx - ax, by - ay) });
    }
    d += len;
  }
  const l = pts[pts.length - 1];
  R.push({ x: l[0], y: l[1], z: l[2], s: d, h: R[R.length - 1].h });
}
const total = R[R.length - 1].s;
const at = (s) => R[Math.min(R.length - 1, Math.max(0, Math.round(s / 5)))];

// ---- OSM geometry in local metres
const ll = (g) => g.map((p) => proj(p.lon, p.lat));
function rings(el) {
  if (el.geometry) return [ll(el.geometry)];
  const segs = (el.members ?? []).filter((m) => m.geometry && (m.role === 'outer' || m.role === 'inner' || m.role === '')).map((m) => ll(m.geometry));
  const out = [];
  const close = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]) < 0.5;
  while (segs.length) {
    let cur = segs.pop();
    for (let guard = 0; guard < 500; guard++) {
      if (close(cur[0], cur[cur.length - 1])) break;
      const i = segs.findIndex((s) => close(s[0], cur[cur.length - 1]) || close(s[s.length - 1], cur[cur.length - 1]));
      if (i < 0) break;
      const s = segs.splice(i, 1)[0];
      cur = cur.concat(close(s[0], cur[cur.length - 1]) ? s : s.reverse());
    }
    out.push(cur);
  }
  return out;
}
const inRing = (x, y, r) => {
  let c = false;
  for (let i = 0, j = r.length - 1; i < r.length; j = i++)
    if (r[i][1] > y !== r[j][1] > y && x < ((r[j][0] - r[i][0]) * (y - r[i][1])) / (r[j][1] - r[i][1]) + r[i][0]) c = !c;
  return c;
};
const inEl = (x, y, el) => (el.rr.filter((r) => r.length > 3 && inRing(x, y, r)).length & 1) === 1;
const distSeg = (x, y, a, b) => {
  const dx = b[0] - a[0], dy = b[1] - a[1], l2 = dx * dx + dy * dy;
  const t = l2 ? Math.max(0, Math.min(1, ((x - a[0]) * dx + (y - a[1]) * dy) / l2)) : 0;
  return Math.hypot(x - a[0] - t * dx, y - a[1] - t * dy);
};
const distEl = (x, y, el) => {
  if (el.pt) return Math.hypot(x - el.pt[0], y - el.pt[1]);
  let m = Infinity;
  for (const r of el.rr) for (let i = 1; i < r.length; i++) m = Math.min(m, distSeg(x, y, r[i - 1], r[i]));
  return m;
};
const els = osm.map((e) => ({ ...e, rr: e.type === 'node' ? [] : rings(e), pt: e.type === 'node' ? proj(e.lon, e.lat) : null }));
const T = (e) => e.tags;
const isPoly = (e) => e.type === 'relation' || (e.rr[0] && e.rr[0].length > 3 && Math.hypot(e.rr[0][0][0] - e.rr[0].at(-1)[0], e.rr[0][0][1] - e.rr[0].at(-1)[1]) < 0.5);

const roads = els.filter((e) => T(e).highway && e.type === 'way');
const water = els.filter((e) => T(e).natural === 'water' && isPoly(e));
const woods = els.filter((e) => (T(e).landuse === 'forest' || T(e).natural === 'wood') && isPoly(e));
const meadows = els.filter((e) => (['grass', 'meadow', 'recreation_ground', 'village_green'].includes(T(e).landuse) || ['grassland', 'scrub', 'heath'].includes(T(e).natural) || ['park', 'golf_course', 'pitch', 'garden', 'playground'].includes(T(e).leisure)) && isPoly(e));
const builtUp = els.filter((e) => ['residential', 'commercial', 'industrial', 'retail'].includes(T(e).landuse) && isPoly(e));
const buildings = els.filter((e) => (T(e).building || T(e)['building:part']) && e.type === 'way');
const bCentre = buildings.map((b) => { const r = b.rr[0]; return [r.reduce((a, p) => a + p[0], 0) / r.length, r.reduce((a, p) => a + p[1], 0) / r.length]; });

function cover(x, y) {
  if (water.some((e) => inEl(x, y, e))) return 'water';
  if (buildings.some((b, i) => Math.hypot(bCentre[i][0] - x, bCentre[i][1] - y) < 60 && inEl(x, y, b))) return 'built';
  if (builtUp.some((e) => inEl(x, y, e))) return 'town';
  if (woods.some((e) => inEl(x, y, e))) return 'forest';
  if (meadows.some((e) => inEl(x, y, e))) return 'meadow';
  return 'open';
}
const label = (e) => T(e).name ?? T(e).ref ?? null;
const roadName = (e) => (T(e).name ? `${T(e).name}${T(e).ref ? ` (${T(e).ref})` : ''}` : (T(e).ref ?? T(e).highway)) + (T(e).oneway === 'yes' ? ' [oneway]' : '');

// the OSM highway way under a route point, travelling with (+1) or against (-1) its drawn direction; null if none within 7 m
function wayAt(p) {
  let best = null;
  for (const w of roads) {
    const r = w.rr[0];
    for (let i = 1; i < r.length; i++) {
      const d = distSeg(p.x, p.y, r[i - 1], r[i]);
      if (d > 7 || (best && d >= best.d)) continue;
      const wh = Math.atan2(r[i][0] - r[i - 1][0], r[i][1] - r[i - 1][1]);
      const dh = Math.abs(((p.h - wh + 3 * Math.PI) % (2 * Math.PI)) - Math.PI);
      if (dh > 0.6 && dh < Math.PI - 0.6) continue;
      best = { w, d, dir: dh < 0.6 ? 1 : -1 };
    }
  }
  return best;
}

const fmt = (m) => `${Math.round(m)}`;
const km = (m) => (m / 1000).toFixed(2);

if (structuresMode) {
  const lines = [`# ${route.name}: structures and shared road`, '', `Generated by \`node scripts/km-table.mjs ${id} --structures\` from public/routes/${id}.json and public/osm/${id}.json. Metres are along the route (length ${fmt(total)} m).`, ''];
  // 1. the route on a bridge or tunnel way
  const spans = [];
  let cur = null;
  const samples = R.map((p) => wayAt(p));
  R.forEach((p, i) => {
    const b = samples[i];
    const t = b && (T(b.w).bridge || T(b.w).tunnel) && T(b.w).bridge !== 'no' && T(b.w).tunnel !== 'no' ? b.w : null;
    if (t && cur && cur.w === t) cur.to = p.s;
    else {
      if (cur) spans.push(cur);
      cur = t ? { w: t, from: p.s, to: p.s } : null;
    }
  });
  if (cur) spans.push(cur);
  const crosses = (w, from, to) => {
    // what the structure carries the route over: nearest other way (waterway, railway, highway) crossing its line
    const found = new Set();
    for (const o of els) {
      if (o === w || o.type !== 'way' || !(T(o).waterway || T(o).railway || T(o).highway || T(o).natural === 'water')) continue;
      if (T(o).bridge && !T(w).tunnel) continue;
      const mid = at((from + to) / 2);
      const d = Math.min(...o.rr.map((r) => Math.min(...r.slice(1).map((_, i) => distSeg(mid.x, mid.y, r[i], r[i + 1])))));
      if (d < Math.max(25, (to - from) / 2 + 10)) {
        const kind = T(o).waterway ? `waterway ${T(o).waterway}` : T(o).railway ? `railway ${T(o).railway}` : T(o).highway ? `road ${T(o).highway}` : 'water';
        found.add(`${label(o) ?? kind} (${kind})`);
      }
    }
    const all = [...found];
    const wet = all.filter((f) => /waterway|water\)/.test(f));
    return (wet.length ? wet : all).slice(0, 4).join('; ') || 'not mapped';
  };
  lines.push('## Route on a bridge or tunnel way', '', '| from m | to m | length | name | kind | layer | crosses |', '|---|---|---|---|---|---|---|');
  for (const s of spans) {
    const t = T(s.w);
    lines.push(`| ${fmt(s.from)} | ${fmt(s.to)} | ${fmt(s.to - s.from)} | ${roadName(s.w)} | ${t.bridge ? `bridge=${t.bridge}` : `tunnel=${t.tunnel}`} | ${t.layer ?? '-'} | ${crosses(s.w, s.from, s.to)} (way ${s.w.id}) |`);
  }
  if (!spans.length) lines.push('| none | | | | | | |');

  // 2. bridges and tunnels over/under the route: route line crosses a structure's line, route is not on it
  lines.push('', '## Structures crossing the route (route passes under or over)', '', '| route m | structure | name/ref | layer | route way, layer | verdict |', '|---|---|---|---|---|---|');
  const struct = els.filter((e) => e.type === 'way' && (T(e).bridge || T(e).tunnel) && !['no'].includes(T(e).bridge) && !['culvert', 'building_passage'].includes(T(e).tunnel));
  const seg = (a, b, c, d) => {
    const det = (b[0] - a[0]) * (d[1] - c[1]) - (b[1] - a[1]) * (d[0] - c[0]);
    if (Math.abs(det) < 1e-9) return false;
    const t = ((c[0] - a[0]) * (d[1] - c[1]) - (c[1] - a[1]) * (d[0] - c[0])) / det;
    const u = ((c[0] - a[0]) * (b[1] - a[1]) - (c[1] - a[1]) * (b[0] - a[0])) / det;
    return t >= 0 && t <= 1 && u >= 0 && u <= 1;
  };
  const rows = [];
  for (const w of struct) {
    const r = w.rr[0];
    let last = -1e9;
    for (let i = 1; i < R.length; i++) {
      if (samples[i]?.w === w || samples[i - 1]?.w === w) continue;
      if (R[i].s - last < 60) continue;
      for (let j = 1; j < r.length; j++) {
        if (seg([R[i - 1].x, R[i - 1].y], [R[i].x, R[i].y], r[j - 1], r[j])) {
          const own = samples[i] ?? samples[i - 1];
          rows.push({ s: R[i].s, w, own });
          last = R[i].s;
          break;
        }
      }
    }
  }
  rows.sort((a, b) => a.s - b.s);
  for (const x of rows) {
    const t = T(x.w), o = x.own ? T(x.own.w) : {};
    const lw = Number(t.layer ?? 0), lo = Number(o.layer ?? 0);
    const verdict = t.tunnel ? 'route passes OVER a tunnel' : lw > lo ? 'route passes UNDER the bridge' : lw < lo ? 'route is on the higher layer' : 'layers equal: by the bridge tag the structure is the upper one';
    lines.push(`| ${fmt(x.s)} | ${t.bridge ? 'bridge' : 'tunnel'} ${t.highway ?? t.railway ?? t.waterway ?? ''} | ${roadName(x.w)} (way ${x.w.id}) | ${t.layer ?? '-'} | ${x.own ? roadName(x.own.w) : 'none'}, ${o.layer ?? '-'} | ${verdict} |`);
  }

  // 3. stretches where the route meets itself (within 60 m, more than 400 m of route apart)
  lines.push('', '## Stretches where the route runs beside or over itself', '', 'Pairs of passes closer than 60 m, found at 5 m steps. "same way" = one OSM way ridden in both directions (the two lines coincide); "two ways" = separate carriageways.', '');
  lines.push('| pass 1 from-to m | pass 2 from-to m | OSM way pass 1 (dir) | OSM way pass 2 (dir) | separation m (min/mean/max) | verdict |', '|---|---|---|---|---|---|');
  const cell = new Map();
  R.forEach((p, i) => { const k = `${Math.floor(p.x / 60)},${Math.floor(p.y / 60)}`; (cell.get(k) ?? cell.set(k, []).get(k)).push(i); });
  const partner = new Array(R.length).fill(-1), sep = new Array(R.length).fill(0);
  R.forEach((p, i) => {
    let best = -1, bd = 60;
    for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++)
      for (const j of cell.get(`${Math.floor(p.x / 60) + a},${Math.floor(p.y / 60) + b}`) ?? []) {
        if (Math.abs(R[j].s - p.s) < 400) continue;
        const d = Math.hypot(R[j].x - p.x, R[j].y - p.y);
        if (d < bd) { bd = d; best = j; }
      }
    partner[i] = best; sep[i] = bd;
  });
  // group first-pass samples into runs whose partners also run continuously
  let i = 0;
  const groups = [];
  while (i < R.length) {
    if (partner[i] < 0 || partner[i] < i) { i++; continue; }
    let j = i, gap = 0;
    while (j + 1 < R.length && gap < 8) { if (partner[j + 1] >= 0 && partner[j + 1] > j) { j++; gap = 0; } else { j++; gap++; } }
    j -= gap;
    if (R[j].s - R[i].s >= 50) groups.push([i, j]);
    i = j + 1;
  }
  for (const [a, b] of groups) {
    const ps = []; const sp = [];
    for (let k = a; k <= b; k++) if (partner[k] >= 0) { ps.push(partner[k]); sp.push(sep[k]); }
    const w1 = new Map(), w2 = new Map();
    for (let k = a; k <= b; k++) if (samples[k]) w1.set(`${samples[k].w.id} ${samples[k].dir > 0 ? '+' : '-'}`, 1 + (w1.get(`${samples[k].w.id} ${samples[k].dir > 0 ? '+' : '-'}`) ?? 0));
    for (const k of ps) if (samples[k]) w2.set(`${samples[k].w.id} ${samples[k].dir > 0 ? '+' : '-'}`, 1 + (w2.get(`${samples[k].w.id} ${samples[k].dir > 0 ? '+' : '-'}`) ?? 0));
    const top = (m) => [...m.entries()].sort((x, y) => y[1] - x[1]).slice(0, 3).map(([k, n]) => `${k} (${n * 5} m)`).join(', ') || 'none';
    const ids1 = new Set([...w1.keys()].map((k) => k.split(' ')[0])), ids2 = new Set([...w2.keys()].map((k) => k.split(' ')[0]));
    const shared = [...ids1].some((x) => ids2.has(x));
    const mean = sp.reduce((x, y) => x + y, 0) / sp.length;
    lines.push(`| ${fmt(R[a].s)}-${fmt(R[b].s)} | ${fmt(Math.min(...ps.map((k) => R[k].s)))}-${fmt(Math.max(...ps.map((k) => R[k].s)))} | ${top(w1)} | ${top(w2)} | ${Math.min(...sp).toFixed(0)} / ${mean.toFixed(0)} / ${Math.max(...sp).toFixed(0)} | ${shared ? 'same way ridden both ways' : 'two ways (separate carriageways)'} |`);
  }
  // sub-spans: runs of pass 1 where the pair of OSM ways (pass 1, pass 2) stays the same
  lines.push('', '### Sub-spans of the shared stretches', '', '| pass 1 m | pass 2 m | way pass 1 (dir) | way pass 2 (dir) | name | separation m min/mean/max | verdict |', '|---|---|---|---|---|---|---|');
  for (const [a, b] of groups) {
    let k = a;
    while (k <= b) {
      if (partner[k] < 0) { k++; continue; }
      const key = (q) => `${samples[q]?.w.id ?? '-'}|${samples[partner[q]]?.w.id ?? '-'}`;
      const k0 = k; const kk = key(k);
      let e = k;
      while (e + 1 <= b && partner[e + 1] >= 0 && key(e + 1) === kk) e++;
      if (R[e].s - R[k0].s >= 20) {
        const q1 = [], sp = [];
        for (let q = k0; q <= e; q++) { q1.push(R[partner[q]].s); sp.push(sep[q]); }
        const [w1, w2] = [samples[k0], samples[partner[k0]]];
        const same = w1 && w2 && w1.w === w2.w;
        lines.push(`| ${fmt(R[k0].s)}-${fmt(R[e].s)} | ${fmt(Math.min(...q1))}-${fmt(Math.max(...q1))} | ${w1 ? `${w1.w.id} ${w1.dir > 0 ? '+' : '-'}` : '-'} | ${w2 ? `${w2.w.id} ${w2.dir > 0 ? '+' : '-'}` : '-'} | ${w1 ? roadName(w1.w) : '-'} | ${Math.min(...sp).toFixed(0)} / ${(sp.reduce((x, y) => x + y, 0) / sp.length).toFixed(0)} / ${Math.max(...sp).toFixed(0)} | ${same ? 'ONE way ridden both directions (coincident line)' : 'different ways (separate carriageways)'} |`);
      }
      k = e + 1;
    }
  }
  // hand-written findings (what the engine draws there, what to do) live beside the generated tables
  if (existsSync(`research/${id}/structures-notes.md`)) lines.push('', readFileSync(`research/${id}/structures-notes.md`, 'utf8').trim());
  writeFileSync(`research/${id}/structures.md`, lines.join('\n') + '\n');
  console.log(lines.join('\n'));
  process.exit(0);
}

// ---------------------------------------------------------------- km table
const treesFile = `public/trees/${id}.bin`;
let trees = [];
if (existsSync(treesFile)) {
  const b = readFileSync(treesFile);
  const n = b.readUInt32LE(4), tl0 = b.readDoubleLE(8), tla0 = b.readDoubleLE(16);
  for (let i = 0; i < n; i++) {
    const o = 24 + i * 12;
    trees.push(proj(tl0 + b.readFloatLE(o), tla0 + b.readFloatLE(o + 4)));
  }
}
const peaksFile = `research/${id}/peaks.json`;
const peaks = existsSync(peaksFile) ? JSON.parse(readFileSync(peaksFile, 'utf8')).map((p) => ({ ...p, xy: proj(p.lon, p.lat) })) : [];
const tcell = new Map();
trees.forEach((t, i) => { const k = `${Math.floor(t[0] / 60)},${Math.floor(t[1] / 60)}`; (tcell.get(k) ?? tcell.set(k, []).get(k)).push(i); });

const named = els.filter((e) => label(e) && (T(e).natural === 'water' || ['river', 'stream', 'canal', 'dam'].includes(T(e).waterway) || ['camp_site', 'caravan_site', 'viewpoint', 'picnic_site', 'information'].includes(T(e).tourism) || T(e).amenity === 'parking' || T(e).natural === 'peak' || T(e).historic || ['golf_course', 'park'].includes(T(e).leisure)));
const bearingTo = (p, x, y) => ((Math.atan2(x - p.x, y - p.y) - p.h + 3 * Math.PI) % (2 * Math.PI)) - Math.PI; // + = right of heading
const compass = (rad) => ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'][Math.round((((rad * 180) / Math.PI + 360) % 360) / 45) % 8];
const lines = [`# ${route.name}: kilometre table`, '', `Generated by \`node scripts/km-table.mjs ${id}\` from public/routes/${id}.json, public/osm/${id}.json and public/trees/${id}.bin. Length ${(total / 1000).toFixed(2)} km, ${route.gain} m climbing. L / R is left / right of the direction of travel; features within 200 m of the bin. Cover is what lies 30 m left and right of the road (majority over the bin). Gradient is bin end minus bin start. Buildings and trees are those within 60 m of the road in the bin.`, ''];
lines.push('| km | road | features within 200 m | cover L | cover R | ele m | grad % | bldg | trees |', '|---|---|---|---|---|---|---|---|---|');
const bins = Math.ceil(total / 500);
for (let b = 0; b < bins; b++) {
  const s0 = b * 500, s1 = Math.min(total, s0 + 500);
  const idx = []; for (let s = s0; s < s1; s += 5) idx.push(Math.round(s / 5));
  const pts = idx.map((k) => R[Math.min(k, R.length - 1)]);
  // road: most frequent name
  const rc = new Map();
  for (const p of pts) { const w = wayAt(p); const k = w ? roadName(w.w) : '(off OSM roads)'; rc.set(k, (rc.get(k) ?? 0) + 1); }
  const road = [...rc.entries()].sort((x, y) => y[1] - x[1]).slice(0, 2).map(([k]) => k).join(' / ');
  // features
  const fs = new Map();
  for (const e of named) {
    let dmin = Infinity, ref = null;
    for (const p of pts.filter((_, i) => i % 4 === 0)) { const d = distEl(p.x, p.y, e); if (d < dmin) { dmin = d; ref = p; } }
    if (dmin <= 200) {
      const c = e.pt ? [e.pt[0], e.pt[1]] : e.rr[0]?.[0];
      let side = 'L';
      // side from the nearest vertex
      let bv = null, bd = Infinity;
      for (const r of e.pt ? [[e.pt]] : e.rr) for (const v of r) { const d = Math.hypot(v[0] - ref.x, v[1] - ref.y); if (d < bd) { bd = d; bv = v; } }
      if (bv) side = bearingTo(ref, bv[0], bv[1]) > 0 ? 'R' : 'L';
      const key = label(e) + (T(e).tourism ? ` (${T(e).tourism})` : T(e).amenity === 'parking' ? ' (parking)' : '');
      if (!fs.has(key) || fs.get(key).d > dmin) fs.set(key, { d: dmin, side });
      void c;
    }
  }
  const feat = [...fs.entries()].sort((x, y) => x[1].d - y[1].d).slice(0, 6).map(([k, v]) => `${k} ${v.side} ${Math.round(v.d)} m`).join('; ');
  // counts
  let nb = 0;
  bCentre.forEach((c) => { for (const p of pts.filter((_, i) => i % 2 === 0)) if (Math.hypot(c[0] - p.x, c[1] - p.y) < 60) { nb++; break; } });
  let nt = 0; const seen = new Set();
  for (const p of pts.filter((_, i) => i % 3 === 0)) for (let a = -1; a <= 1; a++) for (let c2 = -1; c2 <= 1; c2++)
    for (const i of tcell.get(`${Math.floor(p.x / 60) + a},${Math.floor(p.y / 60) + c2}`) ?? []) {
      if (seen.has(i)) continue;
      if (Math.hypot(trees[i][0] - p.x, trees[i][1] - p.y) < 60) { seen.add(i); nt++; }
    }
  // cover left and right
  const side = (sgn) => {
    const m = new Map();
    for (const p of pts.filter((_, i) => i % 10 === 0)) {
      const c = cover(p.x + Math.cos(p.h) * 30 * sgn, p.y - Math.sin(p.h) * 30 * sgn);
      m.set(c, (m.get(c) ?? 0) + 1);
    }
    return [...m.entries()].sort((x, y) => y[1] - x[1]).map(([k]) => k)[0];
  };
  const e0 = at(s0).z, e1 = at(s1).z;
  lines.push(`| ${(s0 / 1000).toFixed(1)} | ${road} | ${feat || '-'} | ${side(-1)} | ${side(1)} | ${Math.round(e0)} | ${s1 > s0 ? (((e1 - e0) / (s1 - s0)) * 100).toFixed(1) : '0'} | ${nb} | ${nt} |`);
}

if (peaks.length) {
  lines.push('', '## Peaks in the rider\'s forward view', '', 'A peak is "ahead" when it lies within 30 degrees of the heading and within 25 km. Spans are route metres at 50 m steps, merged across gaps under 300 m. Bearing is the compass bearing from the span\'s midpoint; distance the range from the midpoint. Whether terrain or trees block the view is NOT considered.', '');
  lines.push('| peak | summit m | ahead from-to m (bearing, distance km) |', '|---|---|---|');
  for (const pk of peaks) {
    const spans = [];
    for (let s = 0; s <= total; s += 50) {
      const p = at(s), d = Math.hypot(pk.xy[0] - p.x, pk.xy[1] - p.y);
      if (d < 25000 && Math.abs(bearingTo(p, pk.xy[0], pk.xy[1])) < (Math.PI / 6)) {
        const last = spans.at(-1);
        if (last && s - last.to <= 300) last.to = s; else spans.push({ from: s, to: s });
      }
    }
    const txt = spans.filter((x) => x.to - x.from >= 100).map((x) => {
      const p = at((x.from + x.to) / 2);
      const brg = (((Math.atan2(pk.xy[0] - p.x, pk.xy[1] - p.y) * 180) / Math.PI) + 360) % 360;
      return `${fmt(x.from)}-${fmt(x.to)} (${Math.round(brg)} ${compass((brg * Math.PI) / 180)}, ${(Math.hypot(pk.xy[0] - p.x, pk.xy[1] - p.y) / 1000).toFixed(1)} km)`;
    });
    lines.push(`| ${pk.name} | ${pk.ele} | ${txt.join('; ') || 'never'} |`);
  }
  lines.push('', '## Dominant peaks per bin', '', 'For each 0.5 km bin: the three highest-looking peaks (largest angle above the road, from summit height and distance) within 20 km, with compass bearing, distance and side relative to the heading.', '');
  lines.push('| km | peaks (name, summit m, bearing, km away, L/R/ahead/behind) |', '|---|---|');
  for (let b = 0; b < bins; b++) {
    const p = at(b * 500 + 250);
    const list = peaks.map((pk) => {
      const d = Math.hypot(pk.xy[0] - p.x, pk.xy[1] - p.y), a = Math.atan2(pk.ele - p.z, d);
      return { pk, d, a, rel: bearingTo(p, pk.xy[0], pk.xy[1]) };
    }).filter((o) => o.d < 20000).sort((x, y) => y.a - x.a).slice(0, 3);
    const where = (rel) => Math.abs(rel) < 0.52 ? 'ahead' : Math.abs(rel) > 2.62 ? 'behind' : rel > 0 ? 'R' : 'L';
    lines.push(`| ${(b * 0.5).toFixed(1)} | ${list.map((o) => `${o.pk.name} ${o.pk.ele} m, ${Math.round((((Math.atan2(o.pk.xy[0] - p.x, o.pk.xy[1] - p.y) * 180) / Math.PI) + 360) % 360)} deg, ${(o.d / 1000).toFixed(1)} km, ${where(o.rel)}`).join('; ')} |`);
  }
}
writeFileSync(`research/${id}/km-table.md`, lines.join('\n') + '\n');
console.log(`wrote research/${id}/km-table.md (${bins} rows)`);
