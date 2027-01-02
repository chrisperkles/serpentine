import assert from 'node:assert/strict';
import { Texture, TextureLoader } from 'three';
import { treeAtlas, treeAtlasReady } from '../src/engine/treeModels.ts';
import { FrameLimit } from '../src/engine/frameLimit.ts';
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

// Three seconds of a screen under the frame rate limit, after one to settle. `work` is how long a frame keeps the
// computer busy: it gets no refresh in that time.
const screen = (hz: number, limit: number, work = 5) => {
  const pace = new FrameLimit();
  const tick = 1000 / hz;
  const gaps: number[] = [];
  let drawn = 0;
  for (let i = 1; i <= 4 * hz; i++) {
    const now = 1000 + i * tick;
    if (now < drawn + work || !pace.due(now, limit)) continue;
    if (i > hz) gaps.push(now - drawn);
    drawn = now;
  }
  return gaps;
};
const fps = (gaps: number[]) => 1000 * gaps.length / gaps.reduce((sum, ms) => sum + ms, 0);

// Whole fractions of the screen's rate stay perfectly even, also when the screen is a little off its round number
for (const [hz, limit, step] of [[60, 60, 1], [59.94, 60, 1], [60.05, 60, 1], [120, 60, 2], [119.88, 60, 2], [240, 60, 4],
  [60, 30, 2], [90, 30, 3], [120, 30, 4], [120, 120, 1]]) {
  for (const ms of screen(hz, limit)) assert.ok(Math.abs(ms - step * 1000 / hz) < 0.01, `${limit} fps at ${hz} Hz: ${ms} ms`);
}
// Every other screen gets the frame rate it was promised, give or take 4 %, and no wait as long as one refresh more
for (const hz of [72, 75, 90, 100, 144, 165]) {
  for (const limit of [60, 30]) {
    const gaps = screen(hz, limit);
    assert.ok(Math.abs(fps(gaps) / limit - 1) < 0.04, `${limit} fps at ${hz} Hz: ${fps(gaps).toFixed(1)}`);
    assert.ok(Math.max(...gaps) < 1000 / limit + 1000 / hz, `${limit} fps at ${hz} Hz: a gap of ${Math.max(...gaps)} ms`);
  }
  const quick = await benchmark(async (_, target) => screen(hz, target));
  assert.deepEqual([quick.best.name, quick.best.frameRate, quick.results.length], ['Beautiful', 60, 1], `${hz} Hz`);
  const weak = await benchmark(async (_, target) => screen(hz, target, 25));
  assert.deepEqual([weak.best.name, weak.best.frameRate, weak.best.steady], ['Beautiful', 30, true], `${hz} Hz, slow`);
}
// A frame that came late is not made up for by hurrying the next one
{
  const pace = new FrameLimit();
  const due = (refresh: number) => pace.due(1000 + refresh * 1000 / 120, 60);
  for (let i = 0; i < 60; i++) due(i);
  assert.deepEqual([60, 63, 64, 65].map(due), [true, true, false, true]);
}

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
