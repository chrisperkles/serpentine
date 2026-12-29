// Sync between devices (src/sync) against the real server code (relay/src/sync/core.ts) on Node's SQLite:
// node scripts/test-sync.ts. Devices are plain objects, so a dozen syncs take a moment.

import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';
import { AccountCore, FREE_TRIES, type AccountInput } from '../relay/src/sync/account.ts';
import { VaultCore, VaultError, type VaultStore } from '../relay/src/sync/core.ts';
import type { RouteData } from '../src/geo/route.ts';
import type { RideSummary } from '../src/sim/storage.ts';
import type { RideRecord } from '../src/sim/types.ts';
import { accountId, accountKeys, easyPassword, isEmail } from '../src/sync/account.ts';
import {
  SyncError, freshState, lookInside, newRiderId, syncOnce,
  type LocalData, type LocalRider, type Post, type SyncDeps, type SyncState,
} from '../src/sync/engine.ts';
import { matchRiders } from '../src/sync/match.ts';
import { mergeFields, mergePlan, stable } from '../src/sync/merge.ts';
import { packRide, unpackRide } from '../src/sync/pack.ts';
import { EXPIRES_MS, LIMITS, isItemId, isVaultId, type AccountOp } from '../src/sync/protocol.ts';
import { NewerFormat, formatCode, isSyncCode, newCode, normalizeSyncCode, vaultKeys } from '../src/sync/seal.ts';
import type { ActivePlan } from '../src/training/plans.ts';
import type { Workout } from '../src/workouts/types.ts';

let clock = 1_800_000_000_000;

/** What the server code gets from Cloudflare, on Node's SQLite. */
function database() {
  const state = { db: new DatabaseSync(':memory:'), alarm: null as number | null };
  const store: VaultStore = {
    sql: (q, ...p) => {
      const s = state.db.prepare(q);
      if (/^select/i.test(q)) return s.all(...p) as Record<string, unknown>[];
      s.run(...p);
      return [];
    },
    tx: (fn) => {
      state.db.exec('BEGIN');
      try {
        const r = fn();
        state.db.exec('COMMIT');
        return r;
      } catch (e) {
        state.db.exec('ROLLBACK');
        throw e;
      }
    },
    clear: () => (state.db = new DatabaseSync(':memory:')),
    setAlarm: (at) => (state.alarm = at),
  };
  return { store, state };
}

class Server {
  private data = database();
  requests: string[] = [];
  /** Set to make the next requests fail as if offline. */
  down = false;
  /** Runs once, before the next request of this kind: another device being faster. */
  before: { op: string; fn: () => Promise<void> } | null = null;
  core = new VaultCore(this.data.store, () => clock);
  get db() {
    return this.data.state.db;
  }
  get alarm() {
    return this.data.state.alarm;
  }
  post: Post = async (op, body) => {
    if (this.before?.op === op) {
      const { fn } = this.before;
      this.before = null;
      await fn();
    }
    if (this.down) throw new SyncError('offline');
    this.requests.push(op);
    const req = JSON.parse(JSON.stringify(body)) as Record<string, unknown>;
    try {
      return JSON.parse(JSON.stringify(this.core.run(op, createHash('sha256').update(String(req.token)).digest('hex'), req)));
    } catch (e) {
      if (e instanceof VaultError) throw new SyncError(e.code);
      throw e;
    }
  };
  /** Everything the server holds, as one text. */
  dump(): string {
    return [...this.db.prepare('SELECT id, data FROM items').all()].map((r) => `${r.id} ${Buffer.from(r.data as Uint8Array).toString('latin1')}`).join('\n');
  }
}

const NAMES = ['ftp', 'weight', 'difficulty', 'bots'];

class Device {
  list: LocalRider[];
  plans: Record<string, ActivePlan | null> = {};
  ridden = new Map<string, { rec: RideRecord; summary: RideSummary }>();
  routes = new Map<string, RouteData>();
  workouts = new Map<string, Workout>();
  deleted: string[] = [];
  state!: SyncState;
  writes = 0;
  broken = false;
  held = false;
  server: Server;

  constructor(server: Server, ...riders: { name: string; settings?: Record<string, unknown> }[]) {
    this.server = server;
    this.list = riders.map((r, i) => ({ id: i ? `r${i}` : 'main', name: r.name, kit: '#2e7de8', settings: r.settings ?? {} }));
  }

  local: LocalData = {
    settingNames: NAMES,
    riders: () => structuredClone(this.list),
    saveRider: (r) => {
      this.writes++;
      const i = this.list.findIndex((x) => x.id === r.id);
      this.list[i] = { id: r.id, name: r.name, kit: r.kit, settings: Object.fromEntries(Object.entries(r.settings).filter(([k]) => NAMES.includes(k))) };
    },
    addRider: (r) => {
      this.writes++;
      const id = `r${this.list.length + 10}`;
      this.list.push({ ...structuredClone(r), id });
      return id;
    },
    canRemoveRider: (id) => id !== 'main',
    removeRider: (id) => {
      this.writes++;
      this.list = this.list.filter((r) => r.id !== id);
    },
    plan: async (id) => this.plans[id] ?? null,
    savePlan: async (id, p) => {
      this.writes++;
      this.plans[id] = p;
    },
    rides: async () => {
      if (this.broken) throw new Error('disk trouble');
      return [...this.ridden.values()].map((r) => r.summary);
    },
    ride: async (id) => this.ridden.get(id)?.rec,
    saveRide: async (rec, summary) => {
      this.writes++;
      this.ridden.set(rec.id, { rec, summary });
    },
    deleteRide: async (id) => {
      this.writes++;
      this.ridden.delete(id);
    },
    routes: async () => [...this.routes.values()],
    saveRoute: async (r) => {
      this.writes++;
      this.routes.set(r.id, r);
    },
    deleteRoute: async (id) => {
      this.writes++;
      this.routes.delete(id);
    },
    workouts: async () => [...this.workouts.values()],
    saveWorkout: async (w) => {
      this.writes++;
      this.workouts.set(w.id, w);
    },
    deleteWorkout: async (id) => void this.workouts.delete(id),
  };

  async deps(): Promise<SyncDeps> {
    return {
      local: this.local,
      keys: await vaultKeys(this.state.code),
      post: this.server.post,
      state: structuredClone(this.state),
      save: (s) => (this.state = structuredClone(s)),
      deleted: { list: () => [...this.deleted], forget: (k) => (this.deleted = this.deleted.filter((x) => !k.includes(x))) },
      paused: () => this.held,
      now: () => clock,
    };
  }
  async sync() {
    clock += 1000;
    return syncOnce(await this.deps());
  }
  async turnOn(): Promise<string> {
    const code = newCode();
    const keys = await vaultKeys(code);
    await this.server.post('create', { v: 1, token: keys.token });
    this.state = freshState(code, Object.fromEntries(this.list.map((r) => [r.id, newRiderId()])));
    await this.sync();
    return code;
  }
  async join(code: string, pick: (names: string[]) => Record<string, number | null>) {
    const { riders, fetched } = await lookInside(await vaultKeys(code), this.server.post);
    const map = pick(riders.map((r) => r.name));
    this.state = freshState(code, Object.fromEntries(this.list.map((r) => [r.id, map[r.id] === null || map[r.id] === undefined ? newRiderId() : riders[map[r.id]!]!.id])));
    return syncOnce(await this.deps(), fetched);
  }
  ride(start: number, profile = 'main', name = 'Gaisberg') {
    const rec = makeRide(start, name);
    const summary = { id: rec.id, name, routeId: 'gaisberg', start, duration: 60, distance: 400, gain: 20, avgPower: 200, np: 205, tss: 3, summitTime: null, profile } as RideSummary;
    this.ridden.set(rec.id, { rec, summary });
    return rec.id;
  }
  delete(id: string) {
    this.ridden.delete(id);
    this.deleted.push(`ride:${id}`);
  }
  rider(name: string) {
    const r = this.list.find((x) => x.name === name);
    assert.ok(r, `${name} is on this device`);
    return r;
  }
}

function makeRide(start: number, name = 'Gaisberg', seconds = 60): RideRecord {
  let distance = 0;
  const samples = Array.from({ length: seconds }, (_, i) => {
    const speed = 5 + Math.sin(i / 7);
    distance += speed;
    return {
      t: start + i * 1000 + (i % 3), lat: 47.8 + i * 4e-5 + Math.sin(i) * 1e-6, lon: 13.1 + i * 6e-5, alt: 500 + i * 0.4, distance, speed,
      power: 200 + (i % 9), cadence: 85, heartRate: i > 10 ? 140 : undefined, grade: 7.25,
    };
  });
  return { id: `ride-${start}`, name, routeId: 'gaisberg', start, samples, laps: [0, 30], ftp: 250, weight: 75 };
}

const route = (id: string, name = id): RouteData => ({ id, name, source: 'gpx', coords: [[13.1, 47.8, 500], [13.2, 47.8, 1200]] }) as RouteData;
const workout = (id: string, name = id) => ({ id, name, steps: [] }) as unknown as Workout;
const plan = (templateId: string, changes?: ActivePlan['changes']): ActivePlan => ({ templateId, start: '2026-12-28', ...(changes && { changes }) });

let passed = 0;
async function test(name: string, fn: () => Promise<void> | void) {
  await fn();
  passed++;
  console.log(`ok ${name}`);
}

// failures the tests cause on purpose are reported there
const warn = console.warn;
console.warn = () => {};

await test('codes: 20 characters, typed any way, typing errors caught', () => {
  const code = newCode();
  assert.equal(code.length, 20);
  assert.ok(isSyncCode(code));
  assert.match(formatCode(code), /^([A-Z2-9]{4}-){4}[A-Z2-9]{4}$/);
  assert.equal(normalizeSyncCode(` ${formatCode(code).toLowerCase().replaceAll('-', ' ')} `), code);
  for (let i = 0; i < code.length; i++) {
    const wrong = code[i] === 'A' ? 'B' : 'A';
    assert.ok(!isSyncCode(code.slice(0, i) + wrong + code.slice(i + 1)), `a wrong character at ${i} is caught`);
  }
  assert.ok(!isSyncCode(code.slice(1)));
  assert.equal(new Set(Array.from({ length: 200 }, newCode)).size, 200);
});

await test('sealing: only the same code opens it, only under its own id', async () => {
  const [a, same, other] = [await vaultKeys('AAAA'), await vaultKeys('AAAA'), await vaultKeys('AAAB')];
  assert.ok(isItemId(a.vault));
  assert.notEqual(a.vault, other.vault);
  assert.notEqual(a.token, other.token);
  const id = await a.itemId('ride:1');
  assert.ok(isItemId(id));
  const data = await a.seal('ride:1', { secret: 'Gaisberg' });
  assert.deepEqual(await same.open(id, data), { key: 'ride:1', value: { secret: 'Gaisberg' }, gone: false });
  assert.notEqual(data, await a.seal('ride:1', { secret: 'Gaisberg' }), 'never the same bytes twice');
  await assert.rejects(other.open(id, data));
  await assert.rejects(a.open(await a.itemId('ride:2'), data));
  await assert.rejects(a.open(id, btoa('\x02' + atob(data).slice(1))), NewerFormat);
  assert.equal((await a.open(id, await a.seal('ride:1', undefined))).gone, true);
});

await test('packing a ride: small, and nothing you could see is lost', () => {
  const rec = makeRide(1_800_000_000_000, 'x', 3600);
  const back = unpackRide(JSON.parse(JSON.stringify(packRide(rec))));
  assert.equal(back.samples.length, 3600);
  assert.deepEqual({ ...back, samples: 0 }, { ...rec, samples: 0 });
  rec.samples.forEach((s, i) => {
    const b = back.samples[i]!;
    assert.equal(b.t, s.t);
    assert.equal(b.power, s.power);
    assert.equal(b.heartRate, s.heartRate);
    assert.ok(Math.abs(b.lat - s.lat) < 1e-7 && Math.abs(b.lon - s.lon) < 1e-7);
    assert.ok(Math.abs(b.alt - s.alt) <= 0.051 && Math.abs(b.distance - s.distance) <= 0.051 && Math.abs(b.speed - s.speed) <= 0.0051);
  });
  // a value this version doesn't know goes along untouched
  const odd = { ...rec, samples: [{ ...rec.samples[20]!, torque: 12.3 }] };
  assert.deepEqual(unpackRide(JSON.parse(JSON.stringify(packRide(odd)))), odd);
  assert.deepEqual(unpackRide(packRide({ ...rec, samples: [] })).samples, []);
});

await test('merging: both sides keep what they changed', () => {
  assert.equal(stable({ b: 1, a: [undefined, 2], c: undefined }), '{"a":[null,2],"b":1}');
  assert.deepEqual(mergeFields({ ftp: 250, weight: 75 }, { ftp: 260, weight: 75 }, { ftp: 250, weight: 74 }), { ftp: 260, weight: 74 });
  assert.deepEqual(mergeFields({ ftp: 250 }, { ftp: 260 }, { ftp: 270 }), { ftp: 260 }, 'both changed it: the later sync wins');
  assert.deepEqual(mergeFields(undefined, { ftp: 200, own: 1 }, { ftp: 270 }), { ftp: 270, own: 1 });
  const moved = { '2026-12-30': { workoutId: null, why: 'x' } };
  assert.deepEqual(mergePlan(plan('a'), plan('a', moved), plan('b')), plan('b'), 'moved sessions don’t beat a new plan');
  assert.deepEqual(mergePlan(plan('a'), plan('c'), plan('a', moved)), plan('c'), 'a plan started here does');
  assert.equal(mergePlan(plan('a'), null, plan('a', moved)), null, 'and so does ending one');
});

await test('a new device gets everything, and nothing is readable on the server', async () => {
  const s = new Server();
  const mac = new Device(s, { name: 'Chris', settings: { ftp: 280, weight: 78, bots: [2.5] } }, { name: 'Anna', settings: { ftp: 210 } });
  const id = mac.ride(clock - 1e6);
  const hers = mac.ride(clock - 2e6, 'r1');
  mac.routes.set('gpx-1', route('gpx-1', 'Home loop'));
  mac.workouts.set('zwo-1', workout('zwo-1'));
  mac.plans.main = plan('ftp-builder');
  const code = await mac.turnOn();
  const seen = s.dump();
  for (const word of ['Chris', 'Anna', 'gaisberg', 'Home loop', 'ftp-builder', id, 'ride']) assert.ok(!seen.includes(word), `the server doesn't see "${word}"`);

  const ipad = new Device(s, { name: 'Rider' });
  await ipad.join(code, () => ({ main: 0 }));
  assert.deepEqual(ipad.list.map((r) => r.name), ['Chris', 'Anna'], 'the first rider first');
  assert.deepEqual(ipad.rider('Chris').settings, { ftp: 280, weight: 78, bots: [2.5] });
  assert.equal(ipad.ridden.size, 2);
  assert.equal(ipad.ridden.get(id)!.summary.profile, 'main');
  assert.equal(ipad.ridden.get(hers)!.summary.profile, ipad.rider('Anna').id);
  assert.equal(ipad.ridden.get(id)!.rec.samples.length, 60);
  assert.equal(ipad.routes.get('gpx-1')?.name, 'Home loop');
  assert.equal(ipad.workouts.size, 1);
  assert.deepEqual(ipad.plans.main, plan('ftp-builder'));

  // nothing new anywhere: one question each, no writes
  s.requests = [];
  const writes = [mac.writes, ipad.writes];
  await mac.sync();
  await ipad.sync();
  await mac.sync();
  assert.deepEqual(s.requests, ['pull', 'pull', 'pull']);
  assert.deepEqual([mac.writes, ipad.writes], writes);
});

/** Two devices of one rider, in step. */
async function pair() {
  const s = new Server();
  const mac = new Device(s, { name: 'Chris', settings: { ftp: 250, weight: 75 } });
  const first = mac.ride(clock - 1e6);
  mac.plans.main = plan('a');
  mac.routes.set('gpx-1', route('gpx-1'));
  const code = await mac.turnOn();
  const ipad = new Device(s, { name: 'Rider' });
  await ipad.join(code, () => ({ main: 0 }));
  return { s, mac, ipad, code, first };
}

await test('rides, settings and plans travel both ways', async () => {
  const { mac, ipad } = await pair();
  const id = ipad.ride(clock);
  ipad.list[0]!.settings.ftp = 262;
  mac.list[0]!.settings.weight = 74;
  ipad.plans.main = plan('b');
  await ipad.sync();
  await mac.sync();
  await ipad.sync();
  assert.ok(mac.ridden.has(id));
  for (const d of [mac, ipad]) {
    assert.deepEqual(d.list[0]!.settings, { ftp: 262, weight: 74 });
    assert.equal(d.plans.main?.templateId, 'b');
  }
  mac.plans.main = null;
  await mac.sync();
  await ipad.sync();
  assert.equal(ipad.plans.main, null, 'ending a plan too');
});

await test('deleted here, gone there; missing by accident comes back', async () => {
  const { mac, ipad, first } = await pair();
  mac.delete(first);
  mac.routes.delete('gpx-1');
  mac.deleted.push('route:gpx-1');
  await mac.sync();
  assert.deepEqual(mac.deleted, []);
  await ipad.sync();
  assert.equal(ipad.ridden.size, 0);
  assert.equal(ipad.routes.size, 0);

  const id = ipad.ride(clock);
  await ipad.sync();
  await mac.sync();
  // the browser cleared its storage: not a wish to delete
  ipad.ridden.clear();
  await ipad.sync();
  assert.ok(ipad.ridden.has(id));
  await mac.sync();
  assert.ok(mac.ridden.has(id));
});

await test('a list that can’t be read deletes nothing', async () => {
  const { mac, ipad, first } = await pair();
  mac.broken = true;
  await assert.rejects(mac.sync(), /disk trouble/);
  await ipad.sync();
  assert.ok(ipad.ridden.has(first));
});

await test('offline: rides wait here and go out later', async () => {
  const { s, mac, ipad } = await pair();
  s.down = true;
  const id = mac.ride(clock);
  await assert.rejects(mac.sync(), (e: SyncError) => e.code === 'offline');
  assert.ok(mac.ridden.has(id));
  s.down = false;
  await mac.sync();
  await ipad.sync();
  assert.ok(ipad.ridden.has(id));
});

await test('the other device was faster: both changes survive', async () => {
  const { s, mac, ipad } = await pair();
  mac.list[0]!.settings.ftp = 270;
  ipad.list[0]!.settings.weight = 72;
  s.before = { op: 'push', fn: async () => void (await ipad.sync()) };
  await mac.sync();
  await ipad.sync();
  assert.deepEqual(mac.list[0]!.settings, { ftp: 270, weight: 72 });
  assert.deepEqual(ipad.list[0]!.settings, { ftp: 270, weight: 72 });
});

await test('a device with its own riders joins: same person one history, nobody mixed up', async () => {
  const { mac, code } = await pair();
  // there the first rider is Anna, and Chris is the second
  const pc = new Device(mac.server, { name: 'Anna', settings: { ftp: 200 } }, { name: 'chris', settings: { ftp: 100, difficulty: 1 } });
  const hers = pc.ride(clock - 5e6, 'main');
  const his = pc.ride(clock - 6e6, 'r1');
  await pc.join(code, () => ({ main: null, r1: 0 }));
  assert.deepEqual(pc.list.map((r) => r.name), ['Anna', 'Chris']);
  assert.deepEqual(pc.list[1]!.settings, { ftp: 250, weight: 75, difficulty: 1 }, 'the synced settings win, his own fill the gaps');
  await mac.sync();
  assert.deepEqual(mac.list.map((r) => r.name), ['Chris', 'Anna']);
  assert.equal(mac.ridden.get(hers)!.summary.profile, mac.rider('Anna').id);
  assert.equal(mac.ridden.get(his)!.summary.profile, 'main');
  assert.equal([...pc.ridden.values()].filter((r) => r.summary.profile === 'r1').length, 2);
});

await test('a new account waits for the name; a placeholder never takes a real one', async () => {
  const server = new Server();
  const mac = new Device(server, { name: 'Rider' });
  mac.list[0]!.unnamed = true;
  const early = mac.ride(clock - 7e6);
  const code = await mac.turnOn();
  const inside = async () => (await lookInside(await vaultKeys(code), server.post)).fetched.items.length;
  assert.equal(await inside(), 0, 'nothing goes out before the welcome is done');
  mac.list[0] = { ...mac.list[0]!, name: 'Chris', settings: { ftp: 212 }, unnamed: false };
  await mac.sync();
  assert.equal(await inside(), 2, 'then the rider and their ride do');

  const ipad = new Device(server, { name: 'Rider' });
  ipad.list[0]!.unnamed = true;
  await ipad.join(code, () => ({ main: 0 }));
  assert.equal(ipad.list[0]!.name, 'Chris', 'logging in on a new device brings the name along');
  assert.ok(ipad.ridden.has(early));

  // an account from before, with only the placeholder in it
  const old = new Device(new Server(), { name: 'Rider' });
  const oldCode = await old.turnOn();
  const real = new Device(old.server, { name: 'Chris', settings: { ftp: 212 } }, { name: 'Veronika' });
  real.list[0]!.kit = '#e8442e';
  await real.join(oldCode, () => ({ main: 0, r1: null }));
  assert.deepEqual(real.list.map((r) => r.name), ['Chris', 'Veronika']);
  assert.equal(real.list[0]!.kit, '#e8442e');
  await old.sync();
  assert.deepEqual(old.list.map((r) => r.name), ['Chris', 'Veronika'], 'the name goes back to the other device');
});

await test('joining again keeps the recordings that are here', async () => {
  const { mac, code, first } = await pair();
  const before = mac.ridden.get(first)!.rec;
  const n = mac.writes;
  await mac.join(code, () => ({ main: 0 }));
  assert.equal(mac.ridden.get(first)!.rec, before);
  assert.equal(mac.writes, n);
});

await test('a removed rider goes everywhere, their rides stay on disk', async () => {
  const { mac, ipad } = await pair();
  mac.list.push({ id: 'r1', name: 'Guest', kit: '#000000', settings: {} });
  const id = mac.ride(clock, 'r1');
  await mac.sync();
  await ipad.sync();
  const guest = ipad.rider('Guest').id;
  assert.equal(ipad.ridden.get(id)!.summary.profile, guest);

  mac.deleted.push(`rider:${mac.state.riders.r1}`);
  mac.list.pop();
  await mac.sync();
  // someone new gets the same place on this device: not the guest, and not their rides
  mac.list.push({ id: 'r1', name: 'Eva', kit: '#111111', settings: {} });
  mac.ridden.delete(id);
  mac.deleted.push(`ride:${id}`);
  await mac.sync();
  await ipad.sync();
  assert.deepEqual(ipad.list.map((r) => r.name), ['Chris', 'Eva']);

  // the first rider on a device can't go: they stay, for that device alone
  const pc = new Device(mac.server, { name: 'Eva' });
  await pc.join(mac.state.code, (names) => ({ main: names.indexOf('Eva') }));
  mac.deleted.push(`rider:${mac.state.riders.r1}`);
  mac.list.pop();
  await mac.sync();
  await pc.sync();
  assert.ok(pc.rider('Eva'));
  pc.ride(clock, 'main');
  await pc.sync();
  await mac.sync();
  assert.deepEqual(mac.list.map((r) => r.name), ['Chris'], 'and don’t come back');
});

await test('a removed rider leaves nothing online, and every device keeps the recordings', async () => {
  const { s, mac, ipad } = await pair();
  mac.list.push({ id: 'r1', name: 'Guest', kit: '#000000', settings: {} });
  mac.plans.r1 = plan('base');
  const id = mac.ride(clock, 'r1');
  await mac.sync();
  await ipad.sync();
  const { keys, rider } = { keys: await vaultKeys(mac.state.code), rider: mac.state.riders.r1! };
  const online = async () => {
    const items = ((await s.post('pull', { v: 1, token: keys.token, since: 0 })) as { items: { id: string; data: string }[] }).items;
    const open = await Promise.all(items.map((it) => keys.open(it.id, it.data)));
    return open.filter((x) => !x.gone).map((x) => x.key);
  };
  assert.ok((await online()).includes(`ride:${id}`));

  // the iPad recorded one more for them and sends it before it hears of this
  clock += 5000;
  const late = ipad.ride(clock, ipad.rider('Guest').id);
  await ipad.sync();
  mac.deleted.push(`rider:${rider}`);
  mac.list.pop();
  await mac.sync();
  assert.deepEqual((await online()).filter((k) => k.includes(rider) || k === `ride:${id}` || k === `ride:${late}`), [], 'nothing of theirs is online');
  await ipad.sync();
  assert.deepEqual(ipad.list.map((r) => r.name), ['Chris']);
  assert.ok(mac.ridden.has(id) && ipad.ridden.has(id) && ipad.ridden.has(late), 'the recordings stay on the devices');
  const n = s.requests.filter((r) => r === 'push').length;
  await mac.sync();
  await ipad.sync();
  assert.equal(s.requests.filter((r) => r === 'push').length, n, 'and it is over');
});

await test('a rider list that got lost deletes nothing online', async () => {
  const { s, mac, ipad } = await pair();
  mac.list.push({ id: 'r1', name: 'Guest', kit: '#000000', settings: {} });
  const id = mac.ride(clock, 'r1');
  await mac.sync();
  await ipad.sync();
  mac.list.pop();
  await mac.sync();
  await ipad.sync();
  assert.ok(ipad.rider('Guest') && ipad.ridden.has(id));
  assert.ok(s.requests.length);
});

await test('a ride starts mid-sync: it stops, and carries on afterwards', async () => {
  const { mac, ipad } = await pair();
  for (let i = 0; i < 30; i++) mac.ride(clock + i * 1000);
  await mac.sync();
  const save = ipad.local.saveRide;
  ipad.local.saveRide = async (...a) => {
    await save(...a);
    if (ipad.ridden.size === 12) ipad.held = true;
  };
  await assert.rejects(ipad.sync(), (e: SyncError) => e.code === 'paused');
  assert.equal(ipad.ridden.size, 12);
  ipad.held = false;
  const n = ipad.writes;
  await ipad.sync();
  assert.equal(ipad.ridden.size, 31);
  assert.equal(ipad.writes - n, 19, 'only the ones that were missing');
});

await test('one ride that won’t store doesn’t stop the others', async () => {
  const { s, mac, ipad } = await pair();
  const bad = mac.ride(clock);
  const good = mac.ride(clock + 1000);
  await mac.sync();
  const save = ipad.local.saveRide;
  let full = true;
  ipad.local.saveRide = async (rec, ...rest) => {
    if (full && rec.id === bad) throw new Error('disk full');
    await save(rec, ...rest);
  };
  ipad.list[0]!.settings.ftp = 300;
  s.requests = [];
  assert.equal((await ipad.sync()).failed, 1);
  assert.ok(ipad.ridden.has(good) && !ipad.ridden.has(bad));
  assert.ok(s.requests.length <= 3, 'without asking over and over');
  full = false;
  assert.equal((await ipad.sync()).failed, 0);
  assert.ok(ipad.ridden.has(bad));
  await mac.sync();
  assert.equal(mac.list[0]!.settings.ftp, 300);
});

await test('settings of a newer version pass through an older one', async () => {
  const { mac, ipad } = await pair();
  const names = NAMES.splice(NAMES.indexOf('bots'), 1);
  // this device doesn't know "bots" (yet); the other one sends it
  const key = Object.keys(mac.state.values).find((k) => k.startsWith('rider:'))!;
  NAMES.push(...names);
  mac.list[0]!.settings.bots = [3];
  await mac.sync();
  NAMES.splice(NAMES.indexOf('bots'), 1);
  await ipad.sync();
  assert.equal(ipad.list[0]!.settings.bots, undefined);
  ipad.list[0]!.settings.ftp = 255;
  await ipad.sync();
  NAMES.push('bots');
  await mac.sync();
  assert.deepEqual(mac.list[0]!.settings.bots, [3]);
  assert.equal(mac.list[0]!.settings.ftp, 255);
  assert.ok(key);
});

await test('years of riding go up and down in pages', async () => {
  const s = new Server();
  const mac = new Device(s, { name: 'Chris' });
  for (let i = 0; i < 450; i++) mac.ride(clock - i * 1e7);
  const code = await mac.turnOn();
  assert.ok(s.requests.filter((r) => r === 'push').length >= 3, 'no more than 200 at once');
  const ipad = new Device(s, { name: 'Rider' });
  await ipad.join(code, () => ({ main: 0 }));
  assert.equal(ipad.ridden.size, 450);
});

await test('server: wrong keys, limits, stale changes, expiry', () => {
  const s = new Server();
  const run = (op: 'create' | 'pull' | 'push' | 'delete', body: object = {}, token = 't') => s.core.run(op, token, { v: 1, ...body }) as Record<string, unknown>;
  const fails = (code: string, fn: () => unknown) => assert.throws(fn, (e: VaultError) => e.code === code, code);
  const id = (n: number) => n.toString(16).padStart(32, '0');
  const item = (n: number, base: number, size: number) => ({ id: id(n), base, data: Buffer.alloc(size, 1).toString('base64') });

  fails('gone', () => run('pull', { since: 0 }));
  assert.equal(s.db.prepare('SELECT count(*) AS n FROM sqlite_master').get()!.n, 0, 'asking leaves nothing behind');
  run('create');
  run('create');
  fails('denied', () => run('create', {}, 'other'));
  fails('denied', () => run('pull', { since: 0 }, 'other'));
  fails('denied', () => run('delete', {}, 'other'));
  fails('version', () => run('pull', { v: 2, since: 0 }));
  for (const since of [-1, 0.5, '0', null, undefined]) fails('bad', () => run('pull', { since }));
  for (const items of [null, {}, [null], [{ id: 'x', base: 0, data: 'AA==' }], [{ id: id(1), base: 0, data: '%' }], [{ id: id(1), base: 0, data: '' }], Array(LIMITS.push + 1).fill(item(1, 0, 1))]) {
    fails('bad', () => run('push', { items }));
  }
  fails('full', () => run('push', { items: [item(1, 0, LIMITS.item + 1)] }));

  assert.deepEqual(run('push', { items: [item(1, 0, 10), item(2, 0, 10)] }), { head: 0, cursor: 2, stored: [[id(1), 1], [id(2), 2]], refused: [] });
  assert.deepEqual(run('push', { items: [item(1, 0, 10), item(2, 2, 10)] }), { head: 2, cursor: 3, stored: [[id(2), 3]], refused: [id(1)] });

  // pages of a megabyte, in order, nothing twice
  run('push', { items: [item(3, 0, 600_000), item(4, 0, 600_000)] });
  const a = run('pull', { since: 0 }) as { items: { seq: number }[]; cursor: number; more: boolean };
  const b = run('pull', { since: a.cursor }) as typeof a;
  assert.deepEqual([a.items.map((x) => x.seq), a.more, b.items.map((x) => x.seq), b.more], [[1, 3, 4], true, [5], false]);

  // full: nothing of that push stays, and making things smaller still works
  for (let n = 10; ; n++) {
    const { bytes } = s.db.prepare('SELECT bytes FROM vault').get() as { bytes: number };
    if (bytes + LIMITS.item > LIMITS.vault) break;
    run('push', { items: [item(n, 0, LIMITS.item)] });
  }
  const before = s.db.prepare('SELECT seq, bytes, items FROM vault').get();
  fails('full', () => run('push', { items: [item(500, 0, 10), item(501, 0, LIMITS.item)] }));
  assert.deepEqual(s.db.prepare('SELECT seq, bytes, items FROM vault').get(), before);
  assert.equal(s.db.prepare('SELECT count(*) AS n FROM items WHERE id = ?').get(id(500))!.n, 0);
  run('push', { items: [item(3, 4, 10)] });

  clock += EXPIRES_MS / 2;
  run('pull', { since: 0 });
  clock += EXPIRES_MS / 2 + 1;
  s.core.alarm();
  assert.ok(s.alarm! > clock, 'in use: looks again later');
  run('pull', { since: 0 });
  clock += EXPIRES_MS;
  s.core.alarm();
  fails('gone', () => run('pull', { since: 0 }));

  run('create');
  run('delete');
  fails('gone', () => run('pull', { since: 0 }));
});

await test('account: email and password open the key, and only together', async () => {
  const FAST = 1000;
  const [a, again, wrong, other] = await Promise.all([
    accountKeys('Chris@Example.com ', 'correct horse', FAST), accountKeys('chris@example.com', 'correct horse', FAST),
    accountKeys('chris@example.com', 'correct horsf', FAST), accountKeys('anna@example.com', 'correct horse', FAST),
  ]);
  assert.ok(isVaultId(a.id));
  assert.equal(a.id, await accountId('chris@example.com'));
  assert.deepEqual([again.id, again.token], [a.id, a.token], 'however the email is typed');
  assert.equal(wrong.id, a.id);
  assert.notEqual(wrong.token, a.token);
  assert.notEqual(other.token, a.token, 'the same password of someone else');
  const code = newCode();
  const key = await a.wrap(code);
  assert.equal(await again.unwrap(key), code);
  await assert.rejects(wrong.unwrap(key));
  await assert.rejects(other.unwrap(key));
  // é typed as one character or as e and an accent
  assert.equal((await accountKeys('a@b.at', 'caf\u00e9 caf\u00e9', FAST)).token, (await accountKeys('a@b.at', 'cafe\u0301 cafe\u0301', FAST)).token);
  for (const p of ['1234567890', 'aaaaaaaaaaaa', 'Password123', 'passwort2026'.slice(0, 11), 'chrisperkles1', 'qwertzuiop1']) assert.ok(easyPassword(p, 'ChrisPerkles@b.at'), p);
  for (const p of ['blue bike rain', 'Xk2-9fLq81', 'gaisberg um sieben']) assert.ok(!easyPassword(p, 'chris@b.at'), p);
  assert.ok(isEmail(' a@b.at ') && !isEmail('a@b') && !isEmail('a b@c.at'));
});

await test('account server: one per email, new password with the key, guessing gets slow, goes with its vault', async () => {
  const { store, state } = database();
  const core = new AccountCore(store, () => clock);
  const vault = 'f'.repeat(32);
  const run = (op: AccountOp, req: object) => core.run(op, { v: 1, ...req } as AccountInput) as Record<string, unknown>;
  const fails = (code: string, fn: () => unknown) => assert.throws(fn, (e: VaultError) => e.code === code, code);

  fails('denied', () => run('login', { token: 'pw' }));
  assert.equal(state.db.prepare('SELECT count(*) AS n FROM sqlite_master').get()!.n, 0, 'asking leaves nothing behind');
  for (const bad of [{ key: 'k', vault }, { key: 'k', owner: 'o' }, { owner: 'o', vault }, { key: 'k'.repeat(401), owner: 'o', vault }]) fails('bad', () => run('create', { token: 'pw', ...bad }));
  run('create', { token: 'pw', owner: 'own', key: 'sealed', vault });
  fails('taken', () => run('create', { token: 'x', owner: 'x', key: 'x', vault }));
  assert.deepEqual(run('login', { token: 'pw' }), { key: 'sealed' });
  fails('version', () => run('login', { v: 2, token: 'pw' }));

  // the password alone can't change or delete anything, the key can
  fails('denied', () => run('password', { token: 'pw', next: 'new', key: 'resealed' }));
  fails('denied', () => run('delete', { token: 'pw' }));
  fails('bad', () => run('password', { token: 'own', key: 'resealed' }));
  run('password', { token: 'own', next: 'new', key: 'resealed' });
  fails('denied', () => run('login', { token: 'pw' }));
  assert.deepEqual(run('login', { token: 'new' }), { key: 'resealed' });

  for (let i = 1; i < FREE_TRIES; i++) fails('denied', () => run('login', { token: 'guess' }));
  fails('locked', () => run('login', { token: 'guess' }));
  fails('locked', () => run('login', { token: 'new' }));
  clock += 61_000;
  fails('locked', () => run('login', { token: 'guess' }));
  clock += 61_000;
  fails('locked', () => run('login', { token: 'new' }));
  run('password', { token: 'own', next: 'newer', key: 'again' });
  assert.deepEqual(run('login', { token: 'newer' }), { key: 'again' }, 'the key opens it right away');

  await core.alarm(async (v) => v === vault);
  assert.ok(state.alarm! > clock);
  assert.ok(run('login', { token: 'newer' }));
  await core.alarm(async () => false);
  fails('denied', () => run('login', { token: 'newer' }));
  run('create', { token: 'pw', owner: 'own', key: 'sealed', vault });
  run('delete', { token: 'own' });
  fails('denied', () => run('login', { token: 'pw' }));
  run('create', { token: 'pw', owner: 'own', key: 'sealed', vault });
  assert.equal(core.vault(), vault);
  core.erase();
  assert.equal(core.vault(), null);
  run('create', { token: 'pw2', owner: 'own2', key: 'sealed', vault });
});

await test('logging in where someone already rides: who is who', () => {
  const there = (...names: string[]) => names.map((name, i) => ({ id: `id${i}`, name, kit: '#fff', made: i }));
  const here = (...names: string[]) => names.map((name, i) => ({ id: i ? `r${i}` : 'main', name }));
  assert.deepEqual(matchRiders(here('Chris'), there('Anna', 'chris ')), { who: { main: 'id1' }, sure: true });
  assert.deepEqual(matchRiders(here('Chris', 'Eva'), there('Chris')), { who: { main: 'id0', r1: null }, sure: true }, 'Eva is new there');
  assert.deepEqual(matchRiders(here('Rider'), there('Chris')), { who: { main: 'id0' }, sure: false }, 'probably, but ask');
  assert.deepEqual(matchRiders(here('Eva'), there('Chris', 'Anna')), { who: { main: null }, sure: false });
  assert.deepEqual(matchRiders(here('Chris', 'Chris'), there('Chris', 'Chris')).who, { main: 'id0', r1: 'id1' });
  assert.deepEqual(matchRiders(here('Chris'), []), { who: { main: null }, sure: true });
});

await test('the account deleted on one device: the other hears about it and keeps its rides', async () => {
  const { s, mac, ipad, first } = await pair();
  await s.post('delete', { v: 1, token: (await vaultKeys(mac.state.code)).token });
  await assert.rejects(ipad.sync(), (e: SyncError) => e.code === 'gone');
  assert.ok(ipad.ridden.has(first));
});

console.warn = warn;
console.log(`\n${passed} sync tests passed`);
