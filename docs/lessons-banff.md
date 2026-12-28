## Banff showpiece

- **Lodgepole and aspen near the camera** (`heroBanff.ts`, behind `heroTrees && banffTrees`). Bark keeps its own colour
  (`preserveCoverage` takes the instance tint off it), so bole colours are absolute vertex colours, above 1 on the dark
  tiles. Dense stands need a smaller hero radius (`HeroTrees` takes one).
- **The town was one grey plaza.** OSM `built` polygons and a 170 m band were both painted as paving. Fix: paving only
  along the townsite's streets; the built-up polygons read as lawn (`Engine.ts`, `banffTown.ts`).
- **Cliffs looked like marble, then like zebra.** A 110 m bed warp swirled the beds; "fall line" noise on a fixed
  diagonal `(x + z)` is constant along faces that run the other way and turned into horizontal bands. Fix: small warp,
  couloir noise along x or z by the face normal (`terrainMaterial.ts`, rockies block).
- **Views into the sun were milk.** The showpiece's sunbeams are set for Salzburg's October air. Fix: `biome.shaftGain`.
- **Hoodoos never showed from the road.** They stand 120 m and more down a bluff the 30 m model does not have. Fix:
  drawn 58 m nearer (`HOODOO_IN`) with a view window cut through the trees from 170 m before (`banffTrees.ts`).
- **`cap.mjs` frame times swing by a factor of three** while other captures run. Compare old and new interleaved, many
  frames, p25 (scratch probe), not single medians.
