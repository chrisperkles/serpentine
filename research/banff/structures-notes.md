## Findings (read from the tables above and from stills, 2026-12-06)

**Which carries which.** On both passes of Banff Avenue / Minnewanka Loop through the interchange the Trans-Canada
Highway (two one-way bridge ways, `bridge=yes`, `layer=1`, `ref=1`, ways 48288978 and 48288981) is the upper
structure and the route passes UNDER it: pass 1 at ~4375 m and ~4389 m (the two TCH carriageways), pass 2 at ~19550 m
and ~19570 m. The railway (Laggan Subdivision, way 48289009, `bridge=yes`, `layer=1`) also crosses OVER the route, at
~4134 m (pass 1) and ~19818 m (pass 2), about 240 m before/after the highway. The route's own ways at the crossings
have no `layer`/`bridge` tag: the route is at ground level under both.

**Route on structures.** Only two short bridge ways carry the route: 5821-5846 m (25 m, Minnewanka Loop Road over an
unnamed stream, way 409158291) and 10148-10159 m (11 m, Minnewanka Loop over the Cascade River at the Lake Minnewanka
dam; the `waterway=dam` ways 475351859, 48374629 and 48295436 lie beside it). No tunnels on the route (the
`tunnel=culvert` and `building_passage` ways are not under it). The "dam" is a narrow road bridge plus an earth
embankment, not a concrete wall.

**The shared stretch (the route meets itself).**
- ~3430-4741 m (pass 1) against ~19265-20523 m (pass 2): Banff Avenue and the start of Minnewanka Loop are divided
  roads of two ONE-WAY OSM ways ~10-14 m apart (centre to centre; 7-11 m at the narrowest near 4631-4737 m). Pass 1
  rides the northbound carriageway, pass 2 the southbound one: two separate roads side by side with a grass median.
  That is correct and renders as two ribbons (still s2-4260-drone-noon.png).
- ~4742-5467 m (pass 1) = ~18535-19260 m (pass 2): ONE two-way OSM way (Minnewanka Loop Road, way 48289331) ridden in
  both directions. The two route lines are 0 m apart (coincident).
- ~5472-5527 m: the lines part again at the junction with way 48374969 (separation 5 to 60 m).
- Also at the very start/finish (0-61 m against 27640-27700 m): one-way carriageways, 4-60 m apart, part of the loop closure.

**What the engine draws today.** Divided part: two clean ribbons with a median, no problems. Coincident part: the road
ribbon is built twice on the same line, so the asphalt shows z-fighting plates (lighter and darker patches with
straight edges, visible in s4-19000-drone-noon.png and s4-19000-chase-noon.png; the single-pass road at the same
place in s2-4900-drone-noon.png is smoother only because the second ribbon is out of the lit area). Markings: no
centre line (centreLine false), edge lines doubled but coincident. No gaps seen. The Trans-Canada Highway, its bridges
and the railway are NOT drawn at all (`Tunnels`/`Underpass` only handles route self-crossings; OSM bridges over the
route are ignored, nothing in `Roadside`/`Props` draws them): the route simply runs through open meadow where it should
pass under a highway embankment and rail bridge.
