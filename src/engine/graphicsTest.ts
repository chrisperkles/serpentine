import type { Quality } from './Engine.ts';

export const presets = [
  { name: 'Beautiful', quality: 'high', fastFxaa: false },
  { name: 'Balanced', quality: 'medium', fastFxaa: false },
  { name: 'Fast', quality: 'low', fastFxaa: false },
  { name: 'Fast with FXAA', quality: 'low', fastFxaa: true },
] as const satisfies readonly { name: string; quality: Quality; fastFxaa: boolean }[];

export function measure(preset: typeof presets[number], intervals: number[]) {
  const fps = 1000 * intervals.length / intervals.reduce((sum, ms) => sum + ms, 0);
  // Allow half a frame for timing jitter. A missed refresh at the target rate still counts.
  const late = (target: number) => intervals.filter(ms => ms > 1500 / target).length / intervals.length;
  return { ...preset, fps, late60: late(60), late30: late(30) };
}

export type Result = ReturnType<typeof measure>;

export function recommend(results: Result[]) {
  // Try the most detailed preset first. Allow 5% headroom for refresh rate drift and occasional stalls.
  for (const frameRate of [60, 30] as const) {
    const best = results.find(r => r.fps >= frameRate * 0.95 && (frameRate === 60 ? r.late60 : r.late30) <= 0.05);
    if (best) return { best, frameRate, steady: true };
  }
  const best = results.reduce((a, b) => a.fps >= b.fps ? a : b);
  return { best, frameRate: 30 as const, steady: false };
}
