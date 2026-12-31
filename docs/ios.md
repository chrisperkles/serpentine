# iPhone and iPad

A first version, not released. Since 29 December 2026 it runs on a real iPad (10th generation, iPadOS 27.0). **It has
only been measured with the simulated rider on a real iPhone (17 Pro Max). No trainer test on a device is recorded yet.** Treat Bluetooth
claims below as untested until the checklist at the end has been ridden.

## Requirements

| | Minimum |
|---|---|
| System | iOS 27 or iPadOS 27 |
| iPad | A14 with 4 GB: iPad 10th generation, iPad Air 4, iPad mini 6, any iPad Pro with an M chip, and everything newer |
| iPhone | A14 with 6 GB: iPhone 12 Pro, 13 Pro, 14, and everything newer. Only the 17 Pro Max is tested, see below |

**The iPad 10th generation is the floor.** It is our slowest supported iPad and the one we measure on. If a route holds
there, a supported iPad with a faster chip or more memory should do at least as well. Anything below it is not
supported: we don't test it, tune for it or fix problems that only show up on it.

Why iOS 27: it is the only version the app has run on, and every device in the table can install it. It also leaves
out the A12 and A12X iPads by itself.

### Not supported

| Device | Why |
|---|---|
| iPad 9th generation, iPhone SE (2nd generation) | A13, 3 GB |
| iPhone 11, 11 Pro, 11 Pro Max | A13 |
| iPhone 12, 12 mini, 13, 13 mini, SE (3rd generation) | 4 GB, and we have none to test |
| iPad Pro 2020 | A12Z: 6 GB, but an older chip than the floor, and untested |
| iPad 8th generation, iPad mini 5, iPad Air 3, iPad Pro 2018 and everything older | no iPadOS 27 |

The devices in the first four rows can install iOS 27, so the system version does not keep them out. Apple's list of
[required device capabilities](https://developer.apple.com/support/required-device-capabilities/) has a key for A12
performance (we set it) but none for A14 or for memory. So the App Store page has to name the devices, and the app
checks for itself: `Device.isSupported` in `ios/App/App/App.swift` looks at the model number and the memory before the
web view starts, and shows a page that names the supported models instead. Change the list there and here together.

The iOS minimum is `IPHONEOS_DEPLOYMENT_TARGET` in the Xcode project. `cap sync` copies it into `Package.swift`, which
needs `swiftToolsVersion` 6.4 in `capacitor.config.ts`.

### What this means for the iPhone

It is the same app and the same build: one app for both, with the same light graphics. There is no separate iPhone
version to maintain. But the iPad result does not simply carry over:

- **The chip is no worry on paper.** The iPhone 12 Pro has the same A14 as the iPad we measured.
- **Memory is why the minimum is higher.** The iPhone 12, 12 mini, 13, 13 mini and SE (3rd generation) have 4 GB, like
  the iPad. iOS decides how much of it one app may use, and that limit can differ between a phone and an iPad. London
  needs about 1.6 GB in the page alone. Without such a phone to test on, we don't support them.
- **Heat**: a phone has less surface to cool with, and may slow down on a long ride.
- **Room**: no steering buttons on a phone, and no minimap on the smallest ones (Known gaps).

The 6 GB minimum is a cautious guess, not a measurement. Before the App Store lists iPhones, ride London for 40 minutes
on any supported iPhone. If someone tests a 4 GB iPhone and that ride holds, lower the minimum.

## Graphics on iPad and iPhone

**Fast** is the default here and builds a smaller world than Fast on the Mac (`src/engine/lite.ts`): coarser ground and
smaller aerial photos away from the road, plainer houses behind the first row, detailed trees, people, cars and street
furniture only near the rider, no ambient shading or bloom, and 30 fps at most. Copies of photos and
buildings are let go once the GPU has them.

The sharpness goes by the frame rate (`LITE_LEVELS` in `Engine.ts`): from 0.7 pixels a point up to 2 with MSAA. A phone never goes
below 1 pixel a point with 2x MSAA, because it shows so few points that its picture turns noisy.
 If iOS takes the graphics away anyway, the app saves the ride and reloads,
and Home offers to carry on.

**Balanced** and **Beautiful** build the Mac's world. On the iPad 10th generation Balanced ran out of memory. Newer iPads
may manage it, but nobody has tried.

Measured on the iPad 10th generation, iPadOS 27.0, simulated rider, about one minute each (29 December 2026). Memory is
the web page's own process:

| Route | Before, on Fast | Light graphics |
|---|---|---|
| Gaisberg | 3-14 fps, up to 1.7 GB, GPU process died | 55-60 fps with the 30 fps cap off, 1.2 GB, steady |
| London | 4-9 fps, up to 2.5 GB, graphics lost | 23-30 fps, 1.64 GB, steady |

40 minutes of London with the simulated rider, both without a crash (29 December 2026; the iPad on the build just before 1.3.0):

| Device | Average | Slowest 10 s | Page memory, first to last |
|---|---|---|---|
| iPad 10th generation | 28.6 fps | 22.8 fps | 1.71 to 1.85 GB |
| iPhone 17 Pro Max | 27.1 fps | 18.5 fps | 1.58 to 1.78 GB |

Memory still creeps up at the end, by about 10 MB in seven minutes: ride two hours before promising that. The iPhone starts at 30 fps, drops
after about 15 seconds when iOS lowers its clock, and climbs back to 27 or 28 within ten minutes. See `docs/lessons.md` for what did not help.

The Gaisberg figures are from before the last round of changes. These are short runs: they show that memory stops
growing. The other routes have not been measured.

## How it fits together

Safari and iOS web views have no Web Bluetooth, so the browser version can't pair a trainer. The iOS app is a
[Capacitor](https://capacitorjs.com) shell around the same build (`dist/`), with a few native pieces filled in:

| Piece | Where | What it does |
|---|---|---|
| Web Bluetooth shim | `src/native/bluetooth.ts` | `navigator.bluetooth` on top of CoreBluetooth (`@capacitor-community/bluetooth-le`). `src/devices/` is unchanged. |
| Device chooser | `src/native/chooser.ts` | Our own list. The plugin's picker can't express "name or manufacturer", which the Zwift Ride needs. |
| Files | `src/native/files.ts` | The share sheet for `.fit` and `.zwo`. A copy of every ride in Documents. |
| Install | `src/native/ios.ts` | Runs before the first render, only inside the iOS app. Also keeps the screen on during a ride. |
| What the app asks | `src/native/host.ts` | `host.ios` and the native functions. Empty in Chrome and on the Mac. |
| Touch controls | `src/ui/TouchControls.tsx`, `src/ui/touch.css` | Buttons on the HUD and layout, only where the main pointer is a finger. |
| Xcode project | `ios/`, `capacitor.config.ts` | Generated by `cap add ios` with Swift Package Manager. Bundle id `at.skyline.serpentine`. |

There is no local server on iOS. So:

- **Rides** live in the web view's IndexedDB, like in a browser without the server. iOS may empty that storage when the
  device runs short of space. Every saved ride is therefore also written as `.fit` and `.json` to the app's Documents
  folder: Files app, On My iPad, Serpentine, `rides`. Deleting a ride in the app deletes its copy. The app does not
  yet read the copies back.
- **Strava** segments and ghosts need the server. The Strava card is hidden. Share the `.fit` and upload it yourself.
- **Tile cache**: there are no service workers on Capacitor's own URL scheme. Tiles rely on the web view's HTTP cache.
- **Saved devices** are reconnected by the CoreBluetooth ids in `serpentine.bt.known`. The ids are stable for this app
  on this device. They don't carry over to another device or a reinstall.

### No background mode

The app does not declare `bluetooth-central`. That mode lets iOS wake an app for Bluetooth events, but the ride runs in
a web view, and iOS suspends the web view's scripts in the background anyway. Declaring it would promise something the
app can't keep, and App Review asks why it is there. Instead: the ride pauses when the app goes to the background, and
you tap Continue when you are back. The screen stays on during a ride. To ride on with another app on screen, the ride
loop would have to move into native code.

## Build and run

You need a Mac with a current Xcode (Xcode 27.3 works; older ones may not know iOS 27 or Swift tools 6.4),
**Node 24 or later** (the Capacitor CLI refuses older versions), a supported iPad or iPhone (Requirements), and an Apple
ID. A free Apple ID can put the app on your own device for seven days at a time. TestFlight and the App Store need the
paid developer programme.

1. `npm ci`
2. `npm run ios:sync` builds the web app and copies it into `ios/`. Run it again after every change.
3. `npm run ios:open` opens the project in Xcode. Wait while Swift packages resolve. They come from `node_modules`, so
   step 1 has to have run.
4. In Xcode: select the **App** target, **Signing & Capabilities**, tick automatic signing and choose your team. If the
   bundle id is taken, change it for your build. Don't commit your team id.
5. Connect the device by cable, choose it as the run destination and press Run. The first time, turn on Developer Mode
   on the device (Settings, Privacy & Security) and trust your certificate (Settings, General, VPN & Device
   Management).
6. Allow Bluetooth when the app asks. It asks at your first **Connect**, not at launch.

To debug the web side, use Safari on the Mac: Develop menu, your device, Serpentine.

The version in Xcode (`MARKETING_VERSION`) is the one in `package.json`: "What's new" goes by it, and a test compares them.
Every upload to App Store Connect needs a higher `CURRENT_PROJECT_VERSION`.

The app is large: `public/` is about 290 MB (mostly map data and previews) and all of it ships inside.

The App Store listing, the privacy answers and the steps to submit are in [app-store.md](app-store.md). A new plugin may need
an entry in the privacy manifest (`ios/App/App/PrivacyInfo.xcprivacy`).

## Every route on the iPad

`scripts/ios-routes.sh` rides every route in the simulator with the iPad's "Fast" graphics; add route ids to check only
those. For each route it prints load errors, memory, and `HIT` lines: what stands in the rider's lane, from which metre to
which, and how much of a rider-sized box it fills. A few percent is a branch or a leaf, tens of percent is a wall.

- London is the yardstick: about 760 MB in the simulator, and it rides on an iPad 10. The simulator uses less memory than
  the iPad, so compare routes with each other, not with the iPad's limit.
- It can't show frame rate or heat. Traffic and people aren't part of the lane check. `HIT ground` means the terrain
  stands above the road there.
- After changing `lite.ts` or the probe, prove that the check still sees something far from the start: put a box on the
  road some kilometres in. It was once blind there, and reported Rio's road as clear.

## What is tested and what isn't

Tested on Linux:

- `scripts/test-native.ts` (part of `npm test`): the real device hub on top of the shim, against a **fake** plugin.
  Pairing over FTMS, power arriving, ERG and gradient writes, drop and reconnect, Bluetooth off and on, saved devices
  found again, missing services, the Zwift Ride filter, ride copies and the share call.
- Touch controls and layout in headless Chromium with emulated iPad and iPhone screens and a simulated rider.

Tested in the iOS 27.2 simulators (iPhone 18 Pro, iPad Pro 13-inch, iPhone Duo folded), with the simulated rider:

- Compiling, launching, a ride on Gaisberg, pause and continue, saving, the ride copies in Documents.
- The ride pauses when the app goes to the background and waits for Continue.
- The layout, free ride and workout. The Duo's inner screen and its sideways layouts only in Chromium at the same sizes.
  Folded, the Duo keeps an 84 pt strip at the side for its camera and clock; use the safe-area insets, not the width.

Tested on an iPad 10th generation:

- Signing, installing, launching, logging in to an account and getting its rides.
- The graphics measurements above, with the simulated rider.

Not tested:

- A trainer, a strap or the Zwift Ride with a real iPhone.
- The Capacitor plugins themselves, and how CoreBluetooth behaves with real trainers, straps and the Zwift Ride.
- On a device: a full-length ride, heat, sound, the video previews, the share sheet, the Files app,
  importing `.gpx` and `.zwo`, the route builder, group rides.

Known gaps:

- Invite links (`serpentine://join/...`) don't open the iOS app. Join with the code.
- There is no low-battery warning and no battery saver: WebKit reports nothing about the battery.
- On a phone there is no room for the steering buttons. A Zwift Ride still steers. The smallest phones also lose the
  minimap.
- Hover tips don't exist on a touch screen.

## First test on real hardware

Note device, iOS version and trainer. Keep Safari's Web Inspector open the first time.

- [ ] The app builds, launches and shows the home screen, clear of the notch and home indicator, both ways up.
- [ ] **Trainer**: Connect lists it. Power and cadence show. Resistance follows the gradient. ERG holds a workout
      target.
- [ ] **Heart-rate strap**: connects and shows bpm.
- [ ] **Zwift Ride**: both sides appear in the list under the same name. Connect both. Unlock it in the Zwift app first. Shifting and buttons work.
- [ ] **Power meter**, if you have one: connects, and the trainer is not offered twice.
- [ ] **Account**: log in under Settings, Account. Rides from the Mac appear in History, and a ride from here on the Mac.
- [ ] **Reconnect**: force-quit and reopen. Saved devices come back without picking. Try with the strap taken off and
      put on a minute later.
- [ ] **Drop-out**: unplug the trainer mid-ride. The ride pauses and carries on when it is back.
- [ ] **Bluetooth off** in Settings mid-ride, then on again.
- [ ] **Background**: switch apps for ten seconds and for five minutes. The ride is paused on return, nothing is added
      to it, the devices return, Continue works.
- [ ] **Screen** stays on for the whole ride without a touch.
- [ ] **Change rider** (the page reloads): the other rider's devices connect.
- [ ] **40 minute ride**: frame rate at the start and the end, heat, battery drain, and no reload or crash from memory.
      Stay on Fast. Gaisberg first, then London.
- [ ] **End ride**: the summary appears, Share `.fit` opens the sheet, the file uploads to Strava, and the copy is in
      the Files app.
- [ ] Sound plays after a tap. Check with the silent switch on.
