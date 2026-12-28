# Banff & Lake Minnewanka: art brief

A loop in Banff National Park, Alberta: from Buffalo Street up Banff Avenue through the town centre, straight at
Cascade Mountain, out of town and under the Trans-Canada Highway, the Lake Minnewanka Scenic Drive clockwise (Bankhead, the lake, across the dam, Two Jack Lake), back under
the highway, Tunnel Mountain Road past the hoodoos and down into town by Wolf Street and Beaver Street. 28.6 km, 255 m of climbing, between 1,388 m
(town) and about 1,510 m. About 2 km around the interchange are ridden in both directions. Fact sheet:
`research/banff/facts.md`.

**Mood:** a clear morning in late September. Dark pine forest, aspen groves turned yellow, blond dry grass, turquoise
lake water, pale grey limestone walls with the first snow on the summits. Elk on the meadows.

**Hero categories** (scorecard, need 4+): ground and terrain, vegetation, light and atmosphere.

## Hero moments

| # | km | Moment | What has to be right |
|---|---|---|---|
| B1 | 0 to 0.5 | Banff Avenue | Cascade Mountain (2,998 m) stands dead ahead over the end of the street: a banded grey pyramid 1,600 m above the road, 17° above the horizon. Two- to three-storey timber-and-stone shop fronts on both sides. From km 0.5 the avenue bends north-east and the mountain moves to the left |
| B2 | about 4.8 and 20.0 | Under the Trans-Canada | A real highway bridge over the road, the wildlife fence, and the shared stretch drawn as one road |
| B3 | 6.5 to 8.5 | Bankhead | Dense lodgepole pine to the kerb, Cascade's east wall close on the left |
| B4 | 9.5 to 11 | Lake Minnewanka | The road drops to a long turquoise lake between rock walls (Mount Inglismaldie 2,964 m and Mount Girouard 2,995 m on the far side), boat docks, then the dam crest with water on the left |
| B5 | 13.0 | Two Jack Lake | The small lake on the left and Mount Rundle's tilted wedge ahead |
| B6 | 24.0 | The hoodoos | The Bow valley opens: the river far below, pale earth pillars on the bluff, Mount Rundle's wall behind |
| B7 | 26.5 to 28.6 | Down into town | Douglas-firs, lodges, the town's roofs |

## Km by km

Names per km: `research/banff/km-table.md` (from OSM). Anchors measured on the route line:

| km | Elevation | What's there |
|---|---|---|
| 0 | 1,388 m | Banff Avenue at Buffalo Street |
| 0 to 0.45 | 1,388 m | Banff Avenue through the town centre (Caribou Street, Wolf Street at 0.4) |
| 0.5 to 3.9 | 1,388 to 1,400 m | Banff Avenue north-east: hotels, then forest |
| 3.9 to 5.9 | 1,400 m | Shared stretch (also km 19.0 to 21.0): the railway bridge 4.6, the Trans-Canada bridges 4.8, Cascade Ponds turn-off |
| 8.0 | 1,457 m | Bankhead, the old coal town |
| 10.6 | 1,478 m | Lake Minnewanka day-use area and boat docks |
| 11.0 | 1,470 m | The dam |
| 13.0 | 1,494 m | Two Jack Lake |
| 19.0 to 21.0 | 1,400 m | Shared stretch back |
| 21.0 to 27.5 | 1,400 to 1,450 m | Tunnel Mountain Road: campgrounds, the hoodoos viewpoint 24.0, resorts |
| 28.0 to 28.6 | 1,388 m | Wolf Street, Beaver Street, Buffalo Street |

## Look targets

**Road.** Two-lane asphalt, yellow centre line (double solid where passing is banned), white edge lines, a narrow
paved shoulder. Steel guard rail on wooden posts above drops. In town: wide pavements, parked cars. No Austrian
delineator posts, no snow poles. Sign colours and the cattle grids at the interchange: unknown until the board exists.

**Ground and rock.** Limestone and shale in clear tilted layers, pale grey to buff, with long scree fans below the
walls. Mount Rundle: a wedge whose layers dip to the south-west. Valley floor: dry blond grass meadows, gravel and
glacial till. The hoodoos: pale buff pillars. Lake water: opaque blue-green. Snow only on the summits, never on the
valley floor.

**Vegetation.** Lodgepole pine above all: thin straight trunks, short narrow crowns, dense even stands. White and
Engelmann spruce as dark narrow spires near water. Big open-grown Douglas-firs on the dry slopes of Tunnel Mountain.
Aspen groves with white trunks, yellow in this season. Tree line about 2,300 m. Never beech, oak, plane or palms.

**Buildings.** In town two to three storeys: timber and river stone, steep roofs in green or brown metal with gables
and dormers, hotels built as big lodges. On Tunnel Mountain: lodge resorts and campgrounds. Never: plaster
farmhouses with flower balconies, onion domes, flat-roofed city blocks.

**Landmarks.** Cascade Mountain, Mount Rundle (2,949 m), Tunnel Mountain, the hoodoos, the Minnewanka dam (an earth
dam from 1941 with the road on its crest), the boat docks, Bankhead's ruins, the highway bridge.

**Life.** Elk on meadows and verges, mule deer, bighorn sheep on the road near the lake (riders report them often;
not yet sourced), ravens. Pickups, motorhomes and tour buses, a few cyclists. Never: cows, wayside crosses,
firewood stacks against farmhouses.

**Light.** Default morning: Two Jack Lake and the Minnewanka shore are lit. Hero: golden hour, when Cascade's
south-west face over Banff Avenue is lit.

## References (board)

`research/banff/board.jpg` and `research/banff/photos/manifest.json` (Wikimedia Commons, not committed). Table to be
filled when the board exists.

## Don't touch

## Open issues

- (Fixed 12-06) snow and tree-line bands are per biome now (tree line 2,300 m, snow above ~2,650 m).
- Mountain faces are procedural (beds, scree, ridged relief) on the 30 m model, not lidar; far slopes have no individual trees.
- The hoodoo bluff is not in the DEM: the fluted till bank behind the pillars is built (`banffRock.ts`), and pillars
  and bank stand **58 m nearer the road than the real viewpoint** so that they are seen from the saddle.
- The shared stretch must not draw two roads on top of each other: one two-way road is ridden in both directions
  (about km 5.2 to 5.9 and 19.0 to 19.7), see `research/banff/structures.md`.
- No open lidar covers Banff (Canada's HRDEM ends east of the park), so terrain stays on the global 30 m model.
- The backdrop peaks need more terrain detail than the road corridor gets.

## Feedback log

| Date | Chris said | Reason | Status |
|---|---|---|---|
| 2026-12-06 | "Build me Banff, London and Rio next... It needs at least the quality as the New York loop." | He loves the Central Park and Sydney loops: chill to ride, exciting setting | Building |

## Status

2026-12-06: route line baked (28.60 km, clockwise, starting at Buffalo Street so that Cascade Mountain is dead ahead
on Banff Avenue). Map data, 104k trees and the scene are baked. Brief written from the fact
sheet and general knowledge; the board is being collected. Nothing reviewed yet.


## banff-forest-town status
Done: lodgepole/spruce/Douglas-fir/aspen forest, elk/mule deer/bighorn (no cattle), no Austrian props, yellow centre lines, bay-built timber-and-stone town, townsite pavement, lamps, picnic tables, park sign, Minnewanka dock with tour boat, pickups/SUVs/motorhomes/tour coach.
Open: forest still open near Bankhead; nearest aspen leaf cards read as discs; no parked cars in town; vehicles are boxy; guard rail not re-checked; buildings read as slabs where OSM merges blocks.

## Local ride check, 2026-12-13

The 10.64–11.60 km dam now has an eased crest, a lakeside steel rail and a clear view over the timing line.
The 3.6 m lift is a visual approximation because the terrain grid puts the road at water level.
Checked the dock from above at 10.75 km and the limestone and rail in chase view at 10.80 and 11.05 km.
The hoodoos remain difficult to see through the trees from the road. Independent review is pending.

## Riding-height pass · 2026-12-13

Rechecked Banff Avenue, Cascade, Bankhead, the dam and the forest return. The town uses mapped
footpaths, small aspens, timber canopies and varied shop glazing. On the dam, rock replaces the grass
on the lake side. Young spruce now grow in groups near existing forest edges. The bluff remains
difficult to see from the chase camera. Independent review is pending.

## Showpiece look · 2026-12-28

On in `public/scenes/banff.json` (`&showpiece=0` for the old look): film light, twig-built lodgepole and aspen, spruce
from `heroTrees.ts`, cured blond bunch grass, warm evening rock. Also: cars parked along Banff Avenue, paving only
along the townsite's streets, calmer cliff beds with forest in the gullies, hoodoos visible from the road at km 24
(drawn nearer than real). Independent review is pending.

Second round: Lake Minnewanka in depth-graded glacial water with a mirrored skyline, gullies, scree cones and snow dust
on the walls above, straight kerbs, pavement, lamp banners, flower baskets and benches in town, shop fronts, and the
hoodoos on their bluff with cap stones and pines. **The hoodoos were moved 58 m towards the road** (`HOODOO_IN`).
