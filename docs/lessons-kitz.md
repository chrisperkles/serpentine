## Soft grey-green patches beside the road (shared, for sp-wolf)

- **Cause:** `photoRoad` (`terrainMaterial.ts`) repaints grey photo pixels in the road corridor with a flat verge green, at part strength, and ran after the forecourt paint and the grass tone, so both showed smooth soft blotches.
- **Fix:** `photoRoad` and the gravel seam skip paving and the showpiece sward (`uSward`, all or nothing under the blades, in their warm tone), and forecourts are setts only. Take over the commit that adds this file.
