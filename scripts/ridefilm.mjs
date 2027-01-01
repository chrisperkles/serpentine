// Cyclist-height traversal of a stretch of a route, for finding what goes wrong *between* review stations:
// one page load, the rider moved along the road by hand, a frame every --every metres (stills mode) or a film at
// --speed m/s (--video). Uses the normal chase rig (cam=chase) or an eye-level camera (cam=eye, rider hidden).
//   PORT=5299 node scripts/ridefilm.mjs <prefix> --route=gaisberg --from=9000 --to=10500 [--every=25]
//        [--cam=chase|eye] [--time=noon] [--video --speed=9 --fps=24] [--size=1280x720]
// Stills: shots/<route>/film-<prefix>/<metres>.jpg plus sheet.jpg (contact sheet, needs python3 + Pillow).
// Video:  shots/<route>/film-<prefix>.mp4 (ffmpeg). The terrain near the camera is let to stream in before each
// still (terrain.pendingNear, up to 4 s); films get up to 0.9 s a frame, like flyover.mjs.
import { execFileSync } from 'node:child_process';
import { mkdirSync, rmSync } from 'node:fs';
import { chromium } from './browser.mjs';

const argv = process.argv.slice(2);
const flag = (k, d) => argv.find((a) => a.startsWith(`--${k}=`))?.slice(k.length + 3) ?? d;
const prefix = argv.find((a) => !a.startsWith('--')) ?? 'film';
const route = flag('route', 'gaisberg');
const from = Number(flag('from', '0'));
const to = Number(flag('to', '1000'));
const every = Number(flag('every', '25'));
const cam = flag('cam', 'chase');
const time = flag('time', 'noon');
const video = argv.includes('--video');
const speed = Number(flag('speed', '9'));
const fps = Number(flag('fps', '24'));
const [W, H] = flag('size', video ? '1280x720' : '1280x720').split('x').map(Number);
const port = process.env.PORT ?? 5199;

const dir = `shots/${route}/film-${prefix}`;
rmSync(dir, { recursive: true, force: true });
mkdirSync(dir, { recursive: true });

const browser = await chromium.launch({ channel: 'chrome', headless: true, args: [...(process.platform === 'darwin' ? ['--use-angle=metal'] : []), '--enable-gpu', '--ignore-gpu-blocklist'] });
const page = await browser.newPage({ viewport: { width: W, height: H }, deviceScaleFactor: 1 });
await page.addInitScript(() => { navigator.getBattery = () => Promise.resolve({ charging: true, level: 1, addEventListener() {}, removeEventListener() {} }); });
page.on('pageerror', (e) => console.log('[pageerror]', e.message));
await page.goto(`http://localhost:${port}/?ride=${route}&sim=1&watts=0&at=${from}&cam=chase&time=${time}&nobt=1`);
await page.waitForFunction(() => window.__ready || window.__error, null, { timeout: 150000, polling: 500 });
await page.keyboard.press('h');
await page.addStyleTag({ content: '.app > :not(canvas) { visibility: hidden !important; }' });
await page.waitForTimeout(8000);

await page.evaluate(([cam]) => {
  const e = window.engine;
  e.paused = true;
  // the ride session's per-frame callback writes the simulated rider's position back into riderS; detach it (as
  // Engine.benchmark does) so the script owns the rider
  e.onFrame = undefined;
  if (cam === 'eye') {
    const R = e.world.route;
    const at = (s) => {
      const f = Math.min(Math.max(s / R.step, 0), R.n - 1.001);
      const i = Math.floor(f), t = f - i;
      return { x: R.x[i] + (R.x[i + 1] - R.x[i]) * t, z: R.z[i] + (R.z[i + 1] - R.z[i]) * t, y: R.ele[i] + (R.ele[i + 1] - R.ele[i]) * t, h: R.heading[i] };
    };
    e.world.rider.visible = false;
    e.cameraOverride = (c) => {
      const p = at(e.riderS), q = at(e.riderS + 40);
      // the right-hand lane, eye height on a road bike
      const ox = -Math.sin(p.h) * 0, oz = 0;
      const rx = Math.cos(p.h + Math.PI / 2), rz = Math.sin(p.h + Math.PI / 2);
      c.position.set(p.x + rx * 1.8 + ox, p.y + 1.7, p.z + rz * 1.8 + oz);
      c.lookAt(q.x + rx * 1.8, q.y + 1.3, q.z + rz * 1.8);
    };
  }
}, [cam]);

const place = async (s, settleMs) => page.evaluate(async ([s, settleMs]) => {
  const e = window.engine;
  e.riderS = s;
  // the chase rig eases toward the rider; a jump of tens of metres needs a snap
  e.rig.snap();
  e.frame(1 / 30);
  const start = performance.now();
  while (e.world.terrain.pendingNear > 0 && performance.now() - start < settleMs) {
    await new Promise((r) => setTimeout(r, 50));
    e.frame(0);
  }
  e.frame(1 / 30);
  await new Promise((r) => requestAnimationFrame(() => r()));
  return e.stats;
}, [s, settleMs]);

const t0 = Date.now();
if (!video) {
  const files = [];
  for (let s = from; s <= to; s += every) {
    const st = await place(s, 4000);
    const f = `${dir}/${String(Math.round(s)).padStart(5, '0')}.jpg`;
    await page.screenshot({ path: f, type: 'jpeg', quality: 85 });
    files.push(f);
    if (files.length % 10 === 0) console.log(`${s} m  ${((Date.now() - t0) / 1000).toFixed(0)} s  fps ${st?.fps} pending ${st?.pending}`);
  }
  await browser.close();
  try {
    execFileSync('python3', ['-c', `
import sys
from PIL import Image, ImageDraw
fs = sys.argv[1:]; cols = 6; w, h = 320, 180
rows = (len(fs) + cols - 1) // cols
s = Image.new('RGB', (cols * w, rows * h)); d = ImageDraw.Draw(s)
for i, f in enumerate(fs):
    im = Image.open(f).convert('RGB').resize((w, h)); x, y = (i % cols) * w, (i // cols) * h
    s.paste(im, (x, y)); d.text((x + 4, y + 3), f.split('/')[-1][:-4] + ' m', fill='yellow')
s.save('${dir}/sheet.jpg', quality=82)
`, ...files]);
  } catch (err) { console.log('no contact sheet:', err.message); }
  console.log(`wrote ${files.length} stills to ${dir} in ${((Date.now() - t0) / 1000).toFixed(0)} s`);
} else {
  const n = Math.ceil(((to - from) / speed) * fps);
  for (let k = 0; k <= n; k++) {
    await place(from + (k / fps) * speed, 900);
    await page.screenshot({ path: `${dir}/${String(k).padStart(5, '0')}.jpg`, type: 'jpeg', quality: 88 });
    if (k % 120 === 0) console.log(`frame ${k}/${n}  ${((Date.now() - t0) / 1000).toFixed(0)} s`);
  }
  await browser.close();
  const out = `shots/${route}/film-${prefix}.mp4`;
  execFileSync('ffmpeg', ['-y', '-loglevel', 'error', '-framerate', String(fps), '-i', `${dir}/%05d.jpg`, '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-crf', '22', '-preset', 'medium', '-movflags', '+faststart', out]);
  console.log('wrote', out, `${((Date.now() - t0) / 1000).toFixed(0)} s`);
}
