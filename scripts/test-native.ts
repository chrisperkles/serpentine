// The iOS app's pieces in plain node: the Web Bluetooth shim over a fake CoreBluetooth plugin, with the real
// device hub on top, and the ride copies on a fake disk. Run with: node scripts/test-native.ts
import assert from 'node:assert/strict';

const store = new Map<string, string>();
Object.defineProperty(globalThis, 'localStorage', {
  configurable: true,
  value: {
    getItem: (k: string) => store.get(k) ?? null,
    setItem: (k: string, v: string) => void store.set(k, String(v)),
    removeItem: (k: string) => void store.delete(k),
  },
});
console.info = () => {};
console.warn = () => {};

const { createNativeBluetooth, matchesFilter, fullUuid, KNOWN_KEY } = await import('../src/native/bluetooth.ts');
const { createFiles, rideBaseName } = await import('../src/native/files.ts');
type BlePlugin = import('../src/native/bluetooth.ts').BlePlugin;
type ScanHit = import('../src/native/bluetooth.ts').ScanHit;
type Chooser = import('../src/native/bluetooth.ts').Chooser;

// ---- a fake plugin: peripherals with services, what the OS would do with them ----

const u = fullUuid;
const FTMS = u(0x1826);
const HR = u(0x180d);
const BATTERY = u(0x180f);
const hex = (v: DataView) => Buffer.from(v.buffer, v.byteOffset, v.byteLength).toString('hex');
const bytes = (h: string) => new DataView(Uint8Array.from(Buffer.from(h, 'hex')).buffer);

interface Peripheral {
  id: string;
  name: string;
  /** Service uuid to its characteristics. */
  services: Record<string, string[]>;
  company?: number;
  /** Advertising right now. */
  awake: boolean;
}

const peripheral = (id: string, name: string, services: Record<number, number[]>, extra: Partial<Peripheral> = {}): Peripheral => ({
  id,
  name,
  services: Object.fromEntries(Object.entries(services).map(([s, c]) => [u(Number(s)), c.map((x) => u(x))])),
  awake: true,
  ...extra,
});

function fakePlugin(peripherals: Peripheral[]) {
  const connected = new Map<string, () => void>();
  const notify = new Map<string, (v: DataView) => void>();
  const writes: { id: string; char: string; data: string }[] = [];
  const log: string[] = [];
  let enabledListener: (on: boolean) => void = () => {};
  let scanning = false;
  let enabled = true;
  const find = (id: string) => peripherals.find((p) => p.id === id)!;

  const plugin: BlePlugin = {
    async initialize() {
      log.push('initialize');
    },
    async isEnabled() {
      return enabled;
    },
    async startEnabledNotifications(cb) {
      enabledListener = cb;
    },
    async requestLEScan(options, cb) {
      assert.equal(scanning, false, 'one scan at a time');
      scanning = true;
      log.push(`scan ${options.services ? options.services.map((s) => s.slice(4, 8)).join() : '*'}`);
      for (const p of peripherals.filter((x) => x.awake)) {
        const advertised = Object.keys(p.services);
        // CoreBluetooth: any of the asked services
        if (options.services && !options.services.some((s) => advertised.includes(s))) continue;
        setTimeout(() => {
          if (!scanning) return;
          cb({
            device: { deviceId: p.id, name: p.name },
            localName: p.name,
            uuids: advertised,
            ...(p.company ? { manufacturerData: { [String(p.company)]: bytes('') } } : {}),
          });
        }, 1);
      }
    },
    async stopLEScan() {
      scanning = false;
    },
    async getDevices(ids) {
      // known to iOS whether in range or not
      return peripherals.filter((p) => ids.includes(p.id)).map((p) => ({ deviceId: p.id, name: p.name }));
    },
    async connect(id, onDisconnect) {
      log.push(`connect ${id}`);
      if (!find(id).awake) throw new Error('Connection timeout.');
      connected.set(id, onDisconnect);
    },
    async disconnect(id) {
      log.push(`disconnect ${id}`);
      const cb = connected.get(id);
      connected.delete(id);
      cb?.();
    },
    async getServices(id) {
      return Object.entries(find(id).services).map(([uuid, chars]) => ({
        uuid,
        characteristics: chars.map((c) => ({ uuid: c, properties: { write: true, writeWithoutResponse: false, notify: true, read: true } })),
      }));
    },
    async read() {
      return bytes('50');
    },
    async write(id, _s, c, v) {
      assert.ok(connected.has(id), 'write to a connected device');
      writes.push({ id, char: c.slice(4, 8), data: hex(v) });
    },
    async writeWithoutResponse(id, s, c, v) {
      await plugin.write(id, s, c, v);
    },
    async startNotifications(id, _s, c, cb) {
      notify.set(`${id}|${c.slice(4, 8)}`, cb);
    },
  };
  return {
    plugin,
    writes,
    log,
    connected,
    scanning: () => scanning,
    emit: (id: string, char: string, data: string) => notify.get(`${id}|${char}`)?.(bytes(data)),
    /** The link dies from the device's side. */
    lose(id: string) {
      const cb = connected.get(id);
      connected.delete(id);
      cb?.();
    },
    setEnabled(on: boolean) {
      enabled = on;
      // CoreBluetooth does not report disconnects when it is switched off
      if (!on) connected.clear();
      enabledListener(on);
    },
  };
}

const kickr = peripheral('KICKR', 'KICKR CORE 8663', { 0x1826: [0x2ad2, 0x2ad9], 0x180f: [0x2a19] });
const strap = peripheral('STRAP', 'TICKR 0C64', { 0x180d: [0x2a37] });
const rideByName = peripheral('RIDE-L', 'Zwift Ride', { 0x180f: [0x2a19] });
const rideByMaker = peripheral('RIDE-R', 'SF2', {}, { company: 0x094a });
const other = peripheral('SPEAKER', 'Kitchen speaker', { 0x180f: [0x2a19] });
const fake = fakePlugin([kickr, strap, rideByName, rideByMaker, other]);

// the chooser: the test reads the list and picks by id
let listed = new Map<string, { name: string; lastUsed: boolean }>();
let pick: (id: string) => void = () => {};
let cancel: () => void = () => {};
let open = 0;
const chooser: Chooser = {
  open(onPick, onCancel) {
    listed = new Map();
    pick = onPick;
    cancel = onCancel;
    open++;
    return {
      add: (d) => void listed.set(d.id, { name: d.name, lastUsed: d.lastUsed }),
      close: () => void open--,
    };
  },
};

const bluetooth = createNativeBluetooth(fake.plugin, chooser, localStorage);
Object.defineProperty(globalThis, 'navigator', { configurable: true, value: { bluetooth } });

const { createDeviceHub } = await import('../src/devices/index.ts');

const until = async (cond: () => boolean, ms: number, what: string) => {
  const end = Date.now() + ms;
  while (!cond()) {
    if (Date.now() > end) throw new Error(`timed out waiting for ${what}`);
    await new Promise((r) => setTimeout(r, 20));
  }
};
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

let n = 0;
async function t(name: string, fn: () => Promise<void> | void) {
  await fn();
  n++;
  console.log(`ok - ${name}`);
}

/** Runs a pairing and picks a device from the list once it shows up. */
async function pairAndPick(pairing: Promise<void>, id: string) {
  await until(() => listed.has(id), 1000, `${id} in the chooser`);
  await sleep(10);
  const ids = [...listed.keys()].sort();
  pick(id);
  await pairing;
  return ids;
}

const hub = createDeviceHub();

await t('nothing saved: iOS is not asked for Bluetooth at start', async () => {
  await hub.reconnectKnown();
  assert.equal(hub.supported, true);
  assert.deepEqual(fake.log, []);
});

await t('filters: any one filter, and everything in it', () => {
  const hit: ScanHit = { device: { deviceId: 'x' }, localName: 'SF2', uuids: [FTMS], manufacturerData: { '2378': 0 } };
  assert.ok(matchesFilter(hit, { manufacturerData: [{ companyIdentifier: 0x094a }] }));
  assert.ok(matchesFilter(hit, { services: [0x1826] }));
  assert.ok(!matchesFilter(hit, { namePrefix: 'Zwift' }));
  assert.ok(!matchesFilter(hit, { services: [0x1826, 0x180d] }));
});

await t('trainer: listed by its service, paired, saved, controllable over FTMS', async () => {
  const ids = await pairAndPick(hub.pairTrainer(), 'KICKR');
  assert.deepEqual(ids, ['KICKR']);
  assert.equal(fake.log.find((l) => l.startsWith('scan')), 'scan 1826,fec1,1818');
  assert.equal(open, 0);
  assert.equal(fake.scanning(), false);
  assert.equal(hub.hasControllableTrainer, true);
  await until(() => hub.devices.length === 1, 500, 'the device list');
  assert.equal(hub.devices[0]!.protocol, 'ftms');
  assert.deepEqual(JSON.parse(store.get('serpentine.devices')!), { trainer: 'KICKR' });
  assert.deepEqual(JSON.parse(store.get(KNOWN_KEY)!), { KICKR: 'KICKR CORE 8663' });
  // request control, start
  assert.deepEqual(fake.writes.slice(0, 2).map((w) => w.data), ['00', '07']);
});

await t('trainer: power, cadence and speed arrive', async () => {
  const stop = hub.subscribe(() => {});
  // flags 0x0044: speed, cadence, power. 30.00 km/h, 90 rpm, 230 W
  fake.emit('KICKR', '2ad2', '4400b80bb400e600');
  await until(() => hub.metrics.power === 230, 1000, 'power');
  assert.equal(hub.metrics.cadence, 90);
  assert.equal(hub.metrics.speed, 30);
  stop();
});

await t('trainer: ERG target and road gradient are written to the control point', async () => {
  fake.writes.length = 0;
  hub.setMode({ kind: 'erg', watts: 200 });
  await until(() => fake.writes.some((w) => w.data === '05c800'), 1000, 'the ERG target');
  await sleep(300);
  hub.setMode({ kind: 'sim', params: { grade: 6 } });
  await until(() => fake.writes.some((w) => w.data.startsWith('11')), 2000, 'the gradient');
  const sim = Buffer.from(fake.writes.find((w) => w.data.startsWith('11'))!.data, 'hex');
  assert.equal(sim.readInt16LE(3), 600);
  assert.ok(fake.writes.every((w) => w.char === '2ad9'));
});

await t('trainer: a drop is noticed, and it comes back with its mode', async () => {
  fake.writes.length = 0;
  fake.lose('KICKR');
  await until(() => hub.devices[0]!.state === 'reconnecting', 500, 'the drop');
  await until(() => hub.devices[0]!.state === 'connected', 3000, 'the trainer back');
  await until(() => fake.writes.some((w) => w.data.startsWith('11')), 2000, 'the gradient again');
});

await t('Bluetooth switched off and on: the link drops, then returns', async () => {
  fake.setEnabled(false);
  await until(() => hub.devices[0]!.state === 'reconnecting', 500, 'the drop');
  fake.setEnabled(true);
  await until(() => hub.devices[0]!.state === 'connected', 5000, 'the trainer back');
});

await t('a missing service or characteristic rejects', async () => {
  const [device] = await bluetooth.getDevices();
  const server = await device!.gatt.connect();
  await assert.rejects(server.getPrimaryService(0x180d), { name: 'NotFoundError' });
  const ftms = await server.getPrimaryService(0x1826);
  await assert.rejects(ftms.getCharacteristic(0x2acc), { name: 'NotFoundError' });
});

await t('Zwift Ride: found by name or by maker, nothing else listed', async () => {
  const pairing = hub.pairController();
  // no Zwift service on the fake, so the hub reports a locked controller
  const failed = assert.rejects(pairing, /Zwift Ride is locked/);
  await until(() => listed.size === 2, 1000, 'two controllers');
  await sleep(10);
  assert.deepEqual([...listed.keys()].sort(), ['RIDE-L', 'RIDE-R']);
  assert.equal(fake.log.filter((l) => l.startsWith('scan')).at(-1), 'scan *');
  pick('RIDE-R');
  await failed;
});

await t('cancelling says so in the words the app ignores, and stops the scan', async () => {
  const pairing = hub.pairHeartRate();
  const failed = assert.rejects(pairing, /cancelled/);
  await until(() => listed.has('STRAP'), 1000, 'the strap');
  cancel();
  await failed;
  assert.equal(fake.scanning(), false);
  assert.equal(open, 0);
});

await t('saved devices: found again by a new page, asleep ones when they wake', async () => {
  await pairAndPick(hub.pairHeartRate(), 'STRAP');
  bluetooth.disconnectAll();
  for (const d of [...hub.devices]) store.set('gone', d.id);
  assert.deepEqual(JSON.parse(store.get('serpentine.devices')!), { trainer: 'KICKR', hr: 'STRAP' });
  strap.awake = false;
  // the app starting again: a new shim and a new hub over the same storage
  const again = createNativeBluetooth(fake.plugin, chooser, localStorage);
  Object.defineProperty(globalThis, 'navigator', { configurable: true, value: { bluetooth: again } });
  const h2 = createDeviceHub();
  await h2.reconnectKnown();
  await until(() => h2.devices.some((d) => d.id === 'KICKR' && d.state === 'connected'), 3000, 'the trainer');
  assert.notEqual(h2.devices.find((d) => d.id === 'STRAP')?.state, 'connected');
  strap.awake = true;
  await until(() => h2.devices.some((d) => d.id === 'STRAP' && d.state === 'connected'), 8000, 'the strap');
  for (const d of [...h2.devices]) await h2.disconnect(d.id);
  assert.equal(fake.connected.size, 0);
});

await t('a picked device that was chosen before is marked in the list', async () => {
  listed = new Map();
  const pairing = hub.pairHeartRate();
  const failed = assert.rejects(pairing, /cancelled/);
  await until(() => listed.has('STRAP'), 1000, 'the strap');
  assert.equal(listed.get('STRAP')!.lastUsed, true);
  cancel();
  await failed;
});

await t('rides: a .fit and .json per ride in Documents, removed with the ride; the share sheet gets the file', async () => {
  const disk = new Map<string, string>();
  const shared: string[] = [];
  const files = createFiles(
    {
      async writeFile(o) {
        disk.set(`${o.directory}/${o.path}`, o.data);
        return { uri: `file:///${o.directory}/${o.path}` };
      },
      async readdir(o) {
        const prefix = `${o.directory}/${o.path}/`;
        return { files: [...disk.keys()].filter((k) => k.startsWith(prefix)).map((k) => ({ name: k.slice(prefix.length) })) };
      },
      async deleteFile(o) {
        disk.delete(`${o.directory}/${o.path}`);
      },
    },
    {
      async share(o) {
        shared.push(...o.files!);
        throw new Error('Share canceled');
      },
    },
  );
  const start = new Date(2026, 11, 28, 18, 0).getTime();
  const ride = { id: 'abc', name: 'Gaisberg', routeId: 'gaisberg', start, ftp: 250, weight: 75, samples: [], laps: [] } as never;
  assert.equal(rideBaseName(ride), '2026-12-28_Gaisberg_abc');
  await files.rideCopy.save(ride);
  await files.rideCopy.save({ ...(ride as object), id: 'def' } as never);
  assert.equal(disk.size, 4);
  await files.rideCopy.remove('abc');
  assert.deepEqual([...disk.keys()].sort(), ['DOCUMENTS/rides/2026-12-28_Gaisberg_def.fit', 'DOCUMENTS/rides/2026-12-28_Gaisberg_def.json']);
  // a rider who closes the sheet is not an error
  await files.saveFile(new Uint8Array([1, 2, 3]), 'ride.fit');
  assert.deepEqual(shared, ['file:///CACHE/share/ride.fit']);
  assert.equal(disk.get('CACHE/share/ride.fit'), 'AQID');
});

console.log(`\n${n} native tests passed`);
process.exit(0);
