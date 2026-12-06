// Extracts what the Rio beach life needs from the baked OSM file: lifeguard posts, kiosks and snack bars, ball pitches.
// Output public/osm/rio-life.json: [lon, lat] centroids (and a long axis angle for pitches), small enough to load at once.
//   node scripts/bake-rio-life.mjs
import { readFileSync, writeFileSync } from 'node:fs';

const els = JSON.parse(readFileSync('public/osm/rio.json', 'utf8'));
const centre = (e) => {
  if (e.type === 'node') return [e.lon, e.lat];
  const g = e.geometry ?? [];
  if (!g.length) return null;
  let x = 0, y = 0;
  for (const p of g) { x += p.lon; y += p.lat; }
  return [x / g.length, y / g.length];
};
// long axis of a pitch in degrees clockwise from north (0..179), from its longest edge
const axis = (e) => {
  const g = e.geometry ?? [];
  let best = 0, ang = 0;
  const k = Math.cos((g[0]?.lat ?? 0) * Math.PI / 180);
  for (let i = 0; i + 1 < g.length; i++) {
    const dx = (g[i + 1].lon - g[i].lon) * k, dy = g[i + 1].lat - g[i].lat, d = Math.hypot(dx, dy);
    if (d > best) { best = d; ang = (Math.atan2(dx, dy) * 180) / Math.PI; }
  }
  return Math.round(((ang % 180) + 180) % 180);
};
const out = { lifeguards: [], kiosks: [], pitches: [] };
const seen = new Set();
for (const e of els) {
  const t = e.tags ?? {};
  const c = centre(e);
  if (!c) continue;
  const r = (v) => Math.round(v * 1e6) / 1e6;
  if (t.emergency === 'lifeguard') {
    // a way and its roof part are one post: keep one per 25 m
    const k = `${Math.round(c[0] * 4000)},${Math.round(c[1] * 4000)}`;
    if (!seen.has(k)) { seen.add(k); out.lifeguards.push([r(c[0]), r(c[1])]); }
  } else if (['fast_food', 'ice_cream', 'cafe', 'bar'].includes(t.amenity) || t.shop === 'kiosk') {
    out.kiosks.push([r(c[0]), r(c[1]), t.amenity ?? 'kiosk', t.name ?? '']);
  } else if (t.leisure === 'pitch' && ['volleyball', 'beachvolleyball', 'soccer', 'football', 'footvolley'].includes(t.sport) && e.type === 'way') {
    out.pitches.push([r(c[0]), r(c[1]), t.sport, axis(e), t.surface ?? '']);
  }
}
writeFileSync('public/osm/rio-life.json', JSON.stringify(out));
console.log(Object.fromEntries(Object.entries(out).map(([k, v]) => [k, v.length])));
