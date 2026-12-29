// Two devices changed the same thing while one of them was offline: what each changed since they last agreed
// is kept, and where both changed the same setting, the device that syncs last wins.

import type { ActivePlan } from '../training/plans.ts';

type Fields = Record<string, unknown>;

/** The same text for the same value, whatever order its keys were written in. */
export function stable(v: unknown): string {
  if (Array.isArray(v)) return `[${v.map((x) => stable(x ?? null)).join(',')}]`;
  if (v && typeof v === 'object') {
    const f = v as Fields;
    return `{${Object.keys(f).filter((k) => f[k] !== undefined).sort().map((k) => `${JSON.stringify(k)}:${stable(f[k])}`).join(',')}}`;
  }
  return JSON.stringify(v) ?? 'null';
}

export const same = (a: unknown, b: unknown) => stable(a) === stable(b);

/** Short fingerprint of a value, to see that it changed. */
export async function fingerprint(v: unknown): Promise<string> {
  const h = new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(stable(v))));
  return btoa(String.fromCharCode(...h.subarray(0, 9)));
}

/** `base` is what both had last; without one (a device that just joined) theirs wins and ours fills the gaps. */
export function mergeFields(base: Fields | undefined, ours: Fields, theirs: Fields): Fields {
  if (!base) return { ...ours, ...theirs };
  const out: Fields = {};
  for (const k of new Set([...Object.keys(ours), ...Object.keys(theirs)])) {
    const v = same(ours[k], base[k]) ? theirs[k] : ours[k];
    if (v !== undefined) out[k] = v;
  }
  return out;
}

/** Which plan it is, without the sessions it moved by itself (training/adapt.ts). */
const chosen = (p: ActivePlan | null) => p && { templateId: p.templateId, start: p.start, weekZero: p.weekZero, goal: p.goal };

/** Starting, changing or ending a plan here beats what came in. Moved sessions don't: they are worked out
 * again on every device once the rides are the same. */
export function mergePlan(base: ActivePlan | null | undefined, ours: ActivePlan | null, theirs: ActivePlan | null): ActivePlan | null {
  if (base === undefined) return theirs;
  return same(chosen(ours), chosen(base)) ? theirs : ours;
}
