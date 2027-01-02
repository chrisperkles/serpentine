import { del, get, set } from 'idb-keyval';
import type { RouteData } from '../geo/route.ts';
import { host } from '../native/host.ts';
import type { ActivePlan } from '../training/plans.ts';
import type { Workout } from '../workouts/types.ts';
import { DEFAULT_CUSTOM_DRIVETRAIN } from './drivetrain.ts';
import type { RiderSettings } from './session.ts';
import { toBase64 } from '../sync/base64.ts';
import { noteDeleted, noteSaved, localChange } from '../sync/signal.ts';
import { encodeFit } from './fit.ts';
import { activeProfile, activeProfileName, DEFAULT_NAME, MAIN, profileKey, touchProfile } from './profiles.ts';
import type { RideRecord } from './types.ts';

export interface AppSettings extends RiderSettings {
  name: string;
  kit: string;
  accent: string;
  bike: string;
  time: string;
  quality: 'low' | 'medium' | 'high';
  /** Smooth edges with FXAA instead of 4× MSAA on desktop Fast. */
  fastFxaa: boolean;
  erg: boolean;
  ghost: boolean;
  /** Virtual gears on the trainer (Zwift Ride shifters, [ ] keys). */
  gears: boolean;
  /** Watts for the "Hold watts" training mode. */
  holdWatts: number;
  /** Pacer bots to ride with, in W/kg. */
  bots: number[];
  /** Master volume 0..1 for ride sounds. */
  volume: number;
  /** Under it, 0..1: the bike with its own wind, everything around the road, and the chimes. */
  soundBike: number;
  soundWorld: number;
  soundSignals: number;
  /** Ghost riders on a Strava segment: at the KOM time and at your PR. */
  stravaKom: boolean;
  stravaPr: boolean;
  /** Strava segment id the ghosts race, null = the longest one on the route. */
  stravaPacerSegment: number | null;
  /** Start preset routes that have one on their easy lead-in (src/geo/leadIn.ts). */
  leadIn: boolean;
  /** Manual upload links on the ride summary. */
  showStrava: boolean;
  showGarmin: boolean;
  showTrainingPeaks: boolean;
  showIntervals: boolean;
  /** Frames per second at most; 120 only helps on a ProMotion display and costs twice the power of 60. */
  frameRate: 30 | 60 | 120;
  /** Unplugged: at most 30 fps, Beautiful drops to Balanced (Engine.setBatterySaver). */
  batterySaver: boolean;
}

export const DEFAULT_SETTINGS: AppSettings = {
  name: DEFAULT_NAME,
  ftp: 250,
  weight: 75,
  bikeWeight: 8,
  // Zwift's default; 100 % (every percent of the real road) is a choice
  difficulty: 0.5,
  kit: '#e8442e',
  accent: '#f4efe6',
  bike: '#16181c',
  time: 'morning',
  quality: 'high',
  fastFxaa: false,
  erg: true,
  ghost: true,
  gears: true,
  holdWatts: 180,
  bots: [],
  volume: 0.6,
  soundBike: 1,
  soundWorld: 1,
  soundSignals: 1,
  drivetrain: 'zwift',
  customDrivetrain: DEFAULT_CUSTOM_DRIVETRAIN,
  stravaKom: false,
  stravaPr: false,
  stravaPacerSegment: null,
  leadIn: true,
  showStrava: true,
  showGarmin: false,
  showTrainingPeaks: false,
  showIntervals: true,
  frameRate: 60,
  batterySaver: true,
};

const SETTINGS_KEY = 'serpentine.settings';

/** Settings of the active rider profile. */
export function loadSettings(): AppSettings {
  // settings saved before the name was a setting take it from the rider's profile
  const defaults = { ...DEFAULT_SETTINGS, name: activeProfileName() ?? DEFAULT_SETTINGS.name };
  // iOS closes the page when a world gets too big; Fast there is made for it (engine/lite.ts)
  if (host.ios) defaults.quality = 'low';
  try {
    const raw = localStorage.getItem(profileKey(SETTINGS_KEY));
    if (raw) return { ...defaults, ...JSON.parse(raw) };
  } catch {
    /* storage blocked */
  }
  return defaults;
}

export function saveSettings(s: AppSettings) {
  try {
    localStorage.setItem(profileKey(SETTINGS_KEY), JSON.stringify(s));
  } catch {
    /* storage blocked */
  }
  touchProfile(s.name, s.kit);
  localChange();
}

export interface RideSummary {
  id: string;
  name: string;
  routeId: string;
  workoutId?: string;
  workoutName?: string;
  start: number;
  duration: number;
  distance: number;
  gain: number;
  avgPower: number;
  np: number;
  tss: number;
  summitTime: number | null;
  kj?: number;
  avgHr?: number;
  segments?: { id: string; name: string; time: number; power: number }[];
  bestEfforts?: { 5: number; 60: number; 300: number; 1200: number };
  /** Rider profile id; rides from before profiles belong to the main profile. */
  profile?: string;
  /** Started with the route's lead-in: times to the top only compare with rides that did too. */
  leadIn?: number;
}

const mine = (r: RideSummary) => (r.profile ?? MAIN) === activeProfile();

async function safeGet<T>(key: string, fallback: T): Promise<T> {
  try {
    return ((await get<T>(key)) ?? fallback) as T;
  } catch {
    return fallback;
  }
}

// Rides live on disk (~/Documents/Serpentine/rides) via the local server; IndexedDB is the fallback.
let apiState: Promise<boolean> | null = null;
function hasApi(): Promise<boolean> {
  apiState ??= fetch('/api/health')
    .then((r) => r.ok && (r.headers.get('content-type') ?? '').includes('json'))
    .catch(() => false);
  return apiState;
}

async function putRide(rec: RideRecord, summary: RideSummary, rider?: string) {
  const res = await fetch(`/api/rides/${rec.id}`, {
    method: 'PUT',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ record: rec, summary, rider, fit: toBase64(encodeFit(rec)) }),
  });
  if (!res.ok) throw new Error(`Saving ride failed: ${res.status}`);
}

export async function saveRide(rec: RideRecord, summary: RideSummary) {
  await storeRide(rec, { ...summary, profile: summary.profile ?? activeProfile() }, loadSettings().name);
  noteSaved(`ride:${rec.id}`);
}

/** Put a ride on disk, for any rider; `rider` is the name in its file name. */
export async function storeRide(rec: RideRecord, summary: RideSummary, rider: string) {
  if (await hasApi()) {
    await putRide(rec, summary, rider);
    return;
  }
  // first, so the ride is on disk even if the web view's storage refuses it
  await host.rideCopy?.save(rec).catch((e: unknown) => console.warn('[rides] no copy in Documents', e));
  await set(`ride:${rec.id}`, rec);
  const list = await safeGet<RideSummary[]>('rides', []);
  await set('rides', [summary, ...list.filter((r) => r.id !== summary.id)]);
}

export async function deleteRide(id: string) {
  noteDeleted(`ride:${id}`);
  await dropRide(id);
}

export async function dropRide(id: string) {
  if (await hasApi()) {
    const res = await fetch(`/api/rides/${id}`, { method: 'DELETE' });
    if (!res.ok) throw new Error(`Deleting ride failed: ${res.status}`);
    return;
  }
  await host.rideCopy?.remove(id).catch((e: unknown) => console.warn('[rides] copy not removed', e));
  await del(`ride:${id}`);
  await set('rides', (await safeGet<RideSummary[]>('rides', [])).filter((r) => r.id !== id));
}

let migrated = false;
/** Move rides recorded before disk storage existed out of IndexedDB. */
async function migrate() {
  if (migrated) return;
  migrated = true;
  const local = await safeGet<RideSummary[]>('rides', []);
  for (const summary of local) {
    const rec = await safeGet<RideRecord | undefined>(`ride:${summary.id}`, undefined);
    if (!rec) continue;
    try {
      await putRide(rec, summary);
      await del(`ride:${summary.id}`);
    } catch {
      return;
    }
  }
  if (local.length) await set('rides', []);
}

/** Rides of every rider on this device; throws when they can't be read. */
export async function allRides(): Promise<RideSummary[]> {
  let list: RideSummary[];
  if (await hasApi()) {
    await migrate();
    const res = await fetch('/api/rides');
    if (!res.ok) throw new Error(`Reading rides failed: ${res.status}`);
    list = (await res.json()) as RideSummary[];
  } else list = (await get<RideSummary[]>('rides')) ?? [];
  return list.map((r) => (r.profile ? r : { ...r, profile: MAIN }));
}

/** Rides of the active rider profile. */
export async function listRides(): Promise<RideSummary[]> {
  return (await allRides().catch(() => [])).filter(mine);
}

export async function getRide(id: string): Promise<RideRecord | undefined> {
  if (await hasApi()) {
    const res = await fetch(`/api/rides/${id}`);
    return res.ok ? ((await res.json()) as RideRecord) : undefined;
  }
  return safeGet<RideRecord | undefined>(`ride:${id}`, undefined);
}

export async function openRidesFolder() {
  if (await hasApi()) await fetch('/api/open', { method: 'POST' });
}

/** Fastest summit on a route — the ghost you race. */
export async function bestRideFor(routeId: string, leadIn = false): Promise<{ summary: RideSummary; ride: RideRecord } | null> {
  const best = (await listRides())
    .filter((r) => r.routeId === routeId && r.summitTime !== null && !!r.leadIn === leadIn)
    .sort((a, b) => a.summitTime! - b.summitTime!)[0];
  if (!best) return null;
  const ride = await getRide(best.id);
  return ride ? { summary: best, ride } : null;
}

// Custom routes, workouts and the active plan live in <data>/data/<key>.json; IndexedDB is the fallback.
async function storeGet<T>(key: string): Promise<T | null> {
  const res = await fetch(`/api/store/${key}`);
  if (!res.ok) throw new Error(`Reading ${key} failed: ${res.status}`);
  return (await res.json()) as T | null;
}

async function storePut(key: string, value: unknown) {
  const res = await fetch(`/api/store/${key}`, {
    method: 'PUT',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(value),
  });
  if (!res.ok) throw new Error(`Saving ${key} failed: ${res.status}`);
}

const storeMigrated = new Map<string, Promise<void>>();
/** One-off: merge IndexedDB lists into the disk store by id, then empty the IndexedDB copy. */
function migrateList(key: 'routes' | 'workouts'): Promise<void> {
  let p = storeMigrated.get(key);
  if (!p) {
    p = (async () => {
      const local = await safeGet<{ id: string }[]>(key, []);
      if (!local.length) return;
      try {
        const remote = (await storeGet<{ id: string }[]>(key)) ?? [];
        const ids = new Set(remote.map((x) => x.id));
        await storePut(key, [...remote, ...local.filter((x) => !ids.has(x.id))]);
        await set(key, []);
      } catch {
        storeMigrated.delete(key);
      }
    })();
    storeMigrated.set(key, p);
  }
  return p;
}

/** Throws when the list can't be read: saving on top of an empty one would wipe it. */
async function readList<T>(key: 'routes' | 'workouts'): Promise<T[]> {
  if (await hasApi()) {
    await migrateList(key);
    return (await storeGet<T[]>(key)) ?? [];
  }
  return (await get<T[]>(key)) ?? [];
}

let editing: Promise<unknown> = Promise.resolve();
/** One change to the lists at a time: the app and a sync may both want to add something. */
function editList<T>(key: 'routes' | 'workouts', change: (list: T[]) => T[]): Promise<void> {
  const next = editing.then(async () => {
    const list = change(await readList<T>(key));
    if (await hasApi()) await storePut(key, list);
    else await set(key, list);
  });
  editing = next.catch(() => {});
  return next;
}

const putFirst =
  <T extends { id: string }>(x: T) =>
  (list: T[]) => [x, ...list.filter((y) => y.id !== x.id)];
const without =
  (id: string) =>
  <T extends { id: string }>(list: T[]) => list.filter((x) => x.id !== id);

export const readRoutes = () => readList<RouteData>('routes');
export const readWorkouts = () => readList<Workout>('workouts');
export const storeRoute = (r: RouteData) => editList<RouteData>('routes', putFirst(r));
export const storeWorkout = (w: Workout) => editList<Workout>('workouts', putFirst(w));
export const dropRoute = (id: string) => editList<RouteData>('routes', without(id));
export const dropWorkout = (id: string) => editList<Workout>('workouts', without(id));

export function listCustomRoutes(): Promise<RouteData[]> {
  return readRoutes().catch(() => []);
}

export async function saveCustomRoute(r: RouteData) {
  await storeRoute(r);
  noteSaved(`route:${r.id}`);
}

export async function deleteCustomRoute(id: string) {
  noteDeleted(`route:${id}`);
  await dropRoute(id);
}

export function listCustomWorkouts(): Promise<Workout[]> {
  return readWorkouts().catch(() => []);
}

export async function saveCustomWorkout(w: Workout) {
  await storeWorkout(w);
  noteSaved(`workout:${w.id}`);
}

// the training plan is per rider: 'plan' for the main profile, 'plan-<id>' for the others
export function getActivePlan(): Promise<ActivePlan | null> {
  return readPlan(activeProfile()).catch(() => null);
}

export async function saveActivePlan(p: ActivePlan | null) {
  await storePlan(activeProfile(), p);
  localChange();
}

/** Throws when the plan can't be read. */
export async function readPlan(rider: string): Promise<ActivePlan | null> {
  const key = profileKey('plan', '-', rider);
  if (await hasApi()) return storeGet<ActivePlan>(key);
  return (await get<ActivePlan>(key)) ?? null;
}

export async function storePlan(rider: string, p: ActivePlan | null) {
  const key = profileKey('plan', '-', rider);
  if (await hasApi()) await storePut(key, p);
  else if (p) await set(key, p);
  else await del(key);
}
