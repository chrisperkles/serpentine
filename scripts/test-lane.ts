// The drawn bike moves at the pace of the ride, also in the tightest bends (src/geo/lane.ts).
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { lanePoint } from '../src/geo/lane.ts';
import { buildRoute, pointAt, type RouteData } from '../src/geo/route.ts';

const dir = new URL('../public/', import.meta.url);
globalThis.fetch = (async (url: string | URL | Request) => {
  try {
    return new Response(readFileSync(new URL('.' + String(url).replace(/^https?:\/\/[^/]+/, ''), dir)));
  } catch {
    return new Response('', { status: 404 });
  }
}) as typeof fetch;

const files = readdirSync(new URL('routes/', dir)).filter((f) => f.endsWith('.json') && f !== 'index.json');
for (const file of files) {
  const route = await buildRoute(JSON.parse(readFileSync(new URL(`routes/${file}`, dir), 'utf8')) as RouteData);
  for (const way of [1, -1] as const) {
    for (const lateral of [1.7, 0.6, -1.7]) {
      // metres drawn over 2 m of riding, which is what the eye sees at 30 km/h in a quarter of a second
      const at: { x: number; z: number }[] = [];
      let slow = { share: 1, s: 0 }, fast = { share: 1, s: 0 }, off = 0;
      for (let s = 0; s < route.length; s += 0.5) {
        const p = lanePoint(route, s, way, lateral);
        const c = pointAt(route, s);
        off = Math.max(off, Math.hypot(p.x - c.x, p.z - c.z));
        const i = at.push({ x: p.x, z: p.z }) - 1;
        // an open road starts and ends where the ride does, so there is nothing to spread a bend over
        if (i < 4 || (!route.loop && (s < 40 || s > route.length - 40))) continue;
        let drawn = 0;
        for (let k = i - 3; k <= i; k++) drawn += Math.hypot(at[k].x - at[k - 1].x, at[k].z - at[k - 1].z);
        if (drawn / 2 < slow.share) slow = { share: drawn / 2, s };
        if (drawn / 2 > fast.share) fast = { share: drawn / 2, s };
      }
      const where = `${route.id}, ${lateral} m, way ${way}`;
      if (process.argv.includes('-v')) console.log(where, slow, fast, off.toFixed(1));
      assert.ok(slow.share > 0.5, `${where}: at ${slow.s} m the bike is drawn at ${Math.round(slow.share * 100)} % of its speed`);
      assert.ok(fast.share < 1.1, `${where}: at ${fast.s} m the bike is drawn at ${Math.round(fast.share * 100)} % of its speed`);
      assert.ok(off < 12, `${where}: drawn ${off.toFixed(1)} m from where it rides`);
    }
  }
  if (route.loop) {
    const a = lanePoint(route, route.length - 0.01, 1, 1.7), b = lanePoint(route, 0.01, 1, 1.7);
    assert.ok(Math.hypot(a.x - b.x, a.z - b.z) < 0.5, `${route.id}: a jump at the finish`);
  }
}
console.log(`lane: ${files.length} routes ok`);
