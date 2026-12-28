## 2026-12-28 · Rio showpiece (`public/scenes/rio.json`, `heroRio.ts`)

- **A dark green wall filled half the screen at km 13.2 and hid the rider.** An automatic overpass near km 12.9 grew
  its embankment over the route where it hooks back. Fix: `overpasses: [{ lon, lat, skip: true }]` in the scene file.
  Found with a ray from the camera: the hit's material key named the mesh (`bridge:earth`).
- **Grey heaps of paving slabs beside the streets.** The street ground paves every slope. Fix: on Rio, sloping
  ground is growth and granite (`terrainMaterial.ts`), with real shrubs on it (`Vegetation.ts`). Noise on a steep
  face must use height as one axis, or it streaks.
- **Palms were dark spiky cut-outs.** Grass cards as fronds. Fix: built frond by frond, two blades per leaflet pair,
  from an atlas tile that is one leaflet (`heroRio.ts`, `scripts/bake-rio-atlas.py`). About 9,000 triangles near the
  camera, about 800 in the middle distance.
- **Sea, sand and white blocks washed out in the morning.** The film's mist plus a low sun straight ahead. Fix:
  `filmMist` 0.22, morning sun at 42 degrees from the north-east, less sun and ambient.
- **The Copacabana Palace styling sat on the blocks behind it.** The coordinates were 90 m off. Check a landmark's
  coordinates against its OSM footprint (relation 22756127), not against the neighbours.
- **Grey slabs floating on the lagoon.** Footpath ribbons drawn out over water. Fix: `GroundCover` skips them there.
- New files in `public/` need a Vite restart: without it the new atlas was a 404 and every tree vanished.
- **"Golden hour" looked like a blue afternoon away from the sun.** The sky's horizon away from the sun was a fixed
  blue-white, and it feeds the haze and the reflections. Fix: `coolHorizon` on a time of day (`atmosphere.ts`).
- **A wedge of paving lay across the road in a tight corner (km 13).** Not terrain: the road ribbon's own inner
  pavement folded over the carriageway. Fix: pavement vertices inside the asphalt go under it (`Road.ts`).
- **Jagged grey-green walls behind the Copacabana blocks and beside the lagoon.** The global height model holds the
  roofs. Fix: flat stretches are levelled in `Terrain.ts`. When raycasting to find a mesh, skip invisible tiles, or
  a hidden coarse tile answers.
- **Grey strips of paving down the cutting at km 12.** Footway ribbons draped over a 40 degree bank. Fix:
  `GroundCover` skips steep path points on Rio.
- **Blank pink walls on slopes.** The facade shader drew no storeys below the ground level of a block. Fix: they
  repeat downwards (`rioBlock.ts`).
- **Fine contour lines all over a bank.** The noise coordinates were blended between two projections, kilometres against
  metres, so a slight change of slope swept through many periods. Blend the noise values, never the coordinates.
- **The same bank then read as a smeared texture.** Value noise projected down a slope cannot pass for plants. Fix:
  photo grass on three planes in the shader, and real tufts and shrubs on top (`rioBank.ts`, chunked with `THREE.LOD`).
- **A lane line lay across the road where the route doubles back (km 13).** Both passes are drawn on the same ground.
  Fix: rows of samples that lie on another pass carry no paint (`Road.ts`, `roadOver`).
- **`toNonIndexed(): already non-indexed`.** `ExtrudeGeometry` has no index (`rioLandmarks.ts`).
- **The line at km 13 survived that fix, because it was not paint.** It was the pale lip of the other pass's kerb. Tinting
  paint, kerb lip and edge row in the shader for one frame showed it at once. Fix: `roadOver` carries one flag for the
  carriageway and one for each pavement side. Flagging the whole row also blanked our own good pavement.
- **A plinth painted from `hy` landed three storeys up.** On a slope a block's walls carry on below its ground level
  (see above), so the shader cannot tell where a wall meets the ground. Town houses got reveals and sills, no plinth.
