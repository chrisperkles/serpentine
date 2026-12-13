# Bridges

Two kinds, both drawn by `src/engine/Bridges.ts` from data resolved in `src/geo/bridges.ts`:

- **Route bridges**: the road rides on a deck over water, a valley, a road or a railway. The route's own profile on the
  span is the deck, the terrain under it keeps its natural shape (the river continues below), and the deck gets a slab,
  parapets or railings, piers or arches and abutments.
- **Overpasses**: another bridge crosses over the road (motorway overpass, railway viaduct, footbridge). Deck, piers
  either side of the carriageway, an arch over it for a brick viaduct.

## How spans are found

`scripts/bake-bridges.mjs <id>` asks Overpass for every `bridge=*` way (roads, paths, railways) within 90 m of the route
and writes `public/bridges/<id>.json` (`id`, a handful of tags, `[lon, lat]` vertices). Use `--from-osm` to take them from
the already baked `public/osm/<id>.json` instead (older bakes lack `bridge:structure` and railways). A route without
that file has no bridges at all and renders exactly as before.

`buildRoute()` (`route.ts`) loads the file and the scene file and resolves everything at load time, in world space, so
metres in the scene file survive lead-ins and resampling:

1. A route bridge is a stretch of the route within 6.5 m of a bridge way and running along it (an angle test keeps out a
   road passing under). Ways of one bridge and a cycle path beside the road merge when less than 16 m apart.
2. Under the span the DEM is the water, so `shapeDeck` replaces the raw profile there with the line between the
   abutment heights plus a crest (default 0.25 % of the length, at most 1.2 m). When that leaves the middle of the deck
   less than `clearance` above the lowest ground under the span (a river crossed from flat banks, the Danube at Melk),
   the deck is lifted and the lift eases into the approach roads over a ramp no steeper than `maxGrade` (4.5 %), the
   approach sitting on fill. When the road is already high above its valley (a gorge) the deck is just the line.
3. An overpass is a bridge way that crosses the route at more than ~17 degrees and does not end on it. Parallel ways within
   45 m (two carriageways, several tracks) become one deck as wide as both. The road under it is lowered out of the DEM
   bump of the bridge's embankment (`lowerHull`), and the deck stands `clearance` (5.5 m, +3 m per `layer` above 1) over the
   road plus 1.1 m of slab.

Terrain (`Terrain.flatten`) stops flattening inside a span, so the natural ground (the water mask paints the river on
it) runs under the deck; fill beside the approach ramps gets a wider, gentler slope. `Terrain.groundHeight` returns the deck
top inside the road's width on a span, so everything placed by it (props, people, signs, cars) stands on the deck and
nothing on the road corridor stands in mid-air. Roadside guard rails and posts skip spans.

## Where the entries live

`public/bridges/<id>.json` is either the baked way array or `{ "ways": [...], "bridges": [...], "overpasses": [...], "bridgesAuto": false }`:
the second form keeps hand-written structures next to the data (look agents edit the scene file, not this one). Both files
are read and the lists are concatenated. Overpass entries also take `run` (m of road drawn beyond the embankments, default 320
for motorways) and `fence` (wildlife fence along it).

`tunnelStyle: "lined"` in the same file draws the route's tunnels as lined city bores with built portals (Rio's Tunel Novo).

## Scene file options (`public/scenes/<id>.json`)

OSM is often incomplete, so every detail can be set. Metres are along the route as it is without a lead-in.

```json
{
  "bridges": [
    { "from": 18950, "to": 19200, "name": "Tower Bridge", "style": "girder", "clearance": 9,
      "without": { "parapets": [[19020, 19130]], "piers": [[19000, 19150]], "deck": [[19040, 19110]] } },
    { "lon": -0.1219, "lat": 51.5008, "length": 250, "name": "Westminster Bridge", "style": "arch", "clearance": 6,
      "camber": 0.3, "halfWidth": 8.5, "colour": "#9c9a8c", "pierColour": "#8d8473", "railColour": "#2f5d46", "lamps": true },
    { "way": 25021371, "skip": true }
  ],
  "overpasses": [
    { "lon": -115.5612, "lat": 51.1789, "style": "concrete", "clearance": 5.8, "width": 22, "opening": 14 },
    { "lon": -0.0868, "lat": 51.5047, "style": "brick-arch", "kind": "rail", "tracks": 4, "colour": "#9a4a35" },
    { "lon": -43.1812, "lat": -22.9440, "heading": 62, "length": 120, "kind": "rail", "tracks": 2, "style": "brick-arch" },
    { "lon": -0.1, "lat": 51.5, "skip": true }
  ],
  "bridgesAuto": false
}
```

Route bridge entry: select a detected span by `from`/`to` (they must overlap it by 40 %), by `way` (an OSM id) or by a
point `lon`/`lat` with a `length`; an entry that matches nothing adds a bridge. `skip: true` removes the match. Options:

| option | meaning |
| --- | --- |
| `style` | `girder` (beam deck, steel railings, columns every ~34 m), `arch` (stone arches on piers, solid parapets), `plain` (slab, solid parapets, abutments only; the default under 22 m) |
| `clearance` | m from the lowest ground (water) to the underside at mid-span; only matters when the DEM has no valley. Default 3 / 5.5 / 7.5 by length, +3 per layer above 1, 1.5 for `plain` |
| `halfWidth` | deck half width (m); default road half width + 1.0 (open road), 1.6 or 2.2 (city) |
| `colour`, `pierColour`, `railColour` | body, piers (below the arch springing) and parapet colours (CSS hex) |
| `lamps` | lamp posts every 22 m on both edges |
| `piers` | false: no piers under a `girder` deck |
| `camber`, `maxGrade` | crest (m) and steepest approach grade (%) |
| `without` | `{ parapets, piers, lamps, deck: [[from, to], ...] }`: stretches where a landmark model brings its own |

`bridgesAuto: false` turns the OSM detection off, so only the entries count (use it when the baked ways are wrong).

Overpass entry: matched to a detected overpass within 40 m of `lon`/`lat`. With `heading` (degrees clockwise from north) and
`length`, one OSM lacks is added. Options: `style` (`concrete`, `steel`, `brick-arch`), `kind` (`road`|`rail`), `tracks`,
`clearance` (road surface to the underside, default 5.5), `width` (deck, across), `opening` (half width of the clear
opening along the deck, default road half width + 2.4 over the sine of the crossing angle), `colour`, `name`, `skip`.

## Styles

- `girder` / `concrete`: grey slab, concrete parapet with a steel railing (overpass) or steel railings (route), crossbeams and
  two or three square columns.
- `arch`: ashlar stone body, arches of a segmental circle (rise a fifth of the opening) on piers between 1.8 and 4.5 m
  thick, stone parapet with a coping, wing walls at both abutments.
- `brick-arch` (overpass): brick viaduct, a segmental arch (rise up to 4.4 m) over the road with a stone ring, a string course
  and a brick parapet; a railway deck carries ballast and rails per track. The rest of the viaduct is a solid wall.
- `plain`: culvert-like slab.

Everything is vertex-coloured and merged per material (concrete, brick, stone, steel), four draw calls plus the lamps.

## Attaching a landmark model to a span

Placements (`placements` in the scene file, `Landmarks.ts`) use `terrain.groundHeight`, which returns the deck top on a span,
so a model placed at `lon`/`lat` on the bridge stands on the deck. Set `"alignRoute": true` to turn it to the road's
heading at that point. Use the bridge's `without` ranges to switch off the parapets, piers, lamps or the deck slab where the
model brings its own; the road ribbon and the profile are untouched.

```json
{ "placements": [{ "model": "tower-bridge-towers.glb", "lon": -0.07543, "lat": 51.50548, "alignRoute": true }] }
```

## Not done

- No tunnel-like shade under a wide overpass: the tunnel light term (`atmosphere.ts` `TUNNEL_GLSL`) is limited to four
  spans per ride and used by the real tunnels; the deck only casts its sun shadow.
- The second carriageway of a dual road under an overpass is not drawn; a deck's columns can stand in its photo asphalt.
- A deck's profile uses the route's own centre line; a bridge whose two carriageways diverge is one deck.
