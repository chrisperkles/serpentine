// A ride as small as it gets without losing anything you could see: one column per value, each number as the
// step from the one before. Zipped, an hour is about 25 KB instead of 220. Every value is rounded far below
// what a trainer or a GPS file is good for; the ride on the device that recorded it stays as it was.

import type { RideRecord, RideSample } from '../sim/types.ts';

/** Steps per unit. t in ms, lat/lon to a centimetre, alt and distance to 10 cm, speed to 0.01 m/s. */
const SCALE = { t: 1, lat: 1e7, lon: 1e7, alt: 10, distance: 10, speed: 100, power: 1, cadence: 1, heartRate: 1, grade: 10 } as const;
type Column = keyof typeof SCALE;
const COLUMNS = Object.keys(SCALE) as Column[];
/** These run on evenly, so the step from step to step is smaller than the step. */
const SMOOTH = new Set<Column>(['t', 'lat', 'lon', 'distance']);

type Head = Omit<RideRecord, 'samples'>;

export type PackedRide =
  | { head: Head; n: number; cols: Partial<Record<Column, (number | null)[]>> }
  /** Samples hold something this version of the packer doesn't know: sent as they are. */
  | { head: Head; samples: RideSample[] };

export function packRide(rec: RideRecord): PackedRide {
  const { samples, ...head } = rec;
  if (samples.some((s) => Object.entries(s).some(([k, v]) => !(k in SCALE) && v !== undefined))) return { head, samples };
  const cols: Partial<Record<Column, (number | null)[]>> = {};
  for (const c of COLUMNS) {
    let last = 0;
    let step = 0;
    let any = false;
    const col = samples.map((s) => {
      const v = s[c];
      // null: not measured in that second
      if (typeof v !== 'number' || !Number.isFinite(v)) return null;
      any = true;
      const x = Math.round(v * SCALE[c]);
      const d = x - last;
      last = x;
      if (!SMOOTH.has(c)) return d;
      const dd = d - step;
      step = d;
      return dd;
    });
    if (any) cols[c] = col;
  }
  return { head, n: samples.length, cols };
}

export function unpackRide(p: PackedRide): RideRecord {
  if ('samples' in p) return { ...p.head, samples: p.samples };
  const samples = Array.from({ length: p.n }, () => ({}) as RideSample);
  for (const c of COLUMNS) {
    const col = p.cols[c];
    if (!col) continue;
    let last = 0;
    let step = 0;
    for (let i = 0; i < p.n; i++) {
      const d = col[i];
      if (d === null || d === undefined) continue;
      if (SMOOTH.has(c)) {
        step += d;
        last += step;
      } else last += d;
      samples[i]![c] = last / SCALE[c];
    }
  }
  return { ...p.head, samples };
}
