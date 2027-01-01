import assert from 'node:assert/strict';
import { Texture, TextureLoader } from 'three';
import { treeAtlas, treeAtlasReady } from '../src/engine/treeModels.ts';
import { benchmark, presets } from '../src/engine/graphicsTest.ts';

const frames = (fps: number) => Array<number>(100).fill(1000 / fps);
const fast = await benchmark(async () => frames(60));
assert.equal(fast.results.length, 1);
assert.equal(fast.best.name, 'Beautiful');
assert.equal(fast.best.frameRate, 60);

const uneven = frames(65).fill(33, 0, 10);
const mixed = await benchmark(async p => p.quality === 'high' ? uneven : frames(60));
assert.ok(mixed.results[0].fps > 57);
assert.equal(mixed.results[0].late, 0.1);
assert.equal(mixed.best.name, 'Balanced');

const fallback = await benchmark(async (_, target) => frames(target === 60 ? 52 : 30));
assert.deepEqual(fallback.results.map(r => r.name), [...presets.map(p => p.name), 'Beautiful']);
assert.equal(fallback.best.frameRate, 30);
assert.equal(fallback.best.steady, true);

// Engine skips refreshes until the cap's interval minus 2 ms. On a 75 Hz display
// the 60 cap delivers 37.5 fps, but the 30 cap delivers only 25.
const display = await benchmark(async (_, target) => {
  const tick = 1000 / 75;
  const refreshes = Math.ceil((1000 / target - 2) / tick);
  return Array<number>(100).fill(refreshes * tick);
});
assert.equal(display.results.length, 8);
assert.equal(display.results[4].fps, 25);
assert.equal(display.best.steady, false);
assert.equal(display.best.frameRate, 60);

const slow = await benchmark(async p => frames(p.fastFxaa ? 24 : 20));
assert.equal(slow.best.steady, false);
assert.equal(slow.best.fastFxaa, true);
assert.equal(slow.best.frameRate, 30);

// Ground cover requests the texture synchronously. The benchmark must wait for the
// same download and be able to retry it without reloading the app.
const original = TextureLoader.prototype.load;
try {
  const atlas = '/test-foliage.png';
  let attempts = 0;
  TextureLoader.prototype.load = (_url, onLoad, _progress, onError) => {
    const texture = new Texture<HTMLImageElement>();
    const attempt = ++attempts;
    queueMicrotask(() => attempt === 1 ? onError?.(new Error('Unavailable')) : onLoad?.(texture));
    return texture;
  };
  const first = treeAtlas(atlas);
  const pending = treeAtlasReady(atlas);
  assert.equal(treeAtlas(atlas), first);
  await assert.rejects(pending, /Unavailable/);
  const retry = treeAtlas(atlas);
  assert.notEqual(retry, first);
  assert.equal(await treeAtlasReady(atlas), retry);
  assert.equal(attempts, 2);
} finally {
  TextureLoader.prototype.load = original;
}
