# Releasing the desktop apps

Riders install the Mac DMG or [Linux AppImage](#linux-appimage) once. For updates, `electron/updates.ts` uses
electron-updater to read `latest-mac.yml` or `latest-linux.yml` from the newest GitHub release. The repository
and its releases must stay public.

If Serpentine finds an update at startup, it shows progress and restarts unless the rider chooses "Skip, update later".
It checks again every four hours, downloads updates in the background and installs them when the app quits.

## Cutting a release

```sh
git fetch origin && git switch -c release-1.1.0 origin/main
npm version 1.1.0 --no-git-tag-version
# write "## 1.1.0" in CHANGELOG.md, and set MARKETING_VERSION in ios/App/App.xcodeproj to the same version
git commit -am "Release 1.1.0"
git push -u origin release-1.1.0 && gh pr create --fill
# once its checks are green and it is merged:
git fetch origin && git switch --detach origin/main && npm ci
./scripts/release-app.sh --publish
```

`main` only takes pull requests with green checks, from everyone, so the version goes in through one as well.

The section in `CHANGELOG.md` becomes the release text. The Mac app shows it while it installs the update, and every app
shows it once on the first start of the new version. Without a section the tests and the script stop.

`release-app.sh` refuses a dirty tree or a version that is already released, and stops if `npm run check`
(typecheck and tests, as on CI) fails. It builds the web app and the
Electron bundles, has electron-builder sign the app with the Developer ID (hardened runtime), notarize and
staple it and pack the DMG and the ZIP, then signs, notarizes and staples the DMG as well. With `--publish` it
only runs on the newest commit of `main` and creates the release `v1.1.0` with the DMG, the ZIP, their
blockmaps and `latest-mac.yml`. Without `--publish` it stops after the build; everything is in `dist-app/`.

Installed copies only take a higher version, so the version in `package.json` always goes up.

## One-time Mac setup

1. **Developer ID Application certificate** for team AF86JFLJ32 in the login keychain (Xcode ▸ Settings ▸
   Accounts ▸ Manage Certificates ▸ + ▸ Developer ID Application).
2. **Notarization credentials** as a notarytool keychain profile. The script uses the profile `CallScribe`
   (made for CallScribe, valid for every app of the team); `NOTARY_PROFILE=<name>` picks another.

## How the pieces fit

- `electron/main.ts`: window, menu, permissions, and the local server on `http://localhost:5198`
  (`electron/server.ts`: `dist/` plus the same `/api` the dev server mounts). The port is part of the origin
  that owns localStorage, IndexedDB and the tile cache: never change it.
- `electron/preload.ts`: restores riders' settings into an empty localStorage from
  `~/Documents/Serpentine/data/local-settings.json` and mirrors them back every 15 s; draws the Bluetooth
  chooser and the update notice; installs `navigator.bluetooth.getDevices()`.
- `electron/bluetooth.ts`: Electron has no device chooser and no `getDevices()`. Devices the rider picks are
  remembered in `~/Library/Application Support/Serpentine/bluetooth.json`; on the next start each one is asked
  for again with a lent user gesture and selected automatically as soon as it advertises (12 s per look; the page
  keeps looking for missing ones for 10 minutes, and the rider opening the chooser stops a look under way).
- `electron/icon/`: the app icon (see its README). `electron/after-pack.cjs` compiles the Icon Composer
  version into `Assets.car` before signing.
- Logs: `~/Library/Logs/Serpentine/main.log` (start, update checks, Bluetooth reconnects, device events such as a trainer lost and back after n s, errors). **Help ▸ Copy
  Diagnostics** puts versions, GPU status, saved devices and the log's last 80 lines on the clipboard for a friend to
  send; **Settings ▸ Support ▸ Open log folder** (also in the Help menu) opens the folder.

## Testing an update without publishing

Build two versions, serve the newer one's ZIP, blockmap and `latest-mac.yml` from a folder, and start the older
one with `SERPENTINE_UPDATE_URL=http://127.0.0.1:<port>/`. `SERPENTINE_PORT`, `SERPENTINE_DATA` and
`SERPENTINE_USER_DATA` keep a test copy away from the real data:

```sh
npx electron-builder --mac --publish never -c.mac.notarize=false -c.extraMetadata.version=1.0.1
```

## Linux AppImage

Pull requests that touch the app shells build the AppImage too, in the [Apps workflow](../.github/workflows/apps.yml). That check
fails if the x86-64 AppImage or `latest-linux.yml` is missing or empty, and uploads nothing.

Publishing a stable release in `chrisperkles/serpentine` starts the [Linux AppImage workflow](../.github/workflows/linux-release.yml).
The Ubuntu build checks that the tag is `v` followed by the version in `package.json`. It installs the locked
dependencies with [`npm ci`](https://github.com/lirantal/npm-security-best-practices#6-use-npm-ci), then runs
`npm run check` and `npm run app:dist:linux`. Only the upload job can write to the release.

Once the build finishes, the upload job adds the AppImage to the existing release, then `latest-linux.yml`
so the AppImage is ready when the updater asks for it. The job won't overwrite either file.

If the release has the AppImage but lacks `latest-linux.yml`, attach it from the same run's `linux-x86_64`
artifact. A rebuild can produce a different checksum.

### Test a Linux update locally

1. Build a test copy with `npm run app:dist:linux -- -c.extraMetadata.version=1.0.0`. Serve the AppImage
   and `latest-linux.yml` from `dist-app/` on `127.0.0.1`. Copy the AppImage to a separate writable folder.
2. Point `SERPENTINE_UPDATE_URL` at the local server. Use fresh folders for `SERPENTINE_USER_DATA`, `SERPENTINE_DATA`
   and `XDG_CACHE_HOME`, and an unused port for `SERPENTINE_PORT`. Start the copy, save a test ride, change a setting
   and quit.
3. Run the build command again with a higher version. Serve the new AppImage and its `latest-linux.yml` at the same URL.
4. Launch the older copy with the same environment. After it restarts, check the version, ride history and setting.
