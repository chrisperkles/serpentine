import type { Connections, ConnectionState, DeviceConnection, DeviceInfo, DeviceRole } from './types.ts';

/** A saved device that hasn't been awake since the app opened is searched for: nothing dropped. */
export const stateOf = (d: DeviceInfo): ConnectionState => (d.state === 'reconnecting' && !d.lost ? 'searching' : d.state);

/** What every screen shows per role, from the linked devices and the saved ones being looked for. */
export function connectionsFor(devices: readonly DeviceInfo[], searching: readonly DeviceRole[]): Connections {
  const forRole = (role: DeviceRole): DeviceConnection => {
    // a Zwift Ride may be linked with both sides: one of them connected is enough
    const mine = devices.filter((d) => d.role === role);
    const device = mine.find((d) => d.state === 'connected') ?? mine[0];
    if (!device) return { device: null, state: searching.includes(role) ? 'searching' : 'disconnected' };
    return { device, state: stateOf(device) };
  };
  return { trainer: forRole('trainer'), controller: forRole('controller'), hr: forRole('hr'), power: forRole('power') };
}
