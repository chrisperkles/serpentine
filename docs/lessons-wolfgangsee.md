# Lessons: Wolfgangsee and the Gaisberg review points (2026-12-28)

- **Morning rides towards the sun were a white sheet.** The sunbeam march adds light wherever the wide shadow map is lit;
  with no crowns that is the whole view (170 m of even glow). Fix: `biome.openShafts` scales the beams by the share of
  forest floor around the camera (`Engine.updateFarSun`, canopy mask, 16 samples). Any open route with `film` needs it.
  `Vegetation.densityAt` is too coarse for this: whole buckets count, so a forest 100 m off reads as standing in it.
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
