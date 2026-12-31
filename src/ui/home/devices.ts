import type { DeviceInfo } from '../../devices/types.ts';

// A trainer can relay heart rate without a separate monitor paired to the app.
export function hasHeartRateMonitor(devices: readonly DeviceInfo[]) {
  return devices.some((d) => d.protocol === 'hrs' && d.state === 'connected');
}
