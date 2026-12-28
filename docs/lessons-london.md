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
