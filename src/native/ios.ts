// The iOS app's additions, installed before the first render (main.tsx loads this only there, so the
// Capacitor plugins never reach the browser or the Mac app).

import { BleClient } from '@capacitor-community/bluetooth-le';
import { KeepAwake } from '@capacitor-community/keep-awake';
import { Filesystem } from '@capacitor/filesystem';
import { Share } from '@capacitor/share';
import { createNativeBluetooth } from './bluetooth.ts';
import { domChooser } from './chooser.ts';
import { createFiles, type Disk } from './files.ts';
import { host } from './host.ts';

export function installIos() {
  // bluetooth.ts queues per device; the client's one queue for everything would stall the trainer
  BleClient.disableQueue();
  const bluetooth = createNativeBluetooth(BleClient, domChooser, localStorage);
  Object.defineProperty(navigator, 'bluetooth', { configurable: true, value: bluetooth });
  window.addEventListener('pagehide', () => bluetooth.disconnectAll());

  const files = createFiles(Filesystem as unknown as Disk, Share);
  host.ios = true;
  host.saveFile = files.saveFile;
  host.rideCopy = files.rideCopy;
  // WKWebView's own wake lock is not something to count on
  host.keepAwake = (on) => void (on ? KeepAwake.keepAwake() : KeepAwake.allowSleep()).catch((e: unknown) => console.warn('[ios] keep awake', e));
}
