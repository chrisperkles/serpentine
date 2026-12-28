# Lessons: Formentor and Sydney (showpiece, 2026-12-28)

- **Aleppo pines were bare poles with blobs on top.** The needle cards were round rosettes and the limbs too short to
  read. Fix: `biome.heroPines` (`heroPine.ts`): a crooked leaning trunk, two or three leaders, an umbrella of separate
  pads and twig cards of single needles (`scripts/bake-pine-atlas.py` -> `foliage-pine.png`). Four shapes use the two
  pine slots and the two spare ones, so each has a middle-distance model and an impostor with its own outline.
- **All pines vanished, trunks included.** Vite lists `public/` at start-up, so a new atlas answered 404 and alpha
  test discarded every texel. Fix: restart the dev server after adding a file.
- **A trunk with a random offset per ring zigzags.** Fix: a few bend points far apart, interpolated (`heroPine.ts`).
- **Looking into the sun over the sea, the beams' mist washed the view out.** Southern sea air is clear. Fix:
  `filmMist` (share of the mist) and `filmClouds` (share of the cloud cover), set in the route's `showpiece` block so
  other routes of the same biome keep their look.
- **Smooth grey sand under good pines.** The orthophoto gives the forest floor one pale tone. Fix: `biome.garrigue`:
  terrain colour in `terrainMaterial.ts` (red earth, needle litter under the canopy, half-buried stones on level ground,
  bedded limestone on steep banks) and instanced grass, needles and chips in `southGround.ts`.
- **Contour stripes on a cut bank.** Beds drawn from smooth height noise follow the mesh like a map. Fix: a random step
  per block along the bank and rock-texture grain. Ledge geometry has to be set on the drawn mesh
  (`drawnHeight`), the ground data can put it inside the bank.
- **Asphalt smeared over verge and hill.** OSM's own lines of the ridden street, a few metres off our ribbon, were
  painted into the surface mask. Fix: with `coastLawn`, `Engine.alongRoute` leaves near-parallel segments out.
- **Sydney looked the same old and new.** Light alone is not a change. Fix: full near trees with a middle model and
  impostor (`sydneyHero.ts`, sprigs and bark from `scripts/bake-sydney-atlas.py`), couch lawn, leafy coast shrubs.
- **Instance colour is the leaf green and also tints the trunk.** Bark vertex colours have to undo it, per species.
- **Shrubs as black balls.** A dome of self-shading cards under a dark palette needs vertex colours of about 2.
- **Coast lawns read as empty and the houses as flat boxes.** A few shrubs on open grass is no place. Fix:
  `sydneyStreet.ts` (heath, hedges, beds, street and shade trees, jacarandas, power lines) and `sydneyFacade.ts`
  (framed windows, balconies, awnings, tiled roofs) on the fronts that face the route.
- **New crowns looked like paper cut-outs.** Large sprigs in a bright tint. Fix: smaller sprigs, many more of them,
  crown wider than tall, dark olive tint, grey bark.
- **Garden walls of loose blocks read as road barriers.** Fix: one low wall per front on the boundary, three courses
  with staggered joints and a capping (`sydneyFacade.ts`), only where a house is.
- **Golden hour still looked cool.** Fix: `lightTweaks` in the route's `showpiece` block (lower, redder, stronger sun)
  so other routes keep their light.
- **Ledges missing in some captures.** A chunk built before its terrain mesh was fine set them by data or a coarse
  mesh, so they sat inside the bank. Fix: each chunk watches the drawn tile under it and sets its ledges again
  (`GroundCover.ts`).
- **Triangle count ran to 16 million.** Full ledge blocks (3000 triangles) as headland slabs, and full shrubs at
  250 m. Fix: coarser blocks, a light shrub from 120 m (`sydneyStreet.ts`), fewer tussocks, shorter pine near radius.
