# Central Park Loop: art brief

The full loop of Central Park's drives in Manhattan, counter-clockwise: 9.9 km, 55 m of climbing, the only real
hill is Harlem Hill in the north-west corner. A city route (`category: city`). Data notes:
`research/central-park/sources.md`.

**Mood:** a clear autumn morning. Low sun through elms and oaks, long shadows on the drive, the towers of Midtown
standing over the tree line. Runners everywhere.

**Hero categories** (scorecard, need 4+): built environment, vegetation, sense of place.

## Hero moments

| # | km | Moment | What has to be right |
|---|---|---|---|
| C1 | south end | The skyline over the trees | The tall slim towers of 57th Street ("Billionaires' Row") and Central Park South behind the canopy: real heights and shapes, glass next to stone |
| C2 | west side | Central Park West | A wall of pre-war apartment houses 12 to 30 floors high in limestone and buff brick, several with twin towers (San Remo, Eldorado, Majestic, Century) |
| C3 | east side | Fifth Avenue | Limestone and white-brick apartment houses of even height behind the trees |
| C4 | whole loop | The drive | A wide park road with no cars: people running and walking in the inside lane, cyclists, black lamp posts, lawns and big trees right up to the kerb |

## Look targets

**Road.** Asphalt drive about 8 m wide here (the real one is wider in places). A solid white line splits off the lane
for people on foot on the inside of the loop (the left when riding counter-clockwise). No centre dashes, no
delineator posts, no guard rails. Bicycle and arrow stencils repeat along the drive.

**Ground.** Mown lawn up to the drive, bare earth and leaf litter under the trees. Outcrops of dark grey Manhattan
schist. No meadow tufts, no ferns, no cattle.

**Vegetation.** Almost all broadleaf: American elm, London plane, pin oak, red oak, maple. Open-grown, wide crowns
that meet over the drive. Autumn colour in season. Positions and heights come from the canopy model, so lawns stay
open and woods stay closed. Never spruce.

**Buildings.** Flat roofs dominate the avenues. Preserve pitched roofs on park buildings. Pre-war apartment houses: stone base of two floors, brick or limestone above,
rows of sash windows, a cornice, a wooden water tank and a bulkhead on the roof. Side streets: brownstone and brick
row houses of 4 to 5 floors. Midtown: glass curtain walls. Shapes, heights, colours and materials come from OSM's 3D
building parts where mapped. What must never appear: pitched tile roofs, plaster farmhouses, shutters, balconies with
flowers.

**Landmarks.** The park has a schist wall and a black railing at the Reservoir. The four twin-tower houses on Central Park West, the Swedish Cottage and Tavern on the Green have custom profiles.
Not built yet: Bethesda Terrace, Bow Bridge, the
Met's rear facade, the arches and bridges over and under the drive.

**Life.** No cars (the drives have been closed to traffic since 2018). Runners and walkers in the inside lane and on
the paths, cyclists on the drive. Pedicabs and dogs are present. Horse carriages remain unbuilt.

**Light.** Default morning or golden hour.

## References (board)

None collected yet. This brief is written from general knowledge of the park, not from a photo board; a board is
needed before any score counts as final.

## Open issues

- The six elm, plane and oak forms still share a leaf atlas. Check the nearest trunks and branch junctions at rider height.
- Check apartment-house detailing against a licensed photo board.
- The far glass towers have a character each now (concrete grid, dark, silver stepped, 1960s box) and crowns, with approximate reflections of neighbouring rooflines. The four twin-tower profiles are estimates based on mapped footprints and architectural references.
- The route's own bridges and underpasses are not modelled.

## Feedback log

| Date | Chris said | Reason | Status |
|---|---|---|---|
| 2026-11-21 | "It doesn't feel and look like Central Park, and also not like New York. The buildings are very blockish, not a lot of details. Cars are driving there." Road cracks don't matter; the surroundings, trees and buildings do. | Rode it and didn't recognise the place | First pass built (branch `central-park`): 3D buildings in a Manhattan style, baked trees, lawn, park lamps, no cars, people on the drive |
| 2026-11-21 | "At the end there are two hiccups where it's not a closed loop: the cyclist turns around and goes the other way." | Breaks the ride | Fixed: five dead-end spurs and the spur at the start cut out of the route (9.89 → 9.79 km) |
| 2026-12-13 | Stutter at the end and beginning of the New York loop | A jerk each time through the lap line | Closed the 3.95 m gap and matched direction, slope and elevation across the line. Replayed in the simulator. |

## Status

The November reviews remain in `research/central-park/`, including [round two](../../research/central-park/review-2026-11-21-r2.md).

2026-12-13. First December pass. Six tree variants, cluster shading and backlight, park-specific light
presets, softer ground transitions and autumn leaf litter. Rounded walkers and runners use the existing
animation rig. The drone frames Midtown, apartment bays read farther away and park pavilions have arched
windows. Compare the same season, light and route distance. Drone framing has deliberately changed.

2026-12-13. Second December pass. The chase camera sits 5.15 m behind the rider and 1.92 m above
the route. Check the jersey and the road contact of both tyres on West Drive at 8.3 km. The rider's
new kit, pedals, body motion and contact shadows apply on other routes too. Small branches and
falling leaves give the near trees motion. Use the morning drone view at 6.4 km to inspect the west
side and the noon drone view at 8.2 km to inspect the Midtown glass and limestone.

The four paired towers now use specific mapped footprints and individual crowns. Windows fit whole
bays on each masonry wall. Five Midtown high-rises use consistent materials across mapped parts.
The rooflines, openings and setbacks are stylised. See the references in `research/central-park/sources.md`.

Previous review in `research/central-park/review-2026-11-21-r3.md` was provisional. This pass has no
independent score yet. Remaining work includes the bridges, the reference board and the
small chicane at km 8.3 where the route swings through the 72nd Street junction.
