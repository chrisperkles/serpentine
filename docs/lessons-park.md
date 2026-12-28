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
- **Walkers waist-deep in the drive** (also in the old look). OSM maps stretches of the drive as footway, and footway
  walkers stood on the terrain under the road slab. Fix: on the drive they take the road's height (`Life.ts`).
- **Schist outcrops like black tarpaulin.** Dark, smooth scan. Fix: with the showpiece ground they use
  `limestoneMaterial` (`Props.ts`).
