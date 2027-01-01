// The device hub against fake Bluetooth devices: saved devices per rider, reconnecting them, and a device
// keeping one role. Run with: node scripts/test-hub.ts
import assert from 'node:assert/strict';

// ---- fakes: storage, and Bluetooth devices that answer every GATT call ----

const store = new Map<string, string>();
Object.defineProperty(globalThis, 'localStorage', {
  configurable: true,
  value: {
    getItem: (k: string) => store.get(k) ?? null,
    setItem: (k: string, v: string) => void store.set(k, String(v)),
    removeItem: (k: string) => void store.delete(k),
  },
});

const FTMS = 0x1826;
const HR = 0x180d;

function fakeChar() {
  return {
    properties: { write: true, writeWithoutResponse: false, notify: true },
    value: undefined,
    addEventListener() {},
    async startNotifications() {},
    async readValue() {
      return new DataView(Uint8Array.of(80).buffer);
    },
    async writeValueWithResponse() {},
    async writeValueWithoutResponse() {},
  };
}

function fakeDevice(id: string, name: string, services: number[]) {
  const handlers = new Set<() => void>();
  const gatt = {
    connected: false,
    async connect() {
      gatt.connected = true;
      return gatt;
    },
    disconnect() {
      if (!gatt.connected) return;
      gatt.connected = false;
      for (const h of handlers) h();
    },
    async getPrimaryService(uuid: number | string) {
      if (!services.includes(uuid as number)) throw new Error(`no service ${uuid}`);
      const svc = { device, getCharacteristic: async (c: number | string) => ({ ...fakeChar(), uuid: String(c), service: svc }) };
      return svc;
    },
  };
  const device = {
    id,
    name,
    gatt,
    addEventListener: (type: string, h: () => void) => type === 'gattserverdisconnected' && handlers.add(h),
    removeEventListener: (_type: string, h: () => void) => handlers.delete(h),
  };
  return device;
}

type Fake = ReturnType<typeof fakeDevice>;
const bluetooth = {
  nearby: [] as Fake[],
  picked: null as Fake | null,
  async getDevices() {
    return bluetooth.nearby;
  },
  async requestDevice() {
    if (!bluetooth.picked) throw new Error('User cancelled the requestDevice() chooser.');
    return bluetooth.picked;
  },
};
Object.defineProperty(globalThis, 'navigator', { configurable: true, value: { bluetooth } });
// device events are logged; keep the test output to the results
console.info = () => {};

const { createDeviceHub } = await import('../src/devices/index.ts');
const btrace = await import('../src/devices/btrace.ts');
// Record Bluetooth on for the whole run; the last tests read what it caught
btrace.setRecording(true);

const until = async (cond: () => boolean, ms: number, what: string) => {
  const end = Date.now() + ms;
  while (!cond()) {
    if (Date.now() > end) throw new Error(`timed out waiting for ${what}`);
    await new Promise((r) => setTimeout(r, 50));
  }
};

let n = 0;
async function t(name: string, fn: () => Promise<void>) {
  await fn();
  n++;
  console.log(`ok - ${name}`);
}

// ---- tests ----

const kickr = fakeDevice('Q', 'KICKR CORE 8663', [FTMS]);
const tickr = fakeDevice('A', 'TICKR 0C64', [HR]);

const hub = createDeviceHub();

await t('reconnect: a trainer saved as power meter too comes back as the trainer', async () => {
  // as saved by the app on 2026-10-26
  store.set('serpentine.devices', JSON.stringify({ trainer: 'Q', hr: 'A', power: 'Q' }));
  bluetooth.nearby = [kickr, tickr];
  await hub.reconnectKnown();
  await until(() => hub.devices.filter((d) => d.state === 'connected').length === 2, 3000, 'both devices');
  const trainer = hub.devices.find((d) => d.id === 'Q')!;
  assert.ok(trainer.capabilities.includes('control'), 'the KICKR controls resistance');
  assert.equal(hub.hasControllableTrainer, true);
  assert.equal(hub.devices.find((d) => d.id === 'A')?.protocol, 'hrs');
  // the double entry is gone from storage
  assert.deepEqual(JSON.parse(store.get('serpentine.devices')!), { trainer: 'Q', hr: 'A' });
  assert.deepEqual(hub.searching, []);
});

await t('pairing: the trainer picked again as power meter stays the trainer', async () => {
  bluetooth.picked = kickr;
  await assert.rejects(hub.pairPowerMeter(), /already connected as your smart trainer/);
  assert.equal(hub.hasControllableTrainer, true);
  assert.deepEqual(JSON.parse(store.get('serpentine.devices')!), { trainer: 'Q', hr: 'A' });
});

await t('reconnect: a dropped device comes back by itself, and its connection says so on the way', async () => {
  assert.equal(hub.connections.hr.state, 'connected', 'before any reading');
  tickr.gatt.disconnect();
  await until(() => hub.connections.hr.state !== 'connected', 500, 'the drop to show');
  assert.equal(hub.connections.hr.state, 'reconnecting');
  assert.equal(hub.connections.hr.device?.name, 'TICKR 0C64', 'the name stays');
  assert.equal(hub.connections.trainer.state, 'connected');
  await until(() => hub.connections.hr.state === 'connected', 3000, 'the strap back');
  assert.equal(hub.connections.hr.device?.lost, undefined);
});

await t('connections: the simulator is in none, and readings alone keep the same object', async () => {
  hub.setSimulator(true);
  await until(() => hub.simulatorEnabled && hub.metrics.power !== undefined, 3000, 'the simulator');
  const was = hub.connections, seen = new Set<number | undefined>();
  const off = hub.subscribe(() => seen.add(hub.metrics.power));
  await until(() => seen.size > 2, 8000, 'new readings');
  off();
  assert.equal(hub.connections, was);
  assert.equal(was.power.state, 'disconnected');
  hub.setSimulator(false);
});

await t('reconnect: a saved device that is asleep at start is found when it wakes up', async () => {
  for (const d of [...hub.devices]) await hub.disconnect(d.id);
  const ride = fakeDevice('Z', 'Zwift Ride', [HR]);
  // the second rider of the household
  store.set('serpentine.profiles', JSON.stringify([{ id: 'main', name: 'A', kit: '#e8442e' }, { id: 'r1', name: 'B', kit: '#2e7de8' }]));
  store.set('serpentine.profile', JSON.stringify('r1'));
  store.set('serpentine.devices.r1', JSON.stringify({ hr: 'Z' }));
  bluetooth.nearby = [];
  const h2 = createDeviceHub();
  await h2.reconnectKnown();
  assert.deepEqual(h2.searching, ['hr'], 'still looking');
  assert.deepEqual(h2.missing, ['hr']);
  await until(() => h2.connections.hr.state === 'searching', 500, 'a search alone to show');
  assert.equal(h2.connections.hr.device, null);
  bluetooth.nearby = [ride];
  await until(() => h2.devices.some((d) => d.id === 'Z' && d.state === 'connected'), 8000, 'the woken device');
  await until(() => h2.searching.length === 0, 1000, 'the search to end');
  // the other rider's saved devices are untouched
  assert.equal(store.get('serpentine.devices'), JSON.stringify({}));
  await h2.disconnect('Z');
  await until(() => h2.connections.hr.state === 'disconnected', 500, 'no stale dot');
  assert.equal(h2.connections.hr.device, null, 'no stale name');
});

await t('Zwift Ride: both sides stay linked and saved, and a press both report counts once', async () => {
  const keypad = (mask: number) => {
    // field 1, varint: the button map, a cleared bit is a pressed button
    let v = (0xffffffff & ~mask) >>> 0;
    const out = [0x23, 0x08];
    while (v > 127) { out.push((v % 128) | 128); v = Math.floor(v / 128); }
    return Uint8Array.of(...out, v);
  };
  const side = (id: string) => {
    const d = fakeDevice(id, 'Zwift Ride', []);
    const heard: (() => void)[] = [];
    const ch = { ...fakeChar(), value: undefined as DataView | undefined, addEventListener: (_: string, f: () => void) => void heard.push(f) };
    d.gatt.getPrimaryService = async (uuid: number | string) => {
      if (typeof uuid === 'number') throw new Error('no service');
      return { getCharacteristic: async () => ch } as never;
    };
    return { d, press: (mask: number) => { for (const m of [mask, 0]) { ch.value = new DataView(keypad(m).buffer); heard[0]!(); } } };
  };
  const left = side('L'), right = side('R');
  store.set('serpentine.devices.r1', JSON.stringify({ controller: 'R' }));
  bluetooth.nearby = [right.d];
  const h = createDeviceHub();
  await h.reconnectKnown();
  await until(() => h.devices.some((d) => d.id === 'R' && d.state === 'connected'), 3000, 'the right side');
  bluetooth.picked = left.d;
  await h.pairController();
  await until(() => h.devices.filter((d) => d.state === 'connected').length === 2, 1000, 'both sides');
  assert.deepEqual(JSON.parse(store.get('serpentine.devices.r1')!), { controller: 'R', controller2: 'L' });
  const got: string[] = [];
  h.onButton((b) => got.push(b));
  left.press(0x200);
  assert.deepEqual(got, ['shiftUpL']);
  right.press(0x2000);
  left.press(0x2000);
  assert.equal(got.length, 2, 'passed on by the left side: still one press');
  right.press(0x2000);
  right.press(0x2000);
  assert.equal(got.length, 4, 'quick presses on one side all count');
  // the next start brings both back
  for (const d of [left.d, right.d]) d.gatt.connected = false;
  bluetooth.nearby = [left.d, right.d];
  const h2 = createDeviceHub();
  await h2.reconnectKnown();
  await until(() => h2.devices.filter((d) => d.state === 'connected').length === 2, 3000, 'both sides');
  assert.deepEqual(JSON.parse(store.get('serpentine.devices.r1')!), { controller: 'R', controller2: 'L' });
  await h2.disconnect('L');
  assert.deepEqual(JSON.parse(store.get('serpentine.devices.r1')!), { controller: 'R' });
  store.delete('serpentine.devices.r1');
});

await t('reconnect: off means no search', async () => {
  store.set('serpentine.devices.r1', JSON.stringify({ hr: 'Z' }));
  const h3 = createDeviceHub();
  h3.setAutoConnect(false);
  await h3.reconnectKnown();
  assert.deepEqual(h3.searching, []);
  assert.equal(h3.devices.length, 0);
  h3.setAutoConnect(true);
  store.delete('serpentine.autoConnect');
  for (const d of [...h3.devices]) await h3.disconnect(d.id);
});

await t('record bluetooth: control writes, reads and device events are in the trace', async () => {
  const trace = btrace.takeTrace();
  assert.ok(trace, 'a trace was kept');
  assert.equal(trace.format, 'serpentine-bttrace');
  const e = trace.entries;
  const kickrWrites = e.filter((x) => x.dir === 'w' && x.dev === 'KICKR CORE 8663');
  assert.ok(kickrWrites.some((x) => x.hex === '00' && x.ack === true), 'FTMS Request Control written with response');
  assert.ok(kickrWrites.some((x) => x.hex === '07'), 'FTMS Start written');
  assert.ok(e.some((x) => x.dir === 'r' && x.dev === 'KICKR CORE 8663' && x.hex === '50'), 'FTMS feature read');
  assert.ok(e.some((x) => x.dir === 'e' && /KICKR CORE 8663 connected as trainer/.test(x.msg ?? '')), 'connect event');
  assert.ok(e.some((x) => x.dir === 'e' && /lost, reconnecting/.test(x.msg ?? '')), 'dropout event');
  assert.ok(e.every((x, i) => i === 0 || x.t >= e[i - 1]!.t), 'times only go forward');
});

await t('record bluetooth: off keeps nothing', async () => {
  btrace.setRecording(false);
  btrace.traceEvent('ignored');
  assert.equal(btrace.takeTrace(), null);
  assert.equal(btrace.toHex(Uint8Array.of(0, 0x0f, 0xff)), '000fff');
});

// ---- trainer control: what reaches the trainer when the link is slow or says no ----

const CONTROL_POINT = 0x2ad9;
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** A trainer that notes every write that gets through; writes can be held back or failed, and it can answer. */
async function scriptedTrainer(id: string, services: (number | string)[]) {
  const wrote: string[] = []; // control point writes, as hex
  let gate: Promise<void> | null = null;
  let open: () => void = () => {};
  const rig = {
    wrote,
    failWrite: (_hex: string): boolean => false,
    hold() {
      gate = new Promise<void>((r) => (open = r));
    },
    release() {
      gate = null;
      open();
    },
    answer: (_bytes: number[]) => {},
  };
  const device = fakeDevice(id, id, []);
  const heard: (() => void)[] = []; // everyone listening to the control point
  device.gatt.getPrimaryService = async (uuid: number | string) => {
    if (!services.includes(uuid)) throw new Error(`no service ${uuid}`);
    const svc = {
      device,
      getCharacteristic: async (c: number | string) => {
        const ch = {
          ...fakeChar(),
          uuid: String(c),
          service: svc,
          value: undefined as DataView | undefined,
          addEventListener(_type: string, h: () => void) {
            if (c !== CONTROL_POINT) return;
            heard.push(h);
            rig.answer = (bytes) => {
              ch.value = new DataView(Uint8Array.from(bytes).buffer);
              for (const f of heard) f();
            };
          },
          async writeValueWithResponse(data: Uint8Array) {
            if (c !== CONTROL_POINT) return;
            const hex = btrace.toHex(data);
            if (gate) await gate;
            if (rig.failWrite(hex)) throw new Error('write failed');
            wrote.push(hex);
          },
        };
        return ch;
      },
    };
    return svc;
  };
  const h = createDeviceHub();
  bluetooth.picked = device;
  await h.pairTrainer();
  await until(() => h.hasControllableTrainer, 3000, 'the trainer');
  await sleep(400);
  wrote.length = 0;
  return { ...rig, rig, hub: h, done: () => h.disconnect(id) };
}

const isErg = (hex: string) => hex.startsWith('05');
const isSim = (hex: string) => hex.startsWith('11');

await t('control: on a slow link, targets the ride has left are never sent', async () => {
  const { rig, hub: h, done } = await scriptedTrainer('SLOW', [FTMS]);
  rig.hold();
  h.setMode({ kind: 'erg', watts: 200 }); // on its way
  await sleep(20);
  h.setMode({ kind: 'erg', watts: 210 });
  h.setMode({ kind: 'erg', watts: 220 });
  await sleep(300);
  h.setMode({ kind: 'idle' });
  await sleep(300);
  rig.release();
  await sleep(300);
  assert.deepEqual(rig.wrote.filter(isErg), ['05c800'], 'only the one already on its way');
  assert.ok(isSim(rig.wrote.at(-1) ?? ''), `ends on the flat road, wrote ${rig.wrote}`);
  await done();
});

await t('control: a Zwift trainer whose way out of ERG fails is told again', async () => {
  const { rig, hub: h, done } = await scriptedTrainer('ZWIFT', [FTMS, '0000fc82-0000-1000-8000-00805f9b34fb']);
  h.setMode({ kind: 'erg', watts: 250 });
  await sleep(300);
  let failed = 0;
  rig.failWrite = (hex) => isSim(hex) && failed++ === 0;
  h.setMode({ kind: 'sim', params: { grade: 3 } });
  await until(() => rig.wrote.some(isSim), 3000, 'a second try at leaving ERG');
  assert.ok(failed >= 1);
  await done();
});

await t('control: after "not permitted" the trainer gets the current mode, not the refused target', async () => {
  const { rig, hub: h, done } = await scriptedTrainer('REFUSE', [FTMS]);
  h.setMode({ kind: 'erg', watts: 250 });
  await sleep(300);
  h.setMode({ kind: 'sim', params: { grade: 2 } });
  await sleep(300);
  rig.wrote.length = 0;
  rig.answer([0x80, 0x05, 0x05]); // the 250 W was refused, and the news arrives late
  await sleep(300);
  assert.deepEqual(rig.wrote.slice(0, 2), ['00', '07'], 'asks for control again');
  assert.deepEqual(rig.wrote.filter(isErg), [], `back to ERG: ${rig.wrote}`);
  assert.ok(rig.wrote.some(isSim), 'and sends the road');
  await done();
});

console.log(`\n${n} hub tests passed`);
process.exit(0);
