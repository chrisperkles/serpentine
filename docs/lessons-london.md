## 2026-12-28 · London showpiece look

- **Towards a low sun the streets and the Thames went white.** `film`'s sunbeam mist marches the wide shadow map; with
  no crowns over a street or river every sample is lit. Fix: `biome.beams` scales it per route (London 0.2), `Engine.ts`.
- **Plane bark banded into rings.** `barkTube` mirrored the whole bark tile inside every short row. Fix: the tile runs
  on over the rows of a limb piece, plate colours are smooth noise sampled per vertex (`heroLondon.ts`).
- **The river was a flat olive sheet.** The shared water normals are too calm for a tidal river seen at 2 m. Fix: the
  `uMurk` branch of `terrainMaterial.ts` has its own wave field, wind slicks and glitter; granite walls follow the banks
  (`londonProps.ts` `riverWalls`).
- **Big Ben was a windowed shaft without dials.** Eighty OSM parts drawn by the facade shader. Fix: parts switched off
  in `osmTags`, the tower drawn in `londonBigBen.ts`.
- **A mint-green tower and white cubes in the parks.** OSM `building:colour` (`#f5f5dc`) in the brick shader, and tagged
  white parts counting as monuments. Fix: `londonBlock.ts` (no green walls, pale tags are stone, park huts are lodges).
- **City grass.** `heroGround` needs a lawn test: park cover only, not on footpaths, not within the pavement ledge
  (`GroundCover.addHero`).

- Ghost windows on stucco houses: the facade shader blended a 30% shop front over every stucco terrace (`retail` in `londonBlock.ts` LONDON_GLSL). Not z-fighting; raycast showed one opaque wall.
- Trees read as balls on stalks: crown narrower than about the tree's height, high crown base, one tuft per limb. Widen instances and add an outer shell of sprays (`heroLondon.ts`, `Vegetation.ts`).
- A red wall across the road at km 19.7 and storeys of red wall beside it: the generic `brick-arch` overpass has one opening and runs a solid wall and a descending embankment ramp everywhere else, which on a skewed, curving crossing lands on the road. London has its own `londonViaduct.ts`: arches the whole length, openings found from the distance to the road on each face, no ramps. Other routes keep Bridges.ts.
- Black blocks for ground-floor doors (km 22.5, 23.1, 23.5): the VMONUMENT shader's black carriage gate, made for Vienna palaces. London gets a narrow painted door with a fanlight.
- A double-decker filling a third of the view: oncoming buses drive by their kerb, and London buses never overtake (the pull-out swings them across the rider).
- `THREE.Color: Unknown color ba`: `parseColour` now takes only hex, rgb/hsl or a CSS name; anything else falls back.
- London's mottled plane bark comes from Central Park's leaf shader (`parkTrees`): gating it off turns the trunks blue. Big leaf cards up close were the spray size (`heroLondon.ts`).
- Sharp pale spots on the road at km 22.7 are sun through the crowns at golden hour: a noon frame of the same spot has none.
- Forecourts came out as brown mud: the triangles faced down, and three lights a double-sided back face as an underside. Wind ground triangles to the sky and leave them front-sided.
- Tall blank plinths under long buildings (km 24.1): one roof sample in the height model lifted the storeys. A London front is clamped to its lowest corner + 1.2 m.
- The OSM cache keeps only listed tag keys (`surface` is not one), so a filter on it matches nothing.
- Grey banks along the Westminster Bridge approach: the height model holds roofs and ramps. London terrain near the road is never above it.
- Bare beige plains from Southwark to Whitehall: that is the aerial photo where nothing is mapped. `londonForecourts.ts` lays paving to the walls with street furniture, and the gravel of Horse Guards Parade.
- A great black cone on Horse Guards: an OSM cupola part with `roof:height` above `height`.
- Stacked slabs on stone towers: every `building:part` stage got the full main cornice.
- Green wedges beside a bridge (km 19.8): the concrete decks' approaches were earth slopes. In London they are stock brick retaining walls with a coped parapet, down to the lower of their two edges; no London bridge gets a grass batter.
- Flags of no country on The Mall: the tricolours were made up. Union Flags only.
- A pale blue-grey Thames: the murky water still mirrored up to 55 % sky. The mirrored sky is stained brown and capped at 42 %; without the slicks' contrast the flat brown reads as a field.
