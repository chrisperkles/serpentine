// How loud the ride sounds are in typical moments, without ears: renders src/audio offline in a headless Chromium.
//   node scripts/audio-levels.mjs [seconds] [--wav=<folder>]
// CHROME_PATH=<binary> takes another Chromium. Loudness is what is left after listening; this only finds what is far off.
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { stripTypeScriptTypes } from 'node:module';
import { chromium } from 'playwright';

const args = process.argv.slice(2);
const seconds = Number(args.find((a) => /^\d+$/.test(a)) ?? 30);
const wav = args.find((a) => a.startsWith('--wav='))?.slice(6);

const alps = { cowbells: true, goatBells: false, gulls: false, pines: false, river: false };
const none = { ...alps, cowbells: false };
const base = { speed: 0, power: 0, cadence: 0, grade: 0, altitude: 500, forest: 0.1, urban: 0, sea: 0, lake: 0, water: { x: 1, z: 0 }, place: alps, descending: false };
const climb = { speed: 3.1, power: 240, cadence: 75, grade: 8 };
const flat = { speed: 7, power: 140, cadence: 80 };
// riding north; a car comes the other way at 14 m/s and passes in the middle of the recording
const passing = (kind, v = 14) => ({ kind, v });
const MOMENTS = {
  'climb 11 km/h, forest': { ...base, ...climb, altitude: 900, forest: 0.7 },
  'climb 11 km/h, high meadow': { ...base, ...climb, altitude: 1900, forest: 0.05, herd: true },
  'climb, a car comes down': { ...base, ...climb, altitude: 900, forest: 0.3, pass: passing('car') },
  'climb, a motorbike comes down': { ...base, ...climb, altitude: 900, forest: 0.3, pass: passing('moto', 20) },
  'climb, a coach comes down': { ...base, ...climb, altitude: 900, forest: 0.3, pass: passing('bus', 9) },
  'street, a tram passes': { ...base, ...flat, altitude: 170, urban: 0.9, place: none, pass: passing('tram', 8) },
  'climb, in a tunnel': { ...base, ...climb, altitude: 2200, tunnel: true },
  'flat 32 km/h': { ...base, speed: 8.9, power: 190, cadence: 88 },
  'city 25 km/h': { ...base, ...flat, altitude: 20, urban: 0.9, place: none },
  'beach 25 km/h': { ...base, ...flat, altitude: 5, urban: 0.5, sea: 0.5, place: none },
  'lake shore 25 km/h': { ...base, ...flat, forest: 0.3, lake: 0.4 },
  'descent 58 km/h, coasting': { ...base, speed: 16, grade: -8, altitude: 900, forest: 0.4, descending: true },
  'standing, high meadow': { ...base, altitude: 1900, herd: true },
  'standing, forest': { ...base, altitude: 900, forest: 0.8 },
};

const browser = await chromium.launch(process.env.CHROME_PATH ? { executablePath: process.env.CHROME_PATH } : {});
const page = await browser.newPage();
await page.route('http://audio.test/**', (r) => {
  const { pathname } = new URL(r.request().url());
  if (!pathname.endsWith('.ts')) return r.fulfill({ contentType: 'text/html', body: '<!doctype html>' });
  return r.fulfill({ contentType: 'text/javascript', body: stripTypeScriptTypes(readFileSync(new URL(`../src/audio${pathname}`, import.meta.url), 'utf8')) });
});
await page.goto('http://audio.test/');

const render = (page, name, m, seconds, wav) =>
  page.evaluate(
    async ([m, seconds, wav]) => {
      const { RideAudio } = await import('/RideAudio.ts');
      const sr = 44100;
      const ctx = new OfflineAudioContext(2, sr * seconds, sr);
      // update() waits for a running context, and an offline one is suspended whenever it can be touched
      Object.defineProperty(ctx, 'state', { get: () => 'running' });
      const a = new RideAudio();
      a.ctx = ctx;
      a.build(ctx);
      const car = {};
      const step = 0.06;
      const hear = (t) => () => ({
        listener: { x: 0, y: 0, z: 0, fx: 0, fz: -1 },
        tunnel: !!m.tunnel,
        grazers: m.herd ? [40, 60, 75, 90].map((x, id) => ({ kind: 'cow', id, x, y: m.altitude, z: -20 + id * 12 })) : [],
        sources: m.pass ? [{ key: car, kind: m.pass.kind, x: -3.4, y: 0, z: (t - seconds / 2) * (m.pass.v + m.speed), speed: m.pass.v }] : [],
      });
      for (let t = step; t < seconds; t += step) void ctx.suspend(t).then(() => (a.update(step, m, hear(t)), ctx.resume()));
      const buf = await ctx.startRendering();
      const [l, r] = [buf.getChannelData(0), buf.getChannelData(1)];
      const db = (x) => 20 * Math.log10(x + 1e-9);
      const win = Math.floor(sr * 0.4), levels = [];
      let peak = 0;
      for (let i = sr * 3; i + win < l.length; i += win) {
        let e = 0;
        for (let k = i; k < i + win; k++) {
          e += (l[k] * l[k] + r[k] * r[k]) / 2;
          peak = Math.max(peak, Math.abs(l[k]), Math.abs(r[k]));
        }
        levels.push(db(Math.sqrt(e / win)));
      }
      levels.sort((x, y) => x - y);
      let pcm = null;
      if (wav) {
        const out = new Int16Array(l.length * 2);
        for (let i = 0; i < l.length; i++) {
          out[i * 2] = Math.max(-1, Math.min(1, l[i])) * 32767;
          out[i * 2 + 1] = Math.max(-1, Math.min(1, r[i])) * 32767;
        }
        let s = '';
        const bytes = new Uint8Array(out.buffer);
        for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
        pcm = btoa(s);
      }
      return { quiet: levels[Math.floor(levels.length * 0.1)], middle: levels[levels.length >> 1], loud: levels.at(-1), peak: db(peak), pcm };
    },
    [m, seconds, !!wav],
  ).then((r) => {
    if (wav) {
      const data = Buffer.from(r.pcm, 'base64'), head = Buffer.alloc(44);
      head.write('RIFF', 0); head.writeUInt32LE(36 + data.length, 4); head.write('WAVEfmt ', 8); head.writeUInt32LE(16, 16);
      head.writeUInt16LE(1, 20); head.writeUInt16LE(2, 22); head.writeUInt32LE(44100, 24); head.writeUInt32LE(44100 * 4, 28);
      head.writeUInt16LE(4, 32); head.writeUInt16LE(16, 34); head.write('data', 36); head.writeUInt32LE(data.length, 40);
      mkdirSync(wav, { recursive: true });
      writeFileSync(join(wav, `${name.replace(/[^a-z0-9]+/gi, '-')}.wav`), Buffer.concat([head, data]));
    }
    return r;
  });

console.log('dBFS at 60 % volume'.padEnd(34), 'quiet middle   loud   peak');
const rendered = await Promise.all(Object.entries(MOMENTS).map(async ([name, m]) => [name, await render(page, name, m, seconds, wav)]));
for (const [name, r] of rendered) {
  console.log(name.padEnd(34), [r.quiet, r.middle, r.loud, r.peak].map((x) => x.toFixed(1).padStart(6)).join(' '));
}
await browser.close();
