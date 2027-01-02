// Junk heights in elevation tiles are filled in, real ground stays as it is (sanitize in src/geo/elevation.ts).
import assert from 'node:assert/strict';
import { DEM_SIZE as N, sanitize } from '../src/geo/elevation.ts';

const Z = 15, Y = 11500; // about 47° north, 3 m pixels: the limit is 150 m
const tile = (f: (r: number, c: number) => number) => Float32Array.from({ length: N * N }, (_, i) => f(Math.floor(i / N), i % N));
const hills = (r: number, c: number) => 800 + 60 * Math.sin(r / 20) + 40 * Math.cos(c / 15);
const clean = (d: Float32Array) => { const out = d.slice(); sanitize(out, Z, Y); return out; };

// 1. ordinary ground, a 120 m cliff and missing data stay exactly as they are
{
  const d = tile((r, c) => (c > 200 && r > 200 ? NaN : hills(r, c) + (c > 100 ? 120 : 0)));
  assert.deepEqual(clean(d), d);
}

// 2. needles go, inside the tile, on its edge and in its corner; the ground around them stays
{
  const spots = [[100, 100], [0, 50], [255, 255], [60, 0], [180, 181]];
  const ground = tile(hills), d = ground.slice();
  spots.forEach(([r, c], k) => { d[r * N + c] += k % 2 ? 400 : -400; });
  d[30 * N + 30] = -31000;
  d[30 * N + 31] = 9500;
  const out = clean(d);
  for (let i = 0; i < out.length; i++) {
    if (d[i] === ground[i]) assert.equal(out[i], ground[i], `pixel ${i} moved`);
    else assert.ok(Math.abs(out[i] - ground[i]) < 15, `needle at ${i}: ${out[i]} instead of ${ground[i]}`);
  }
}

// 3. a tile of nothing but junk is sea
assert.ok(clean(tile(() => -31000)).every((v) => v === 0));

console.log('elevation: junk heights filled, cliffs and gaps untouched');
