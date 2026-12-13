// Overview film of a route: a list of short shots, each at its own distance, camera and time of day.
//   PORT=5331 node scripts/overview.mjs --route=<id> --plan=scripts/overview-plans/<id>.json
//        [--out=shots/<route>/overview.mp4] [--port=5331] [--labels] [--test] [--keep-frames] [--plain-cuts]
// Plan: { "title": "...", "shots": [ { "at": 300, "cam": "chase", "seconds": 5, "time": "golden", "label": "The Mall", "speed": 32 } ] }
//   at       metres along the route where the shot starts; the rider rides on at `speed` km/h (default 32)
//   cam      chase | drone | side | first   (the app's own rig)
//            heli | ahead                   (the app's cinematic shots, rebuilt here: the rig only reaches them in the 13 s cycle)
//            orbit                          (slow quarter turn around the rider, r 60 m, 34 m up (park trees reach ~20 m and hid the rider at 25 m))
//            rise                           (low chase that cranes to 60 m while looking ahead along the route)
//   time     morning | noon | golden | inversion | dusk   (default golden; see TIMES in src/engine/atmosphere.ts)
//   label    caption, burnt in only with --labels, as "label · km 0.3" (ffmpeg here has no drawtext: the caption is drawn
//            with PIL from the geo python and overlaid)
// --test renders only the middle frame of each shot plus the sheet. Output: shots/<route>/overview.mp4,
// overview-sheet.jpg (middle frame of every shot). 1920x1080, 30 fps, H.264 crf 18, 0.3 s cross-fades.
// The engine is paused and stepped with engine.frame(1/30). The rider is moved at run time: the app's per-frame hook
// (which copies the session position onto the engine) is wrapped so that it writes our own position afterwards.
// Do not edit src/ while this runs: HMR reloads the page.
import { mkdirSync, rmSync, readFileSync, writeFileSync, existsSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { chromium } from 'playwright';

const argv = process.argv.slice(2);
const flag = (k, d) => argv.find((a) => a.startsWith(`--${k}=`))?.slice(k.length + 3) ?? d;
const has = (k) => argv.includes(`--${k}`);
const route = flag('route');
const planFile = flag('plan');
if (!route || !planFile) { console.error('usage: node scripts/overview.mjs --route=<id> --plan=<file.json> [--out=...] [--port=n] [--labels] [--test] [--keep-frames]'); process.exit(1); }
const port = flag('port', process.env.PORT ?? '5199');
const out = flag('out', `shots/${route}/overview.mp4`);
const test = has('test');
const labels = has('labels');
const FPS = 30, W = 1920, H = 1080, FADE = 0.3, SETTLE = 3, TILE_TIMEOUT = 60000;
const PY = '/private/tmp/claude-501/s/471270988893/scratchpad/geo/bin/python';
const plan = JSON.parse(readFileSync(planFile, 'utf8'));
const shots = plan.shots.map((s) => ({ cam: 'chase', seconds: 5, time: 'golden', speed: 32, ...s }));
const base = `shots/${route}`;
const dir = `${base}/overview-frames`;
rmSync(dir, { recursive: true, force: true });
mkdirSync(dir, { recursive: true });
mkdirSync(out.includes('/') ? out.slice(0, out.lastIndexOf('/')) : '.', { recursive: true });

const browser = await chromium.launch({ channel: 'chrome', headless: true, args: ['--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist'] });
const page = await browser.newPage({ viewport: { width: W, height: H }, deviceScaleFactor: 1 });
await page.addInitScript(() => { navigator.getBattery = () => Promise.resolve({ charging: true, level: 1, addEventListener() {}, removeEventListener() {} }); });
page.on('pageerror', (e) => console.log('[pageerror]', e.message));
await page.goto(`http://localhost:${port}/?ride=${route}&sim=1&at=${shots[0].at}&cam=chase&time=${shots[0].time}&nobt=1`);
await page.waitForFunction(() => window.__ready || window.__error, null, { timeout: 180000, polling: 500 });
await page.evaluate(() => window.__session?.state.status === 'riding' && window.__session.togglePause());
await page.keyboard.press('h');
await page.addStyleTag({ content: '.app > :not(canvas) { visibility: hidden !important; }' });
await page.waitForTimeout(5000);

// Everything the shots need lives in the page: route sampling, camera functions, the rider hook.
await page.evaluate(() => {
  const e = window.engine;
  const R = e.world.route;
  const lerp = (a, b, t) => a + (b - a) * t;
  const ease = (t) => t * t * (3 - 2 * t);
  const wrap = (s) => (R.loop ? ((s % R.length) + R.length) % R.length : Math.min(Math.max(s, 0), R.length));
  const at = (s0) => {
    const s = wrap(s0);
    const f = Math.min(Math.max(s / R.step, 0), R.n - 1.001);
    const i = Math.floor(f), t = f - i;
    let dh = R.heading[i + 1] - R.heading[i];
    dh = Math.atan2(Math.sin(dh), Math.cos(dh));
    return { x: lerp(R.x[i], R.x[i + 1], t), z: lerp(R.z[i], R.z[i + 1], t), y: lerp(R.ele[i], R.ele[i + 1], t), h: R.heading[i] + dh * t };
  };
  const ground = (x, z, fallback) => {
    const g = e.world.terrain.heightAt(x, z);
    return Number.isFinite(g) ? g : fallback;
  };
  // pos/look as functions of (rider point p, rider s, u 0..1, seconds t)
  const CAMS = {
    orbit: (p, s, u) => {
      const a = p.h + Math.PI / 2 + u * (Math.PI / 2); // from straight behind round to the rider's left: a quarter turn (right = angle h)
      const rid = e.world.rider.position;
      return { pos: [rid.x + Math.cos(a) * 60, p.y + 34, rid.z + Math.sin(a) * 60], look: [rid.x, p.y + 1.5, rid.z], clear: 6 };
    },
    rise: (p, s, u) => {
      const k = ease(u);
      const b = at(s - lerp(8, 70, k));
      const ahead = at(s + lerp(25, 260, k));
      const side = lerp(0, 18, k);
      return {
        pos: [b.x + Math.cos(p.h) * side, b.y + lerp(2.4, 60, k ** 1.2), b.z + Math.sin(p.h) * side],
        look: [ahead.x, ahead.y + lerp(1.2, 4, k), ahead.z],
        clear: 3,
      };
    },
    heli: (p, s, u) => {
      const a = 1.3 + u * 0.7;
      const rid = e.world.rider.position;
      return { pos: [rid.x + Math.cos(a) * 42, p.y + 24, rid.z + Math.sin(a) * 42], look: [rid.x, p.y + 1, rid.z], clear: 4 };
    },
    ahead: (p, s) => {
      const f = at(s + 9);
      const rid = e.world.rider.position;
      return { pos: [f.x - Math.sin(f.h) * 0 + Math.cos(f.h) * -1.2, f.y + 1.1, f.z + Math.sin(f.h) * -1.2], look: [rid.x, p.y + 1.0, rid.z], clear: 1.3 };
    },
  };
  const RIG = { chase: 1, drone: 1, side: 1, first: 1 };
  const orig = e.onFrame;
  const st = { s: 0, v: 8.9, u: 0, t: 0, dur: 5, cam: 'chase' };
  e.setOnFrame((dt, live) => {
    orig?.(dt, live);
    e.riderS = st.s; e.riderDir = 1; e.riderSpeed = st.v; e.riderCadence = 88; e.riderEffort = 0.8;
  });
  e.cameraOverride = (cam) => {
    const f = CAMS[st.cam];
    if (!f) return;
    const p = at(st.s);
    const { pos, look, clear } = f(p, st.s, Math.min(1, Math.max(0, st.u)));
    const g = ground(pos[0], pos[2], p.y);
    cam.position.set(pos[0], Math.max(pos[1], g + clear, p.y + 1.3), pos[2]);
    cam.lookAt(look[0], look[1], look[2]);
  };
  window.__ov = {
    st,
    // t seconds into the shot (negative while settling); rider rides on from `from`
    setShot(sh) {
      st.cam = sh.cam; st.v = sh.speed / 3.6; st.from = sh.at; st.dur = sh.seconds;
      e.setTime(sh.time);
      e.setCameraMode(RIG[sh.cam] ? sh.cam : 'chase');
    },
    at(t) { st.t = t; st.s = st.from + st.v * t; st.u = t / st.dur; },
    step(dt) { e.frame(dt); },
    async tiles(timeout) {
      const t0 = performance.now();
      let zero = 0;
      while (performance.now() - t0 < timeout) {
        e.frame(0);
        zero = e.world.terrain.pendingNear === 0 ? zero + 1 : 0;
        if (zero >= 6) return { ok: true, ms: performance.now() - t0 };
        await new Promise((r) => setTimeout(r, 250));
      }
      return { ok: false, ms: timeout };
    },
    pending: () => e.world.terrain.pendingNear,
  };
  e.paused = true;
});

const fmt = (s) => s.toFixed(1);
const t0all = Date.now();
const mid = [];
const info = [];
for (let i = 0; i < shots.length; i++) {
  const sh = shots[i];
  const ts = Date.now();
  const n = Math.round(sh.seconds * FPS);
  await page.evaluate((s) => window.__ov.setShot(s), sh);
  // jump, wait for tiles with the camera already at the shot's start, then let people and cars settle
  await page.evaluate(([t]) => window.__ov.at(t), [-SETTLE]);
  await page.evaluate(() => { for (let k = 0; k < 4; k++) window.__ov.step(1 / 30); });
  let r = await page.evaluate((to) => window.__ov.tiles(to), TILE_TIMEOUT);
  if (!r.ok) console.log(`WARNING shot ${i + 1} "${sh.label ?? ''}" (at ${sh.at}): tiles still pending after ${TILE_TIMEOUT / 1000}s`);
  await page.evaluate(async (f) => {
    for (let k = 0; k < f; k++) { window.__ov.at(-3 + (k + 1) / 30); window.__ov.step(1 / 30); }
  }, SETTLE * FPS);
  r = await page.evaluate((to) => window.__ov.tiles(to), 20000);
  if (!r.ok) console.log(`WARNING shot ${i + 1} "${sh.label ?? ''}": tiles pending again after settling`);
  const pending = await page.evaluate(() => window.__ov.pending());
  const frames = test ? [Math.floor(n / 2)] : [...Array(n).keys()];
  let prev = 0;
  for (const f of frames) {
    // test mode: ride on to the middle without capturing
    await page.evaluate(([a, b]) => { for (let k = a; k < b; k++) { window.__ov.at(k / 30); window.__ov.step(1 / 30); } }, [prev, f]);
    prev = f;
    await page.evaluate(async (t) => {
      window.__ov.at(t);
      window.__ov.step(1 / 30);
      await new Promise((r) => requestAnimationFrame(() => r()));
    }, f / FPS);
    const file = test ? `${dir}/mid-${String(i).padStart(2, '0')}.png` : `${dir}/s${String(i).padStart(2, '0')}-${String(f).padStart(4, '0')}.jpg`;
    if (test) await page.screenshot({ path: file, type: 'png' });
    else await page.screenshot({ path: file, type: 'jpeg', quality: 93 });
    if (f === Math.floor(n / 2)) mid[i] = file;
  }
  const km = (sh.at / 1000).toFixed(1);
  info.push({ ...sh, km });
  console.log(`shot ${i + 1}/${shots.length} "${sh.label ?? sh.cam}" km ${km}  ${sh.seconds}s  ${sh.cam}/${sh.time}  pending at start ${pending}  ${fmt((Date.now() - ts) / 1000)}s`);
}
await browser.close();

// contact sheet: middle frame of every shot (test mode already wrote PNGs; for a full run extract them again as the JPEGs)
execFileSync(PY, ['-I', 'scripts/sheet.py', `${base}/overview-sheet.jpg`, ...mid], { stdio: 'inherit' });
if (test) {
  console.log(`wrote ${base}/overview-sheet.jpg  (${fmt((Date.now() - t0all) / 1000)}s)`);
  if (!has('keep-frames')) rmSync(dir, { recursive: true, force: true });
  process.exit(0);
}

// captions: drawtext is not in this ffmpeg, so each caption is a transparent PNG from PIL
const capFiles = [];
if (labels) {
  const script = `${dir}/cap.py`;
  writeFileSync(script, `import sys
from PIL import Image, ImageDraw, ImageFilter, ImageFont
text, out = sys.argv[1], sys.argv[2]
font = ImageFont.truetype('/System/Library/Fonts/Helvetica.ttc', 34)
im = Image.new('RGBA', (${W}, ${H}), (0, 0, 0, 0))
sh = Image.new('RGBA', (${W}, ${H}), (0, 0, 0, 0))
ImageDraw.Draw(sh).text((72, ${H} - 112), text, font=font, fill=(0, 0, 0, 200))
sh = sh.filter(ImageFilter.GaussianBlur(4))
im = Image.alpha_composite(im, sh)
ImageDraw.Draw(im).text((70, ${H} - 114), text, font=font, fill=(255, 255, 255, 255))
im.save(out)
`);
  info.forEach((s, i) => {
    if (!s.label) { capFiles[i] = null; return; }
    const f = `${dir}/cap-${i}.png`;
    execFileSync(PY, ['-I', script, `${s.label} · km ${s.km}`, f]);
    capFiles[i] = f;
  });
}

// cut: one input per shot (+ caption), cross-fade 0.3 s (plain concat with --plain-cuts)
const inputs = [];
const chains = [];
info.forEach((s, i) => {
  inputs.push('-framerate', String(FPS), '-i', `${dir}/s${String(i).padStart(2, '0')}-%04d.jpg`);
});
let idx = info.length;
info.forEach((s, i) => {
  if (capFiles[i]) {
    inputs.push('-loop', '1', '-framerate', String(FPS), '-t', String(s.seconds), '-i', capFiles[i]);
    // caption fades in after 0.4 s and out before the end
    chains.push(`[${idx}:v]format=rgba,fade=t=in:st=0.4:d=0.4:alpha=1,fade=t=out:st=${Math.max(0.8, s.seconds - 0.8)}:d=0.5:alpha=1[c${i}]`);
    chains.push(`[${i}:v]scale=in_range=pc:out_range=tv,format=yuv420p[b${i}];[b${i}][c${i}]overlay=0:0:format=auto,format=yuv420p[v${i}]`);
    idx++;
  } else chains.push(`[${i}:v]scale=in_range=pc:out_range=tv,format=yuv420p[v${i}]`);
});
let last = 'v0';
if (has('plain-cuts') || info.length === 1) {
  chains.push(`${info.map((_, i) => `[v${i}]`).join('')}concat=n=${info.length}:v=1:a=0[outv]`);
  last = 'outv';
} else {
  let acc = info[0].seconds;
  for (let i = 1; i < info.length; i++) {
    const offset = (acc - FADE).toFixed(3);
    chains.push(`[${last}][v${i}]xfade=transition=fade:duration=${FADE}:offset=${offset}[x${i}]`);
    last = `x${i}`;
    acc += info[i].seconds - FADE;
  }
}
execFileSync('ffmpeg', ['-y', '-loglevel', 'error', ...inputs, '-filter_complex', chains.join(';'), '-map', `[${last}]`, '-r', String(FPS),
  '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-crf', '18', '-preset', 'slow', '-movflags', '+faststart', out], { stdio: 'inherit' });
if (!has('keep-frames')) rmSync(dir, { recursive: true, force: true });
const total = (Date.now() - t0all) / 1000;
const filmS = info.reduce((a, s) => a + s.seconds, 0) - (has('plain-cuts') ? 0 : FADE * (info.length - 1));
console.log(`wrote ${out}  film ${filmS.toFixed(1)}s  render ${total.toFixed(0)}s  (${(total / filmS).toFixed(1)}s per film second)`);
