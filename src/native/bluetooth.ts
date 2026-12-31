// The part of Web Bluetooth that src/devices uses, on top of CoreBluetooth through
// @capacitor-community/bluetooth-le. The device hub runs on it unchanged.
//
// Two things the plugin does differently, and why this file is not a thin wrapper:
// - Its own device picker ANDs the name and manufacturer filters. The Zwift Ride is found by name OR
//   manufacturer id, so we scan and pick in our own chooser (chooser.ts).
// - Its JS client queues every call of every device behind each other. A 10 s connect to a strap that is
//   asleep would hold back the trainer's resistance, so ios.ts switches that queue off and we queue per device.

/** The plugin's calls we use (BleClient satisfies this; tests pass a fake). UUIDs are 128-bit strings. */
export interface BlePlugin {
  initialize(): Promise<void>;
  isEnabled(): Promise<boolean>;
  startEnabledNotifications(callback: (on: boolean) => void): Promise<void>;
  requestLEScan(options: { services?: string[]; allowDuplicates?: boolean }, callback: (result: ScanHit) => void): Promise<void>;
  stopLEScan(): Promise<void>;
  getDevices(ids: string[]): Promise<{ deviceId: string; name?: string }[]>;
  connect(id: string, onDisconnect: () => void, options?: { timeout?: number }): Promise<void>;
  disconnect(id: string): Promise<void>;
  getServices(id: string): Promise<PluginService[]>;
  read(id: string, service: string, characteristic: string): Promise<DataView>;
  write(id: string, service: string, characteristic: string, value: DataView): Promise<void>;
  writeWithoutResponse(id: string, service: string, characteristic: string, value: DataView): Promise<void>;
  startNotifications(id: string, service: string, characteristic: string, callback: (value: DataView) => void): Promise<void>;
}

export interface ScanHit {
  device: { deviceId: string; name?: string };
  localName?: string;
  uuids?: string[];
  /** Keyed by company identifier, in decimal. */
  manufacturerData?: Record<string, unknown>;
}

interface PluginService {
  uuid: string;
  characteristics: { uuid: string; properties: Partial<BluetoothCharacteristicProperties> }[];
}

/** The list the rider picks from while we scan. */
export interface Chooser {
  open(
    onPick: (id: string) => void,
    onCancel: () => void,
  ): {
    /** Adds a device, or updates its name. */
    add(device: { id: string; name: string; lastUsed: boolean }): void;
    close(): void;
  };
}

/** Ids of the devices the rider has picked, with their names: what getDevices() asks CoreBluetooth for. */
export const KNOWN_KEY = 'serpentine.bt.known';
const CONNECT_TIMEOUT_MS = 10_000;

export function fullUuid(uuid: BluetoothServiceUUID): string {
  return typeof uuid === 'number' ? `${uuid.toString(16).padStart(8, '0')}-0000-1000-8000-00805f9b34fb` : uuid.toLowerCase();
}

/** Web Bluetooth's rule: a device passes when it meets everything in any one filter. */
export function matchesFilter(hit: ScanHit, filter: BluetoothLEScanFilter): boolean {
  const names = [hit.localName, hit.device.name].filter((n): n is string => !!n);
  if (filter.name !== undefined && !names.includes(filter.name)) return false;
  if (filter.namePrefix !== undefined && !names.some((n) => n.startsWith(filter.namePrefix!))) return false;
  const uuids = new Set((hit.uuids ?? []).map((u) => u.toLowerCase()));
  for (const s of filter.services ?? []) if (!uuids.has(fullUuid(s))) return false;
  for (const m of filter.manufacturerData ?? []) if (!(String(m.companyIdentifier) in (hit.manufacturerData ?? {}))) return false;
  return true;
}

const RIGHT = ', right side';
/** A Zwift Ride is two devices of the same name. The left one passes on the right one's buttons, not the other way round. */
function sideOf(hit: ScanHit): string {
  const data = hit.manufacturerData?.['2378'];
  const type = data instanceof DataView && data.byteLength ? data.getUint8(0) : 0;
  return type === 8 ? ', left side' : type === 7 ? RIGHT : '';
}

const gone = () => new DOMException('GATT Server is disconnected.', 'NetworkError');
const missing = (what: string, uuid: string) => new DOMException(`No ${what} matching UUID ${uuid} found.`, 'NotFoundError');

export class NativeCharacteristic extends EventTarget {
  value: DataView | undefined;
  readonly properties: BluetoothCharacteristicProperties;
  private gatt: NativeGatt;
  private service: string;
  private uuid: string;
  private connection: number;

  constructor(gatt: NativeGatt, service: string, uuid: string, properties: Partial<BluetoothCharacteristicProperties>) {
    super();
    this.gatt = gatt;
    this.service = service;
    this.uuid = uuid;
    this.connection = gatt.connection;
    this.properties = properties as BluetoothCharacteristicProperties;
  }

  private receive(value: DataView) {
    // a late notification from a link that has since dropped
    if (this.connection !== this.gatt.connection) return;
    this.value = value;
    this.dispatchEvent(new Event('characteristicvaluechanged'));
  }

  async readValue(): Promise<DataView> {
    const value = await this.gatt.run(this.connection, (ble, id) => ble.read(id, this.service, this.uuid));
    this.receive(value);
    return value;
  }

  async startNotifications(): Promise<this> {
    await this.gatt.run(this.connection, (ble, id) => ble.startNotifications(id, this.service, this.uuid, (v) => this.receive(v)));
    return this;
  }

  writeValueWithResponse(value: BufferSource): Promise<void> {
    const data = view(value);
    return this.gatt.run(this.connection, (ble, id) => ble.write(id, this.service, this.uuid, data));
  }

  writeValueWithoutResponse(value: BufferSource): Promise<void> {
    const data = view(value);
    return this.gatt.run(this.connection, (ble, id) => ble.writeWithoutResponse(id, this.service, this.uuid, data));
  }
}

/** A copy, so a caller reusing its buffer can't change a write that is still queued. */
function view(b: BufferSource): DataView {
  const bytes = ArrayBuffer.isView(b) ? new Uint8Array(b.buffer, b.byteOffset, b.byteLength) : new Uint8Array(b);
  return new DataView(bytes.slice().buffer);
}

export class NativeGatt {
  connected = false;
  /** Counts up with every connect and drop: whatever belongs to an older one is dead. */
  connection = 0;
  private ble: BlePlugin;
  private device: NativeDevice;
  private services: PluginService[] = [];
  private chars = new Map<string, NativeCharacteristic>();
  private queue: Promise<unknown> = Promise.resolve();
  private connecting: Promise<this> | null = null;
  private closing: Promise<void> = Promise.resolve();

  constructor(ble: BlePlugin, device: NativeDevice) {
    this.ble = ble;
    this.device = device;
  }

  connect(): Promise<this> {
    if (this.connected) return Promise.resolve(this);
    this.connecting ??= this.open().finally(() => (this.connecting = null));
    return this.connecting;
  }

  private async open(): Promise<this> {
    await this.closing;
    const id = this.device.id;
    const connection = ++this.connection;
    this.reset();
    await this.ble.connect(id, () => connection === this.connection && this.drop(), { timeout: CONNECT_TIMEOUT_MS });
    try {
      if (connection !== this.connection) throw gone();
      const services = await this.ble.getServices(id);
      if (connection !== this.connection) throw gone();
      this.services = services;
    } catch (e) {
      this.closing = this.ble.disconnect(id).catch(() => undefined);
      throw e;
    }
    this.connected = true;
    return this;
  }

  disconnect(): void {
    if (!this.connected && !this.connecting) return;
    const was = this.connected;
    this.connection++;
    this.connected = false;
    this.reset();
    this.closing = this.ble.disconnect(this.device.id).catch(() => undefined);
    if (was) this.device.dispatchEvent(new Event('gattserverdisconnected'));
  }

  /** The device went away by itself, or Bluetooth was switched off. */
  drop(): void {
    const was = this.connected;
    this.connection++;
    this.connected = false;
    this.reset();
    if (was) this.device.dispatchEvent(new Event('gattserverdisconnected'));
  }

  private reset() {
    this.services = [];
    this.chars.clear();
    // a call that never came back must not hold back the next connection's
    this.queue = Promise.resolve();
  }

  /** One GATT call at a time per device: the plugin keeps one callback per kind of call and characteristic. */
  run<T>(connection: number, call: (ble: BlePlugin, id: string) => Promise<T>): Promise<T> {
    const result = this.queue.then(() => {
      if (connection !== this.connection || !this.connected) throw gone();
      return call(this.ble, this.device.id);
    });
    this.queue = result.catch(() => undefined);
    return result;
  }

  async getPrimaryService(uuid: BluetoothServiceUUID) {
    if (!this.connected) throw gone();
    const want = fullUuid(uuid);
    const service = this.services.find((s) => s.uuid.toLowerCase() === want);
    if (!service) throw missing('Service', want);
    const connection = this.connection;
    return {
      uuid: want,
      getCharacteristic: async (c: BluetoothCharacteristicUUID) => {
        if (connection !== this.connection) throw gone();
        const id = fullUuid(c);
        const found = service.characteristics.find((x) => x.uuid.toLowerCase() === id);
        if (!found) throw missing('Characteristic', id);
        let ch = this.chars.get(`${want}|${id}`);
        if (!ch) this.chars.set(`${want}|${id}`, (ch = new NativeCharacteristic(this, want, id, found.properties)));
        return ch;
      },
    };
  }
}

export class NativeDevice extends EventTarget {
  readonly id: string;
  name: string | undefined;
  readonly gatt: NativeGatt;

  constructor(ble: BlePlugin, id: string, name: string | undefined) {
    super();
    this.id = id;
    this.name = name;
    this.gatt = new NativeGatt(ble, this);
  }
}

export function createNativeBluetooth(ble: BlePlugin, chooser: Chooser, storage: Pick<Storage, 'getItem' | 'setItem'>) {
  // one object per id: the hub holds on to a device and listens on it
  const devices = new Map<string, NativeDevice>();
  let started: Promise<void> | null = null;
  let cancelPick: (() => void) | null = null;

  const device = (id: string, name: string | undefined) => {
    let d = devices.get(id);
    if (!d) devices.set(id, (d = new NativeDevice(ble, id, name)));
    else if (name) d.name = name;
    return d;
  };

  const known = (): Record<string, string> => {
    try {
      return JSON.parse(storage.getItem(KNOWN_KEY) ?? '{}') as Record<string, string>;
    } catch {
      return {};
    }
  };

  const remember = (id: string, name: string) => {
    try {
      storage.setItem(KNOWN_KEY, JSON.stringify({ ...known(), [id]: name }));
    } catch {
      // storage unavailable: it has to be picked again next time
    }
  };

  /** Starts CoreBluetooth, which is when iOS asks for permission: not before the rider has a device to use. */
  const ready = () => {
    started ??= (async () => {
      await ble.initialize();
      // switching Bluetooth off does not report the devices as disconnected
      await ble.startEnabledNotifications((on) => {
        if (!on) for (const d of devices.values()) d.gatt.drop();
      });
    })().catch((e: unknown) => {
      started = null;
      throw new Error(`Bluetooth isn't available (${(e as Error).message}). Allow it for Serpentine in Settings.`);
    });
    return started;
  };

  async function requestDevice(options: RequestDeviceOptions): Promise<NativeDevice> {
    await ready();
    if (!(await ble.isEnabled())) throw new Error('Bluetooth is off. Switch it on in Settings.');
    cancelPick?.();
    const filters = ('filters' in options && options.filters) || [];
    // services only: the system filters. A name or manufacturer filter needs every advertisement.
    const byService = filters.length > 0 && filters.every((f) => Object.keys(f).join() === 'services');
    const services = byService ? [...new Set(filters.flatMap((f) => f.services!.map(fullUuid)))] : undefined;
    const names = new Map<string, string>(), sides = new Map<string, string>();
    const last = known();

    let ui: ReturnType<Chooser['open']> | undefined;
    let scan: Promise<void> = Promise.resolve();
    try {
      const id = await new Promise<string>((resolve, reject) => {
        // the words Chrome uses: the app keeps quiet about a cancelled chooser
        cancelPick = () => reject(new Error('User cancelled the requestDevice() chooser.'));
        ui = chooser.open(resolve, cancelPick);
        scan = ble.requestLEScan({ ...(services ? { services } : {}), allowDuplicates: true }, (hit) => {
          if (!byService && filters.length && !filters.some((f) => matchesFilter(hit, f))) return;
          const { deviceId } = hit.device;
          const name = hit.localName || hit.device.name || '';
          const side = sideOf(hit);
          // the right side alone only sends its own buttons, and keeps the left one from finding it: offered as the second one
          if (side === RIGHT && ![...devices.values()].some((d) => d.gatt.connected && d.name?.startsWith('Zwift Ride'))) return;
          if (names.has(deviceId) && (!name || names.get(deviceId) === name) && (!side || sides.has(deviceId))) return;
          if (name || !names.has(deviceId)) names.set(deviceId, name);
          if (side) sides.set(deviceId, side);
          ui!.add({ id: deviceId, name: (names.get(deviceId) || 'Unnamed device') + (sides.get(deviceId) ?? ''), lastUsed: deviceId in last });
        });
        scan.catch(reject);
      });
      const picked = device(id, names.get(id) || undefined);
      remember(id, picked.name ?? '');
      return picked;
    } finally {
      cancelPick = null;
      ui?.close();
      await scan.catch(() => undefined);
      await ble.stopLEScan().catch(() => undefined);
    }
  }

  /**
   * Every device picked before that iOS still knows, in range or not. CoreBluetooth ids are stable for this
   * app on this device, so the hub's saved ids keep working; connecting to an absent one just times out.
   */
  async function getDevices(): Promise<NativeDevice[]> {
    const names = known();
    const ids = Object.keys(names);
    if (!ids.length) return [];
    await ready();
    if (!(await ble.isEnabled())) return [];
    return (await ble.getDevices(ids)).map((d) => device(d.deviceId, d.name || names[d.deviceId] || undefined));
  }

  /** Before the page reloads (a change of rider): the next page starts with a clean slate. */
  function disconnectAll() {
    for (const d of devices.values()) d.gatt.disconnect();
  }

  return { requestDevice, getDevices, disconnectAll };
}
