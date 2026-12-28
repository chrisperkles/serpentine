# Lessons: Wolfgangsee and the Gaisberg review points (2026-12-28)

- **Morning rides towards the sun were a white sheet.** The sunbeam march adds light wherever the wide shadow map is lit;
  with no crowns that is the whole view. Fix: the general rule in `sunShafts.ts` (beams where something cuts the light),
  plus `"beams": 0.4` in the route's showpiece block for the open valley.
- **October trees stayed green at lake level.** `season.ts` onset at 550 m is about day 292. Wolfgangsee shows day 303.
- **Villages had no trees.** OSM forests stop at the houses. `biome.gardenTrees` adds some around mapped buildings.
- **Grey blocks on the end square.** The scattered limestone of `heroGround` ran in village gardens. Fix: not on built
  cover; `biome.paved` keeps blades off a paved stretch. Removing blades elsewhere only shows the soft aerial photo.
- **Limestone read as scattered boulders.** Single round blocks, half buried. Fix (`outcrops.ts`, `biome.outcrops`): beds
  made from a box with notches and joints, in two or three tiers, flat shaded. Seat each by the lowest ground under its
  face and let the back run into the slope, or the shelf hangs in the air.
- **One spruce cone everywhere.** `biome.spruceVariety`: four habits (slim, broad, forked, broken) in the four spruce
  slots, so full, middle and impostor models of a tree agree; width varies per tree.
- **Spiky verge from close.** `biome.softGrass`: arched, blunt, finer blades on tiles within 7 m only (about twice the
  triangles per clump, hence only there).
- **A blank white drum (km 3) and a white block church.** Chapels and churches went through the house extrusion. Fix:
  `wolfgangChurch.ts` behind `biome.lakeChurches`, one hook in `Buildings.ts`.
- **The lake ended in a clean painted line.** `lakeShore.ts` walks the route, finds the waterline with the water mask and
  sets shingle, reeds, jetties and boats there.
- **A pale bare patch on a steep cut.** Ground cover gives up on steep faces, and a mapped path across the face blocked the
  rest. Turf must be spaced by distance along the surface (a 65 degree face is over twice its plan length), ignore paths
  there, and stand nearly upright so it hides the face.
- **Turf that looked like broad leaves.** The grass shader already widens blades with distance; do not widen the geometry too.
- **The square had holes.** Its paving skipped every mapped footprint, but `Buildings.ts` leaves out houses that reach the
  carriageway. Use the same test (`reachesRoad`) before keeping anything off a footprint.
- **Untextured setts read as grey sheets.** Cells of different greys are not paving: draw the stones and joints in the
  shader, and end the paving with a strip and kerb that follow the road, not with square cells.
- **Ground laid before the fine terrain arrived sank into it.** Re-drape on the drawn mesh when its tiles change.
- **A plinth with a level per bay is a sawtooth.** One sloped line from end to end of the wall.

