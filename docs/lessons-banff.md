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
- **A full tree was paid for twice**, in the colour pass and in the shadow map, including all those behind the camera.
  Fix: a proxy mesh of the middle model casts (`onBeforeShadow` sets its instance count, 0 otherwise) and the full ones
  are only instanced within 60 degrees of the view (`heroTrees.ts`, Banff only). The proxy must use the same material
  settings: three copies `side`, `map` and `alphaTest` from it onto the depth material.
- **A pale landmark on flat grass reads as a toy.** The hoodoos needed ground to come out of (a built bank) and dark
  pines behind them (`buildHoodoos`).

- **A built surface laid over the terrain lets it through.** The town forecourt showed lime-green wedges of "lawn" where
  the drawn mesh came up through it. Fix: paint the same outline into the ground mask as paving
  (`paintBanffForecourts`), so what comes through looks the same. Lifting the surface was not enough.
- **The lakes mirrored only sky.** The skyline was measured on the first frame, before the far elevation tiles had
  arrived, and not again until the camera had moved 150 m. Fix: measure again every 90 frames (`Engine.updateRidge`).
