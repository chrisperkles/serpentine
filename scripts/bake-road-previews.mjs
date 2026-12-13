// Low road flyovers. Run against the same isolated preview server as bake-previews.mjs.
// PORT=5275 node scripts/bake-road-previews.mjs [route ...]
import { chromium } from 'playwright';
import { mkdirSync, readFileSync, writeFileSync, mkdtempSync, rmSync, copyFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const plans = JSON.parse(readFileSync(new URL('../src/ui/home/roadShots.json', import.meta.url)));
const port = Number(process.env.PORT);
if (!Number.isInteger(port) || port < 1024 || port > 65535 || port === 5198 || port === 5199)
  throw Error('Use an isolated preview server');
const output = process.env.OUTPUT || 'public/previews/road';
const timing = JSON.parse(readFileSync(new URL('../src/ui/home/flyoverTiming.json', import.meta.url)));
const fps = 30,
  frames = timing.seconds * fps;
mkdirSync(output, { recursive: true });
const browser = await chromium.launch({
  channel: 'chrome',
  headless: true,
  args: ['--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist'],
});
const selected = process.argv.slice(2);
let failed = false;
for (const id of selected.length ? selected : Object.keys(plans)) {
  const { start, time, speed, camera } = plans[id];
  const dir = mkdtempSync(join(tmpdir(), 'route-frames-'));
  const page = await browser.newPage({ viewport: { width: 1280, height: 720 }, deviceScaleFactor: 1 });
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => {
    if (/shader error|context lost/i.test(m.text())) errors.push(m.text().slice(0, 200));
  });
  try {
    console.log(id, 'loading', new Date().toISOString());
    await page.goto(`http://localhost:${port}/?ride=${id}&at=${start}&nobt=1&sim=1&go=0&cam=chase&time=${time}`);
    await page.waitForFunction(() => window.__ready, null, { timeout: 130000 });
    await page.evaluate(() => {
      const e = window.engine;
      e.paused = true;
      e.setOnFrame();
      e.setBatterySaver(false);
      e.setQuality('high');
      e.riderCadence = 86;
      e.riderEffort = 0.76;
    });
    await page.evaluate(
      async ({ start, speed, camera }) => {
        const e = window.engine,
          r = e.world.route;
        if (r.id !== new URLSearchParams(location.search).get('ride') || r.length < start + 145)
          throw Error('Check shot position');
        const point = (s) => {
          const f = s / r.step,
            i = Math.floor(f),
            t = f - i;
          const val = (a) => a[i] * (1 - t) + a[i + 1] * t;
          return { x: val(r.x), z: val(r.z), y: val(r.ele) };
        };
        e.riderSpeed = speed;
        e.riderS = start;
        window.previewTime = 0;
        e.cameraOverride = (cam) => {
          const t = window.previewTime;
          const lift = (1 + Math.cos(Math.PI * t)) / 2;
          const s = e.riderS;
          // Keep the skyline in frame on city drives. Look farther down on steep hairpins.
          if (camera !== 'bend') {
            const city = camera === 'skyline';
            const height = city ? 16 + 5 * lift : 12 + 6 * lift;
            const p = point(s - height * (city ? 1.4 : 1.52)),
              q = point(s + 24);
            const theta = Math.atan2(q.x - p.x, p.z - q.z);
            const tilt = ((city ? 14 - 4 * lift : 18 - 5 * lift) * Math.PI) / 180;
            cam.fov = 65;
            cam.updateProjectionMatrix();
            cam.position.set(p.x, p.y + height, p.z);
            cam.lookAt(p.x + Math.sin(theta) * 50, p.y + height - 50 * Math.tan(tilt), p.z - Math.cos(theta) * 50);
            return;
          }
          const p = point(s - 10 - 2 * lift),
            q = point(s + 8 + 2 * lift);
          const near = point(s + 2 + 2 * lift),
            far = point(s + 14 + 2 * lift);
          for (const k of ['x', 'y', 'z']) q[k] = (near[k] + 2 * q[k] + far[k]) / 4;
          const height = 9.6 + 6.4 * lift;
          cam.fov = 61;
          cam.updateProjectionMatrix();
          cam.position.set(p.x, p.y + height, p.z);
          cam.lookAt(q.x, q.y + 0.5, q.z);
        };
        let stable = 0;
        for (let i = 0; i < 600; i++) {
          e.frame(0);
          stable = e.stats.pending === 0 && !e.world.terrain.coarseAtCamera ? stable + 1 : 0;
          if (stable >= 14) return;
          await new Promise((resolve) => setTimeout(resolve, 70));
        }
        throw Error('Terrain still loading');
      },
      { start, speed, camera },
    );
    for (let f = 0; f < frames; f++) {
      const data = await page.evaluate(
        ({ f, start, frames, fps }) => {
          const e = window.engine;
          window.previewTime = f / (frames - 1);
          e.riderS = start + (e.riderSpeed * f) / fps;
          e.frame(1 / fps);
          return e.renderer.domElement.toDataURL('image/jpeg', 0.96).split(',')[1];
        },
        { f, start, frames, fps },
      );
      writeFileSync(join(dir, f + '.jpg'), Buffer.from(data, 'base64'));
    }
    if (errors.length) throw Error(errors[0]);
    const ff = (...args) => execFileSync('ffmpeg', ['-hide_banner', '-loglevel', 'error', '-y', ...args]);
    ff(
      '-framerate',
      String(fps),
      '-i',
      join(dir, '%d.jpg'),
      '-an',
      '-vf',
      'scale=960:540:out_range=tv',
      '-color_range',
      'tv',
      '-c:v',
      'libvpx',
      '-pix_fmt',
      'yuv420p',
      '-b:v',
      '3650k',
      '-threads',
      '6',
      '-speed',
      '3',
      '-g',
      String(fps * 2),
      join(dir, 'clip.webm'),
    );
    ff('-i', join(dir, '135.jpg'), '-vf', 'scale=640:360', '-q:v', '3', join(dir, 'poster.jpg'));
    for (const [file, ext] of [
      ['clip.webm', 'webm'],
      ['poster.jpg', 'jpg'],
    ])
      copyFileSync(join(dir, file), join(output, id + '.' + ext));
    console.log(id, 'done', new Date().toISOString());
  } catch (e) {
    console.error(id, e.message, errors.slice(0, 1));
    failed = true;
  } finally {
    await page.close();
    rmSync(dir, { recursive: true, force: true });
  }
}
await browser.close();
if (failed) process.exitCode = 1;
