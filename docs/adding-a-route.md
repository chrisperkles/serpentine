# Adding a route

For people and their agents. A good first version is **data only**: a route line, map data and a small scene file. No
engine code, no 3D modelling, one review round. This page is all you need to read for that.

## Before you start: ride it

Drop a GPX of the route on the home screen and ride a few minutes with the keyboard simulator. It costs nothing and
shows at once if the line, the heights and the surroundings are worth building. If that ride is boring, pick another
route.

Good routes have a reason to ride them: a famous climb, a view, a loop that fits an hour. Paved, legal to ride, 5 to 40 km.

## Rules that save tokens

1. **Never open `public/osm/*.json`, `public/routes/<id>.json` or `*.bin`.** They run up to 30 MB. Use the kilometre
   table (step 3) or a short script that prints only what you need.
2. **Don't read the engine.** For a data-only route the only useful source file is `src/engine/biome.ts`.
3. **Search `docs/lessons.md`, don't read it:** `grep -n -i "tunnel" docs/lessons.md`.
4. **Fix data before looks.** A wrong line or wrong heights make every screenshot worthless.
5. **Five screenshots per round, two rounds at most.** Then open the PR and list what's still open.
6. **One agent builds, a small model looks.** The reviewer is `.claude/agents/serpentine-reviewer.md` (Haiku). No other
   subagents are needed.
7. **Don't build what the map already has.** Buildings, forests, water, walls, benches and power lines come from
   OpenStreetMap by themselves. Is something missing for everyone? Add it to OpenStreetMap, then bake again.

## 1. The line

Pick an id (`lower-case-with-dashes`) and add one entry to `PRESETS` in `scripts/bake-routes.mjs`:

```js
{ id: 'my-climb', name: 'My Climb', region: 'Tirol, AT', category: 'climb', loop: false, from: [lon, lat], to: [lon, lat], via: [[lon, lat]] },
```

- `category`: `climb` (cut at its highest point), `rolling`, `flat` or `city`.
- Coordinates are **longitude first**. Put `via` points on the road itself, never on a side street or path beside it.
- Loops: `loop: true`, leave out `to`.

## 2. Bake the data

In this order. Always give the id: without it, the map data and turnaround scripts bake every route again.

```sh
node scripts/bake-routes.mjs my-climb        # line and heights from BRouter
node scripts/bake-osm.mjs my-climb           # map data along the road
node scripts/bake-turnarounds.mjs my-climb   # turning loops and tunnels (skips loop routes)
node scripts/bake-bridges.mjs my-climb       # bridges
```

The map servers are free and often busy. Wait and try again later, don't run requests in parallel.

## 3. Check the numbers

```sh
node scripts/km-table.mjs my-climb                # research/my-climb/km-table.md
node scripts/km-table.mjs my-climb --structures   # bridges, tunnels, roads ridden twice
```

Read these two files and compare them with what is known about the real road:

- Length and climbing are about right, and the route starts and ends where riders expect.
- Every kilometre is a road, not a track or a footpath.
- No gradient the real road doesn't have. A sudden ramp usually means a tunnel, a cutting or a bridge.

| Problem | Fix |
| --- | --- |
| The line takes a side street, or turns round on the spot | Move or add `via` points, then bake again from step 2 |
| A false ramp in a cutting | `"cuts": [[from, to]]` in metres, in `public/routes/my-climb.json` |
| The road passes under itself | `"underpasses"`, see `public/routes/README.md` |
| A bridge is wrong or missing | `docs/bridges.md` |

## 4. The look: one small scene file

`public/scenes/my-climb.json`. Every field is optional, and `{}` is a valid start.

```json
{
  "biomeTweaks": { "buildings": "savoie", "bareAbove": 1900 },
  "barriers": [{ "from": 0, "to": 4200, "barrier": "wbeam" }],
  "osmTags": { "123456789": { "building:levels": "2" } },
  "placements": [{ "model": "prop-summit_cross.glb", "lon": 11.1, "lat": 47.1, "rot": 90 }]
}
```

| Field | What it does |
| --- | --- |
| `biome` | The region. Without it: `mediterranean` in southern Europe, `alpine` everywhere else. |
| `biomeTweaks` | Changes single settings of the region for this route |
| `barriers` | `wbeam`, `stonewall` or `none`, by metres from the start |
| `osmTags` | Corrects one map object by its OpenStreetMap id |
| `placements` | Puts a model from `public/models/` at a coordinate |
| `cutWalls` | Stone walls along road cuts: `[[from, to]]` |
| `imagery` | `"esri"`, if the national aerial photo is snowy or has a colour cast |

Useful tweaks: `buildings` (`flachgau`, `danube`, `seewinkel`, `mallorca`, `savoie`, `provence`, `manhattan`, `sydney`,
`vienna`), `bareAbove` (metres), `leftHand`, `centreLine`, `ferns`, `rockDensity`, `noSea`. Colours (`grass`, `rock`,
`shrubTint`) can't be set here, they only work in code.

`sydney`, `banff`, `london` and `rio` are built for one place and bring its trees, traffic or landmarks along. Don't use
them for another city.

### Outside Europe

Without a `biome`, every route outside the Mediterranean gets the Alps: Austrian road markings, Salzburg farmhouses, and a
tree line and snow line that are far too low for most other mountains. Set these for a start.

**North America, for example Colorado:**

```json
{
  "biomeTweaks": {
    "yellowCentre": true, "centreLine": true, "dash": [3, 9], "posts": "es",
    "lowlandBand": [3300, 3700], "snowBand": [3900, 4300],
    "meadowPush": 0, "ferns": false
  }
}
```

| Setting | Why |
| --- | --- |
| `yellowCentre`, `centreLine`, `dash` | Yellow centre line: solid double on bends, 3 m dashes with 9 m gaps elsewhere |
| `posts` | `"es"` drops the Austrian marker posts |
| `lowlandBand` | From where to where (metres) green banks turn into bare mountain. Put the real tree line inside it, about 3,500 m in Colorado. The Alps have `[1450, 1900]`. |
| `snowBand` | From where pale ground counts as snow. The Alps have `[1500, 1950]`, so pale rock and gravel near Denver would turn into snow. |
| `meadowPush` | `0` keeps dry grass the colour of the aerial photo instead of mown green |

Known gaps there, all fine to list in the PR as open:

- Forests filled from OpenStreetMap get smaller above 1,500 m, down to less than half. That is tuned to the Alps and needs
  a change in the engine. Baked trees (`scripts/bake-trees.py`) keep their real height.
- Houses: no North American style that fits everywhere yet. `savoie` and `flachgau` are European.
- `banffTrees` (lodgepole pine, spruce, aspen) and `banffLife` (elk, pickups, motorhomes) can be switched on in
  `biomeTweaks` too. They were built and checked for Banff only, so look closely.

Heights come from the free AWS Terrain Tiles and photos from Esri, both without any setup. For finer terrain the USGS 3DEP
lidar is public domain; that is a later PR.

Then write a short brief from `docs/art/_template.md`: two or three hero moments with their km, and sources. Write
"unknown" where you don't know. Half a page is enough.

## 5. Look at it

Use your own port, so nobody's ride is interrupted:

```sh
SERPENTINE_DATA=$(mktemp -d) npx vite --port 5299 --strictPort &
PORT=5299 node scripts/shots-set.mjs r1 "<15%>:chase:noon" "<50%>:chase:noon" "<90%>:chase:noon" "<60%>:drone:noon" "<end-30>:drone:noon" --route=my-climb --extra=nobt=1
```

Replace the `<...>` with metres along the route. The files land in `shots/my-climb/`. If the log shows `pending` above 0,
take that shot again.

On Windows, start the server in one PowerShell window and take the shots from another:

```powershell
$env:SERPENTINE_DATA="$env:TEMP\serpentine-test"; npx vite --port 5299 --strictPort
```

```powershell
$env:PORT="5299"; node scripts/shots-set.mjs r1 "<15%>:chase:noon" "<50%>:chase:noon" "<90%>:chase:noon" "<60%>:drone:noon" "<end-30>:drone:noon" --route=my-climb --extra=nobt=1
```

`shots-set.mjs` uses the installed Chrome; `CHROME_PATH` points it at another Chromium. It needs a real GPU: a cloud agent
without one gets no picture. Then a person takes the five screenshots by hand, at
`http://localhost:5299/?ride=my-climb&sim=1&nobt=1&at=<metres>&cam=chase&time=noon`.

Give the five shots and the brief to the reviewer. Fix blockers first, then the two worst findings. Take the same shots
again, review once more, and stop there.

## Done when

- [ ] `npm run check` passes, and the route starts and rides to the end (or through one lap) with the simulator.
- [ ] Line, heights and turnarounds are right (step 3).
- [ ] `scripts/ios-routes.sh <id>` (Mac with Xcode, about a minute) shows no `PROBLEM`, no `HIT` above about 10 % cover,
      and no more memory while riding than Banff (about 900 MB in the simulator). See `docs/ios.md`, "Every route on the iPad".
- [ ] The reviewer finds **no blockers**, no category scores below 2, and the mean is at least 3.0.
- [ ] New data is under 10 MB (city: under 15 MB). Every rider downloads it with the app.
- [ ] Only these files changed: `scripts/bake-routes.mjs`, `public/routes/`, `public/osm/`, `public/bridges/`,
      `public/scenes/`, `public/trees/`, `docs/art/`, `research/<id>/`. Existing routes are untouched.
- [ ] A row for the route in `public/routes/README.md` and `docs/art/README.md`.
- [ ] Sources and licences are named. No third-party photos in the commit.
- [ ] The PR has the five screenshots, the review scores and a list of what's still open.

The full scorecard (`docs/art/scorecard.md`) asks for a mean of 3.5. That's the goal for later rounds, not the entry ticket.
A route can go in and get better over time.

Preview videos are optional. The app hides the preview button without them.

## Later, if you want more

Each of these is its own PR, after the route is in:

- **Real trees** from canopy height data: `scripts/bake-trees.py`
- **Finer terrain** from open lidar: `scripts/bake-dem.py`. Check first that the data really covers the road.
- **A landmark model** as a `.glb` in `public/models/`, made by you or under a free licence
- **A new region** (trees, houses, light): this needs engine code, so open an issue first

## You already have a route with its own art

Split it, so the route gets in quickly:

1. **First PR: the route as data only**, exactly as above. Take your extra models and engine code out for now.
2. **Then the art,** one topic per PR: a model with its `placements`, a new kind of tree, a building style. New settings are
   optional fields in `src/engine/biome.ts` that do nothing when absent, so the other routes don't change.
3. **Fixes that help everyone** (another platform, a rendering bug) are their own PR and can go first.

Several routes? One PR each.

## Prompt for your agent

```
Add the route "<name>" (<where>, GPX or start and end: <...>) to Serpentine.
Follow docs/adding-a-route.md step by step, data only, no engine code.
Keep its token rules: never open files in public/osm, never read the engine, search lessons.md instead of reading it.
Stop after step 3 and show me length, climbing, steepest part and anything odd.
After my OK do steps 4 and 5, two review rounds at most, then open one PR with everything under "Done when".
```
