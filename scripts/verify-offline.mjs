// Proves a route runs without a network: loads it in headless Chrome with every request that leaves localhost
// refused, steps the camera along the road, and lists whatever the app still wanted from the internet.
//   node scripts/verify-offline.mjs <route-id> [--port=5199] [--step=150] [--missing=urls.txt] [--online=0] [--quality=medium]
// Run it against a dev server that is not serving a ride (its own: `npx vite --port 5299`), then:
//   node scripts/verify-offline.mjs gaisberg --port=5299
// Exit code 1 if any remote request was attempted. Every attempt is a tile the mirror lacks
// (bake-offline.py fetch), or a source the app should have skipped.
import { chromium } from 'playwright';

const args = process.argv.slice(2);
const route = args.find((a) => !a.startsWith('--'));
const opt = (k, d) => args.find((a) => a.startsWith(`--${k}=`))?.slice(k.length + 3) ?? d;
const port = opt('port', '5199');
const step = Number(opt('step', '150'));
const missingFile = opt('missing', ''); // write every refused URL here, one per line (bake-offline.py fetch --urls)
if (!route) {
  console.error('usage: node scripts/verify-offline.mjs <route-id> [--port=5199] [--step=150]');
  process.exit(2);
}

const browser = await chromium.launch({
  channel: 'chrome',
  headless: true,
  args: ['--enable-gpu', '--ignore-gpu-blocklist', '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'],
});
const context = await browser.newContext({ viewport: { width: 1280, height: 720 }, serviceWorkers: 'block' });
const blocked = new Map(); // host → Set(url)
let local = 0;
const used = new Set(); // distinct mirrored tiles the app really read
await context.route('**/*', (r) => {
  const u = new URL(r.request().url());
  if (u.hostname === 'localhost' || u.hostname === '127.0.0.1' || u.protocol === 'data:' || u.protocol === 'blob:') {
    local++;
    if (u.pathname.startsWith('/offline/') && /\.(jpg|png)$/.test(u.pathname)) used.add(u.pathname);
    return r.continue();
  }
  if (!blocked.has(u.hostname)) blocked.set(u.hostname, new Set());
  blocked.get(u.hostname).add(u.href);
  return r.abort('internetdisconnected');
});
const page = await context.newPage();
// --quality=low|medium|high (Fast, Balanced, Beautiful): the tier whose terrain detail is tested. Without it the stored
// default applies (Beautiful).
const quality = opt('quality', '');
if (quality) {
  await page.addInitScript((q) => {
    const k = 'serpentine.settings';
    localStorage.setItem(k, JSON.stringify({ ...JSON.parse(localStorage.getItem(k) ?? '{}'), quality: q }));
  }, quality);
}
await page.addInitScript(() => {
  navigator.getBattery = () => Promise.resolve({ charging: true, level: 1, addEventListener() {}, removeEventListener() {} });
});
page.on('pageerror', (e) => console.log('[pageerror]', e.message));

const t0 = Date.now();
// online=1 (the default here; --online=0 loads it as shipped, offline only): a missing tile becomes a refused request we can list, not a silent hole
await page.goto(`http://localhost:${port}/?ride=${route}&sim=1&watts=250&cam=chase&nobt=1${opt('online', '1') === '1' ? '' : '&offline=1'}`);
await page.waitForFunction(() => window.__ready || window.__error, null, { timeout: 240000, polling: 500 });
const err = await page.evaluate(() => window.__error ?? null);
if (err) {
  console.log('load error:', err);
  await browser.close();
  process.exit(1);
}
console.log(`${route}: ready in ${((Date.now() - t0) / 1000).toFixed(1)} s`);

const res = await page.evaluate(async (stepM) => {
  // Feed camera positions straight to the terrain quadtree (it only reads camera.position) and let its own loader
  // fetch what each position needs: the same requests a ride makes, without rendering a frame.
  const e = window.engine;
  const t = e.world.terrain;
  const R = e.world.route;
  e.paused = true;
  const stride = Math.max(1, Math.round(stepM / R.step));
  let stops = 0, slow = 0, deepest = 0;
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const depth = (n) => (n.children ? Math.max(...n.children.map(depth)) : n.state === 2 ? n.z : 0);
  const idle = (cam) => t.pendingNear === 0 && t.roots.every((r) => r.state === 2) && (t.update(cam), t.pendingNear === 0);
  for (let i = 0; i < R.n - 1; i += stride) {
    const cam = { position: { x: R.x[i], y: R.ele[i] + 2.5, z: R.z[i] } };
    t.update(cam);
    const t0 = performance.now();
    // settled = nothing pending on three checks in a row (children appear one update after their parent loads)
    let calm = 0;
    while (calm < 3 && performance.now() - t0 < 20000) {
      await sleep(40);
      t.update(cam);
      calm = t.pendingNear === 0 ? calm + 1 : 0;
    }
    if (t.pendingNear > 0) slow++;
    deepest = Math.max(deepest, ...t.roots.map(depth));
    stops++;
  }
  return { stops, slow, deepest };
}, step);
await browser.close();

const n = [...blocked.values()].reduce((a, s) => a + s.size, 0);
const kinds = { imagery: 0, dem: 0 };
for (const p of used) kinds[p.includes('/imagery/') ? 'imagery' : 'dem']++;
const byZ = {};
for (const p of used) if (p.includes('/imagery/')) { const z = p.split('/')[4]; byZ[z] = (byZ[z] ?? 0) + 1; }
console.log('imagery tiles read by zoom:', JSON.stringify(byZ));
console.log(`distinct mirrored tiles actually read: ${kinds.imagery} imagery, ${kinds.dem} dem`);
console.log(`deepest terrain level reached: z${res.deepest}`);
console.log(`${res.stops} camera stops, ${res.slow} did not settle, ${local} local requests, ${n} remote requests refused`);
for (const [host, urls] of blocked) {
  console.log(`  ${host}: ${urls.size}`);
  for (const u of [...urls].slice(0, 5)) console.log(`    ${u}`);
}
if (missingFile) {
  const { appendFileSync } = await import('node:fs');
  appendFileSync(missingFile, [...blocked.values()].flatMap((u) => [...u]).join('\n') + (n ? '\n' : ''));
}
if (res.deepest < 17) console.log('FAILED: the terrain never refined past z' + res.deepest + ', so this run proved nothing');
process.exit(n || res.slow || res.deepest < 17 ? 1 : 0);
