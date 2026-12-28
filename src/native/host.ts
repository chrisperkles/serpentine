// What the app around the page can do that a browser can't. Empty in Chrome and in the Mac app; the iOS
// shell fills it before the first render (ios.ts). No imports of Capacitor here, so asking costs nothing.

import type { RideRecord } from '../sim/types.ts';

export interface NativeHost {
  /** Running inside the iOS app. */
  ios: boolean;
  /** Hand a file to the rider: the share sheet. Without it the browser downloads. */
  saveFile?: (bytes: Uint8Array, name: string) => Promise<void>;
  /** A copy of every ride outside the web view's storage, which iOS may empty. */
  rideCopy?: {
    save: (ride: RideRecord) => Promise<void>;
    remove: (id: string) => Promise<void>;
  };
  /** Keep the screen on. */
  keepAwake?: (on: boolean) => void;
}

export const host: NativeHost = { ios: false };

/** Capacitor puts its global into the web view before the page's own scripts run. */
export function isIosApp(): boolean {
  const c = (globalThis as { Capacitor?: { isNativePlatform?: () => boolean; getPlatform?: () => string } }).Capacitor;
  return !!c?.isNativePlatform?.() && c.getPlatform?.() === 'ios';
}
