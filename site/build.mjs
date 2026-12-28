// Builds the landing page into dist/: the pages in src/, the route clips and elevation the app already ships
// (public/previews/road, public/routes) and the fonts. No framework, nothing to compile.

import { cpSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const pub = join(here, '../public');
const dist = join(here, 'dist');
const { url, owner } = JSON.parse(readFileSync(join(here, 'site.json'), 'utf8'));

// Austrian law wants to know who runs a site, and people need an address to have their email deleted
const missing = ['name', 'address', 'email'].filter((k) => !owner[k]);
if (missing.length && process.env.VERCEL_ENV === 'production') {
  throw new Error(`Fill in "owner" in site/site.json before the site goes live: ${missing.join(', ')}`);
}

rmSync(dist, { recursive: true, force: true });
mkdirSync(join(dist, 'fonts'), { recursive: true });

const html = (s) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
const values = {
  url,
  name: html(owner.name || 'name missing'),
  address: html(owner.address || 'address missing'),
  email: html(owner.email || 'email missing'),
};
for (const file of readdirSync(join(here, 'src'))) {
  if (!file.endsWith('.html')) cpSync(join(here, 'src', file), join(dist, file));
  else writeFileSync(join(dist, file), readFileSync(join(here, 'src', file), 'utf8').replace(/\{\{(\w+)\}\}/g, (_, k) => values[k]));
}

cpSync(join(pub, 'previews/road'), join(dist, 'clips'), { recursive: true });

const require = createRequire(import.meta.url);
for (const [font, styles] of [['barlow', ['400-normal', '600-normal']], ['barlow-condensed', ['600-normal', '700-normal', '800-italic']]]) {
  const files = join(dirname(require.resolve(`@fontsource/${font}/package.json`)), 'files');
  for (const s of styles) cpSync(join(files, `${font}-latin-${s}.woff2`), join(dist, 'fonts', `${font}-${s}.woff2`));
}

const POINTS = 160;
const rad = Math.PI / 180;
/** Metres along the road and height, at equal steps. */
function profile(coords) {
  const at = [0];
  for (let i = 1; i < coords.length; i++) {
    const [lon0, lat0] = coords[i - 1];
    const [lon1, lat1] = coords[i];
    const x = (lon1 - lon0) * Math.cos(((lat0 + lat1) / 2) * rad);
    at.push(at[i - 1] + Math.hypot(x, lat1 - lat0) * rad * 6371000);
  }
  const total = at.at(-1);
  const raw = [];
  for (let p = 0, i = 0; p <= POINTS; p++) {
    const d = (total * p) / POINTS;
    while (i < at.length - 2 && at[i + 1] < d) i++;
    const t = at[i + 1] > at[i] ? (d - at[i]) / (at[i + 1] - at[i]) : 0;
    raw.push(coords[i][2] + (coords[i + 1][2] - coords[i][2]) * Math.min(1, t));
  }
  // single heights jump by a few metres, which would read as walls on a flat road
  return raw.map((_, i) => {
    const near = raw.slice(Math.max(0, i - 1), i + 2);
    return Math.round((near.reduce((a, b) => a + b, 0) / near.length) * 10) / 10;
  });
}

const routes = JSON.parse(readFileSync(join(pub, 'routes/index.json'), 'utf8')).map((r) => {
  const { coords } = JSON.parse(readFileSync(join(pub, 'routes', `${r.id}.json`), 'utf8'));
  const heights = profile(coords);
  return { id: r.id, name: r.name, region: r.region, kind: r.category, loop: r.loop, km: r.lengthKm, gain: r.gain, top: Math.round(Math.max(...coords.map((c) => c[2]))), heights };
});
writeFileSync(join(dist, 'routes.json'), JSON.stringify(routes));
console.log(`site: ${routes.length} routes${missing.length ? `, still missing in site.json: ${missing.join(', ')}` : ''}`);
