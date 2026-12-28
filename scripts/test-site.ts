import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
// @ts-expect-error plain JavaScript, as Vercel runs it
import { dmgUrl } from '../site/api/download.js';
// @ts-expect-error plain JavaScript, as Vercel runs it
import { POST, signups } from '../site/api/notify.js';
// @ts-expect-error plain JavaScript, as Vercel runs it
import middleware from '../site/middleware.js';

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

// 4. the opening film only uses clips that exist (each is 8 s long)
{
  const root = new URL('..', import.meta.url);
  const json = (path: string) => JSON.parse(readFileSync(new URL(path, root), 'utf8'));
  const clip = (id: string) => existsSync(new URL(`public/previews/road/${id}.webm`, root));
  for (const s of json('site/scenes.json')) assert.ok(clip(s.road) && s.place && s.at + s.for <= 8, `scene ${s.road}`);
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

console.log('site: ok');
