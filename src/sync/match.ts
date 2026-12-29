// Someone logs in on a device that already has riders: who of them is who in the account?

import type { RemoteRider } from './engine.ts';

export interface Match {
  /** Rider on this device → rider in the account, null for someone new there. */
  who: Record<string, string | null>;
  /** No need to ask: everyone was found by name, or whoever is left over has nobody they could be. */
  sure: boolean;
}

const plain = (name: string) => name.trim().toLowerCase();

export function matchRiders(here: { id: string; name: string }[], there: RemoteRider[]): Match {
  const who: Record<string, string | null> = {};
  const left = [...there];
  for (const p of here) {
    const i = left.findIndex((r) => plain(r.name) === plain(p.name));
    who[p.id] = i < 0 ? null : left.splice(i, 1)[0]!.id;
  }
  const open = here.filter((p) => !who[p.id]);
  const sure = !open.length || !left.length;
  // one on each side: most likely the same person under two names, but only they know
  if (open.length === 1 && left.length === 1) who[open[0]!.id] = left[0]!.id;
  return { who, sure };
}
