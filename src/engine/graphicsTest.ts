import type { Quality } from './Engine.ts';

export const presets = [
  { name: 'Beautiful', quality: 'high', fastFxaa: false },
  { name: 'Balanced', quality: 'medium', fastFxaa: false },
  { name: 'Fast', quality: 'low', fastFxaa: false },
  { name: 'Fast with FXAA', quality: 'low', fastFxaa: true },
] as const satisfies readonly { name: string; quality: Quality; fastFxaa: boolean }[];

type Preset = typeof presets[number];
type Target = 60 | 30;

function measure(preset: Preset, frameRate: Target, intervals: number[]) {
  const fps = 1000 * intervals.length / intervals.reduce((sum, ms) => sum + ms, 0);
  // Allow half a frame for timing jitter. A missed refresh at the target rate still counts.
  const late = intervals.filter(ms => ms > 1500 / frameRate).length / intervals.length;
  return { ...preset, frameRate, fps, late, steady: fps >= frameRate * 0.95 && late <= 0.05 };
}

type Result = ReturnType<typeof measure>;

export async function benchmark(sample: (preset: Preset, target: Target) => Promise<number[]>) {
  const results: Result[] = [];
  // The cap changes both refresh timing and render scale. Test the fallback at its own cap.
  for (const target of [60, 30] as const) {
    for (const preset of presets) {
      const best = measure(preset, target, await sample(preset, target));
      results.push(best);
      if (best.steady) return { best, results };
    }
  }
  const best = results.reduce((a, b) => a.fps > b.fps ? a : b);
  return { best, results };
}
