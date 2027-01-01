// Screenshots from a camera placed by hand along the route: landmarks and bridges seen from the
// bank, the bend-photo angle at a reference, things the rider-bound cameras can't frame.
//   node scripts/shot-look.mjs <prefix> "<s>,<right>,<up>><s>,<right>,<up>[:<time>]" ... --route=gaisberg [--wait=8000] [--settle=120000]
// --wait is the least time before the shot; then it waits for the terrain to settle (scripts/settle.mjs).
// Camera at route distance s (m), <right> metres to the right of the road centre (negative: left) and
// <up> metres above the road; it looks at the second point. Writes shots/<route>/<prefix>-<s>-look[-<time>].png
import { mkdirSync } from 'node:fs';
import { chromium } from './browser.mjs';
import { settle, settleFlag } from './settle.mjs';

const args = process.argv.slice(2);
const flag = (k, d) => (args.find((a) => a.startsWith(`--${k}=`))?.slice(k.length + 3) ?? d);
const route = flag('route', 'gaisberg');
const wait = Number(flag('wait', '8000'));
const settleMax = settleFlag(args);
const [prefix, ...specs] = args.filter((a) => !a.startsWith('--'));
mkdirSync(`shots/${route}`, { recursive: true });

const browser = await chromium.launch({
  channel: 'chrome',
  headless: true,
  args: [...(process.platform === 'darwin' ? ['--use-angle=metal'] : []), '--enable-gpu', '--ignore-gpu-blocklist'],
});
for (const spec of specs) {
  const [cams, time = 'golden'] = spec.split(':');
  const [from, to] = cams.split('>').map((p) => p.split(',').map(Number));
  const page = await browser.newPage({ viewport: { width: 1600, height: 900 }, deviceScaleFactor: 1 });
  await page.addInitScript(() => { navigator.getBattery = () => Promise.resolve({ charging: true, level: 1, addEventListener() {}, removeEventListener() {} }); });
  const logs = [];
  page.on('pageerror', (e) => logs.push(`[pageerror] ${e.message}`));
  await page.goto(`http://localhost:${process.env.PORT ?? 5199}/?ride=${route}&sim=1&at=${to[0]}&cam=chase&time=${time}&nobt=1`);
  try {
    await page.waitForFunction(() => window.__ready || window.__error, null, { timeout: 150000, polling: 500 });
  } catch { console.log('timeout waiting ready'); }
  await page.evaluate(() => window.__session?.state.status === 'riding' && window.__session.togglePause());
  // the key can land before the HUD listens; a paused frame with the HUD up is no evidence (round 12 lost three)
  for (let k = 0; k < 6; k++) {
    if (await page.$('.hud-hidden-hint')) break;
    await page.keyboard.press('h');
    await page.waitForSelector('.hud-hidden-hint', { timeout: 1500 }).catch(() => {});
  }
  await page.evaluate(([a, b]) => {
    const e = window.engine;
    const route = e.world.route;
    const pt = ([s, right, up]) => {
      const i = Math.max(0, Math.min(route.n - 1, Math.round(s / route.step)));
      const h = route.heading[i];
      return [route.x[i] + Math.cos(h) * right, route.ele[i] + up, route.z[i] + Math.sin(h) * right];
    };
    const p = pt(a), q = pt(b);
    e.rig.update = (cam) => {
      cam.position.set(p[0], p[1], p[2]);
      cam.lookAt(q[0], q[1], q[2]);
    };
    // the far plane and LOD follow the camera, not the rider
  }, [from, to]);
  await page.waitForTimeout(wait);
  const st = settleMax ? await settle(page, settleMax) : null;
  if (st) await page.waitForTimeout(2000);
  const stats = await page.evaluate(() => window.engine?.stats);
  const out = `shots/${route}/${prefix}-${from[0]}-look${time !== 'golden' ? `-${time}` : ''}.png`;
  await page.screenshot({ path: out });
  const how = st ? (st.settled ? `settled ${(st.ms / 1000).toFixed(0)}s` : `NOT SETTLED after ${(st.ms / 1000).toFixed(0)}s`) : 'no settle';
  // "pending tiles N" stays in the line: older logs and reviews read it
  console.log(out, 'pending tiles', stats?.pending, how, JSON.stringify(stats));
  if (logs.length) console.log(logs.slice(0, 5).join('\n'));
  await page.close();
}
await browser.close();
