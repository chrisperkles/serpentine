import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
// @ts-expect-error plain JavaScript, as Vercel runs it
import { dmgUrl } from '../site/api/download.js';
// @ts-expect-error plain JavaScript, as Vercel runs it
import { POST, signups } from '../site/api/notify.js';
// @ts-expect-error plain JavaScript, as Vercel runs it
import middleware from '../site/middleware.js';
// @ts-expect-error plain JavaScript, as the build runs it
import { minutes, toHtml, toMarkdown } from '../site/text.mjs';
import { DEFAULT_PHYSICS, steadySpeed } from '../src/sim/physics.ts';

// 1. /download names the newest .dmg, and gives up on anything that isn't a release tag
{
  const base = 'https://github.com/chrisperkles/serpentine/releases';
  assert.equal(dmgUrl(`${base}/tag/v1.2.0`), `${base}/download/v1.2.0/Serpentine-1.2.0.dmg`);
  assert.equal(dmgUrl(base), null);
  assert.equal(dmgUrl(null), null);
}

// 2. a sign-up is one file per device, the same one when somebody signs up twice
{
  const day = new Date('2026-12-28T12:00:00Z');
  const two = signups({ email: ' Rider@Example.com ', devices: ['windows', 'ios', 'toaster'] }, day);
  assert.deepEqual(two.map((f: { path: string }) => f.path.split('/').slice(0, 2)), [['signups', 'ios'], ['signups', 'windows']]);
  assert.deepEqual(JSON.parse(two[0].data), { email: 'rider@example.com', date: '2026-12-28' });
  assert.equal(signups({ email: 'rider@example.com', devices: ['ios'] }, day)[0].path, two[0].path);
}

// 3. nothing is kept from a request that isn't a sign-up
{
  for (const body of [null, {}, { email: 'rider@example.com', devices: [] }, { email: 'rider', devices: ['ios'] }, { email: 'a@b.c, d@e.fg', devices: ['ios'] }, { email: `${'a'.repeat(250)}@example.com`, devices: ['ios'] }]) {
    assert.equal(signups(body), null);
  }
  const send = (body: string) => POST(new Request('http://localhost/api/notify', { method: 'POST', body }));
  assert.equal((await send('no json')).status, 400);
  assert.equal((await send(`{"email":"${'a'.repeat(3000)}"}`)).status, 400);
  // a filled trap field: a friendly answer, and it never reaches the storage (which would fail here)
  assert.equal((await send('{"email":"rider@example.com","devices":["ios"],"website":"x"}')).status, 200);
}

// 4. the opening film: every shot can be recorded and has a caption, and the film is as long as the captions think
{
  const root = new URL('..', import.meta.url);
  const json = (path: string) => JSON.parse(readFileSync(new URL(path, root), 'utf8'));
  const scenes = json('site/scenes.json');
  assert.equal(new Set(scenes.map((s: { id: string }) => s.id)).size, scenes.length, 'every shot has its own id');
  for (const s of scenes) {
    const length = json(`public/routes/${s.road}.json`).lengthKm * 1000;
    assert.ok(s.place && s.camera && s.speed > 0, `scene ${s.id}`);
    assert.ok(s.km > 0 && s.km * 1000 + s.speed * s.for < length, `scene ${s.id} stays on its road`);
    // a whole number of frames, or the captions drift away from the film
    assert.ok(s.for >= 1.8 && s.for <= 3 && Math.abs(s.for * 30 - Math.round(s.for * 30)) < 1e-6, `scene ${s.id} lasts ${s.for} s`);
  }
  const seconds = scenes.reduce((sum: number, s: { for: number }) => sum + s.for, 0);
  for (const film of ['hero-av1.mp4', 'hero.mp4']) {
    const file = readFileSync(new URL(`site/src/${film}`, root));
    const mvhd = file.indexOf('mvhd') + 4; // version 0: flags, created, changed, then ticks per second and the duration
    assert.ok(Math.abs(file.readUInt32BE(mvhd + 16) / file.readUInt32BE(mvhd + 12) - seconds) < 0.05, `${film} is as long as its scenes`);
    assert.ok(file.length <= 6e6, `${film} is at most 6 MB`);
  }
  // the coffee button leads to Stripe's own payment page and nowhere else
  const coffee = json('site/vercel.json').redirects.find((r: { source: string }) => r.source === '/coffee');
  assert.match(coffee.destination, /^https:\/\/buy\.stripe\.com\/\w+$/);
  // links in the answers are complete addresses or start at the root: the texts are also shown away from the site
  for (const f of json('site/faq.json')) for (const [, link] of f.a.matchAll(/\]\(([^)]*)\)/g)) assert.match(link, /^(https:\/\/|\/)/, f.q);
}

// 5. agents that ask for Markdown get it, browsers get the page
{
  const real = globalThis.fetch;
  globalThis.fetch = (async (at: string) => (at.endsWith('/index.md') || at.endsWith('/roads/rio.md') ? new Response(`copy of ${at}`) : new Response('', { status: 404 }))) as typeof fetch;
  const ask = (path: string, accept: string) => middleware(new Request(`https://site.test${path}`, { headers: { accept } }));
  for (const accept of ['text/html,application/xhtml+xml,*/*;q=0.8', '*/*', 'text/html, text/markdown;q=0.5', 'text/markdown;q=0']) assert.equal(await ask('/', accept), undefined, accept);
  for (const path of ['/', '/roads/rio', '/roads/rio/']) {
    const res = await ask(path, 'text/markdown, text/html;q=0.8');
    assert.deepEqual([res.status, res.headers.get('content-type'), res.headers.get('vary')], [200, 'text/markdown; charset=utf-8', 'Accept'], path);
  }
  const lost = await ask('/nowhere', 'text/markdown');
  assert.equal(lost.status, 404);
  assert.match(await lost.text(), /llms\.txt/);
  globalThis.fetch = real;
}

// 6. the longer texts: times on the climbs match the app's own physics, tables survive as HTML and Markdown
{
  const ramp = { from: 0, to: 1000, low: 500, high: 580, grade: 8 };
  const speed = steadySpeed(250, 8, 540, { ...DEFAULT_PHYSICS, mass: 83 });
  assert.ok(Math.abs(minutes([ramp], 250, 83) - 1000 / speed / 60) < 0.02);
  const table = '| A | B |\n| 1 | [x](/y) |';
  assert.match(toHtml(table), /<th scope="col">A<\/th>.*<a href="\/y">x<\/a>/);
  assert.equal(toMarkdown(table), '| A | B |\n| --- | --- |\n| 1 | [x](/y) |');
  assert.equal(toHtml('a < b'), '<p>a &lt; b</p>');
}

console.log('site: ok');
