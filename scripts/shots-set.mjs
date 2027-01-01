// Batch screenshots for visual QA, HUD hidden:
//   node scripts/shots-set.mjs <prefix> "<at>:<cam>[:<time>]" ... [--route=gaisberg] [--wait=6000] [--settle=120000] [--hud]
// --wait is the least time before the shot; then it waits for the terrain to settle (scripts/settle.mjs).
// Writes shots/<route>/<prefix>-<at>-<cam>[-<time>].png
// Uses the installed Chrome; CHROME_PATH=<binary> takes another Chromium (cloud agents without Chrome).
import { mkdirSync } from 'node:fs';
import { chromium } from './browser.mjs';
import { settle, settleFlag } from './settle.mjs';

const args = process.argv.slice(2);
// values may contain '=' themselves (--extra=leadin=1&nobt=1)
const flag = (k, d) => (args.find((a) => a.startsWith(`--${k}=`))?.slice(k.length + 3) ?? d);
const route = flag('route', 'gaisberg');
const wait = Number(flag('wait', '6000'));
const hud = args.includes('--hud');
const extra = flag('extra', '');
const settleMax = settleFlag(args);
const [prefix, ...specs] = args.filter((a) => !a.startsWith('--'));
mkdirSync(`shots/${route}`, { recursive: true });

const browser = await chromium.launch({
  ...(process.env.CHROME_PATH ? { executablePath: process.env.CHROME_PATH } : { channel: 'chrome' }),
  headless: true,
  // Metal exists only on a Mac; Windows and Linux pick their own backend, software rendering without a GPU
  args: [
    ...(process.platform === 'darwin' ? ['--use-angle=metal'] : ['--enable-unsafe-swiftshader']),
    '--enable-gpu',
    '--ignore-gpu-blocklist',
  ],
});
for (const spec of specs) {
  const [at, cam = 'chase', time = 'golden'] = spec.split(':');
  const page = await browser.newPage({ viewport: { width: 1600, height: 900 }, deviceScaleFactor: 1 });
  // captures render the same on battery: the app's battery saver would drop to 30 fps and Balanced
  await page.addInitScript(() => { navigator.getBattery = () => Promise.resolve({ charging: true, level: 1, addEventListener() {}, removeEventListener() {} }); });
  const logs = [];
  page.on('console', (m) => { if (['error', 'warning'].includes(m.type())) logs.push(`[${m.type()}] ${m.text()}`); });
  page.on('pageerror', (e) => logs.push(`[pageerror] ${e.message}`));
  const t0 = Date.now();
  await page.goto(`http://localhost:${process.env.PORT ?? 5199}/?ride=${route}&sim=1&at=${at}&cam=${cam}&time=${time}${extra ? `&${extra}` : ''}`);
  try {
    await page.waitForFunction(() => window.__ready || window.__error, null, { timeout: 150000, polling: 500 });
  } catch { console.log('timeout waiting ready'); }
  // hold the rider at <at>: the simulator would otherwise ride (or roll) on during the wait
  await page.evaluate(() => window.__session?.state.status === 'riding' && window.__session.togglePause());
  // the key can land before the HUD listens; a paused frame with the HUD up is no evidence (round 12 lost three)
  if (!hud) for (let k = 0; k < 6; k++) {
    if (await page.$('.hud-hidden-hint')) break;
    await page.keyboard.press('h');
    await page.waitForSelector('.hud-hidden-hint', { timeout: 1500 }).catch(() => {});
  }
  await page.waitForTimeout(wait);
  const st = settleMax ? await settle(page, settleMax) : null;
  // the engine's fps is a half-second average: give it a clean two seconds after the last tile
  if (st) await page.waitForTimeout(2000);
  const info = await page.evaluate(() => ({ err: window.__error, stats: window.engine?.stats }));
  const out = `shots/${route}/${prefix}-${at}-${cam}${time !== 'golden' ? `-${time}` : ''}.png`;
  await page.screenshot({ path: out });
  const how = st ? (st.settled ? `settled ${(st.ms / 1000).toFixed(0)}s` : `NOT SETTLED after ${(st.ms / 1000).toFixed(0)}s`) : 'no settle';
  console.log(out, ((Date.now() - t0) / 1000).toFixed(1) + 's', how, JSON.stringify(info.stats ?? info.err));
  if (logs.length) console.log(logs.slice(0, 8).join('\n'));
  await page.close();
}
await browser.close();
