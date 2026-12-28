// Records the shots of the website's opening film from the 3D engine, one lossless-looking master per shot. The shots
// are listed in site/scenes.json; site/hero.mjs cuts the masters into the film. Same isolated preview server as
// bake-road-previews.mjs:
//   PORT=5275 node scripts/bake-hero.mjs [id ...]          all shots, or only the named ones
//   PORT=5275 node scripts/bake-hero.mjs --still [id ...]  one picture per shot (--at=0,0.5,1 for others along the shot)
//   --plan=<file>  another list of shots, to try things out
//   --tall         1080 x 1920 for phones, from scripts/hero-tall.json into shots/hero/tall
//
// "camera" describes the view from the rider, every value as [start, end] or one number:
//   around  degrees: 0 behind the rider, 90 to the right, 180 in front, -90 to the left
//   away    metres from the rider, along the ground
//   up      metres above the road
//   fov     vertical angle of view, degrees
//   rider   where the rider stands in the picture: [x, y] from the top left, 0 to 1, or [[x, y], [x, y]]
// "speed" is in m/s, "for" in seconds. "lateral", if given, is how far right of the road's middle the rider rides, metres.
import { chromium } from 'playwright';
import { mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { join } from 'node:path';

const args = process.argv.slice(2);
const option = (name) => args.find((a) => a.startsWith(`--${name}=`))?.slice(name.length + 3);
const still = args.includes('--still');
const stops = (option('at') ?? '0.5').split(',').map(Number);
const named = args.filter((a) => !a.startsWith('--'));
const port = Number(process.env.PORT);
if (!Number.isInteger(port) || port < 1024 || port > 65535 || port === 5198 || port === 5199)
  throw Error('Use an isolated preview server');

const root = new URL('..', import.meta.url).pathname;
const tall = args.includes('--tall');
const output = join(root, tall ? 'shots/hero/tall' : 'shots/hero');
const all = JSON.parse(readFileSync(option('plan') ?? join(root, tall ? 'scripts/hero-tall.json' : 'site/scenes.json'), 'utf8'));
const unknown = named.filter((id) => !all.some((s) => s.id === id));
if (unknown.length) throw Error(`No shot called ${unknown.join(', ')}`);
const shots = named.length ? all.filter((s) => named.includes(s.id)) : all;
const FPS = 30, [W, H] = tall ? [1080, 1920] : [1920, 1080];
const ff = (...a) => execFileSync('ffmpeg', ['-hide_banner', '-loglevel', 'error', '-y', ...a]);
for (const d of ['frames', 'masters', 'stills']) mkdirSync(join(output, d), { recursive: true });

// a profile of its own under shots/, so a second take doesn't download the same terrain again
const browser = await chromium.launchPersistentContext(join(output, 'profile'), {
  channel: 'chrome',
  headless: true,
  viewport: { width: W, height: H },
  deviceScaleFactor: 2,
  args: ['--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist'],
});
await browser.addInitScript(() => {
  navigator.getBattery = () => Promise.resolve({ charging: true, level: 1, addEventListener() {}, removeEventListener() {} });
});

/** Runs in the page: `window.hero` places rider and camera for a shot and steps the engine. */
function direct() {
  const e = window.engine, r = e.world.route, rad = Math.PI / 180;
  e.paused = true;
  e.setOnFrame();
  e.setBatterySaver(false);
  e.setQuality('high');
  e.riderCadence = 86;
  e.riderEffort = 0.76;
  const lerp = (a, b, t) => a + (b - a) * t;
  const pair = (v, t) => (Array.isArray(v) ? lerp(v[0], v[1], t) : v);
  const heading = (s) => {
    // over 16 m, so a kink in the route data doesn't jerk the camera
    const at = (d) => {
      const f = Math.min(Math.max((s + d) / r.step, 0), r.n - 1.001), i = Math.floor(f);
      return [lerp(r.x[i], r.x[i + 1], f - i), lerp(r.z[i], r.z[i + 1], f - i)];
    };
    const a = at(-8), b = at(8);
    return Math.atan2(b[0] - a[0], a[1] - b[1]);
  };
  let shot, start, h, t = 0, lowest = Infinity;
  e.cameraOverride = (cam) => {
    const c = shot.camera, u = Math.min(Math.max(t, 0), 1), k = u * u * (3 - 2 * u) * 0.5 + u * 0.5;
    const p = e.world.rider.position, a = pair(c.around, k) * rad, away = pair(c.away, k);
    const x = p.x - Math.sin(h) * Math.cos(a) * away + Math.cos(h) * Math.sin(a) * away;
    const z = p.z + Math.cos(h) * Math.cos(a) * away + Math.sin(h) * Math.sin(a) * away;
    const y = p.y + pair(c.up, k), ground = e.world.terrain.groundHeight(x, z);
    if (Number.isFinite(ground)) lowest = Math.min(lowest, y - ground);
    cam.position.set(x, Number.isFinite(ground) ? Math.max(y, ground + 0.3) : y, z);
    cam.fov = pair(c.fov, k);
    cam.updateProjectionMatrix();
    // turn the camera, without any roll, until the rider's chest is at the wanted place in the picture
    const [from, to] = Array.isArray(c.rider[0]) ? c.rider : [c.rider, c.rider];
    const tan = Math.tan((cam.fov * rad) / 2);
    const d = [(2 * lerp(from[0], to[0], k) - 1) * tan * cam.aspect, (1 - 2 * lerp(from[1], to[1], k)) * tan, -1];
    const n = Math.hypot(...d);
    d.forEach((v, i) => (d[i] = v / n));
    const w = [p.x - cam.position.x, p.y + 1 - cam.position.y, p.z - cam.position.z], m = Math.hypot(...w);
    const phi = Math.atan2(d[2], d[1]), q = Math.acos(Math.min(1, Math.max(-1, w[1] / m / Math.hypot(d[1], d[2]))));
    const pitch = [q - phi, -q - phi].map((v) => Math.atan2(Math.sin(v), Math.cos(v))).sort((i, j) => Math.abs(i) - Math.abs(j))[0];
    const yaw = Math.atan2(w[0], w[2]) - Math.atan2(d[0], d[1] * Math.sin(pitch) + d[2] * Math.cos(pitch));
    cam.rotation.set(pitch, yaw, 0, 'YXZ');
  };
  const ready = () => e.stats.pending === 0 && !e.world.terrain.coarseAtCamera;
  const nap = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
  window.hero = {
    async set(next, stills) {
      shot = next;
      start = shot.km * 1000;
      h = heading(start + (shot.speed * shot.for) / 2);
      e.setTime(shot.light);
      e.riderSpeed = shot.speed;
      if (shot.lateral !== undefined) e.lateral = e.targetLateral = shot.lateral;
      // load everything the camera will see on its way, then come back to the start
      for (const u of stills ? [stills[0]] : [1, 0.5, 0]) {
        this.at(u);
        await this.settle();
      }
      // a run-up: people walk, traffic is dealt out, the rider's legs turn
      const first = stills ? stills[0] : 0;
      for (let i = stills ? 30 : 90; i > 0; i--) {
        this.at(first - i / FPS / shot.for);
        e.frame(1 / FPS);
        if (i % 10 === 0) await nap(30);
      }
      this.at(first);
      await this.settle();
      lowest = Infinity;
    },
    at(u) {
      t = u;
      e.riderS = start + shot.speed * shot.for * u;
    },
    async settle() {
      let stable = 0;
      for (let i = 0; i < 900; i++) {
        e.frame(0);
        stable = ready() ? stable + 1 : 0;
        if (stable >= 14) return;
        await nap(70);
      }
      throw Error(`Terrain still loading: ${e.stats.pending} tiles`);
    },
    async shoot(u, dt) {
      this.at(u);
      e.frame(dt);
      for (let i = 0; !ready() && i < 300; i++) {
        await nap(30);
        e.frame(0);
      }
      if (!ready()) throw Error('Terrain still loading');
      const c = e.renderer.domElement;
      if (Math.max(c.width, c.height) < 3000) throw Error(`Rendered at only ${c.width} x ${c.height}`);
      return c.toDataURL('image/jpeg', 0.98).split(',')[1];
    },
    /** Metres between the lowest point of the camera's path and the ground. */
    clearance: () => lowest,
  };
  const FPS = 30;
}

let failed = false;
async function record(road) {
  const mine = shots.filter((s) => s.road === road);
  const page = await browser.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => {
    if (/shader error|context lost/i.test(m.text())) errors.push(m.text().slice(0, 200));
  });
  try {
    await page.goto(`http://localhost:${port}/?ride=${road}&at=${mine[0].km * 1000}&nobt=1&sim=1&go=0&cam=chase&time=${mine[0].light}`);
    await page.waitForFunction(() => window.__ready, null, { timeout: 180000 });
    await page.evaluate(direct);
  } catch (e) {
    console.error(road, e.message);
    failed = true;
    await page.close();
    return;
  }
  for (const shot of mine) {
    const began = Date.now();
    try {
      await page.evaluate((s) => window.hero.set(s.shot, s.stills), { shot, stills: still ? stops : null });
      const count = Math.round(shot.for * FPS);
      const dir = join(output, 'frames', shot.id);
      rmSync(dir, { recursive: true, force: true });
      mkdirSync(dir, { recursive: true });
      const wanted = still ? stops.map((u) => Math.round(u * (count - 1))) : null;
      for (let f = 0; f < count; f++) {
        if (wanted && !wanted.includes(f)) continue;
        const data = await page.evaluate(([u, dt]) => window.hero.shoot(u, dt), [f / (count - 1), 1 / FPS]);
        writeFileSync(join(dir, `${f}.jpg`), Buffer.from(data, 'base64'));
      }
      if (errors.length) throw Error(errors[0]);
      const down = `scale=${W}:${H}:flags=lanczos`;
      if (still) for (const [i, f] of wanted.entries()) {
        ff('-i', join(dir, `${f}.jpg`), '-vf', down, '-q:v', '2', join(output, 'stills', stops.length > 1 ? `${shot.id}-${i}.jpg` : `${shot.id}.jpg`));
      } else ff('-framerate', String(FPS), '-i', join(dir, '%d.jpg'), '-vf', `${down}:out_range=tv:out_color_matrix=bt709`, '-c:v', 'libx264', '-crf', '8', '-preset', 'medium',
        '-pix_fmt', 'yuv420p', '-color_range', 'tv', '-colorspace', 'bt709', '-color_primaries', 'bt709', '-color_trc', 'bt709', join(output, 'masters', `${shot.id}.mp4`));
      rmSync(dir, { recursive: true, force: true });
      const low = await page.evaluate(() => window.hero.clearance());
      console.log(`${shot.id}: ${((Date.now() - began) / 1000).toFixed(0)} s, camera at least ${low.toFixed(1)} m above the ground${low < 0.3 ? '  <-- pushed up' : ''}`);
    } catch (e) {
      console.error(`${shot.id}: ${e.message}`);
      failed = true;
      errors.length = 0;
    }
  }
  await page.close();
}
// two roads at a time, three for stills: more would only fight over the graphics card
const roads = [...new Set(shots.map((s) => s.road))];
await Promise.all(Array.from({ length: still ? 3 : 2 }, async () => {
  while (roads.length) await record(roads.shift());
}));
await browser.close();
if (failed) process.exitCode = 1;
