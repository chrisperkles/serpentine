// Which sounds belong to which part of the world. Apart from the synthesis, so that nobody hears cowbells in the
// Rockies because a new region fell back to "alpine".

import type { Biome } from '../engine/biome.ts';

export interface Place {
  /** Cattle on the high pastures wear bells. */
  cowbells: boolean;
  goatBells: boolean;
  gulls: boolean;
  /** Dry wind in pine needles instead of leaves. */
  pines: boolean;
  /** Inland water here flows by; elsewhere it laps at the shore of a lake. */
  river: boolean;
}

/** `lat`, `lon`: the start of the route. An imported road anywhere north of the Mediterranean gets the alpine look. */
export function placeOf(b: Pick<Biome, 'id' | 'buildings'>, lat: number, lon: number): Place {
  const alps = lat > 43.5 && lat < 48.5 && lon > 5 && lon < 17;
  const med = b.id === 'mediterranean';
  // Mont Ventoux lies in the box and has the alpine meadows, but it is Provence
  const provence = b.buildings === 'provence';
  return {
    cowbells: b.id === 'alpine' && alps && !provence,
    goatBells: med,
    gulls: med || b.id === 'sydney',
    pines: med || provence,
    river: b.buildings === 'danube' || b.id === 'london',
  };
}

export const NOWHERE: Place = { cowbells: false, goatBells: false, gulls: false, pines: false, river: false };
