// Replays a real ride's Bluetooth trace (Settings ▸ Record Bluetooth) through the device hub: a Proform TDF v2
// trainer (FTMS) and a TICKR strap, 2026-12-11, the first 215 s. The fake devices say what the real
// ones said, on the real clock, and the hub has to read it, answer it and record it the same way.
// Run with: node scripts/test-btrace-replay.ts
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import * as ftms from '../src/devices/ftms.ts';
import { parseHeartRate } from '../src/devices/hrs.ts';
import type { Trace, TraceEntry } from '../src/devices/btrace.ts';

const trace: Trace = JSON.parse(readFileSync(new URL('./fixtures/bttrace-proform-ride.json', import.meta.url), 'utf8'));
const entries = trace.entries;

const store = new Map<string, string>();
Object.defineProperty(globalThis, 'localStorage', {
  configurable: true,
  value: {
    getItem: (k: string) => store.get(k) ?? null,
    setItem: (k: string, v: string) => void store.set(k, String(v)),
    removeItem: (k: string) => void store.delete(k),
  },
});

const bytes = (hex: string) => Uint8Array.from(hex.match(/../g) ?? [], (h) => parseInt(h, 16));
const view = (hex: string) => new DataView(bytes(hex).buffer);
const hexOf = (u: Uint8Array) => [...u].map((b) => b.toString(16).padStart(2, '0')).join('');
const uuid = (n: number | string) => (typeof n === 'number' ? `0000${n.toString(16).padStart(4, '0')}-0000-1000-8000-00805f9b34fb` : n);

// ---- fake devices that keep the notification handlers so the test can fire them ----

type Handler = () => void;
const slots = new Map<string, { value?: DataView; handlers: Set<Handler> }>();
const writes: string[] = [];

function fakeDevice(id: string, name: string, services: number[]) {
  const gatt = {
    connected: false,
    async connect() {
      gatt.connected = true;
      return gatt;
    },
    disconnect() {},
    async getPrimaryService(s: number | string) {
      if (!services.includes(s as number)) throw new Error(`no service ${s}`);
      const svc = {
        device,
        async getCharacteristic(c: number | string) {
          const key = `${name}|${uuid(c)}`;
          const slot = slots.get(key) ?? { handlers: new Set<Handler>() };
          slots.set(key, slot);
          return {
            uuid: uuid(c),
            service: svc,
            properties: { write: c === ftms.FTMS_CONTROL_POINT, writeWithoutResponse: false, notify: true },
            get value() {
              return slot.value;
            },
            addEventListener: (_t: string, h: Handler) => void slot.handlers.add(h),
            async startNotifications() {},
            async readValue() {
              return view('3a');
            },
            async writeValueWithResponse(d: Uint8Array) {
              writes.push(hexOf(d));
              // the trainer answers every Control Point write: "response to opcode d[0]: success"
              queueMicrotask(() => fire(name, ftms.FTMS_CONTROL_POINT, hexOf(Uint8Array.of(0x80, d[0], 0x01))));
            },
            async writeValueWithoutResponse() {
              throw new Error('the Proform takes acknowledged writes');
            },
          };
        },
      };
      return svc;
    },
  };
  const device = { id, name, gatt, addEventListener() {}, removeEventListener() {} };
  return device;
}

function fire(name: string, chr: number | string, hex: string) {
  const slot = slots.get(`${name}|${uuid(chr)}`);
  if (!slot) return;
  slot.value = view(hex);
  for (const h of slot.handlers) h();
}

const trainer = fakeDevice('P', 'Proform TDF v2', [0x1826]);
const strap = fakeDevice('H', 'HR strap', [0x180d]);
const bluetooth = { getDevices: async () => [trainer, strap], requestDevice: async () => trainer };
Object.defineProperty(globalThis, 'navigator', { configurable: true, value: { bluetooth } });
console.info = () => {};

// the clock the ride ran on: the hub's freshness and its 1 s send limit follow it
let clock = Date.parse(trace.started);
Date.now = () => clock;

const { createDeviceHub } = await import('../src/devices/index.ts');
const btrace = await import('../src/devices/btrace.ts');

let n = 0;
async function t(name: string, fn: () => Promise<void> | void) {
  await fn();
  n++;
  console.log(`ok - ${name}`);
}
const settle = () => new Promise((r) => setImmediate(r));
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

const BIKE = uuid(ftms.INDOOR_BIKE_DATA);
const CP = uuid(ftms.FTMS_CONTROL_POINT);
const HR_CHR = uuid(0x2a37);
const bike = entries.filter((e) => e.dir === 'n' && e.chr === BIKE);
const simWrites = entries.filter((e) => e.dir === 'w');

// ---- the trace itself ----

await t('trace: format, order, and a notification about once a second from the trainer', () => {
  assert.equal(trace.format, 'serpentine-bttrace');
  assert.equal(trace.dropped, 0);
  for (let i = 1; i < entries.length; i++) assert.ok(entries[i].t >= entries[i - 1].t, `entry ${i} is in order`);
  const gaps = bike.slice(1).map((e, i) => e.t - bike[i].t).sort((a, b) => a - b);
  const median = gaps[Math.floor(gaps.length / 2)];
  assert.ok(median > 900 && median < 1100, `trainer notifies at ${median} ms`);
});

await t('ftms: every real Indoor Bike Data notification parses to speed, cadence and power', () => {
  for (const e of bike) {
    assert.equal(e.hex!.slice(0, 4), '4400', 'flags: cadence and power, speed present');
    const d = ftms.parseIndoorBikeData(view(e.hex!));
    assert.ok(d.speed !== undefined && d.speed >= 0 && d.speed < 80, `speed ${d.speed}`);
    assert.ok(d.cadence !== undefined && d.cadence >= 0 && d.cadence < 200, `cadence ${d.cadence}`);
    assert.ok(d.power !== undefined && d.power >= 0 && d.power < 1500, `power ${d.power}`);
  }
  const pedalling = bike.map((e) => ftms.parseIndoorBikeData(view(e.hex!))).filter((d) => (d.power ?? 0) > 100);
  assert.ok(pedalling.length > 100, 'the ride has real pedalling in it');
});

await t('ftms: every Set Indoor Bike Simulation the app sent round-trips through the encoder', () => {
  assert.ok(simWrites.length > 10);
  for (const e of simWrites) {
    const d = view(e.hex!);
    assert.equal(d.byteLength, 7);
    assert.equal(d.getUint8(0), ftms.OP_SET_SIM_PARAMS);
    const params = { windSpeed: d.getInt16(1, true) / 1000, grade: d.getInt16(3, true) / 100, crr: d.getUint8(5) * 0.0001, cw: d.getUint8(6) * 0.01 };
    assert.equal(hexOf(ftms.encodeSimParams(params)), e.hex, 'same bytes back');
    assert.equal(e.ack, true);
  }
});

await t('ftms: the trainer answered every write with success, in order, within a second', () => {
  let pending: TraceEntry | undefined;
  let answered = 0;
  for (const e of entries.filter((x) => x.chr === CP)) {
    if (e.dir === 'w') {
      assert.equal(pending, undefined, 'one write at a time');
      pending = e;
    } else {
      const r = ftms.parseControlResponse(view(e.hex!));
      assert.ok(pending && r, 'a response follows a write');
      assert.equal(r.requestOp, bytes(pending.hex!)[0]);
      assert.equal(r.result, ftms.RESULT_SUCCESS);
      assert.ok(e.t - pending.t < 1000, `answered in ${Math.round(e.t - pending.t)} ms`);
      pending = undefined;
      answered++;
    }
  }
  assert.ok(answered >= simWrites.length - 1);
});

// ---- the hub, fed the same ride ----

let handshake: string[] = [];
const hub = createDeviceHub();
btrace.setRecording(true);
store.set('serpentine.devices', JSON.stringify({ trainer: 'P', hr: 'H' }));

await t('hub: reconnects the Proform as a controllable FTMS trainer and the strap as heart rate', async () => {
  await hub.reconnectKnown();
  for (let i = 0; i < 150 && hub.devices.filter((d) => d.state === 'connected').length < 2; i++) await sleep(20);
  assert.equal(hub.devices.find((d) => d.id === 'P')?.protocol, 'ftms');
  assert.equal(hub.hasControllableTrainer, true);
  assert.equal(hub.devices.find((d) => d.id === 'H')?.protocol, 'hrs');
  assert.equal(writes[0], '00', 'Request Control comes first');
  assert.ok(writes.includes('07'), 'then Start');
  handshake = [...writes];
  assert.equal(writes.at(-1), '11000000002833', 'and the idle road: flat, rolling resistance 0.004, wind 0.51, as the ride began');
  writes.length = 0;
});

const t0 = clock;
let skew = 0; // the ride's own shifts forced writes closer than the hub's 1 s limit; setMode replays them one second apart
let sampled = 0;
let lastHr: number | undefined;
let checkedHr = 0;
for (const e of entries) {
  clock = t0 + e.t + skew;
  if (e.dir === 'n' && e.chr === BIKE) {
    fire(e.dev, ftms.INDOOR_BIKE_DATA, e.hex!);
    if (++sampled % 25 === 0) {
      const d = ftms.parseIndoorBikeData(view(e.hex!));
      await sleep(130); // the hub batches what it reports to the app
      assert.equal(hub.metrics.power, d.power, `power at ${e.t}`);
      assert.equal(hub.metrics.cadence, d.cadence, `cadence at ${e.t}`);
      if (lastHr !== undefined) {
        assert.equal(hub.metrics.heartRate, lastHr, `heart rate at ${e.t}`);
        checkedHr++;
      }
    }
  } else if (e.dir === 'n' && e.chr === HR_CHR) {
    fire(e.dev, 0x2a37, e.hex!);
    lastHr = parseHeartRate(view(e.hex!)) ?? lastHr;
  } else if (e.dir === 'w') {
    const d = view(e.hex!);
    clock += 1000;
    skew += 1000;
    // what the ride sent was already geared, so rolling resistance and wind coefficient are zero in it
    hub.setMode({ kind: 'sim', params: { grade: d.getInt16(3, true) / 100, crr: d.getUint8(5) * 0.0001, cw: d.getUint8(6) * 0.01 } });
    await settle();
    await settle();
  }
}

await t('handshake: the hub opens the connection in the order the real one did, and the Proform answered each step', () => {
  // from the 2026-12-12 trace, which has the connection in it (setup run 3 is the trainer's)
  const real = JSON.parse(readFileSync(new URL('./fixtures/bttrace-proform-handshake.json', import.meta.url), 'utf8')) as Trace;
  const mine = real.entries.filter((e) => e.setup !== undefined && e.dev === 'Proform TDF v2');
  assert.deepEqual(mine.filter((e) => e.dir === 'w').map((e) => e.hex), handshake, 'writes: Request Control, Start, idle road');
  assert.deepEqual(
    mine.filter((e) => e.dir === 'n' && e.chr === uuid(ftms.FTMS_CONTROL_POINT)).map((e) => e.hex),
    ['800001', '800701', '801101'],
    'the Proform said yes to each',
  );
  const feature = mine.find((e) => e.dir === 'r' && e.chr === uuid(ftms.FTMS_FEATURE));
  assert.equal(feature?.hex, '8240000004200000', 'Feature: cadence, resistance level, power; targets: resistance and bike simulation');
  const fv = view(feature!.hex!);
  assert.equal(fv.getUint32(4, true) & (1 << 3), 0, 'no target-power setting, so no ERG on this trainer');
  assert.ok(mine.every((e) => e.t >= 5000 && e.t < 5300), 'the handshake took about 0.2 s');
});

await t('hub: power, cadence and heart rate follow the replayed notifications', () => {
  assert.ok(sampled > 200, 'a few minutes of notifications');
  assert.ok(checkedHr >= 5, 'the strap was checked too');
});

await t('hub: sends the ride\'s simulation writes in order, byte for byte', () => {
  const sent = writes.filter((w) => w.startsWith('11'));
  // the hub holds back a change under 0.1 % (a step of exactly 0.1 can fall under it in floating point), so a few
  // of the ride's finest steps are missing; every write it does make is one the ride made, in the same order
  const wanted = simWrites.slice(1).map((e) => e.hex!); // the first went out at connection
  let at = 0;
  for (const w of sent) {
    const i = wanted.indexOf(w, at);
    assert.ok(i >= 0, `${w} was in the ride, after the one before it`);
    at = i + 1;
  }
  assert.ok(sent.length >= wanted.length * 0.6, `${sent.length} of ${wanted.length} writes made`);
});

await t('recorder: the hub traces the replay the way the ride was traced', () => {
  const mine = btrace.takeTrace();
  assert.ok(mine, 'something was recorded');
  assert.equal(mine.dropped, 0);
  const key = (e: TraceEntry) => `${e.dir} ${e.dev} ${e.chr} ${e.hex}${e.ack === undefined ? '' : ` ack=${e.ack}`}`;
  // the replay also records the connection handshake and the answers it made up, which the real trace began after
  const ride = (e: TraceEntry) => e.dir === 'n' && (e.chr === BIKE || e.chr === HR_CHR);
  assert.deepEqual(mine.entries.filter(ride).map(key), entries.filter(ride).map(key));
  assert.ok(mine.entries.some((e) => e.dir === 'w' && e.hex === '00' && e.ack === true), 'the handshake write is in it, acknowledged');
  assert.ok(mine.entries.some((e) => e.dir === 'n' && e.chr === CP && e.hex === '801101'), 'and so is the trainer\'s answer');
});

await t('recorder: the next ride\'s trace still has the handshake, before its time zero', () => {
  // the first ride ended (takeTrace above); the same connections carry on into a second one
  clock += 5000;
  fire('Proform TDF v2', ftms.INDOOR_BIKE_DATA, bike[0].hex!);
  fire('HR strap', 0x2a37, '0644');
  const second = btrace.takeTrace();
  assert.ok(second, 'a ride with notifications is a trace');
  const before = second.entries.filter((e) => e.t < 0);
  assert.ok(before.some((e) => e.dir === 'w' && e.hex === '00'), 'Request Control is there');
  assert.ok(before.some((e) => e.dir === 'w' && e.hex === '07'), 'and Start');
  assert.ok(before.some((e) => e.dir === 'n' && e.chr === CP && e.hex === '800001'), 'and the answer to it');
  assert.ok(before.some((e) => e.dir === 'e' && e.dev === 'HR strap' && e.msg?.includes('connected as hr')), 'the strap too');
  assert.ok(before.every((e) => e.setup !== undefined), 'only handshake entries are carried');
  assert.equal(second.entries.filter((e) => e.t >= 0 && e.chr === BIKE).length, 1);
  // ... and a trace with nothing new in it is no trace
  assert.equal(btrace.takeTrace(), null);
});

console.log(`${n} replay tests passed`);
process.exit(0);
