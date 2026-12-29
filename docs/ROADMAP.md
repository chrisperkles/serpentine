# Roadmap

What to build and fix next, in order. State of 2026-12-28, after 1.2.0. Finished work is at the end, parked ideas
with no order yet are in [BACKLOG.md](BACKLOG.md).

**Want to take something?** Items marked 🙋 are open to anyone, no need to ask first. Start with
[CONTRIBUTING.md](../CONTRIBUTING.md); agents start with [AGENTS.md](../AGENTS.md).

## 1. Check 1.2.0 in motion

- **City routes on a real ride.** London made 5,000 draw calls and stuttered. Props, people, cars and distant trees are
  now drawn in batches (`batch.ts`), but that landed after the last art reviews: no frame rate is written down, and no
  review has seen it. Ride London and Rio once, note the frame rate in `docs/lessons.md`.

## 2. iPhone and iPad

The biggest gap: an iPad on the handlebar needs no Mac next to the trainer. Safari has no Web Bluetooth, so this is a
real app: the same web build in a native shell (Capacitor), with a bridge that offers the trainer code the
`navigator.bluetooth` it already knows, as the Mac app does.

- **First version, for building in Xcode:** Bluetooth bridge, touch controls on the HUD, layouts for iPad and iPhone,
  rides kept on the device, `.fit` out through the share sheet. How it works, how to build it and what is still
  untested: [ios.md](ios.md).
- 🙋 **Test on real hardware.** Trainer, heart-rate strap, Zwift Ride, reconnect, a 40 minute ride. Say which device,
  iOS version and trainer.
- **Frame rate and memory.** iOS ends an app that takes too much memory, and the city routes are heavy. Needs its own
  graphics preset once there are numbers from a device.
- **Size.** The app carries 286 MB of route data. Later: ship a few routes, download the rest.
- **Bring rides back.** Every ride is copied to the Files app, but the app doesn't read the copies if iOS empties its
  storage.
- **Invite links** (`serpentine://`) don't open the app yet; joining a group ride takes the code.
- **Then TestFlight, then the App Store.** Needs Chris's Apple developer account and a privacy manifest ([ios.md](ios.md)).
- **Strava** needs the local server that iOS doesn't have; it comes with "Strava for everyone" below.

Extensions that add Web Bluetooth to Safari ([issue 2](https://github.com/chrisperkles/serpentine/issues/2)) could be a
second way in, for riders who don't want to install an app. They need Serpentine on a public HTTPS address, which
doesn't exist today.

- **Accounts** ([sync.md](sync.md)): built, checked again on 2026-12-29 (removed riders, deletion, erasing by email). Missing: a Mac and an iPad in real use, and a section in the
  website's privacy page when it is released. Later: log in by scanning a code from another device.

## 3. Windows

It already runs from source in Chrome or Edge, and
[a rider in Colorado does it on Windows 11](https://github.com/chrisperkles/serpentine/issues/1). Missing for an app
people can just install:

- 🙋 **Fixes for running from source:** the anti-aliasing problem on Windows, and anything else that rider had to change.
- 🙋 **Small gaps:** "Open rides folder" calls macOS's `open` (`server/api.ts`), `npm start` is a zsh script, most
  capture and probe scripts ask Chrome for Metal (`shots-set.mjs` no longer does).
- **The app:** an installer target and an `.ico` in `electron-builder.yml`; invite links, which reach a running Windows
  app through `second-instance` instead of `open-url` (`electron/main.ts`); the log and diagnostics texts; updates from
  `latest.yml`; a Windows build in CI.
- **Signing.** Without a certificate Windows warns about an unknown publisher. Chris decides whether to pay for one.
- 🙋 **Trainer test** on Windows: pairing, reconnect, Zwift Ride.

## 4. Website: rideserpentine.com

Few people see Serpentine: 65 visitors on GitHub in the two weeks before 2026-12-28. Since that day the page is online at
[rideserpentine.com](https://rideserpentine.com) ([site/README.md](../site/README.md)), as "the free Zwift alternative".

- **Be found.** Every road has its own page, and there is a FAQ. Next: tell Google Search Console about the sitemap, and
  get listed where people look for Zwift alternatives.
- **Daily count.** Downloads, updates and how much the app is used, on the
  [`stats` branch](https://github.com/chrisperkles/serpentine/tree/stats). It starts by itself on `main`; visitor
  numbers need a `TRAFFIC_TOKEN` (see `.github/workflows/stats.yml`).
- **Better pictures.** The clips are 960 × 540 and look soft on a big screen. Record them again at 1920 × 1080,
  then cut the opening film anew (`site/hero.mjs`).

## 5. Routes from riders

- 🙋 **Colorado first.** The same rider has a route ready and more planned. How to bring it in:
  [adding-a-route.md](adding-a-route.md), with a section for North America.
- **Trees at altitude.** Forests filled from OpenStreetMap shrink above 1,500 m, down to 45 % at 2,270 m, because the
  Alpine tree line is low (`altitudeShrink` in `Vegetation.ts`). In Colorado the forest reaches about 3,500 m. Tie it to
  `lowlandBand`, without changing the existing routes.
- **A plain North American region:** `banff` is built around one town. Its yellow lines, trees and traffic would suit
  the whole Rockies once they are split from Banff's own places.
- 🙋 **Miles and feet** as a setting; everything is metric today.
- **The automatic review agent** for pull requests, promised in CONTRIBUTING.md and not set up yet.

## 6. Art: every route to APPROVE

No route has passed the art review yet (`docs/art/scorecard.md`). The loop is brief → build → capture → review, as
in AGENTS.md. What Chris cares about: the surroundings, meaning trees, buildings and the feel of the real place. Not
road cracks or asphalt detail.

Reviews of 2026-12-28, all REJECT (`research/<route>/review-2026-12-28.md`):

| Route | Mean | What keeps it from passing |
| --- | --- | --- |
| Central Park | 3.75 | buildings, sense of place |
| Rio | 3.75 | the hero view at km 16.4 (blocker), ground, buildings |
| Sydney | 3.50 | buildings, sense of place |
| London | 3.38 | ground, vegetation, buildings, place |
| Gaisberg | 3.33 | ground 2: spiky grass, dark boxy rock |
| Banff | 3.25 | light and ground, few animals and people |
| Wolfgangsee | 3.25 | buildings on the square, life 2 |
| Kitzbüheler Horn | 3.13 | ground, place, life 2 |
| Formentor | 2.88 | ground 2, light, life 2 |

Next, in this order:

1. **Three views.**
   - Rio km 16.4: the road should point straight at Dois Irmãos; the frame shows houses and the lagoon.
   - Formentor km 2.9: no sea, drop or parapet in the frame. The reviewer was not sure the shot is at the right place,
     so re-shoot at 2.7 km first. Also check the missing parapets at 5.1 and 7.5 km.
   - Gaisberg: the rock was made paler after the review, so re-shoot; then the spiky grass. New riders start here.
2. **Buildings, on all routes together.** They score 3 on seven of nine routes for the same reasons: one window grid
   repeated, plain side walls, no base or cornice.
3. 🙋 **Photo boards** for Central Park, Sydney and Vienna. Without one the reviewer can't give "place" more than a 3.
   Own photos or licensed ones, nothing scraped.
4. **Hero moments in the standard shots.** London's set shows two of nine, Sydney's leaves out Bondi and Oxford Street.
5. **The routes without the new look:** Großglockner, Alpe d'Huez, Stelvio, Ventoux, Sa Calobra, Vienna, Wachau and
   Neusiedler See.
6. 🙋 **Lidar for the other Austrian routes.** The BEV 1 m ground model covers all of Austria (CC BY 4.0):
   `scripts/bake-dem.py --corridor` on a windowed read of
   `https://data.bev.gv.at/download/ALS/DTM/20250915/ALS_DTM_CRS3035RES50000mN{N}E{E}.tif`. Kitzbüheler Horn,
   Großglockner, Wolfgangsee, Wachau, Neusiedler See; Chris has not picked the order. France (RGE ALTI), Spain (CNIG
   MDT02) and South Tyrol have their own; check the licence first.

Older findings, from November. Much was rebuilt since, so look before fixing:

- **Vienna:** the tram is a box whose windows break into a comb where it bends (`Tram.ts`); bare planes on the big roofs;
  traffic both ways on a one-way road; no models of their own for Rathaus, Parliament, Votivkirche and Opera; gaps in the
  avenue rows.
- **Central Park:** the slim 57th Street towers can't be picked out; the San Remo, Eldorado, Majestic and Century are
  not at their real places; no Bethesda Terrace, Bow Bridge or arches; a chicane at km 8.3.
- **Sydney:** a runner at km 11.0 drawn far too big; no Icebergs pool, Bronte baths or Coogee jetty; the sun's path in
  the southern hemisphere was never checked.
- **Gaisberg:** no ditch at the foot of the banks; no walls or wire mesh on fresh cuts; a step of up to 1.3 m where the
  lidar ends; `prefetch.ts` doesn't fetch the fine tiles for offline rides.
- `tinted()` in `Life.ts` converts colours to linear twice.
- **Dead-end spurs** where the rider turns on the spot, in Vienna, Sydney, Wachau, Neusiedler See and Wolfgangsee
  (`node scripts/bake-routes.mjs --despur`). Cleaning shortens a route and shifts best times; Chris has not decided.

## 7. Strava for everyone

Saved for later (Chris, 2026-12-29); nothing is built. Connect once, then every saved ride goes to Strava by itself.

**For the rider**

- "Connect with Strava" in Settings, on Mac, iPhone and iPad. The login happens on Strava's own page.
- A saved ride is uploaded as a Virtual Ride from the `.fit` we already write, with the road or workout as its title
  and a short description. It can be switched off, and is tried again later when offline.
- "View on Strava" in the ride summary.
- A ride picture with the numbers on it, through the share button. Strava's public API has no photo upload (Zwift
  seems to have partner access), so the rider adds it to the activity.

**How**

- One Serpentine Strava app instead of "bring your own app", with the scope `activity:write`.
- A small Cloudflare Worker next to the sync server holds the client secret, only to connect and to renew logins. The
  secret never goes into the app or the repo. The rider's tokens stay on the device.
- Try first whether the app may upload to Strava directly. If not, the file passes through the Worker, unstored.
- Build and test against a simulated Strava; the real login and upload need the registered app.

**Limits** (researched in December 2026, partly from search results: check Strava's developer pages again first)

- The developer account needs a paid Strava subscription.
- A new app starts with 1 athlete and can go to 10; more needs Strava's approval, which is not certain. So keep it out
  of the first App Store release.
- The API moves to a new address on 2027-01-04, and segment search has been restricted since 2026-09-01. **Today's segments
  feature may be affected, whether or not this gets built:** not tested yet.

**Needed from Chris:** the subscription, registering the app at strava.com/settings/api, and entering the secret.

## 8. Riding

- **Group rides:** group workouts, quick messages, following a friend with the camera, ride files as ghosts.
- **In a group,** a camera at head height mostly shows backsides: keep the chase camera above the riders. Riders far
  ahead shrink and fade, steering around riders is smooth, oncoming cars never hit you.
- 🙋 **Better route cards:** length, metres, the famous section and why it is worth riding, from `research/<route>/`.
- 🙋 **Tests** for the unfinished-ride copy, storage and the device hub (fake devices). The clock, the trainer gradient
  and drop-outs have theirs in `scripts/test-session.ts`.
- **Own video routes:** Zwift films one take per road (two GoPro Hero 13 at 4K/120 on a car at cycling speed on climbs, a
  Karoo for GPS and barometric height) and plays it at the rider's speed. Serpentine could play an MP4 the same way,
  gradient from the DEM; a GoPro with GPS writes the track into the file. Spike: one Gaisberg take.

## 9. One world: Serpentine Island

The full plan, with the map: [world/README.md](world/README.md). All routes on one invented island, joined by new
roads, like Los Santos in GTA or Zwift's Watopia: ride anywhere, take any turn, and still ride the famous climbs as
named routes. Each route keeps its real road, heights, photos, buildings and trees; the land and roads between are
made up to fit. Real heights stay real, so the island is high in the middle (the Alps) and low at the coasts
(Mallorca, Sydney); 254 km of real road and about 150 km of new road.

- **A road graph instead of one polyline**, with junctions picked by the Zwift Ride's D-pad or the arrow keys.
- **A land builder:** real ground within about 1.5 km of each road, a soft seam, invented land filled in from the
  edges; terrain, OSM, trees and roadside streamed in chunks ahead of the rider and freed behind.
- **Segments, ghosts, records and the FIT track** move from distances along one route to positions on the graph;
  rides on the island get ocean coordinates and show on Strava as a Virtual Ride. Today's routes stay as they are.
- **Order:** a spike (Gaisberg and Wolfgangsee joined by the 5.5 km Strobl road), the hard Mallorca-to-Alps seam,
  then the High Alps as the first world you can ride, then the other regions, the City last.
- **Later:** famous places with room on the map, Galibier, the Flanders and Roubaix cobbles, the Sella Ronda, the
  fjord roads and the Champs-Élysées first.

Effort: a few months. The clock and memory work it needed is done. It also makes multiplayer better: everyone in one
world instead of on one road.

## Later

- Weather and time of day, in the order of [BACKLOG.md](BACKLOG.md): live weather and the real sun first.
- Intel Macs (an x64 or universal build), if a friend needs one.
- Import `.fit` rides from Zwift or Garmin into History, and export drawn routes as `.gpx`.

## Done

- **1.2.0** (2026-12-28): the new look (light, trees, ground) on nine routes, new cars, London's last 5 km, shared draw
  batches; the contributing and route guides.
- **1.1.3 to 1.1.5** (2026-12-13): Banff, London and Rio, bridges, route previews, a new rider and bike.
- **1.1.2** (2026-11-21): Gaisberg on 1 m lidar, ground up close in the cities, varied people and traffic.
- **1.1.0 and 1.1.1** (2026-11-21): group rides and races on a relay ([multiplayer.md](multiplayer.md)), keep together,
  invite links, results; Central Park, Vienna and Sydney in their own styles.
- **1.1, rides you can trust:** a trainer drop-out pauses the ride instead of counting 0 W, ride time comes from the clock
  and not from drawn frames, a finished ride frees its GPU memory (`scripts/probe-memory.mjs`).
- **From the Zwift Plus review** (2026-10-29): plans that adapt (`src/training/adapt.ts`), the route queue
  (`src/sim/queue.ts`), segment arches and road paint ([brief](art/segment-marks.md), 3.00, not approved yet).
- **1.0.2, safe to share:** the Mac app's bridge only on Serpentine's own page, the local API closed to other websites,
  **Save again** after a failed save, trainer commands sent again, the battery warning, diagnostics, tests and CI.
