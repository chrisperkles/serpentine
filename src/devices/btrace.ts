// Bluetooth trace: every notification, read and write the device hub sees, with its time, so a real ride's
// device traffic can be replayed in tests (trainer quirks, dropouts, shifting). Off until Settings ▸ Record
// Bluetooth turns it on; the trace is saved as a .json file when a ride is stored, or on demand.

/** n = notification from the device, r = read, w = write to the device, e = hub event (connect, drop, failure). */
export type TraceDir = 'n' | 'r' | 'w' | 'e';

export interface TraceEntry {
  /** Milliseconds since recording started (0.1 ms resolution). */
  t: number;
  dir: TraceDir;
  /** Device name (or id when it has none); empty for hub events that name the device in `msg`. */
  dev: string;
  /** Characteristic UUID. */
  chr: string;
  /** Bytes as lower-case hex, for n, r and w. */
  hex?: string;
  /** Writes: true = write with response, false = without. */
  ack?: boolean;
  msg?: string;
  /**
   * Set while a device was being connected (GATT setup, notification subscriptions, Request Control): the number of
   * that setup run. A later trace in the same session keeps the latest run of every device, with negative times,
   * so the handshake is never lost to a ride that ended before it.
   */
  setup?: number;
}

export interface Trace {
  format: 'serpentine-bttrace';
  version: 1;
  /** Wall-clock time of t = 0. */
  started: string;
  saved: string;
  userAgent: string;
  /** Entries not kept because the trace was full. */
  dropped: number;
  entries: TraceEntry[];
}

// about 2 h of a trainer, a power meter, a strap and a controller; beyond that entries are counted, not kept
const MAX_ENTRIES = 600_000;

const STARTED = 'recording started';

let on = false;
let t0 = 0;
let startedIso = '';
let entries: TraceEntry[] = [];
let dropped = 0;

function latestRun(dev: string): number {
  let run = 0;
  for (const e of entries) if (e.dev === dev && e.setup !== undefined) run = Math.max(run, e.setup);
  return run;
}

function restart(): void {
  // each device's latest handshake goes on into the next trace, before its time zero
  const was = entries.length ? elapsed() : 0;
  const keep = new Map<string, number>();
  for (const e of entries) if (e.setup !== undefined) keep.set(e.dev, Math.max(keep.get(e.dev) ?? 0, e.setup));
  const carried = entries
    .filter((e) => e.setup !== undefined && e.setup === keep.get(e.dev))
    .map((e) => ({ ...e, t: Math.round((e.t - was) * 10) / 10 }));
  t0 = performance.now();
  startedIso = new Date().toISOString();
  entries = carried;
  dropped = 0;
}

export function setRecording(enabled: boolean): void {
  if (enabled === on) return;
  on = enabled;
  if (on) {
    restart();
    traceEvent(STARTED);
  } else entries = [];
}

export const isRecording = (): boolean => on;

export function toHex(bytes: Uint8Array): string {
  let s = '';
  for (const b of bytes) s += b.toString(16).padStart(2, '0');
  return s;
}

const settingUp = new Map<string, number>();
let runs = 0;

/** A device is being connected: what the hub does with it until endSetup is the handshake. */
export function beginSetup(dev: string): void {
  settingUp.set(dev, ++runs);
}

/** The trainer's answer to its last handshake write arrives a moment after the connect call returns. */
export function endSetup(dev: string): void {
  const run = settingUp.get(dev);
  setTimeout(() => {
    if (settingUp.get(dev) === run) settingUp.delete(dev);
  }, 1000);
}

function push(e: TraceEntry): void {
  const run = settingUp.get(e.dev);
  if (run !== undefined) e.setup = run;
  if (entries.length >= MAX_ENTRIES) dropped++;
  else entries.push(e);
}

const elapsed = () => Math.round((performance.now() - t0) * 10) / 10;

export function traceBytes(dir: 'n' | 'r' | 'w', dev: string, chr: string, bytes: Uint8Array, ack?: boolean): void {
  if (!on) return;
  const e: TraceEntry = { t: elapsed(), dir, dev, chr, hex: toHex(bytes) };
  if (ack !== undefined) e.ack = ack;
  push(e);
}

/** `dev` names the device an event is about, and marks it as part of that device's handshake. */
export function traceEvent(msg: string, dev = ''): void {
  if (!on) return;
  const e: TraceEntry = { t: elapsed(), dir: 'e', dev, chr: '', msg };
  if (dev) e.setup = settingUp.get(dev) ?? latestRun(dev);
  push(e);
}

/** The trace so far, and a fresh one starts; null when not recording or nothing was seen. */
export function takeTrace(): Trace | null {
  // the marker alone is no trace: a ride with no Bluetooth device (or only the simulator) saves nothing
  const seen = entries.some((e) => e.msg !== STARTED && e.t >= 0) || dropped > 0;
  if (!on || !seen) return null;
  const trace: Trace = {
    format: 'serpentine-bttrace',
    version: 1,
    started: startedIso,
    saved: new Date().toISOString(),
    userAgent: typeof navigator === 'undefined' ? '' : (navigator.userAgent ?? ''),
    dropped,
    entries,
  };
  restart();
  return trace;
}
