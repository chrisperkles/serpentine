// In-app updates from GitHub releases (electron-updater reads latest-mac.yml there). On start the app looks
// first: a new version found then is installed straight away, with a progress screen and a restart, before
// anyone rides. One found later (a check every four hours) downloads in the background and installs when the
// app quits, so it never cuts into a ride; the page shows a small notice with "Restart now".

import { app, dialog, ipcMain, type BrowserWindow } from 'electron';
import { autoUpdater } from 'electron-updater';
import { noteLines } from './notes.ts';
import { fromApp } from './origin.ts';

const EVERY_MS = 4 * 3600_000;
/** The start-up check only takes over the window if it finds something this quickly. */
const STARTUP_MS = 15_000;
/** After a ride, before a check that fell into it is made up for: the next route of a queue may be loading. */
const AFTER_RIDE_MS = 60_000;

export function attachUpdates(win: BrowserWindow, log: (...a: unknown[]) => void) {
  const wc = win.webContents;
  let ready: { version: string; notes: string[] } | null = null;
  let startup = app.isPackaged;
  let installing: { version: string; percent: number; notes: string[] } | null = null;
  const showInstalling = () => wc.send('update:installing', installing);

  // SERPENTINE_UPDATE_URL points a test copy at a local folder of builds instead of GitHub
  const local = process.env.SERPENTINE_UPDATE_URL;
  autoUpdater.setFeedURL(
    local ? { provider: 'generic', url: local } : { provider: 'github', owner: 'chrisperkles', repo: 'serpentine', releaseType: 'release' },
  );
  autoUpdater.autoDownload = true;
  autoUpdater.autoInstallOnAppQuit = true;
  autoUpdater.logger = { info: (m) => log('update', m), warn: (m) => log('update warn', m), error: (m) => log('update error', m), debug: () => undefined };

  autoUpdater.on('update-available', (info) => {
    if (!startup) return;
    installing = { version: info.version, percent: 0, notes: noteLines(info.releaseNotes) };
    showInstalling();
  });
  autoUpdater.on('download-progress', (p) => {
    if (!startup || !installing) return;
    installing.percent = p.percent;
    showInstalling();
  });
  autoUpdater.on('update-not-available', () => (startup = false));
  autoUpdater.on('error', () => {
    if (!startup) return;
    // offline or GitHub unreachable: ride the installed version
    startup = false;
    installing = null;
    showInstalling();
  });
  autoUpdater.on('update-downloaded', (info) => {
    log('update ready', info.version);
    ready = { version: info.version, notes: noteLines(info.releaseNotes) };
    if (startup) {
      log('update: installing at start');
      autoUpdater.quitAndInstall(true, true);
      return;
    }
    wc.send('update:ready', ready);
  });
  // the notices survive a reload
  wc.on('did-finish-load', () => {
    if (installing) showInstalling();
    else if (ready) wc.send('update:ready', ready);
  });
  ipcMain.on('update:install', (e) => {
    if (e.sender === wc && ready) autoUpdater.quitAndInstall();
  });
  ipcMain.on('update:skip', (e) => {
    if (e.sender !== wc) return;
    // the download goes on; it installs when the app quits
    startup = false;
    installing = null;
    showInstalling();
  });

  // no check while a ride is open
  let riding = false;
  let missed = false;
  let afterRide: ReturnType<typeof setTimeout> | undefined;
  const setRiding = (on: boolean) => {
    riding = on;
    clearTimeout(afterRide);
    if (!on && missed) afterRide = setTimeout(regular, AFTER_RIDE_MS);
  };
  ipcMain.on('app:riding', (e, on: unknown) => fromApp(e) && setRiding(on === true));
  // a page that reloads or crashes never says that its ride is over
  wc.on('did-navigate', () => setRiding(false));

  const check = () => void autoUpdater.checkForUpdates().catch((e: unknown) => log('update check failed', e));
  const regular = () => {
    missed = riding;
    if (!riding) check();
  };
  if (app.isPackaged) {
    check();
    setTimeout(() => {
      if (!installing) startup = false;
    }, STARTUP_MS);
    setInterval(regular, EVERY_MS);
  }

  /** Menu ▸ Check for Updates…: the same check, with an answer either way. */
  return async function checkNow() {
    if (riding) {
      await dialog.showMessageBox(win, { message: 'Serpentine looks for updates after the ride.' });
      return;
    }
    if (!app.isPackaged) {
      await dialog.showMessageBox(win, { message: 'Updates work in the installed app only.' });
      return;
    }
    if (ready) {
      const { response } = await dialog.showMessageBox(win, {
        message: `Serpentine ${ready.version} is ready.`,
        detail: ['It installs when you quit Serpentine.', ...ready.notes.map((n) => `• ${n}`)].join('\n\n'),
        buttons: ['Restart Now', 'Later'],
        defaultId: 0,
        cancelId: 1,
      });
      if (response === 0) autoUpdater.quitAndInstall();
      return;
    }
    try {
      const result = await autoUpdater.checkForUpdates();
      const latest = result?.updateInfo.version;
      if (result?.isUpdateAvailable && latest) {
        await dialog.showMessageBox(win, {
          message: `Serpentine ${latest} is downloading.`,
          detail: ['You can keep riding. It installs when you quit Serpentine.', ...noteLines(result.updateInfo.releaseNotes).map((n) => `• ${n}`)].join('\n\n'),
        });
      } else {
        await dialog.showMessageBox(win, { message: 'Serpentine is up to date.', detail: `Version ${app.getVersion()}` });
      }
    } catch (e) {
      log('update check failed', e);
      await dialog.showMessageBox(win, {
        type: 'warning',
        message: 'Could not check for updates.',
        detail: e instanceof Error ? e.message : String(e),
      });
    }
  };
}
