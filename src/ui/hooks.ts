import { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { hub } from '../devices/index.ts';
import type { Connections, DeviceInfo, DeviceRole, Metrics, ShiftingMode } from '../devices/types.ts';
import type { LiveState, RideSession } from '../sim/session.ts';
import { sync } from '../sync/service.ts';
import { onArrival } from '../sync/signal.ts';

interface HubSnapshot {
  metrics: Metrics;
  devices: DeviceInfo[];
  connections: Connections;
  simulator: boolean;
  controllable: boolean;
  shifting: ShiftingMode;
  /** Roles whose saved device is still being looked for. */
  searching: readonly DeviceRole[];
}

let last: HubSnapshot | null = null;
function hubSnapshot(): HubSnapshot {
  const metrics = hub.metrics;
  const devices = hub.devices;
  if (
    !last ||
    last.metrics !== metrics ||
    last.devices !== devices ||
    last.connections !== hub.connections ||
    last.simulator !== hub.simulatorEnabled ||
    last.shifting !== hub.shifting ||
    last.searching !== hub.searching
  ) {
    last = { metrics, devices, connections: hub.connections, simulator: hub.simulatorEnabled, controllable: hub.hasControllableTrainer, shifting: hub.shifting, searching: hub.searching };
  }
  return last;
}
const subscribeHub = (cb: () => void) => hub.subscribe(cb);

export function useHub(): HubSnapshot {
  return useSyncExternalStore(subscribeHub, hubSnapshot);
}

export function useSession(session: RideSession): LiveState {
  return useSyncExternalStore(
    (cb) => session.subscribe(cb),
    () => session.state,
  );
}

/** Redraw a canvas whenever deps change and on resize. */
export function useCanvas(draw: (c: HTMLCanvasElement) => void, deps: unknown[]) {
  const ref = useRef<HTMLCanvasElement>(null);
  const drawRef = useRef(draw);
  drawRef.current = draw;
  useEffect(() => {
    const c = ref.current;
    if (c) drawRef.current(c);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, deps);
  useEffect(() => {
    const c = ref.current;
    if (!c) return;
    const ro = new ResizeObserver(() => drawRef.current(c));
    ro.observe(c);
    return () => ro.disconnect();
  }, []);
  return ref;
}

/** True when the main pointer is a finger: a tablet or phone, where the HUD needs buttons. */
export function useTouch(): boolean {
  const [touch, setTouch] = useState(() => matchMedia('(pointer: coarse)').matches);
  useEffect(() => {
    const q = matchMedia('(pointer: coarse)');
    const update = () => setTouch(q.matches);
    q.addEventListener('change', update);
    return () => q.removeEventListener('change', update);
  }, []);
  return touch;
}

// Battery Status API (Chrome only, not in TypeScript's DOM types)
interface BatteryManager extends EventTarget {
  charging: boolean;
  level: number;
  dischargingTime: number;
}

export interface Battery {
  charging: boolean;
  /** 0..1 */
  level: number;
  /** The system's estimate while unplugged, null while it has none. */
  secondsLeft: number | null;
}

/** The laptop's battery, null where the browser doesn't tell (a desktop reads as charging at 100 %). */
export function useBattery(): Battery | null {
  const [state, setState] = useState<Battery | null>(null);
  useEffect(() => {
    const nav = navigator as Navigator & { getBattery?: () => Promise<BatteryManager> };
    let bat: BatteryManager | null = null;
    const update = () =>
      bat &&
      setState({
        charging: bat.charging,
        level: bat.level,
        secondsLeft: !bat.charging && Number.isFinite(bat.dischargingTime) ? bat.dischargingTime : null,
      });
    const events = ['chargingchange', 'levelchange', 'dischargingtimechange'];
    void nav.getBattery?.().then((b) => {
      bat = b;
      update();
      for (const e of events) b.addEventListener(e, update);
    }).catch(() => undefined);
    return () => {
      for (const e of events) bat?.removeEventListener(e, update);
    };
  }, []);
  return state;
}

/** What Settings shows about the sync. */
export function useSync() {
  return useSyncExternalStore(sync.subscribe, sync.snapshot);
}

/** Counts up whenever the sync changed something on this device, to read it again. */
export function useArrivals(): number {
  const [n, setN] = useState(0);
  useEffect(() => onArrival(() => setN((x) => x + 1)), []);
  return n;
}
