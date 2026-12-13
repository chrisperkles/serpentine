// Fetches the 3D and street-detail OSM data of a city route in route-following boxes (Overpass refuses a whole city
// at once) and writes research/<id>/data/city-<group>.json for `bake-osm.mjs <id> --add=...`.
//   node scripts/fetch-city-osm.mjs <id> [--margin=650] [--chunk=1200] [--groups=parts,shore,land,nodes,ways,landmarks]
import { readFileSync, writeFileSync, mkdirSync, existsSync } from 'node:fs';

const id = process.argv[2];
const margin = +(process.argv.find((a) => a.startsWith('--margin='))?.slice(9) ?? 650);
const chunk = +(process.argv.find((a) => a.startsWith('--chunk='))?.slice(8) ?? 1200);
const groups = (process.argv.find((a) => a.startsWith('--groups='))?.slice(9) ?? 'parts,shore,land,nodes,ways,landmarks').split(',');
const route = JSON.parse(readFileSync(`public/routes/${id}.json`, 'utf8'));
const EP = ['https://overpass-api.de/api/interpreter', 'https://overpass.private.coffee/api/interpreter', 'https://overpass.kumi.systems/api/interpreter', 'https://maps.mail.ru/osm/tools/overpass/api/interpreter'];

const hav = (a, b) => {
  const r = Math.PI / 180, h = Math.sin((b[1] - a[1]) * r / 2) ** 2 + Math.cos(a[1] * r) * Math.cos(b[1] * r) * Math.sin((b[0] - a[0]) * r / 2) ** 2;
  return 2 * 6371008.8 * Math.asin(Math.sqrt(h));
};
const box = (pts, m) => {
  let s = 90, w = 180, n = -90, e = -180;
  for (const [lon, lat] of pts) { s = Math.min(s, lat); n = Math.max(n, lat); w = Math.min(w, lon); e = Math.max(e, lon); }
  const dLat = m / 111320, dLon = m / (111320 * Math.cos((s + n) / 2 * Math.PI / 180));
  return `${(s - dLat).toFixed(5)},${(w - dLon).toFixed(5)},${(n + dLat).toFixed(5)},${(e + dLon).toFixed(5)}`;
};
// boxes along the route, one per ~1.2 km of riding
const boxes = [];
{
  const c = route.coords; let start = 0, acc = 0;
  for (let i = 1; i < c.length; i++) {
    acc += hav(c[i - 1], c[i]);
    if (acc >= chunk || i === c.length - 1) { boxes.push(box(c.slice(start, i + 1), margin)); start = i; acc = 0; }
  }
}
const whole = box(route.coords, 4500);
const Q = {
  parts: (b) => `way["building:part"](${b});relation["building:part"](${b});relation["building"](${b});`,
  shore: (b) => `way["natural"~"^(beach|sand|coastline|water|bare_rock|cliff|scree|rock|bay)$"](${b});relation["natural"~"^(beach|sand|water|bare_rock|scree)$"](${b});way["waterway"~"^(canal|river|stream|drain)$"](${b});way["man_made"~"^(pier|groyne|breakwater)$"](${b});`,
  land: (b) => `way["natural"~"^(scrub|wood|grassland)$"](${b});way["landuse"~"^(forest|grass|recreation_ground|cemetery|military|village_green)$"](${b});relation["landuse"~"^(forest|grass|recreation_ground)$"](${b});way["leisure"~"^(park|garden|pitch|playground|track|stadium|sports_centre|marina)$"](${b});relation["leisure"~"^(park|garden)$"](${b});`,
  nodes: (b) => `node["highway"~"^(street_lamp|bus_stop)$"](${b});node["amenity"~"^(bench|kiosk|fast_food|cafe|restaurant|toilets|drinking_water|bicycle_rental|shelter|bar|ice_cream)$"](${b});node["emergency"](${b});node["sport"](${b});node["natural"="tree"](${b});node["tourism"~"^(attraction|viewpoint|artwork)$"](${b});node["historic"](${b});node["man_made"~"^(tower|mast|flagpole|lighthouse|cross)$"](${b});node["aerialway"](${b});`,
  ways: (b) => `way["amenity"~"^(kiosk|fast_food|cafe|restaurant|toilets|shelter)$"](${b});way["emergency"="lifeguard"](${b});way["sport"~"volleyball|football|soccer|beachsoccer|footvolley|futsal|basketball|tennis"](${b});way["natural"="tree_row"](${b});way["barrier"~"^(wall|fence|hedge|retaining_wall|guard_rail)$"](${b});way["highway"~"^(cycleway|pedestrian|path|footway|steps)$"](${b});way["cycleway"](${b});way["bridge"](${b});way["tunnel"](${b});way["tourism"~"^(attraction|viewpoint|artwork)$"](${b});way["historic"](${b});way["man_made"~"^(tower|mast|lighthouse)$"](${b});way["aerialway"](${b});way["railway"~"^(tram|rail|subway)$"](${b});`,
  landmarks: (b) => `node["natural"~"^(peak|hill|saddle)$"](${b});node["name"~"Cristo|Redentor|Corcovado|Pão de Açúcar|Dois Irmãos|Gávea|Cantagalo|Pavão|Babilônia|Urca|Forte|Palace|Copacabana|Ipanema|Arpoador|Sugar|Jardim de Alah|Lagoa|Leblon"](${b});way["name"~"Cristo|Redentor|Corcovado|Pão de Açúcar|Dois Irmãos|Gávea|Cantagalo|Pavão|Babilônia|Forte de|Copacabana Palace|Jardim de Alah|Parque|Morro"]["natural"!="water"](${b});way["aerialway"](${b});node["aerialway"](${b});relation["name"~"Cristo|Redentor|Pão de Açúcar|Copacabana Palace|Forte de Copacabana"](${b});node["historic"="memorial"]["name"~"Cristo"](${b});`,
};

async function run(q) {
  for (let a = 0; a < 5; a++) {
    for (const u of EP) {
      try {
        const r = await fetch(u, { method: 'POST', body: new URLSearchParams({ data: `[out:json][timeout:170][maxsize:536870912];(${q});out geom qt;` }), headers: { 'User-Agent': 'serpentine-bake/0.1 (personal indoor cycling app)' }, signal: AbortSignal.timeout(180000) });
        const t = await r.text();
        if (!r.ok) { console.log('  ', u.slice(8, 30), r.status); continue; }
        const j = JSON.parse(t);
        // a 200 with a remark is a half-finished answer (timeout, out of memory): not data
        if (j.remark) { console.log('  ', u.slice(8, 30), 'remark:', j.remark.slice(0, 90)); continue; }
        return j.elements;
      } catch (e) { console.log('  ', u.slice(8, 30), String(e).slice(0, 80)); }
    }
    await new Promise((r) => setTimeout(r, 8000 * (a + 1)));
  }
  throw new Error('overpass failed');
}

mkdirSync(`research/${id}/data`, { recursive: true });
for (const g of groups) {
  const seen = new Map();
  const bs = g === 'landmarks' ? [whole] : boxes;
  for (const [i, b] of bs.entries()) {
    // a failed run resumes where it stopped: every box is cached
    const cache = `research/${id}/data/cache/${g}-${chunk}-${i}.json`;
    let els;
    if (existsSync(cache)) els = JSON.parse(readFileSync(cache, 'utf8'));
    else {
      els = await run(Q[g](b));
      mkdirSync(`research/${id}/data/cache`, { recursive: true });
      writeFileSync(cache, JSON.stringify(els));
      await new Promise((r) => setTimeout(r, 4000));
    }
    for (const el of els) seen.set(el.type + el.id, el);
    console.log(g, i + 1, '/', bs.length, els.length, '->', seen.size);
  }
  const file = `research/${id}/data/city-${g}.json`;
  writeFileSync(file, JSON.stringify({ elements: [...seen.values()] }));
  console.log(g, 'wrote', file, seen.size);
}
