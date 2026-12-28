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
