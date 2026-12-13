// Render eight-second overhead route previews against an isolated production build.
// npm run build
// SERPENTINE_DATA=$(mktemp -d) node_modules/.bin/vite preview --port 5275 --strictPort
// PORT=5275 node scripts/bake-previews.mjs [route ...]  (Chrome and ffmpeg with libvpx)
import { chromium } from 'playwright';
import { mkdirSync, readFileSync, writeFileSync, mkdtempSync, rmSync, copyFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const routes = JSON.parse(readFileSync('public/routes/index.json', 'utf8'));
const port = Number(process.env.PORT);
if (!Number.isInteger(port) || port < 1024 || port > 65535 || port === 5198 || port === 5199)
  throw Error('Use an isolated preview server');
const output = process.env.OUTPUT || 'public/previews';
const timing = JSON.parse(readFileSync(new URL('../src/ui/home/flyoverTiming.json', import.meta.url), 'utf8'));
const fps = 25,
  frames = timing.seconds * fps;
const width = 1280,
  height = 720;
mkdirSync(output, { recursive: true });
const browser = await chromium.launch({
  channel: 'chrome',
  headless: true,
  args: ['--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist'],
});
const selected = process.argv.slice(2);
let failed = false;
for (const id of selected.length ? selected : routes.map((r) => r.id)) {
  const dir = mkdtempSync(join(tmpdir(), 'flyover-'));
  const page = await browser.newPage({ viewport: { width, height }, deviceScaleFactor: 1 });
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => {
    if (/shader error|context lost/i.test(m.text())) errors.push(m.text().slice(0, 200));
  });
  try {
    console.log(id, 'loading', new Date().toISOString());
    if (!routes.some((r) => r.id === id)) throw Error('Unknown route');
    const time = ['central-park', 'sydney', 'vienna-ring', 'london', 'rio'].includes(id) ? 'noon' : 'morning';
    // The usual riding corridor ends in the middle of Neusiedler See. Rasterize the
    // same water polygons over the full aerial frame, without changing the riding world.
    if (id === 'neusiedler-see')
      await page.addInitScript(() => {
        const poll = setInterval(() => {
          const e = window.engine;
          if (!e) return;
          clearInterval(poll);
          const build = e.buildWaterMask.bind(e);
          e.buildWaterMask = (route, osm, baked) => {
            const bounds = route.bounds.map((v, i) => v + (i < 2 ? -14000 : 14000));
            build({ ...route, bounds }, osm, baked);
          };
        }, 10);
      });
    await page.goto(`http://localhost:${port}/?ride=${id}&nobt=1&sim=1&go=0&time=${time}`);
    await page.waitForFunction(() => window.__ready, null, { timeout: 130000 });
    const info = await page.evaluate(
      async ({ width, height, timing }) => {
        const e = window.engine,
          w = e.world,
          r = w.route,
          cam = e.camera;
        e.paused = true;
        e.setOnFrame();
        e.setBatterySaver(false);
        e.setQuality('high');
        // Road-level haze would obscure the course from several kilometres up.
        const uniforms = e.sky.material.uniforms;
        uniforms.uFogDensity.value = 0.000009;
        uniforms.uCurv.value = 0;
        // Bring the water up to high tide over the coarse Hudson riverbed tiles.
        if (r.id === 'central-park' && w.ocean) w.ocean.position.y = 1.2;
        const count = 1400;
        const point = (u) => {
          const f = u * (r.n - 1),
            i = Math.min(r.n - 2, Math.floor(f)),
            t = f - i;
          const val = (a) => a[i] * (1 - t) + a[i + 1] * t;
          return cam.position.clone().set(val(r.x), val(r.ele), val(r.z));
        };
        const path = Array.from({ length: count + 1 }, (_, i) => point(i / count));
        const centre = path.reduce((c, p) => c.add(p), cam.position.clone().set(0, 0, 0)).divideScalar(path.length);
        // Align the longest axis with the landscape player, with the finish to the right.
        let xx = 0,
          xz = 0,
          zz = 0;
        for (const p of path) {
          const x = p.x - centre.x,
            z = p.z - centre.z;
          xx += x * x;
          xz += x * z;
          zz += z * z;
        }
        let angle = Math.atan2(2 * xz, xx - zz) / 2;
        const end = path[count].clone().sub(path[0]);
        if (!r.loop && end.x * Math.cos(angle) + end.z * Math.sin(angle) < 0) angle += Math.PI;
        const radius = Math.max(...path.map((p) => p.distanceTo(centre)));
        const distance = radius * 2.35;
        const canvas = document.createElement('canvas');
        canvas.width = width;
        canvas.height = height;
        const ctx = canvas.getContext('2d');
        const project = (p) => {
          const v = p.clone().project(cam);
          return [((v.x + 1) * width) / 2, ((1 - v.y) * height) / 2];
        };
        let progress = 0;

        const clamp = (x) => Math.min(1, Math.max(0, x));
        e.cameraOverride = () => {
          const t = progress;
          const k = Math.sin(Math.PI * t) ** 2;
          // Keep the narrow park and surrounding blocks in frame, with less of the Hudson.
          const park = r.id === 'central-park';
          const a = angle + (park ? -0.083 + 0.21 * k : -0.18 + 0.37 * k);
          const pitch = ((park ? 72 - 15 * k : 61 - 19 * k) * Math.PI) / 180;
          cam.position
            .set(-Math.sin(a) * Math.cos(pitch), Math.sin(pitch), Math.cos(a) * Math.cos(pitch))
            .multiplyScalar(distance)
            .add(centre);
          cam.lookAt(centre);
          cam.updateMatrixWorld(true);
          cam.clearViewOffset();
          cam.zoom = 1;
          cam.fov = 52;
          cam.updateProjectionMatrix();
          let x0 = Infinity,
            x1 = -Infinity,
            y0 = Infinity,
            y1 = -Infinity;
          for (const p of path) {
            const [x, y] = project(p);
            x0 = Math.min(x, x0);
            x1 = Math.max(x, x1);
            y0 = Math.min(y, y0);
            y1 = Math.max(y, y1);
          }
          // Keep both ends in view and avoid steering the camera through every hairpin.
          const fitX = ((park ? 0.895 + 0.025 * k : 0.83 + 0.055 * k) * width) / (x1 - x0),
            fitY = ((0.7 + 0.08 * k) * height) / (y1 - y0);
          cam.zoom = (fitX ** -12 + fitY ** -12) ** (-1 / 12);
          const cx = (x0 + x1) / 2,
            cy = (y0 + y1) / 2;
          cam.setViewOffset(
            width,
            height,
            (cx - width / 2) * cam.zoom,
            (cy - height / 2) * cam.zoom + (park ? 36 : 0),
            width,
            height,
          );
        };
        const terrain = w.terrain;
        terrain.setDetail(2.6);
        // Stream around the course itself. The camera moves through a wide arc above the hills.
        const sample = centre.clone();
        sample.y += radius * 1.14;
        let stable = 0;
        for (let i = 0; i < 850; i++) {
          terrain.update({ position: sample });
          stable = !terrain.active && !terrain.queue.length ? stable + 1 : 0;
          if (stable >= 6) break;
          await new Promise((resolve) => setTimeout(resolve, 80));
        }
        if (stable < 6) throw Error('Terrain still loading');
        // Keep exactly the same terrain meshes throughout the camera arc.
        terrain.update = () => {};
        window.renderPreview = (t) => {
          progress = t;
          e.frame(0);
          ctx.filter = 'contrast(1.13) saturate(1.36)';
          ctx.drawImage(e.renderer.domElement, 0, 0, width, height);
          ctx.filter = 'none';
          const points = path.map(project);
          const u = clamp((t - timing.start) / (timing.finish - timing.start));
          const pos = project(point(u));
          const vignette = ctx.createRadialGradient(width / 2, height / 2, 120, width / 2, height / 2, width * 0.6);
          vignette.addColorStop(0, '#0416260a');
          vignette.addColorStop(1, '#02131f99');
          ctx.fillStyle = vignette;
          ctx.fillRect(0, 0, width, height);
          const trace = (pts, color, size) => {
            ctx.beginPath();
            ctx.lineJoin = 'round';
            ctx.lineCap = 'round';
            for (const [x, y] of pts) ctx.lineTo(x, y);
            ctx.lineWidth = size;
            ctx.strokeStyle = color;
            ctx.stroke();
          };
          ctx.shadowBlur = 6;
          ctx.shadowColor = '#001325';
          trace(points, '#081822bb', 9);
          ctx.shadowBlur = 0;
          trace(points, '#fffefa', 4.5);
          // The last fraction of a second dissolves back into the opening overview.
          ctx.globalAlpha = clamp((1 - t) / 0.045);
          trace([...points.slice(0, Math.floor(count * u) + 1), pos], '#ffca28', 6);
          const dot = ([x, y], size, color) => {
            ctx.fillStyle = color;
            ctx.beginPath();
            ctx.arc(x, y, size, 0, 2 * Math.PI);
            ctx.fill();
          };
          ctx.globalAlpha = 1;
          for (const p of [points[0], points[count]]) {
            dot(p, 9, '#061823');
            dot(p, 6, '#fff');
          }
          ctx.globalAlpha = clamp((1 - t) / 0.045);
          dot(pos, 23, '#ffc01b59');
          dot(pos, 14, '#071624');
          dot(pos, 11, 'white');
          dot(pos, 8, '#ffb100');
          ctx.globalAlpha = 1;
          return canvas.toDataURL('image/jpeg', 0.96).split(',')[1];
        };
        return { id: r.id, angle, radius, tiles: terrain.visibleTiles };
      },
      { width, height, timing },
    );
    console.log(id, info);
    // STILLS=1 writes sample frames without replacing the menu clip.
    const test = !!process.env.STILLS;
    for (const f of test
      ? [0, 0.26, 0.49, 0.725, 0.96].map((t) => Math.round(t * frames))
      : Array.from({ length: frames }, (_, i) => i)) {
      const data = await page.evaluate((t) => window.renderPreview(t), f / frames);
      writeFileSync(test ? join(output, id + f + '.jpg') : join(dir, f + '.jpg'), Buffer.from(data, 'base64'));
    }
    if (errors.length) throw Error(errors[0]);
    if (test) continue;
    const ff = (...args) => execFileSync('ffmpeg', ['-hide_banner', '-loglevel', 'error', '-y', ...args]);
    // Some Macs intermittently fail to decode the Formentor VP9 stream in Chromium.
    const vp8 = id === 'formentor';
    ff(
      '-framerate',
      String(fps),
      '-i',
      join(dir, '%d.jpg'),
      '-an',
      '-vf',
      vp8 ? 'scale=960:540:out_range=tv' : 'scale=960:540',
      '-c:v',
      vp8 ? 'libvpx' : 'libvpx-vp9',
      '-pix_fmt',
      'yuv420p',
      '-b:v',
      vp8 ? '2750k' : '1900k',
      ...(vp8 ? ['-color_range', 'tv'] : ['-row-mt', '1']),
      '-threads',
      '5',
      '-speed',
      vp8 ? '3' : '4',
      '-g',
      String(fps * 2),
      join(dir, 'clip.webm'),
    );
    ff(
      '-i',
      join(dir, Math.round(frames * (timing.finish + 0.035)) + '.jpg'),
      '-vf',
      'scale=640:360',
      '-q:v',
      '3',
      join(dir, 'poster.jpg'),
    );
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
