import type { DeviceRole } from './types.ts';

// The devices a rider used last, by role, as saved per rider profile. Pure, no storage: index.ts reads and
// writes them. A device has one job: a trainer that also offers the power-meter service stays the trainer
// (it sends its power anyway), so a device saved under two roles keeps the first of ROLE_ORDER.

export const ROLE_ORDER: readonly DeviceRole[] = ['trainer', 'controller', 'hr', 'power'];

/** A Zwift Ride is two Bluetooth devices, one per side: the second one has a place of its own. */
export type SavedKey = DeviceRole | 'controller2';
const SAVED_KEYS: readonly SavedKey[] = ['trainer', 'controller', 'controller2', 'hr', 'power'];

export type SavedIds = Partial<Record<SavedKey, string>>;

export const roleOf = (key: SavedKey): DeviceRole => (key === 'controller2' ? 'controller' : key);

/** Where saved devices are missing: `linked` says whether an id has a link. */
export const missingKeys = (ids: SavedIds, linked: (id: string) => boolean): SavedKey[] => SAVED_KEYS.filter((k) => !!ids[k] && !linked(ids[k]!));

/** Saved ids as stored (any JSON), each device under one role only. */
export function cleanIds(raw: unknown): SavedIds {
  const out: SavedIds = {};
  if (!raw || typeof raw !== 'object') return out;
  const seen = new Set<string>();
  for (const role of SAVED_KEYS) {
    const id = (raw as Record<string, unknown>)[role];
    if (typeof id !== 'string' || !id || seen.has(id)) continue;
    seen.add(id);
    out[role] = id;
  }
  return out;
}

/** The saved ids once `id` takes `role`: it leaves whatever role it had before. */
export function withRole(ids: SavedIds, role: SavedKey, id: string): SavedIds {
  const out: SavedIds = {};
  for (const r of SAVED_KEYS) if (ids[r] && ids[r] !== id) out[r] = ids[r];
  out[role] = id;
  return cleanIds(out);
}

/** The saved ids once controller `id` is connected, next to the side `other` if that one is connected too. */
export function withController(ids: SavedIds, id: string, other?: string): SavedIds {
  // coming back, in whatever order: both stay where they are
  if (ids.controller === id || ids.controller2 === id) return ids;
  if (!other) return withRole(withoutId(ids, ids.controller2 ?? ''), 'controller', id);
  return withRole(withRole(ids, 'controller', other), 'controller2', id);
}

/** The saved ids without `id`. */
export function withoutId(ids: SavedIds, id: string): SavedIds {
  const out: SavedIds = {};
  for (const r of SAVED_KEYS) if (ids[r] && ids[r] !== id) out[r] = ids[r];
  return out;
}
