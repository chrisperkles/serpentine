## 2026-12-28 · Central Park showpiece

- **The new look lost the autumn.** Scene `day` 308 went through the Alpine phenology (`autumnProgress`, onset by
  elevation), which leaves a sea-level park mostly green. Fix: explicit New York peak tints for the khaki hero atlas
  (`season.ts` `nyPeakTint`), one instance colour for near, middle and impostor trees; boughs drift in hue (`heroPark`).
- **Orange and red trunks.** The instance colour that tints the crown also multiplied the bark. Fix: park leaf material
  keeps vertex colour alone on the bark tile and paints plane and elm/oak bark itself (`heroTrees.ts` `parkLeaves`).
- **Crowns black on the shade side.** The crown shadows itself, so the leaf light term gets nothing. Fix: park leaves add
  a share of the sun outside the shadow test.
- **Grass through footpaths.** `onOtherRoad` skips footways. Fix: the lawn's blades test their own path grid
  (`GroundCover.onPath`).
- **Lawn bare under trees, no leaves to see.** The forest-floor rule thinned grass below crowns. Fix: a lawn keeps its
  grass, with larger park-coloured leaves on top, thicker under the canopy (`heroGround.ts`).
- **Schist outcrops like black tarpaulin.** Dark, smooth scan. Fix: with the showpiece ground they use
  `limestoneMaterial` (`Props.ts`).
- **Walkers waist-deep in the drive, then crossing it through the rider** (the sinking was in the old look too). OSM
  maps stretches of the drive as footway, and walkers stood on the terrain under the road slab. Fix: the park's footway
  lines are cut at the kerb (`Life.ts` `offRoad`), so walkers turn back there.
- **Elm trunks like shuttlecocks.** 25 limbs left the bole over a short stretch. Fix: the bole ends at the fork in five
  heavy limbs, the thin ones fork off further up those (`heroPark`).
- **Neon maples.** The gold's saturated see-through light on a red leaf. Fix: red leaves pass less light, less pure.
- **Stippled crowns at middle distance.** The 12 m dither between full and middle tree: the two differ, so a crown in
  the band showed as dots. Fix: 2.5 m for park materials (`PARK_FADE`).
- **Mannequin people.** New rounded body for every city route (Rio included): face
  facets, hair shells, collars, cuffs, soles, rucksack, baked tone. Per-vertex fold noise on a coarse mesh reads as a
  check pattern; keep tone gradients smooth (`People.ts`).
- **Richer figures cost 52 % more triangles.** London pools hundreds. Fix: 6 to 10 sides and fewer rings, spheres
  5 x 3; 1466 triangles against 1334 before (`People.ts`). Frame ms alone swung too much to judge; count triangles.
- Shoulders like puffed sleeves (walkers): upper arm topped out above the torso, outside it. Fix: arm top ends inside a sloping trapezius, arm pulled in by height, more for women; straps and shirt facet follow the new slope. src/engine/People.ts
- Cars read as slab boxes (GLB) and then as 1980s wedges (first code version: low pointed nose, tapering glass). Fix: nose top at 0.85 to 1.05 m over a near upright front, window line at about two thirds of the height, roof 13 % narrower than the window line, rounded plan corners. Check side on as well as three-quarter. src/engine/cars.ts
- Dark car paints came out black: `tinted()` and the scene tints converted sRGB to linear twice (`color.set` already converts). Car materials now convert once. src/engine/Life.ts, Landmarks.ts
- Banff vehicles drove sideways: built along +X while the traffic code turns models that face -Z. src/engine/banffLife.ts
- `Material.clone` drops `onBeforeCompile`, so a tinted car lost its surface shader. `carMaterial` overrides `clone`.
- A studio view of a far model when a near one was expected: LOD hysteresis starts from the far level on the first frame (far threshold is distance x (1 - hysteresis)). src/engine/cars.ts `carLod`
- Parked cars stood on the city pavement: the ledge lies level with the asphalt, above groundAt, and hid the lay-by. Fix: street-life parked cars take the road's height plus 5 cm (kerb() in Life.ts). Sydney's kerb-side cars still straddle the raised kerb.
