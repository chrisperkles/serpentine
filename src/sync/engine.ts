// One sync: fetch what the other devices changed, put it in place, send what changed here. The device's own
// data stays the master copy and works without any of this. Nothing here touches the browser (local.ts does),
// so scripts/test-sync.ts can run several devices against the real server code.

import type { RouteData } from '../geo/route.ts';
import { DEFAULT_NAME } from '../sim/profiles.ts';
import type { RideSummary } from '../sim/storage.ts';
import type { RideRecord } from '../sim/types.ts';
import type { ActivePlan } from '../training/plans.ts';
import type { Workout } from '../workouts/types.ts';
import { fingerprint, mergeFields, mergePlan, same } from './merge.ts';
import { packRide, unpackRide, type PackedRide } from './pack.ts';
import { LIMITS, SYNC_PROTOCOL, type PullReply, type PushReply, type SyncErrorCode, type SyncOp, type WireItem } from './protocol.ts';
import { NewerFormat, type VaultKeys } from './seal.ts';

export type Fields = Record<string, unknown>;

export interface LocalRider {
  /** Profile id on this device (sim/profiles.ts): 'main', 'r1', … */
  id: string;
  name: string;
  kit: string;
  /** Only the settings that sync. */
  settings: Fields;
  /** Nobody has said yet who this is: not sent, and neither is what hangs on them. */
  unnamed?: boolean;
}

/** This device's data. Lists throw when they can't be read: an empty list would look like everything was deleted. */
export interface LocalData {
  /** Setting names that sync; others that come in are passed on but not used. */
  settingNames: readonly string[];
  riders(): LocalRider[];
  saveRider(r: LocalRider): void;
  /** Returns the new rider's id on this device. */
  addRider(r: Omit<LocalRider, 'id'>): string;
  removeRider(id: string): void;
  /** The first rider on a device can't be removed. */
  canRemoveRider(id: string): boolean;
  plan(rider: string): Promise<ActivePlan | null>;
  savePlan(rider: string, p: ActivePlan | null): Promise<void>;
  /** Of every rider, `profile` filled in. */
  rides(): Promise<RideSummary[]>;
  ride(id: string): Promise<RideRecord | undefined>;
  saveRide(rec: RideRecord, summary: RideSummary, rider: string): Promise<void>;
  deleteRide(id: string): Promise<void>;
  routes(): Promise<RouteData[]>;
  saveRoute(r: RouteData): Promise<void>;
  deleteRoute(id: string): Promise<void>;
  workouts(): Promise<Workout[]>;
  saveWorkout(w: Workout): Promise<void>;
  deleteWorkout(id: string): Promise<void>;
}

/** What this device remembers between two syncs. */
export interface SyncState {
  /** Email of the account, to show. */
  account?: string;
  /** The key to the vault (seal.ts). */
  code: string;
  cursor: number;
  /** Profile id on this device → the rider's id on all devices. '' for a rider that stays on this device. */
  riders: Record<string, string>;
  /** Item → [change that wrote it, fingerprint of what this device had then]. '-' : known, but not kept here. */
  base: Record<string, [seq: number, print: string]>;
  /** Riders and plans as last agreed, for merging. */
  values: Record<string, unknown>;
  /** Rides and plans of removed riders that still have to go online. Their recordings stay on the devices. */
  purge?: string[];
  /** Last complete sync, epoch ms. */
  last: number;
}

export const freshState = (code: string, riders: Record<string, string>): SyncState => ({ code, cursor: 0, riders, base: {}, values: {}, last: 0 });

/** Items deleted in the app since the last sync ('ride:…', 'rider:<id on all devices>'). Kept apart from the
 * state, as the app adds to it while a sync runs. */
export interface Deletions {
  list(): string[];
  forget(keys: string[]): void;
}

export interface Progress {
  phase: 'down' | 'up';
  done: number;
  total: number;
}

export type Post = (op: SyncOp, body: object) => Promise<unknown>;

export class SyncError extends Error {
  code: SyncErrorCode | 'offline' | 'paused';
  constructor(code: SyncErrorCode | 'offline' | 'paused') {
    super(code);
    this.code = code;
  }
}

interface RiderValue {
  name: string;
  kit: string;
  /** When the rider joined the sync: the oldest is the first on a new device. */
  made: number;
  settings: Fields;
}

interface RideValue {
  rider: string;
  summary: Omit<RideSummary, 'profile'>;
  ride: PackedRide;
}

export interface RemoteRider {
  id: string;
  name: string;
  kit: string;
  made: number;
}

export const newRiderId = () => Array.from(crypto.getRandomValues(new Uint8Array(8)), (b) => b.toString(16).padStart(2, '0')).join('');

const NOT_KEPT = '-';
const isPlainId = (s: unknown): s is string => typeof s === 'string' && /^[a-z0-9-]{3,80}$/i.test(s);
const split = (key: string): [kind: string, id: string] => {
  const i = key.indexOf(':');
  return [key.slice(0, i), key.slice(i + 1)];
};

const isRiderValue = (v: unknown): v is RiderValue => {
  const r = v as RiderValue | null;
  return !!r && typeof r.name === 'string' && typeof r.kit === 'string' && !!r.settings && typeof r.settings === 'object';
};

export interface Fetched {
  items: WireItem[];
  cursor: number;
}

async function fetchAll(keys: VaultKeys, post: Post, since: number, onItems?: (n: number) => void): Promise<Fetched> {
  const items: WireItem[] = [];
  let cursor = since;
  for (;;) {
    const r = (await post('pull', { v: SYNC_PROTOCOL, token: keys.token, since: cursor })) as PullReply;
    items.push(...r.items);
    cursor = r.cursor;
    onItems?.(items.length);
    if (!r.more) return { items, cursor };
  }
}

/** Before merging with an account: who rides there. `fetched` goes into the first sync, so nothing is loaded twice. */
export async function lookInside(keys: VaultKeys, post: Post, onItems?: (n: number) => void): Promise<{ riders: RemoteRider[]; fetched: Fetched }> {
  const fetched = await fetchAll(keys, post, 0, onItems);
  const riders: RemoteRider[] = [];
  for (const it of fetched.items) {
    const { key, value, gone } = await keys.open(it.id, it.data);
    const [kind, id] = split(key);
    if (kind === 'rider' && !gone && isRiderValue(value)) riders.push({ id, name: value.name, kit: value.kit, made: value.made });
  }
  return { riders: riders.sort((a, b) => a.made - b.made), fetched };
}

export interface SyncDeps {
  local: LocalData;
  keys: VaultKeys;
  post: Post;
  state: SyncState;
  /** Keep the state; throws when the rider logged out meanwhile. */
  save(s: SyncState): void;
  deleted: Deletions;
  onProgress?(p: Progress): void;
  /** True once a ride starts: stop after the current item, the rest comes later. */
  paused?(): boolean;
  now?(): number;
}

export interface SyncResult {
  /** Something on this device changed. */
  changed: boolean;
  /** Items that could not be stored or sent; tried again next time. */
  failed: number;
  /** Some items need a newer Serpentine. */
  newer: boolean;
}

export async function syncOnce(deps: SyncDeps, prefetched?: Fetched): Promise<SyncResult> {
  const { local, keys, post, state, deleted } = deps;
  const result: SyncResult = { changed: false, failed: 0, newer: false };
  const now = deps.now ?? Date.now;
  let unsaved = 0;
  const save = (force = true) => {
    if (!force && ++unsaved < 20) return;
    unsaved = 0;
    deps.save(state);
  };
  const breathe = () => {
    if (deps.paused?.()) {
      save();
      throw new SyncError('paused');
    }
  };
  const agree = async (key: string, seq: number, value: unknown) => {
    state.base[key] = [seq, await fingerprint(value)];
  };
  /** Removed for good, as opposed to a rider this device hasn't heard of. */
  const riderGone = (rider: string) => state.base[`rider:${rider}`]?.[1] === NOT_KEPT || deleted.list().includes(`rider:${rider}`);
  const purge = (key: string) => {
    if (state.base[key] && !state.purge?.includes(key)) state.purge = [...(state.purge ?? []), key];
  };
  const purged = (key: string) => {
    if (state.purge?.includes(key)) state.purge = state.purge.filter((k) => k !== key);
  };
  const localIdOf = (rider: string) => Object.keys(state.riders).find((l) => state.riders[l] === rider);
  const riderValue = (key: string, r: LocalRider): RiderValue => {
    const before = state.values[key] as RiderValue | undefined;
    // settings only a newer version knows are passed on as they came
    const unknown = Object.fromEntries(Object.entries(before?.settings ?? {}).filter(([k]) => !local.settingNames.includes(k)));
    return { name: r.name, kit: r.kit, made: before?.made ?? now(), settings: { ...unknown, ...r.settings } };
  };
  const rideMeta = (rider: string, s: RideSummary) => {
    const { profile: _, ...summary } = s;
    return { rider, summary };
  };

  /** Rides, routes and workouts this device should have but doesn't: the browser cleared them, a file was
   * moved. Nobody deleted them in the app, so they come back. */
  const missing = async (): Promise<boolean> => {
    const gone = new Set(deleted.list());
    const have = new Set([
      ...(await local.rides()).map((r) => `ride:${r.id}`),
      ...(await local.routes()).map((r) => `route:${r.id}`),
      ...(await local.workouts()).map((w) => `workout:${w.id}`),
    ]);
    return Object.entries(state.base).some(([k, [, print]]) => /^(ride|route|workout):/.test(k) && print !== NOT_KEPT && !have.has(k) && !gone.has(k));
  };

  const applyRider = async (key: string, id: string, seq: number, value: unknown, gone: boolean) => {
    const here = localIdOf(id);
    if (gone) {
      if (here !== undefined) {
        if (local.canRemoveRider(here)) {
          local.removeRider(here);
          delete state.riders[here];
          result.changed = true;
        } else state.riders[here] = '';
      }
      delete state.values[key];
      state.base[key] = [seq, NOT_KEPT];
      return;
    }
    if (!isRiderValue(value)) throw new Error('not a rider');
    const known = (s: Fields) => Object.fromEntries(Object.entries(s).filter(([k]) => local.settingNames.includes(k)));
    const mine = here === undefined ? undefined : local.riders().find((r) => r.id === here);
    if (!mine) {
      const lid = local.addRider({ name: value.name, kit: value.kit, settings: known(value.settings) });
      state.riders[lid] = id;
      result.changed = true;
    } else {
      const base = state.values[key] as RiderValue | undefined;
      const flat = (r: { name: string; kit: string; settings: Fields }): Fields => ({ ...known(r.settings), name: r.name, kit: r.kit });
      const merged = mergeFields(base && flat(base), flat(mine), flat(value));
      // joining: whoever has no name in the account yet takes the one from here
      if (!base && value.name === DEFAULT_NAME && !mine.unnamed) Object.assign(merged, { name: mine.name, kit: mine.kit });
      if (!same(merged, flat(mine))) {
        local.saveRider({ id: mine.id, name: String(merged.name), kit: String(merged.kit), settings: merged });
        result.changed = true;
      }
    }
    state.values[key] = value;
    await agree(key, seq, value);
  };

  const applyPlan = async (key: string, rider: string, seq: number, value: unknown) => {
    const here = localIdOf(rider);
    if (here === undefined) {
      state.base[key] = [seq, NOT_KEPT];
      return;
    }
    const theirs = (value ?? null) as ActivePlan | null;
    const ours = await local.plan(here);
    const merged = mergePlan(state.values[key] as ActivePlan | null | undefined, ours, theirs);
    if (!same(merged, ours)) {
      await local.savePlan(here, merged);
      result.changed = true;
    }
    state.values[key] = theirs;
    await agree(key, seq, theirs);
  };

  const pull = async (from?: Fetched) => {
    const since = (await missing()) ? 0 : state.cursor;
    const { items, cursor } = from ?? (await fetchAll(keys, post, since));
    const rides = new Map((await local.rides()).map((r) => [r.id, r]));
    const lists = {
      route: new Map((await local.routes()).map((r) => [r.id, r as unknown])),
      workout: new Map((await local.workouts()).map((w) => [w.id, w as unknown])),
    };
    let failed = 0;

    // riders first: everything else hangs on them. Plans last, as they are worked out again from the rides.
    // Rides stay sealed until their turn, they are the bulk.
    const opened: { it: WireItem; key: string; value?: unknown; gone: boolean }[] = [];
    for (const it of items) {
      try {
        const { key, value, gone } = await keys.open(it.id, it.data);
        opened.push({ it, key, value: key.startsWith('ride:') ? undefined : value, gone });
      } catch (e) {
        if (e instanceof NewerFormat) result.newer = true;
        else console.warn('[sync] an item could not be opened', e);
        failed++;
      }
    }
    const order = ['rider', 'route', 'workout', 'ride', 'plan'];
    opened.sort((a, b) => order.indexOf(split(a.key)[0]) - order.indexOf(split(b.key)[0]) || a.it.seq - b.it.seq);

    let done = 0;
    for (const { it, key, value, gone } of opened) {
      breathe();
      if (opened.length > 3) deps.onProgress?.({ phase: 'down', done: ++done, total: opened.length });
      const [kind, id] = split(key);
      const base = state.base[key];
      try {
        if (deleted.list().includes(key)) {
          // deleted here since: the deletion goes out next, on top of this change
          if (gone) deleted.forget([key]);
          state.base[key] = [it.seq, NOT_KEPT];
          continue;
        }
        if (state.purge?.includes(key)) {
          if (gone) purged(key);
          state.base[key] = [it.seq, NOT_KEPT];
          continue;
        }
        if (kind === 'rider') {
          if (base?.[0] !== it.seq) await applyRider(key, id, it.seq, value, gone);
        } else if (kind === 'plan') {
          if (base?.[0] !== it.seq) await applyPlan(key, id, it.seq, value);
          if (!gone && riderGone(id)) purge(key);
        } else if (kind === 'ride') {
          if (!isPlainId(id)) continue;
          const mine = rides.get(id);
          if (gone) {
            // of a rider who was removed: gone online, but the recording stays
            if (mine && state.riders[mine.profile!]) {
              await local.deleteRide(id);
              result.changed = true;
            }
            state.base[key] = [it.seq, NOT_KEPT];
            continue;
          }
          if (base?.[0] === it.seq && (mine || base[1] === NOT_KEPT)) continue;
          const v = (await keys.open(it.id, it.data)).value as RideValue;
          const here = localIdOf(v.rider);
          if (here === undefined) {
            state.base[key] = [it.seq, NOT_KEPT];
            // sent by a device that hadn't heard yet that this rider was removed
            if (riderGone(v.rider)) purge(key);
            continue;
          }
          const print = await fingerprint({ rider: v.rider, summary: v.summary });
          const ours = mine && (await fingerprint(rideMeta(state.riders[mine.profile!] ?? '', mine)));
          // a ride both have stays as it is here: the recording device has the unrounded one
          if (!mine || (ours !== print && ours === base?.[1])) {
            // only the summary changed: keep the unrounded recording
            const rec = (mine && (await local.ride(id))) ?? unpackRide(v.ride);
            if (rec.id !== id || v.summary.id !== id) throw new Error('ride and id differ');
            const name = local.riders().find((r) => r.id === here)?.name ?? '';
            await local.saveRide(rec, { ...v.summary, profile: here }, name);
            result.changed = true;
          }
          state.base[key] = [it.seq, print];
        } else if (kind === 'route' || kind === 'workout') {
          const mine = lists[kind].get(id);
          if (gone) {
            // changed here since: that wins, and goes out again
            const touched = mine !== undefined && base !== undefined && (await fingerprint(mine)) !== base[1];
            if (mine !== undefined && !touched) {
              await (kind === 'route' ? local.deleteRoute(id) : local.deleteWorkout(id));
              result.changed = true;
            }
            state.base[key] = [it.seq, NOT_KEPT];
            continue;
          }
          if (base?.[0] === it.seq && mine !== undefined) continue;
          const v = value as { id?: unknown };
          if (v?.id !== id) throw new Error('item and id differ');
          const untouched = mine === undefined || (base ? (await fingerprint(mine)) === base[1] : false);
          if (untouched && !same(mine, v)) {
            if (kind === 'route') await local.saveRoute(v as unknown as RouteData);
            else await local.saveWorkout(v as unknown as Workout);
            result.changed = true;
          }
          await agree(key, it.seq, v);
        }
        save(false);
      } catch (e) {
        if (e instanceof SyncError) throw e;
        console.warn('[sync] could not store', kind, e);
        failed++;
      }
    }
    // from the same place again next time if something didn't work
    if (!failed) state.cursor = cursor;
    result.failed = failed;
    save();
  };

  interface Outgoing {
    key: string;
    print: string;
    /** undefined: gone since we looked. */
    value(): Promise<unknown>;
    /** Remember the value itself, for merging. */
    keep?: boolean;
    deletes?: boolean;
  }

  const outgoing = async (): Promise<Outgoing[]> => {
    const out: Outgoing[] = [];
    const gone = deleted.list();
    const add = async (key: string, value: unknown, keep = false) => {
      if (gone.includes(key)) return;
      const print = await fingerprint(value);
      if (state.base[key]?.[1] !== print) out.push({ key, print, value: async () => value, keep });
    };
    for (const key of gone) {
      // never sent, so there is nothing to take back
      if (!state.base[key]) deleted.forget([key]);
      else out.push({ key, print: NOT_KEPT, value: async () => undefined, deletes: true });
    }
    for (const key of state.purge ?? []) {
      if (!gone.includes(key)) out.push({ key, print: NOT_KEPT, value: async () => undefined, deletes: true });
    }
    const unnamed = new Set<string>();
    for (const r of local.riders()) {
      const known = state.riders[r.id];
      if (known === '') continue;
      const id = (state.riders[r.id] = known ?? newRiderId());
      if (r.unnamed) {
        unnamed.add(r.id);
        continue;
      }
      const key = `rider:${id}`;
      await add(key, riderValue(key, r), true);
      const plan = await local.plan(r.id);
      // no plan is only news if there was one
      if (plan || state.base[`plan:${id}`]) await add(`plan:${id}`, plan, true);
    }
    for (const r of await local.routes()) await add(`route:${r.id}`, r);
    for (const w of await local.workouts()) await add(`workout:${w.id}`, w);
    for (const s of await local.rides()) {
      const rider = state.riders[s.profile!];
      // someone who was removed, stays on this device, or has no name yet
      if (!rider || unnamed.has(s.profile!) || gone.includes(`ride:${s.id}`)) continue;
      const key = `ride:${s.id}`;
      const meta = rideMeta(rider, s);
      const print = await fingerprint(meta);
      if (state.base[key]?.[1] === print) continue;
      out.push({
        key,
        print,
        value: async () => {
          const rec = await local.ride(s.id);
          return rec && ({ ...meta, ride: packRide(rec) } satisfies RideValue);
        },
      });
    }
    return out;
  };

  /** True when another device was faster somewhere, so there is something to fetch first. */
  const push = async (): Promise<boolean> => {
    const out = await outgoing();
    // new rider ids must survive a sync that breaks off here, or the rider would be sent twice
    save();
    let behind = false;
    let done = 0;
    let batch: { o: Outgoing; id: string; data: string; value: unknown }[] = [];
    let size = 0;
    const flush = async () => {
      if (!batch.length) return;
      const items = batch.map((b) => ({ id: b.id, base: state.base[b.o.key]?.[0] ?? 0, data: b.data }));
      const r = (await post('push', { v: SYNC_PROTOCOL, token: keys.token, items })) as PushReply;
      const seqs = new Map(r.stored);
      for (const b of batch) {
        const seq = seqs.get(b.id);
        if (seq === undefined) continue;
        state.base[b.o.key] = [seq, b.o.print];
        if (b.o.keep) state.values[b.o.key] = b.value;
        if (b.o.deletes) {
          delete state.values[b.o.key];
          purged(b.o.key);
          deleted.forget([b.o.key]);
        }
      }
      // nothing came in between, so there is no need to fetch our own changes
      if (r.head === state.cursor) state.cursor = r.cursor;
      else behind = true;
      if (r.refused.length) behind = true;
      save();
      batch = [];
      size = 0;
    };
    for (const o of out) {
      breathe();
      if (out.length > 3) deps.onProgress?.({ phase: 'up', done: ++done, total: out.length });
      const value = await o.value();
      if (value === undefined && !o.deletes) {
        result.failed++;
        continue;
      }
      const data = await keys.seal(o.key, value);
      const bytes = Math.floor((data.length * 3) / 4);
      if (bytes > LIMITS.item) {
        console.warn('[sync] too big to sync', o.key);
        result.failed++;
        continue;
      }
      if (size + bytes > LIMITS.page || batch.length >= LIMITS.push) await flush();
      batch.push({ o, id: await keys.itemId(o.key), data, value });
      size += bytes;
    }
    await flush();
    return behind;
  };

  // riders removed on this device: what they have online goes too, and whoever gets that profile id next is
  // someone else
  const leaving = deleted.list().flatMap((key) => {
    const [kind, id] = split(key);
    const here = kind === 'rider' ? localIdOf(id) : undefined;
    return here === undefined ? [] : [{ id, here }];
  });
  if (leaving.length) {
    const rides = await local.rides();
    for (const { id, here } of leaving) {
      purge(`plan:${id}`);
      for (const r of rides) if (r.profile === here) purge(`ride:${r.id}`);
      delete state.riders[here];
    }
    save();
  }
  let from = prefetched;
  for (let round = 0; round < 4; round++) {
    await pull(from);
    from = undefined;
    const stuck = result.failed > 0;
    // another device was faster: fetch its change and build on that. Not when something wouldn't store, or it
    // would be fetched over and over.
    if (!(await push()) || stuck) break;
  }
  state.last = now();
  save();
  return result;
}
