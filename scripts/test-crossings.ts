// A route that meets its own road again has one height there (src/geo/crossings.ts).
import assert from 'node:assert/strict';
import { levelPasses } from '../src/geo/crossings.ts';

const step = 4;
type P = [number, number];
const line = (from: P, to: P): P[] => {
  const len = Math.hypot(to[0] - from[0], to[1] - from[1]);
  return Array.from({ length: Math.round(len / step) }, (_, k) => [from[0] + ((to[0] - from[0]) * k * step) / len, from[1] + ((to[1] - from[1]) * k * step) / len]);
};
const path = (...corners: P[]) => {
  const p = corners.slice(1).flatMap((c, k) => line(corners[k], c)).concat([corners[corners.length - 1]]);
  return { n: p.length, x: Float32Array.from(p, (q) => q[0]), z: Float32Array.from(p, (q) => q[1]) };
};
const steepest = (e: Float32Array, from = 1, to = e.length) => { let m = 0; for (let i = from; i < to; i++) m = Math.max(m, Math.abs(e[i] - e[i - 1]) / step); return m; };

// 1. a crossing: east, round a block, then north across the first leg at x = 200
{
  const { x, z, n } = path([0, 0], [400, 0], [400, 200], [200, 200], [200, -200]);
  const a = 50, b = n - 1 - 50; // both at (200, 0)
  const profile = (diff: number) => Float32Array.from({ length: n }, (_, i) => (i > 125 ? 100 + diff : 100));
  const e = profile(1.2), was = e.slice();
  levelPasses(x, z, e, step, false, () => false);
  assert.ok(Math.abs(e[a] - 100.6) < 0.02 && Math.abs(e[b] - 100.6) < 0.02, `halfway: ${e[a]} ${e[b]}`);
  for (let i = 0; i < n; i++) if (Math.abs(i - a) > 16 && Math.abs(i - b) > 16) assert.equal(e[i], was[i], 'nothing else moves');
  assert.ok(steepest(e, 1, 120) < 0.03 && steepest(e, 130) < 0.03, 'no kink');
  // one road over the other, and a crossing on a bridge, stay as they are
  for (const [diff, skip] of [[6, () => false], [1.2, (s: number) => s > 180 && s < 220]] as const) {
    const f = profile(diff), before = f.slice();
    levelPasses(x, z, f, step, false, skip);
    assert.deepEqual(f, before);
  }
}

// 2. out and back on one road, leaving it at x = 200: the passes agree along the whole shared stretch and where they part
{
  const { x, z, n } = path([0, 0], [600, 0], [600, 100], [500, 100], [500, 0], [200, 0], [200, 300]);
  const e = Float32Array.from({ length: n }, (_, i) => (i > 200 ? 101.3 : 100));
  levelPasses(x, z, e, step, false, () => false);
  for (let i = 0; i < n; i++) for (let j = i + 20; j < n; j++) {
    if (Math.hypot(x[i] - x[j], z[i] - z[j]) < 1) assert.ok(Math.abs(e[i] - e[j]) < 0.05, `${i * step} and ${j * step} m: ${e[i]} ${e[j]}`);
  }
  assert.ok(steepest(e, 205) < 0.04, 'no kink after they part');
}

// 3. a loop whose passes meet near its start stays closed
{
  const { x, z, n } = path([0, 0], [300, 0], [300, 200], [20, 200], [20, -100], [-100, -100], [-100, 0], [0, 0]);
  const e = Float32Array.from({ length: n }, (_, i) => 100 + Math.sin((i / (n - 1)) * Math.PI * 2));
  levelPasses(x, z, e, step, true, () => false);
  assert.ok(e.every(Number.isFinite) && Math.abs(e[0] - e[n - 1]) < 1e-3 && Math.abs(e[1] - e[0]) < 0.12 && Math.abs(e[n - 2] - e[0]) < 0.12, `${[e[n - 2], e[0], e[1]]}`);
}
console.log('ok - crossings and shared roads: both passes at one height, nothing else moves');
