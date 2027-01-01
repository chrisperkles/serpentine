# Lessons

Every fix adds an entry here, so the next route (and the next session) starts smarter. Each entry gives the
symptom (what it looked like), cause, fix and where. Newest at the bottom of each section.

## Rendering and shaders

- **GLSL redefinition errors on GLB models.** A material was patched twice (loaded model plus its clone). Fix:
  `patchMaterial` is idempotent through an `atmo` flag. Where: `src/engine/atmosphere.ts`.
- **Windows full of speckle in Vienna and London.** The facade shader hashes per-house values (base and roof height,
  colour) that came in as blended varyings. They are equal at every corner, yet interpolation wobbles in the last bits and
  a hash turns that into another house per pixel. Fix: `flat varying`. Where: `Buildings.ts`.
- **Pale panes on Formentor's cut banks.** Pebbles and rubble are drawn from above (`xz`), so a bank drags each one into a
  long pane; and between 35 and 45 degrees neither the floor nor the rock beds covered the photo. Fix: fade them with
  the slope, and let the floor reach up to the beds. Where: `terrainMaterial.ts` (`lay`, `flat_`).
- **Limestone that read as slate.** Gaisberg's ledges stand in forest shade, where the photo's stone tone goes dark grey.
  Fix: lifted vertex tones. Where: `outcrops.ts`.
- **Black environment lighting.** `PMREMGenerator.fromScene` uses a default far plane of 100, smaller than the sky
  radius. Fix: `fromScene(scene, 0.04, 0.5, 3000)`. Where: `Engine.updateEnvironment`.
- **Bloom blacks out the whole frame.** GLSL `pow()` of a negative base gives NaN, and bloom spreads it. Fix: clamp
  the bases before `pow`.
- **WebGL frame turns white or washed out.** A 2D canvas read back on ANGLE/Metal. Fix:
  `getContext('2d', { willReadFrequently: true })`.
- **Pines rendered white.** The bark-tint exclusion covered all of v < 0.5 of the atlas. Fix: restrict it to the
  bark cell (`uv.y` 0.25–0.5, `uv.x` < 0.5). Where: `treeModels.ts` `preserveCoverage`.
- **Every house turned brown.** A shared `THREE.Color` constant was mutated for the alm timber. Fix: clone shared
  colours before changing them.
- **Hard square shadow on the summit meadow.** It was the real transmitter platform, not a bug; the hard edge came
  from the shadow-map border. Fix: fade shadows near the shadow-map edge (`atmoShadowFade`). Lesson: check reality
  before "fixing" a shadow.
- **Grey band along the road edge.** The road's shoulder alpha ramp was wide and light (the terrain wasn't the
  cause). Fix: a narrow, dark gravel seam. Where: `Road.ts`.
- **The GPU ran flat out, even on an M5 Max (45–57 fps at 1×, 31 fps at full Retina).** The logarithmic depth
  buffer writes `gl_FragDepth` in every fragment shader, which switches off early depth testing and the hidden-surface
  removal of Apple's tile GPUs: every hidden tree card and blade of grass was shaded. Fix: a reversed float depth
  buffer (`reversedDepthBuffer`, needs `EXT_clip_control`) keeps the near-to-horizon precision without depth writes.
  Forest climb: 31 → 87 fps at 2×; at the real settings 44 fps at 1× → a steady 60 fps at 1.6×, GPU busy 89 % → 63 %.
  Trees went from the dearest feature (+40 % fps when hidden) to nearly free. Where: `Engine` constructor.
- **Reversed depth: black frame, then darkened slopes, then self-shadowed walls.** Three library gaps, each found
  by rendering the same paused frame with `?depth=log` and without and diffing (`atmo.uTime` fixed, AO and sun
  shadows toggled one at a time). A bare `THREE.Camera` throws when three re-projects it (use an
  `OrthographicCamera`, `TerrainShadow.ts`); N8AO 2.0.1's full-screen quads depth-test and fail, and its post pass
  builds the half-res depth shader without `REVERSEDEPTH` (wrong normals); three 0.186's PCF shadow lookup adds the
  bias without flipping it. Fixes in `Engine` (AO render wrapper, `shadow.bias` sign). After them the frames match
  to under 1/255 on average at six spots. Re-check with `?depth=log` after upgrading three or N8AO.
- **The second tunnel was dark but had no portal cut.** The tunnel shader handled only a route's first tunnel.
  Fix: per-tunnel spans, bounds and lamp flags in one point list (`MAX_TUNNELS` 4). Where: `atmosphere.ts`
  `TUNNEL_GLSL`, `Tunnel.ts`.
- **Sa Calobra's road cuts looked like smooth beige plaster.** Most of a "cut" is the ~50° bank above the rock
  face, which the karst shader kept as garrigue, and the cliff scan leans warm ochre (right for Formentor, wrong for
  grey Tramuntana limestone). Fix: per-route `biomeTweaks` in `scenes/<id>.json` (`cliffSlope` where the scan takes
  over, `rockOchre`); grey rock is lifted and its streaks flattened. Where: `biome.ts`, `terrainMaterial.ts`.
- **Stelvio's forest floor and pastures were white.** basemap.at answers tiles outside Austria at zoom 12–15
  and 18 with white JPEGs (2.4 KB, decoded as 253 in Chrome), not 404s, and the size check only caught placeholders
  under 800 bytes. Stelvio lies inside the bounds box used for Austria. Lesson: when ground looks wrong, dump the
  tile textures off the terrain meshes before tuning the shader (two shader "fixes" changed nothing). Fix: a tile
  that is over a tenth near-white and neutral falls back to Esri; a national source that only misses for a world is
  skipped. Where: `src/geo/imagery.ts`.
- **Alpe d'Huez and Bédoin had Salzburg farmhouses** (green shutters, geraniums). Fix: building styles are data
  (palettes, pitch, timber storeys, balcony kind, shutter colours) picked by the biome's `buildings`, overridable in a
  scene's `biomeTweaks` (`savoie`, `provence`). Where: `Buildings.ts` `STYLES`, `scenes/<id>.json`.
- **Mont Ventoux had no summit tower.** OSM towers and masts were skipped as buildings and only appeared where a
  scene placed a model. Fix: communication towers render as shaft, drum and banded antenna, small mapped masts as
  steel poles; towers near a scene model are left to it; industrial blocks are bare concrete. Where: `osm.ts`
  `towers`, `Props.towers`.
- **Shaded slopes went near-black** (Großglockner valley, Kitzbüheler Horn pastures). Not AO, terrain or cloud
  shadows (toggling each changed nothing): the orthophoto is near-black there itself (the flight's shadows), and a
  face turned from our sun only gets skylight. Fix: divide out the photo's summer-midday sun by the terrain normal,
  lift photo shadows to a floor of 0.085 (was 0.055), and add light bounced off the lit slopes opposite to faces
  turned from the sun. Shade is 20–35 % brighter, sunlit flats unchanged. Measure pixel means in a fixed box: the
  change is easy to miss on a contact sheet. Where: `terrainMaterial.ts`.
- **Grass read as tall spiky blades on every Alpine verge.** Fix: the verge (1.8 m from the asphalt) gets low mown
  tufts, and Alpine tufts are wider than tall (height factor 1.1 → 0.82); carritx unchanged. Where: `GroundCover.ts`.
- **Every tuft was half black ("dark olive spikes", flagged on all six new routes).** The grass cards carry an up
  normal so they light like the ground, but three.js flips the normal on the back faces of double-sided materials,
  so every card seen from behind was unlit. Fix: tufts keep their normal on back faces, and each tuft takes the
  ground normal under it (instanced `gNormal`), so on a shaded bank it is as dark as the turf, not a bright clump.
  Check any double-sided card material with a faked normal for the same flip. Where: `GroundCover.ts`.
- **Shaded meadow was teal** (blue above green: Kitzbüheler Horn banks 68/95/82, Wolfgangsee verge 61/80/83). The
  photo's own shadows are blue already and the sky fill added more. Fix: the terrain's indirect light loses 20 % of
  its blue, so shade is a darker ground colour. Where: `terrainMaterial.ts` (aomap_fragment).
- **Lakes were a pale white sheet from the road.** At a grazing view the fresnel reflection is mostly the horizon
  sky, which is pale. In the Alps the low reflected rays hit the mountains across the lake. Fix: low reflected rays
  take a dark, hazed shore colour, steeper ones the sky (sea unchanged). Where: `terrainMaterial.ts` water block.

- **Every ride left GPU memory behind** (textures 51 → 76 → 87 → 103 and geometries 93 → 171 after four rides).
  `unloadWorld` freed geometry and materials of a few groups but no textures (signs, chevrons, asphalt loaded per
  ride), no instance buffers, nothing under props, life, tunnels and landmarks, not the tree impostor atlas, and only
  the texture of the sky's reflection map (PMREM), not its render target. Fix: `disposeObject` frees geometry,
  materials, their textures (a render target through `texture.userData.renderTarget`) and instance buffers;
  session caches (GLB models, foliage atlas, ground, asphalt and wall textures, shared materials) are marked with
  `markShared` and survive; ride groups are `WorldGroup`s, so a build that finishes after the ride ended frees what it
  adds. Now flat: 90 geometries and 52 textures after every ride. Check with `scripts/probe-memory.mjs`; to find a
  leak, wrap `gl.createTexture`/`deleteTexture` and record stacks. Where: `src/engine/dispose.ts`,
  `Engine.unloadWorld`, `Engine.updateEnvironment`.
- **Road lines and asphalt shimmered while riding; distant edge lines broke into jumping dashes.** The markings and
  the fine gravel and wear noise are shaded with hard `step()`s, and MSAA only smooths geometry edges, so a 12–14 cm
  line under a pixel wide flipped pixels on and off as the camera crept forward. Hills, trees and the rider were
  steady. Worst at 1× pixel ratio (a Windows screen at 100 % scaling). Fix: lines, dashes and shoulder ramps are
  box-filtered over the pixel's footprint (`fwidth`), so a thin far line settles to its mean coverage, and noise
  finer than about two pixels fades to its mean (`band`, `pulses`, `rnAA`). Where: `Road.ts` `roadMaterial`.
- **Olive placeholder squares beside the road on lidar routes outside Austria.** Terrain tiles at zoom 19 (meshed
  by the road where there is zoom-17 lidar) ask for imagery at zoom 20, then at 19; Esri stops at 18, so they took
  the flat olive fallback colour. No request failed,
  so the network log showed nothing: list the visible nodes whose map is the 1×1 fallback. Fix: past the sources'
  finest zoom, crop the ancestor tile at that zoom. Where: `Terrain.loadTexture`.

## Placement and geometry

- **Floating trunks and buildings.** They were placed on the raw DEM, but the road corridor is flattened. Fix:
  place with `terrain.groundHeight`. Where: `Vegetation.ts`, `Buildings.ts`.
- **Huge smeared carve beside the road.** The cut band reached far beyond the road. Fix: limit cut and fill to
  about 10 m and blend back to the natural slope. Where: `Terrain.flatten`.
- **Blue sky strip at the bottom of the tunnel.** The bore had no floor. Fix: a closed floor profile. Where: `Tunnel.ts`.
- **Paved discs inside real roundabouts.** A synthetic fill was drawn into loops OSM already has. Fix: removed;
  only synthesised turning circles get pavement.
- **Fake sea on coastal flats.** The "dark and flat" photo test caught shaded farmland. Fix: a stricter threshold
  where photo-sea is on, and never on canopy or verge. Where: `terrainMaterial.ts`.
- **The Nus de sa Corbata was a flat X-junction.** The DEM gives both passes of a self-crossing one height. Fix: a
  route `underpasses` entry; the loader finds the crossing in world space (a hand-measured s was 37 m off), drops
  the lower pass 7 m over the 160 m before it, builds a short underpass whose bore is the Blender bridge, and gives
  the ground under the bridge a flat floor (sloped terrain triangles stuck out of the arch as pale spikes before).
  Where: `route.ts` `findUnderpasses`, `Tunnel.ts`, `Terrain.flatten`.
- **The Wachau road dived 22 % into the Danube and ran at water level across it.** The DEM under a river bridge is the
  river, the road was a causeway on flattened ground, and the profile fell 23 m in 80 m and climbed 9 % out (25.8 %
  steepest). Fix: bridges are first-class. `bake-bridges.mjs` bakes the OSM `bridge=*` ways near the route; at load
  `buildRoute` finds the stretches the route runs along (6.5 m, in the way's direction, ends not overshooting by the
  match radius), replaces the raw DEM on the span with a deck line between the abutments (+ a crest) before the
  smoothing, lifts it to the clearance over the lowest ground when the banks are flat, eases the lift into the
  approaches at a capped grade (the lift is a smoothstep: steepest slope 0.75 x lift / ramp, so budget the crest too),
  and `Terrain.flatten` returns the natural ground under the span, so the river continues below with no causeway.
  `groundHeight` returns the deck top inside the road's width, so props, cars and signs stand on the deck instead of
  the river bed. Guard rails skip spans. Where: `geo/bridges.ts`, `route.ts`, `Terrain.ts`, `Bridges.ts`, `Roadside.ts`.
- **Bridges over the road need the road lowered first.** In the DEM the road under an overpass reads as the overpass's
  embankment bump (the road "climbs" 3 to 6 m into the bridge). Fix: `cutUnderOverpasses` runs the tunnel's `lowerHull`
  across a crossing when the DEM stands over its surroundings by more than 1.2 m; the deck is `clearance` + 1.1 m over the
  smoothed road. Crossings that only touch the road at their end (a ramp) and near-parallel ways do not count; two
  carriageways within 45 m become one deck. Where: `geo/bridges.ts`.
- **Do not match a route to a way with a plain distance test.** A radius of 6.5 m grows a 16 m way into a 29 m span
  (the route is "within 6.5 m" of the way's end point for 6.5 m beyond it), and a road passing under the route is within
  the radius for 2-3 samples. Fix: ignore samples more than 1.5 m beyond the way's own ends, require the route to run along
  the way (|cos| > 0.8 for 75 % of the run). Where: `bridges.ts` `detectSpans`.
- **A road ridden twice (out and back on one two-way road) z-fought and doubled its posts.** The 4 m route polyline
  has two passes 0 m apart, so `Road` built two asphalt ribbons on the same line. Fix: `geo/shared.ts`
  `coincidentSamples` marks the later pass (within 1.5 m of an earlier sample, running along it, for at least 6 samples;
  a crossing or a hairpin neighbour does not qualify) as `route.dupe`; `Road.strip` skips quads whose samples are all dupe,
  `Roadside` posts skip them. Anything else that builds per route sample must do the same.
- **A deck that two passes of the route go under was built twice, and a column stood in the road.** Out and back under
  the same bridge detects the overpass twice (same OSM way ids): `Bridges` builds one per way-id set. Columns of a
  skewed deck are tested against every route sample (all passes) and left out within road half-width + 1.4 m.
- **Overpass highways stopped in the meadow.** An OSM bridge way is only the structure; the road before and after
  is not in the bake. `Overpass.run`/`fence` (default 320 m and a wildlife fence for motorway/trunk) draw a plain
  ribbon with edge lines on the ground beyond the embankments. `railway` ways are never route bridges (a shallow crossing
  under one read as riding on it). Structure lists can live in `public/bridges/<id>.json` as
  `{ways, bridges, overpasses}`; `bake-bridges.mjs` keeps them on a re-bake.
- **Rio's Tunel Novo was a rock burrow.** A city road tunnel is lined and portalled. `tunnelStyle: "lined"` in
  `public/bridges/<id>.json` (not the route file) makes `Tunnel.ts` draw a smooth tiled bore (dark dado, pale walls, a
  lamp strip every 3 m) and a built portal face at each mouth: columns across the cutting from the arch up to the
  ground sampled just outside the mouth (a fixed-height face stood half buried in Rio's 12 m cutting). Rock stays the default.
- **No retaining walls although OSM has 168 on Sa Calobra.** They are hillside terrace walls (marges), a median
  120 m from the road; OSM rarely maps a road's own walls. And the old test read the ground at the wall line, which
  is flattened to the road, so every wall looked "at road level". Fix: classify walls by the ground 3 m further out,
  and face road cuts with masonry where the scene says so (`cutWalls` spans, cuts over 2.5 m), at the asphalt edge
  with a battered foot that hides the terrain's coarse teeth at the cut base. Where: `Roadside.ts` `cutWalls`.
- **A conifer hung in the air over the road in the knot's loop.** Trees stood on the flattened ground where the road
  cut had removed theirs (or on fresh fill), and the coarse terrain mesh showed the slope below them. Fix: no tree
  where the road works moved the ground more than 1.5 m (2.6 % of Sa Calobra's trees, under 1 % elsewhere).
  Where: `Vegetation.placeBaked` (`rawHeightAt`).
- **Großglockner ended in the middle of the Hochtor tunnel** and its turning circle sat on the ridge above:
  BRouter trims a climb at its highest sample, which was inside the tunnel. Fix: `bake-turnarounds` runs a route
  that stops inside a tunnel on to the far portal and ~70 m beyond (following the short OSM ways there), so the
  tunnel is found and ridden whole. Where: `scripts/bake-turnarounds.mjs` `throughTunnel`.
- **Kitzbüheler Horn ran 1.45 km past the end of the road** on a track, the Karstweg footpath and gravel. Check
  which OSM highways the last kilometres follow before trusting a climb's end. The first trim cut at the junction
  where the BRouter line left the paved road, 680 m and 70 m of climbing short of the Alpenhaus: the Panoramastraße
  went on. Follow the named road to its real end, not to where the GPX turned off. Fix: the paved ways on to the
  Alpenhaus are appended from OSM with DEM heights (10.13 km). Old ride times include the footpath.
- **Turnarounds stood on a plateau with a step where they met the road.** The smoothed profile ends metres below the
  raw DEM on a climb, the loop took raw DEM heights, only one end was pinned, and the square end of the asphalt left a
  wedge of ground showing where the loop leaves at an angle. Fix: the loop follows the DEM's shape measured from the
  end point, pinned at both ends; the route's ribbon runs one sample under the loop, which draws with more depth
  bias. Where: `route.ts` `samplePath`, `Road.ts`.
- **Houses stood on the road in old towns** (St. Wolfgang, Kitzbühel): OSM footprints reach the street edge and
  our ribbon is wider than the real street. Fix: a building whose footprint comes within the asphalt is left out.
  Where: `Buildings.ts` `reachesRoad`.
- **A wall crossed the road at the Hochtor.** Alpine OSM walls and fences were drawn without a road check. Fix: no
  barrier piece on the carriageway, and retaining walls at the road edge are left to Roadside. Where: `Props.fences`.
- **Mont Ventoux's white top was a meadow of grass tufts.** OSM scree and bare rock were parsed (class `rock`) but
  never drawn into the land mask, and OSM maps little scree along the Ventoux road anyway. Fix: rock goes into the
  canopy mask's blue channel (terrain: stone, no meadow push; ground cover: bare but for the odd boulder), and a
  scene's `biomeTweaks.bareAbove` does the same above a height (Ventoux 1450 m, above Chalet Reynard). Where:
  `Engine.buildWaterMask`, `terrainMaterial.ts`, `GroundCover.ts`.
- **Editing `src/` during a shot batch broke a capture** (fps 0, no tiles) and mixed two versions in one set.
  Re-shoot the whole set after the last edit.

- **A meadow shed stood as a white two-storey house with a flower box** (Kitzbüheler Horn km 4.7, "invented
  landmark"). OSM had a 24 m² `building=yes`; untagged buildings default to 7 m. Fix: footprints under 40 m² without
  height tags are one storey, and untagged unnamed ones are sheds (timber); `building=container` and
  `building=service` are low bare boxes (the Hochtor "chalet", a 9 m² Ventoux substation that stood as a 7 m tower).
  Where: `osm.ts`, `Buildings.ts`.
- **The "Alpenhaus" the reviewer saw (white chalets) were two farm buildings by the old route end;** the real one
  stood 680 m further up the road, out of shot. Fix: the route goes on to it (see Data and bakes). OSM maps a 713 m²
  footprint inside the 1448 m² one; the scene's `osmTags` set `building=no` on the nested one (now honoured) and dark
  timber walls and grey metal roofs on the rest. A Blender model was built first and dropped: the ground falls 10 m
  across the footprint and a model sits at one height, while the OSM building drops its walls to the lowest corner
  like the real downhill façade. Where: `public/scenes/kitzbueheler-horn.json`.
- **Road text crossed by the centre line ("KØM").** The painted word spanned the whole road, so the centre dashes
  ran through the O. Fix: road text goes in the rider's lane, between the centre line and the edge line, as real
  road text does; the lane strip's own aspect (2.3 m by 7 m) already stretches the letters about three times along
  the road. Where: `SegmentMarks.ts` (`paintStrip` lane offsets).
- **Finish chequer read as one thin stripe at the summit.** The band straddled the segment end, and at the end of the
  route the second half fell off the road. Fix: at the route's end the band ends on the line. Where: `SegmentMarks.ts`.
- **Arch feet hanging in the air or the tube showing under them.** The ballast sat at road height on verges that
  fall away. Fix: each foot sits on `groundHeight` at its own spot, deep enough (0.75 m) that the tube never shows
  below it on a slope. Where: `SegmentMarks.ts` `arch`.
- **A segment starting at the route's first metre never timed** (the full climb without the lead-in). The start test
  was `prevS < start`, and a ride starts at exactly 0. Fix: `prevS <= start && s > start`. Where: `session.ts`
  `updateSegments`.

- **Chase camera swung to a top-down view beside steep ground (Rio 1500, 10300, 13700 m; not reproduced after the DEM
  rebake).** The camera floor was the raw DEM under the camera plus 1.3 m, so any rock face, building remnant or still
  coarse tile beside the road lifted it by metres. Fix: the floor is the rendered ground (road cut included, `groundHeight`)
  and behind the rider (chase, first) it may lift the camera by at most 1.2 m. Gaisberg 4000 chase unchanged. Where:
  `CameraRig.ts`, `Engine.ts`.

## Data and bakes

- **Turnaround bake found no loop.** `shortestCycle` returned `[]`, which is not null. Fix: a simple-cycle DFS with
  an explicit null, entry at the nearest end, a spur-trim limit of 150 m, and tunnels recomputed after trimming.
  Where: `scripts/bake-turnarounds.mjs`.
- **Overpass is flaky.** Bake OSM per route from a local dump (`bake-osm.mjs --from=`). Never fetch at runtime.
- **Dark smears on slopes in drone views (Formentor).** Shadows are baked into the PNOA orthophotos. De-lighting
  dark photo pixels helps only partly; the real fix needs another imagery source or a ground shader that ignores
  the photo on steep shaded faces.
- **The route started on a side street.** BRouter snapped the Gaisberg start to a service road beside the B158, so a
  lead-in along the B158 never reached `coords[0]`. Fix: the lead-in joins at the first route point on the same road
  and replaces the route before it (`leadIn.join`). Where: `scripts/bake-leadin.py`, `src/geo/leadIn.ts`.
- **BRouter cuts switchbacks.** On the B158 at Obergnigl it took a side street and a cycle path. Fix: follow the OSM
  ways of one `ref` with a shortest path instead. Where: `scripts/bake-leadin.py`.
- **Commons titles lie.** "meadow-kuehberg-autumn-01" is a trail signpost. Check reference photos by eye before
  they go on a board or into a brief.
- **Formentor climbed 87 m into its tunnel and dropped 56 m out of it (±25 %).** In the cut leading to a portal the
  DEM is still the hillside above the road, and the tunnel straightening started at the portal. Fix: across every
  tunnel the profile takes its lower hull from 150 m before to 150 m after; `cuts` spans do the same where a cutting
  fakes a ramp (Sa Calobra's 21 % at 2.7 km, now 9 %). Not a global gradient cap: the Kitzbüheler Horn really has
  22 %. Find them with a scan for runs over 12 %. Where: `route.ts` `lowerHull`.
- **One OSM building was three storeys too tall.** OSM had no levels for the bar at the knot. Fix: per-route tag
  fixes in `scenes/<id>.json` `osmTags` (`{ "<element id>": { "building:levels": "1" } }`). Where: `Engine.loadWorld`.
- **Five routes still had their first OSM bake** (no meadows, barriers, power lines, benches, bus stops,
  crosses). Re-bake every preset after `bake-osm.mjs` learns a new feature; compare tag counts with Gaisberg's file.
- **Gaisberg's road banks were smooth ramps and its guard rails missing.** The terrain came from 3.2 m global tiles
  (a 10 m model underneath) and `flatten` pulled the ground to the road over 14 m. Fix: BEV 1 m lidar baked to local
  tiles at zoom 16 (1.6 m, within 400 m of the road) and 17 (0.8 m, within 90 m); where they exist only the strip
  under the asphalt is levelled and the ground returns to the lidar's own shape within a few metres, so cuts, fills
  and ditches are real. Routes without such tiles take the old code path. Where: `scripts/bake-dem.py --corridor`,
  `elevation.ts` (`demZoomFor`, `heightBest`, `hasDetailAt`), `Terrain.flatten`.
- **Fine tiles must fade out into the coarse ones, and say where they have no data.** The baker fades the lidar into
  a 4 m blur of itself (what the 10 m global tiles look like) over the outer 120 m, and writes pixels past the
  lidar's edge as 0 0 0; the engine reads those as NaN and falls back to the coarser zoom. Still a 0.3 to 1 m step
  where the baked area ends (a few metres on cliffs), hidden by the skirts. The baker needs no network.
- **Terrain went dark under a high sun after the lidar landed.** The shadow heightfield was a zoom-13 DEM, standing
  metres above hillsides the lidar had cut away, so the lit ground lay inside its shadow. Fix: where fine tiles are
  loaded the shadow field samples them too. Where: `TerrainShadow.field`. Any new height source for the mesh needs
  the same for the shadow field.
- **The route profile from 1 m lidar is not rougher.** Sampling the lidar on the route line with the same smoothing
  gave a lower max gradient (13.6 to 13.2 %) and less gradient jitter (0.54 to 0.48 % per 20 m) than the 10 m tiles;
  the line is often 2 to 3 m off the real road bed, which averages out. Do not snap the profile to the "flattest" bed
  window: it came out rougher (14.0 %).
- **0.8 m ground needs 0.8 m mesh cells, but only near the camera.** A zoom-18 node has 1.6 m cells, so the zoom-17
  tiles were wasted. Nodes whose heights come from a zoom-17 tile may split once more (zoom 19) within about
  one tile size (~100 m) of the camera: +4 % visible tiles, same fps. Zoom 19 imagery has no finer level, so those
  nodes take their own single tile. Where: `Terrain.visit`, `FINE_Z`, `loadTexture`.
- **`sanitize` cannot eat retaining walls.** Its cliff limit is `max(150 m, 4 pixels)`, far above any wall, so the
  1 m detail is safe at every zoom; it now skips NaN "no data" pixels. Where: `elevation.ts` `sanitize`.
- **Terrarium z15 tiles are not a city DEM (Rio).** Voids come as whole squares of one constant height (the Lagoa read 85,
  38 and 97 m in different squares, the sea +4 to +20 m) and roofs of 30 to 100 m towers stay in, so a flat beach avenue
  had 20 to 37 m bumps. Fix: `scripts/dem-bare-earth.py` (Copernicus GLO-30, hydro-flattened, minus smoothed OSM building
  heights x 1.3 and canopy x 0.6, land floor 3 m because the terrain shader paints ground under ~1.6 m as water), baked
  with `bake-dem.py` into local z15 tiles. Check a new flat city with a profile print before shooting anything.
- **Overpass can answer 200 with half a result.** A `remark` field (runtime or memory exceeded) means partial data.
  `fetch-city-osm.mjs` rejects it, caches per box and retries; keep queries small (split by group).
- **Sports-ground floodlights tagged `man_made=mast` + `tower:type=lighting` draw as transmitter towers.** `bake-osm.mjs`
  drops them (108 in Rio).
- **`bake-routes.mjs` used to wipe hand-added `tunnels`, `cuts`, `underpasses`, `leadIn`.** It now copies them from the
  existing route file.
- **The sun is a fixed preset and not latitude-aware** (noon sun in the south, azimuth 185). Southern hemisphere routes
  have the sun behind the rider heading north-wards; the terrain photo de-light direction is also hard-coded.

- **Banff has no open lidar.** NRCan's HRDEM mosaics (1 m, 2 m) and the East Kootenay lidar item list Banff in their STAC
  bbox but hold no pixels there (the coverage edge is near 115.45 W / 51.15 N): a STAC hit is only the project envelope.
  Read a window of the COG and count valid pixels before planning a bake. Where: `research/banff/sources.md`.
- **A canopy tile boundary silently dropped half the route.** `chm-city.py` wrote only the largest of several quadkey
  tiles. Fix: `scripts/chm-mosaic.py` warps every tile into one UTM grid first. Where: `scripts/chm-mosaic.py`.
- **`bake-trees.py --window` does nothing at 1 m pixels** (the window rounds to the same odd size), and `--fill` on a
  forest route more than tripled the count (330,000 for Banff). Use `--corridor` to set the count.
- **A route that rides a road twice (out and back) draws its ribbon twice.** Where the two passes are the same OSM way
  the asphalt z-fights; separate carriageways are fine. See `research/banff/structures.md`.

- **London's first bake had no viaducts, no tree species and no skyline parts.** `KEEP` dropped `railway`,
  `bridge:structure`, `species`, `genus` (the base query fetched trees and bridges but their tags were discarded at
  compaction), and the bake's skyline query takes `way[building]` only, so far towers lose their `building:part`s.
  Fix: `KEEP` gained those tags; `research/london/fetch-extras.mjs` fetches railways, `man_made=bridge`, leisure and
  tall parts/relations in 16 route tiles and merges with `--add=`. Re-bake the base file after any `KEEP` change:
  `--add=` cannot restore tags the first bake already dropped. Where: `scripts/bake-osm.mjs`.
- **A city route can span several canopy-height tiles; the old crop script wrote only the largest.** Fix: reproject
  every tile into one UTM grid and take the max. Where: `scripts/chm-crop.py` (London fits one tile; the code is for the
  next city).
- **Deep metro tubes look like tunnels the route "runs in".** A parallel-way test against `tunnel=yes` ways lists
  hundreds of Tube lines. `scripts/structures.mjs` keeps road tunnels only and counts the rest.
- **Overpass mirrors die mid-job.** kumi.systems answered with a database error and overpass-api.de refused connections
  for an hour; maps.mail.ru carried the whole London bake. Retry per tile with a pause, and check the element count of
  every tile (one tile was missing from a first run).
- **Rio's beach avenues were sea (profile 0 m, wet road, apartment-roof bumps).** Copernicus GLO-30 reads the beach and the
  seafront avenues as 0 to 1 m (hydro-flattened "water"), roofs of towers as ground, and a 3 m land floor made a 3 m step
  to every shore. Fix in `scripts/dem-bare-earth.py`: land = GLO land plus OSM beach polygons plus 14 m around every
  non-bridge road; a morphological opening (120 m) takes towers and unmapped blocks off the plain; roads within 1.5 km of
  water stand at most 6 m; beaches climb from the waterline at 4.5 % (cap 2.6 m, under the 3 m promenade), other shores at
  28 %; water falls 3 % to -1.5 m (the terrain shader reads that as depth, the open-sea plane at -2 stays below);
  named summits are raised to their surveyed height with a 70 m gaussian (a 30 m model rounds a granite dome off by
  20 to 70 m; the limit is the highest cell within 250 m of the OSM point, not the point). Residual hills get `cuts`.
  Ride profile now 3 to 6 m, worst grade 2.7 %. Where: `scripts/dem-bare-earth.py`, `public/routes/rio.json`.
- **Rio's sand polygons are patchy** (Copacabana is a relation of loose segments; inner rings are lifeguard posts, not
  holes). The terrain shader reads low flat ground that is not the lagoon's bank as sand (`uRioSea`), the polygons only add.
- **The mosaic promenade** is the road ribbon's right ledge, widened over 40 m at each end of a span (`biome.promenade`,
  per-vertex width and pattern in the `roadZ` attribute), patterns in GLSL (`rioGround.ts`), faded to their mean tone by pixel
  footprint so they never shimmer. Ipanema/Leblon: black pills ringed in white stone; Copacabana: 0.4 m waves.
- **Offline, a missing DEM tile left a hole.** `fetchDem` threw, the terrain node failed, and the neighbours'
  skirts stood up around the hole. A missing tile now enlarges its parent quarter. Where: `src/geo/elevation.ts`.
- **Walls of stretched ground beside the road where lidar tiles meet.** The smooth sampler reads two pixels past
  a tile's edge. A terrain node only loaded its own DEM tile chain, so a node built before its neighbour had loaded
  fell back, zoom by zoom, to the 10 m global DEM along the shared edge: a strip 10 m above the lidar beside it, with
  its skirts standing up as walls. Riding from the start loads tiles in a different order from a jump (`at=`), which
  is why jump shots never showed it. Load the edge neighbours' chains before meshing (`loadDemForNode`). Comparing
  every visible mesh with force-loaded heights found the bad column in one run, after skirt and eviction theories
  had failed. Where: `src/geo/elevation.ts` and `src/engine/Terrain.ts`.
- **A mirrored tile set must not share a folder, or an index, with the committed bakes.** The first mirror run wrote 19,865
  AWS tiles into `public/dem/` and into its tracked `index.json`: a fresh clone would have listed tiles it did not have
  and every one would 404. The mirror lives in `public/offline/` (git-ignored) with its own index; `elevation.ts` reads
  baked, then mirror, then AWS. Where: `scripts/bake-offline.py`, `elevation.ts` (`mirrorIndex`).
- **Esri can't be in the offline mirror.** Its terms do not allow bulk download. The mirror takes an open source per region
  instead (`docs/offline.md`), read from disk only; online the app still asks Esri. Grading tuned on one source needs a
  fresh look on the other. Where: `src/geo/imagery.ts`.

## Capture and review

- **A screenshot with pending tiles shows blurry or low-detail terrain** that looks like a bug. Re-shoot after
  `pending` reaches 0 (`engine.stats`).
- **HMR reloaded the page mid-flyover.** Don't edit `src/` while `flyover.mjs` or `shots-set.mjs` runs.
- **Large videos can't be sent to the phone (30 MB limit).** Re-encode at crf 28, 1280 px.
- **Shots were taken 70 m past their spot.** The simulator rode on (or rolled downhill) during the capture wait, so
  "9495" showed the loop behind the knot and "13500" the road after the tunnel; the reviewer then reported the arch
  and the tunnel missing. Fix: `shots-set.mjs` pauses the ride once loaded. Where: `scripts/shots-set.mjs`.
- **Check a reviewer blocker against the frame before fixing it.** Three of the first Mallorca blockers were the
  capture or the reviewer opening the wrong file, not the scene.
- **Shots changed when the Mac went on battery.** The app's battery saver drops to 30 fps and Balanced, so frames
  stop being comparable. Capture scripts now report a charging battery (`navigator.getBattery`). A zsh loop
  also ate `:c` in `"$1:chase"` (a path modifier): write `"${1}:chase"`.
- **The reviewer reported "no shadow" from arches that do cast one.** At golden hour the shadow falls long and away
  from the object, and the Haiku reviewer looked for it at the feet. Check with an A/B: the same frame with the
  object hidden (`engine.world.marks.visible = false`) and an image difference; the band across the road vanished.
  Sun shadows also only render within about 32 m of the rider, so far objects never show one.
- **Same colour on a pennant and its arch hides the pennant.** The flamme rouge's red triangle on a red arch read as
  a notch; on navy it reads. Where: `SegmentMarks.ts` `skinCanvas`.
- **Capture fps was the loading, not the scene.** v18 logged 15–17 fps where v17 had 51; the lidar tiles were not the
  cause (hidden, still 16). Far terrain keeps streaming for about 50 s after near tiles report pending 0, and fps
  during that is low; settled, the same view holds 60. v17 happened to finish loading inside its 26 s wait. Fix:
  both capture scripts wait for the terrain to settle (`scripts/settle.mjs`: pending 0 and the tile count still for
  3 s, at most `--settle` ms) and log "settled Ns" or "NOT SETTLED" with the fps two seconds later.
- **On Windows every `page.screenshot` timed out.** The capture scripts launch Chrome with `--use-angle=metal`,
  which has no Windows backend; the frame never presents. The scripts now pass it on macOS only (ANGLE picks
  Direct3D 11 on Windows). Where: every `scripts/*.mjs` that launches Chrome.
- **The rider-bound cameras can't frame a bridge or a landmark from the bank.** `scripts/shot-look.mjs` places the
  camera by route distance, offset and height and looks at a second such point ("1270,40,6>1290,0,-2:noon").
- **A scripted traversal stayed at the start.** Setting `engine.riderS` while paused did nothing: the ride
  session's per-frame callback wrote the simulated position back, and the chase rig eased in over seconds. Detach
  `onFrame` and `rig.snap()` after every jump. Where: `scripts/ridefilm.mjs`.
- **Captures downloaded gigabytes of map tiles (a bandwidth alert: 5.9 GB, 1.6 GB of it from wien.gv.at).** Every page
  Playwright opens starts with an empty cache, and the app's own tile cache belongs to one port and profile, so each
  shot fetched its whole view again. Fix: `scripts/browser.mjs` keeps the tiles in `~/.cache/serpentine/tiles` for every
  port, worktree and run. One-off probes import `chromium` from it too, never from `playwright` (only
  `test-tilecache.mjs` and `probe-load.mjs` do, because they measure a cold load).
- **Paused frames with the HUD up kept costing review rounds.** The capture scripts pressed `h` once to hide the
  HUD; now and then the key landed before the HUD listened, and the frame showed the pause overlay (three of 33 in
  round 12, more in earlier rounds). Fix: press until the "H shows the HUD" hint appears, checking before each
  press so a late first press isn't undone. Where: `scripts/shot-look.mjs`, `scripts/shots-set.mjs`.

## Devices and riding

- **Closing the app tabs dropped Chris's ride.** The tabs were closed to protect his wife's KICKR. Never close,
  reload or restart anything at :5199 without asking.
- **A dead battery lost a whole Gaisberg ride.** The Mac hibernated at 2 %, woke on the charger with the tab intact,
  and then Vite's client ("server connection lost. Polling for restart…") reloaded the page: the ride only lived in
  memory until "End ride". Fix: the ride is kept in IndexedDB every 5 s and on pagehide; Home offers Carry on / Save
  ride / Discard; a ride asks before the page unloads; a screen wake lock keeps the display on. Where:
  `src/sim/unfinished.ts`, `RideSession.snapshot/resume`, `App.tsx`.
- **The battery drained 50 % an hour.** The GPU was flat out the whole ride: at 1× on the forest climbs the scene
  made 45–57 fps on an M5 Max, so a 60 fps cap changed nothing there. The real cause was the logarithmic depth buffer
  (see Rendering). Fix: reversed depth, plus a battery saver when unplugged: 30 fps, Beautiful drops to Balanced
  (GPU busy 42 % → 36 % at 30 fps; Fast without MSAA only 2 points less and loses the soft tree edges). Measure with
  `ioreg -r -c IOAccelerator` "Device Utilization %" in a visible window; busy % is relative to the GPU clock, so
  compare frame rate and render scale too. `SystemLoad` in AppleSmartBattery updates only every few minutes.
  Where: `Engine.setBatterySaver`, `Engine.loop`.
- **Opening the app could take over someone else's trainer.** `reconnectKnown` silently reconnected the last
  trainer. Fix: rider profiles each keep their own saved devices; "Who's riding?" comes before any reconnect; a
  toggle for reconnecting saved devices; `?nobt=1`.
- **The saved devices didn't come back in the Mac app (2026-10-26).** Three causes. The Mac app looked for each
  saved device for 12 s once, when it opened, and a sleeping trainer or Zwift Ride was missed for good. The KICKR
  had been picked from the power-meter row too, so it was saved as trainer and power meter; on the next start the
  second reconnect turned the trainer link into a power meter (no resistance control; the 1.0.2 hub ends with the
  KICKR stuck on "reconnecting"). And the chooser tagged every device any rider had used, so the household's two
  KICKR CORE and two "Zwift Ride" entries all said "Last used". Fix: the app keeps looking for missing saved
  devices for 10 minutes (the rider opening the chooser stops a search under way first); one device has one role
  (a trainer stays the trainer, `src/devices/saved.ts`); the chooser tags only the active rider's devices; device
  events (connected, lost, back after n s, disconnected by the rider) go to `main.log`. The renderer's console isn't
  logged anywhere, so before this an in-ride drop left no trace in the app's own log. Where: `src/devices/index.ts`
  `search`, `register`, `electron/bluetooth.ts`, `electron/preload.ts`, `scripts/test-hub.ts` (fake devices).
- **A slight rise in the road needed far more watts.** At 100 % difficulty the physics is right, but a trainer
  flywheel carries far less momentum than 85 kg of rider and bike. Fix: gradient increases ease in (tau 4 s); new
  riders start at 50 %. Where: `session.ts`, `profiles.ts`.
- **An easy lead-in on a real 6–7 % road.** No flat road leads to the Gaisberg; Gnigl to Guggenthal climbs 150 m.
  Fix: in the lead-in the felt gradient (trainer, speed and pacers) is a third of the real one, at most 2 %, blending
  into the real one over the last 200 m; the climb segment gets its own id so old times stay honest. Ghosts and
  "your best" compare only rides with the same lead-in setting. Where: `session.ts` `feltGrade`, `segments.ts`.
- **Number fields jumped to 500 W, 150 kg or 20 kg.** Clamping on every keystroke. Fix: `NumberInput` applies
  in-range values live and clamps on blur. Where: `src/ui/home/shared.tsx`.
- **The HUD couldn't be read from the saddle.** The laptop stands about 2 m away; labels were 13–16 px and most
  numbers 38 px, and stats sat in mixed rows (heart rate next to kJ). 1 arcminute at 2 m is about 2.9 CSS px on a
  16" MacBook, so shrinking a screenshot by 2.9 shows what 20/20 vision resolves there (`scripts/hud-shots.mjs`).
  Fix: sizes in one unit that scales with screen height (`--u`, 1 px at 1117 px tall), values 62–172 and labels
  24 at that height, three groups (effort top left, climb top right, ride totals at the bottom) on translucent
  panels so labels hold against a bright sky; the big gradient sign gave way to a gradient figure with a colour
  underline, and VAM (30 s) joined the climb group. Where: `Hud.tsx`, `.hud` rules in `styles.css`, `session.ts`.
- **A friend 8 m ahead showed 4 m ahead, and they saw us 12 m behind.** Each rider's position was eased towards
  where they were (tau 0.5 s), which trails a moving target by speed × tau. Fix: draw them where dead reckoning puts
  them now (last position + speed × (time since + half a round trip)) and ease only the correction a new position
  makes. `scripts/e2e-group.mjs` checks both views against the real gap. Where: `src/net/group.ts` `reckon`, `tick`.
- **A trainer that dropped mid-ride counted as minutes at 0 W.** The hub clears a lost device's values (and calls any
  value older than 3 s gone), so the session read `power ?? 0`: the rider coasted to a stop and the zeros went into
  NP, TSS and the average. Fix: missing power after power was seen is a drop-out; up to 3 s the last watts carry on,
  then the ride pauses itself (the trainer told to let go) with an overlay naming the device the hub is getting back,
  and rides on when data returns ("Power is back after n s"). A ride that never had power (keyboard, no trainer) is not
  a drop-out. Where: `session.ts` `watchDropout`, `Hud.tsx`, `scripts/test-session.ts`.
- **Keep-together held 300 W and 180 W 24 m apart, out of the draft.** A pull of 0.12 m/s per metre beyond 3 m
  balances a 1.9 m/s speed difference only far apart (2 × (3 + 1.9 / 0.24) m). Fix: 0.6 m/s per metre beyond 1.5 m
  (about 6 m apart, closing in about 1.7 s, still slow against positions half a second old). Where: `session.ts`
  `groupPull`, `scripts/test-session.ts`.
- **The summary of a group ride showed no results.** `end()` set the summary's group while the screen was still
  "ride", so the effect that leaves the group once the summary is gone left it at once. Fix: set the group in the same
  render as the summary screen. Where: `App.tsx` `end`.
- **Below 10 fps the ride ran in slow motion, and a hidden tab stopped it.** Drawn frames drove the ride and a frame
  counted 0.1 s at most. Fix: the ride runs on the wall clock in steps of at most 50 ms, from the render loop and
  from a 250 ms timer while frames don't come; a gap of more than 65 s (a Mac that slept) counts as 65 s. Capture
  scripts that step a paused engine with `engine.frame(dt)` still get exactly dt. Where: `src/sim/clock.ts`,
  `App.tsx` (`SimClock`, the fallback timer), `Engine.frame(dt)` hands `live` to the frame callback;
  `scripts/test-session.ts`.

- **Manhattan was built from Austrian farmhouses.** A route outside the Mediterranean box got the Alpine biome, so
  Central Park's skyline was white plaster blocks with red hip roofs, cut off at 80 m, plus spruces, cows, cars,
  delineator-road markings and highway lamps. Fix: a `manhattan` building style (flat roofs, parapets, masonry and
  curtain-wall facades, water tanks), heights up to 600 m, and OSM `building:part` geometry (own height and
  `min_height`, colour, material) with the plain outline dropped where parts exist; the scene file turns on
  `carFree`, `parkLamps` and `lawn`. Where: `Buildings.ts` `addCityBlock`, `osm.ts` `dropOutlines`,
  `scenes/central-park.json`, `Life.ts` `buildPark`, `Road.ts` `parkLamps`.
- **Facade bays stretched on Manhattan's grid.** The facade shader measured along a world axis; walls turned 29° off
  north got bays 14 % too wide and different on the two street directions. Fix (city surfaces): measure along the
  wall from its normal. Windows smaller than a pixel are faded to the mean of wall and glass with `fwidth`.
  Where: `Buildings.ts` `facadeMaterial`, surfaces 9 and 10.
- **`bake-trees.py --fill` planted 123,000 trees in Central Park.** Fill is for closed forest; in a park the canopy
  peaks alone (13,952 with `--window 0.8`) match the real count. Park trees also need the open-grown model for every
  tree, or tall trunks carry small crowns. Where: `bake-trees.py`, `Vegetation.ts` (`biome.lawn`).
- **Central Park's rider turned on the spot and rode back, twice near the end.** Via points a few metres off the
  drive made BRouter ride out to them and straight back: five dead-end spurs (0.2 to 19 m, at 1.16, 2.85, 8.4, 9.24
  and 9.46 km), and the start itself was a 5 m spur. Fix: `despur` cuts a detour wherever the line returns to a point
  it left less than 120 m of riding ago, and closes a loop where the start spur left the road; it runs in every bake
  and on baked files with `--despur`. Wachau, Neusiedler See, Wolfgangsee, Sydney and Vienna Ring have spurs too
  (listed by `node scripts/bake-routes.mjs --despur`, not yet applied: lengths and best times shift).
  Where: `scripts/bake-routes.mjs`.
- **A thin pale needle stood in the sky over Central Park.** Not a mast: the elevation tiles carry junk over the
  Hudson (pixels at -31,000 m and +6,600 m), and the terrain drew them. Hiding buildings, trees, props and life one
  by one left it; hiding the terrain removed it. Fix: every DEM tile is cleaned on load: impossible heights and pixels
  further from their neighbours than a cliff allows (150 m, or four pixels' width at coarse zooms) are filled from
  the ground around them. Where: `src/geo/elevation.ts` `sanitize`.
- **Three agents built one route in parallel without stepping on each other.** Each got its own git worktree and Vite
  port (edits hot-reload a capture otherwise) and its own files: `Buildings.ts`; `treeModels.ts`/`Vegetation.ts`;
  `Life.ts`/`Props.ts`. The three branches merged without a conflict. New park-only behaviour hangs on biome switches
  (`carFree`, `lawn`, `parkTrees`), checked with a same-settings Gaisberg still on main and on the branch.

- **Sydney was Salzburg by the sea.** The route fell into the Alpine biome: Norway spruces, beeches in autumn colour,
  plaster farmhouses with shutters, meadow tufts, cattle and delineator posts, and right-hand traffic. Fix: a `sydney`
  biome (Alpine base, Mediterranean foliage atlas) with `sydneyTrees`, `suburb` and `leftHand` switches. The four tree
  slots carry Norfolk pine, fig, eucalypt and a street tree, chosen by place (distance to the sea from the ground
  height, OSM parks); buildings get a `sydney` style (brick bungalows with terracotta hips and chimneys, walk-up flats,
  Art Deco render, shop awnings, muted glass towers through `addCityBlock`) on surface ids 14 to 16; OSM beaches, rock,
  cliffs and parks go into a surface mask (`uSurface`) that tints sand and sandstone and turns parks into lawn; Life
  skips cattle and keeps cars and cyclists left. Where: `biome.ts`, `sydneyTrees.ts`, `treeModels.ts`, `Vegetation.ts`,
  `Buildings.ts`, `terrainMaterial.ts`, `Engine.ts` `buildWaterMask`, `GroundCover.ts`, `Life.ts`, `osm.ts` `Shore`,
  `scenes/sydney.json`.
- **A tree model scaled by crown width grew a 4 m trunk.** Instances scale x and z by the crown diameter, so a fig
  (crown radius 16 m) turned a trunk radius of 0.05 into 1.7 m (4 m at the buttress). Fix: model trunk radii are in
  crown-width units (0.03 for a fig, 0.017 for a gum); check them against the widest crown the species can get.
  Where: `treeModels.ts` `figGeometry`.

- **The Ring was lined with Salzburg farmhouses, meadow tufts and highway lamps.** A city route got the Alpine biome,
  so Vienna's Ringstraße showed white plaster blocks with brown shutters and red roofs, long grass along the kerb,
  edge-line markings, regular highway lamps and (from the OSM data) wooden fences, firewood stacks and Alpine benches.
  Fix: a `vienna` building style (`ViennaBlock.ts`: five to six storeys with a stone cornice, hip, mansard, gable,
  dome, onion and spire roofs from `roof:shape`, `roof:height` and the part's colours, chimney stacks; monuments by
  name or tagged colour) and facade-shader surfaces 11 to 13 (rusticated ground floor with arches and portals,
  mezzanine, pediments over the piano-nobile windows, plain upper floors, tile courses and dormers on roofs). The scene
  file switches on biome fields `streets` (pavement beside the road, lawn only inside OSM `leisure=park|garden`, no
  tufts, cattle, firewood or Alpine fences, no road edge lines), `viennaLamps`, `avenueTrees` and `streetLife`.
  Where: `ViennaBlock.ts`, `Buildings.ts` (surfaces 11-13, `STYLES.vienna`), `terrainMaterial.ts` (`uStreet`),
  `GroundCover.ts`, `Props.ts` (`viennaLamps`), `Life.ts` (`buildStreet`), `scenes/vienna-ring.json`.
- **OSM roof shapes and parts were thrown away at parse time.** `parseOsm` turned every dome, onion and pyramidal part
  into one pyramid and every other part into a flat deck, and plain buildings lost `roof:height`. Fix: `Building`
  keeps `roofTag`, `roofMaterial`, `roofHeight` and whether the height was tagged; city styles read them. Also new:
  `OsmWorld.parks` (leisure parks and gardens) and `trams` (`railway=tram`). Where: `osm.ts`.
- **The baked Vienna file had no tram tracks.** The task notes said it did; `railway` was not in `KEEP_TAGS`, so the
  tag was stripped when the file was compacted. Fix: `railway` is kept now, and the surface tram tracks within 200 m of
  the route (163 ways) were fetched once from Overpass and appended to `public/osm/vienna-ring.json`. Trams run on
  the chained tracks (`Tram.ts`), cut wherever a track would enter the carriageway.
- **Pale teal ground and bleached squares on a city route.** The terrain shader calls any non-grey photo pixel grass,
  pulls the pavement's dark pixels to a "vegetation hue" and clamps bright pixels to meadow green: in Vienna the
  squares went white and the shadows on the Ring teal. Fix (`uStreet`): ground is warm grey stone with a lowered luma
  unless it is lawn (park mask in the G channel, or clearly green and not under a crown); no litter under trees, no
  verge grass at the road, half the gravel relief.
- **Shared code was left alone for the next style to build on.** New style code lives in `ViennaBlock.ts` and `Tram.ts`;
  `Buildings.ts` only gained exports, a `Style.vienna` flag and one shader branch, with surface ids 11-13 (Sydney: 14-16).
- **A copper roof stayed mint after being "greyed".** Mixing the tagged colour (#6EBE9F) towards grey and capping
  its HSL saturation at 0.14 changed nothing on screen: in linear light green was still twice the red, and under the
  noon sun that reads as teal. Fix: tagged copper-green roofs get the weathered tone outright (linear 0.15, 0.19, 0.17).
  Judge a colour fix by the re-captured frame, not by the number. Where: `ViennaBlock.ts`.

- **The city ground was a photo: blurry, blotchy, smeared, with no kerb.** The aerial photo carried every pixel within
  2 to 30 m of the saddle, so lawns were airbrushed green with speckle, Vienna's roadside a grey-green plane, Sydney's
  slopes streaks of roofs and tarmac, and the asphalt edge fell off into the verge. Fix: a city branch in the terrain
  shader (`uCity`, kinds park, street, suburb) that builds the surface from OSM masks and procedure up to ~200 m and
  fades to the photo only beyond ~900 m: turf (a new fine-grain `lawn` texture at two scales, soft mottling, dry
  patches), bare earth and leaf litter under the baked crowns, slab pavement with joints that fade with `fwidth`,
  asphalt where the OSM carriageways (surface mask B) or Vienna's dark photo say so, a pale edge stone along a park's
  border, beach sand with a wet band by height, sandstone beds with bedding lines. The lawn takes the photo's
  brightness (clamped 0.9 to 1.12) so the hand-over shows no ring. The road gets a real cross-section in city biomes:
  gutter and raised kerb stone (park drives, suburbs), or a flush granite edge row, 3 m of slab pavement and a kerb lip
  that drops to the street (Vienna). Mapped footways become thin ribbons draped on the terrain (pale asphalt in
  Central Park, gravel in Vienna's parks and slabs on its sidewalks, joined concrete in Sydney), because the 3 m land
  mask cannot hold a 2 m path. Where: `terrainMaterial.ts`, `groundTextures.ts` (`lawn`, `PAVING_GLSL`), `Road.ts`
  (`cityProfile`, `STREET_LEDGE`), `GroundCover.ts` (`pathMaterial`, `buildPaths`), `Engine.ts` (surface mask).
- **A grass texture's bump made turf sparkle.** The old detail texture also drove the normal (`tBump`), and a
  centimetre-scale height gradient is hundreds of times steeper than the pixel can resolve: the lawn "speckled" under
  the sun. Fix: fine turf grain only moves colour; the bump on a lawn is a 1 m mottle of 2 cm.
- **Mask edges at 3 m per texel need `fwidth` or they read as smears.** The land masks are bilinear at 3 m, so a
  `smoothstep(0.3, 0.8)` edge is 1.5 m of fade. For hard borders (park lawn, carriageway, sand, sandstone) use
  `smoothstep(0.5 - fw, 0.5 + fw)` with `fw = fwidth(mask) * 0.7 + 0.02`: crisp at any distance, 0.5 m of wobble.
- **Value noise on the world axes tiles into squares.** Leaf litter under baked crowns showed as brick-like squares from
  the drone. Turn the noise coordinates off the axes (a 37 degree rotation) and widen the crown edge with noise.
- **Tufts in a lawn looked stamped.** One atlas card at one proportion, tinted a little, repeated: the eye finds the
  copies at once. In lawn biomes the tufts are now 5 % of the old density, with independent width and height, a lean,
  a mirror flip, and a tone from dark green to bleached straw. `GroundCover.ts` `add`.
- **The "flat pale-grey band across the lanes" on Sydney at 2800 m is a gap between two building shadows, not ground.**
  With the sun's shadow map off the band is gone and the road is one grey; at golden hour it is gone too. A tall building
  to the south casts a long shadow over the lanes with a straight edge, and the sunlit gap between it and the next
  shadow reads as a pale flat plane. Separately, the coarse terrain mesh did poke through the asphalt at that crest
  (a ray hit terrain 3 to 5 m before the road), so city routes sink the drawn mesh 1.1 m under the road instead of
  0.45 m (`Terrain.roadSink`; `groundHeight` keeps 0.45 so placed objects do not move).
- **A route with traffic showed no cars.** Sydney's traffic spawned the first car 650 m ahead on a 6 to 20 s timer and
  oncoming cars close at 22 m/s, so a capture (which waits 24 s) or a ride's first half minute saw an empty road; the
  cars that were there had already passed. Also the rider's own lane was +1.7 m, right of the heading, in a country
  that drives left: the rider sat in the oncoming lane. Fix: `seedTraffic` puts cars on the road at load and after
  any jump along the route, a suburb spawns every 4 to 10 s, and `Engine.loadWorld` starts a left-hand rider at
  -1.7. Check traffic with a shot taken a few seconds after load as well as the usual 24 s wait. Where: `Life.ts`
  `seedTraffic`, `traffic`; `Engine.ts` `loadWorld`.
- **Pooled things must be re-placed in route distance, not in world space.** Parked cars, beachgoers, surfers and
  pavement walkers are small pools; each frame the ones more than ~90 m behind (or never placed) are handed a free
  spot 20 to 600 m ahead, found by bisecting a list of spots sorted by route distance. A teleport (a capture, a ride
  restart) then costs one frame. Spots are computed once: kerb spaces in front of houses (not at a side street, not on
  an embankment), sand within sight of the route. Where: `Life.ts` `sydneySpots`, `spotPlace`.
- **A rotation applied to world coordinates throws a grid kilometres off.** The cemetery's headstone grid was turned
  by rotating absolute world x, z (thousands of metres from the origin) and landed nowhere near the polygon. Rotate
  about the polygon's centre. Where: `Props.ts` `sydneyLandmarks`.
- **Guessing a landmark's coordinates from memory put headstones on a beach.** Waverley Cemetery is south of Bronte
  Beach, not between Tamarama and Bronte. Fix: place the landmark, shoot a drone frame, read where the aerial photo
  shows it, move it. Where: `Props.ts` `sydneyLandmarks`.
- **A gum is pale, open and drooping, not a dark round crown.** `treeModels.ts` `gumGeometry` builds three shapes: a
  tall gum (straight pale trunk forking high, sparse hanging leaf cards, crown wider at the top), an angophora
  (short salmon trunk, sinuous limbs, wide layered crown) and a coastal banksia (crooked dark trunk, dense dome).
  Bark colours are in the model (instance tints only colour the leaves), so tone differs between shapes through
  separate geometries and between trees through palettes (`season.ts` `sydneyTint`). Sydney needs six instanced
  kinds, so `Vegetation.ts` has `extraA` and `extraB` beside the four shared ones; the impostor atlas is six cells
  wide only for Sydney, other biomes build exactly what they did.
- **One OSM outline can be a whole terrace.** A 25 m x 12 m footprint tagged `house` became a single hip roof the size
  of a church. Rectangular footprints are now split into 6 to 7 m units, each with a roof colour of its own (terracotta,
  slate, Colorbond), a brick fin and a chimney on every party wall, and a verandah and front wall on the side nearer the
  route; footprints more than 10 m deep and over 230 m2 are walk-up flats. Painted units use pale colours only: a navy
  wall read as a hoarding. Where: `Buildings.ts` `sydneyHouses`, `addSydneyBuilding`.
- **Firewood stacks stood in front of Sydney houses.** `Props.build` put one beside 32 % of `house` footprints unless
  the biome was `streets`; `suburb` now skips them too. Where: `Props.ts`.

- **City buildings were window grids: the detail was shader-only and vanished at 50 to 400 m.** Reviewers scored "built
  environment" 3 of 5 (Central Park) and 2 of 5 (Vienna): no cornice, base, tank or crown from a distance. A window
  pattern is under a pixel at 300 m; what reads is silhouette and relief that catches light. Fix: real geometry for the
  big moves, through the merged `Builder` buffers. Manhattan (`addManhattanBlock`): a different stone at the base
  under a projecting belt course (the shader reads the base height from the new per-vertex `aux`, so colour and
  grooves match the geometry), corner piers and shallow bays, a cornice scaled by height (up to 1 m proud with a
  fillet), setback terraces with parapets on tall plain blocks, copper mansards with dormers, stone setback towers
  ending in a lantern and a pyramid, twin crown towers on big pre-war houses, bigger bulkheads and tanks. Vienna: a
  rusticated base and mezzanine in a greyer stone with mouldings at the joints and a balcony band, centre risalits and
  corner bays, a 1.9x cornice, dormers as geometry on mansards and hips, corner turrets with small domes, bigger
  chimneys, a balustrade with statues and a pediment on monuments, skylights and a crest on big decks. Where:
  `Buildings.ts` (`addManhattanBlock`, `roofEquipment`, `crown`, `twinTowers`, `cornice` scale, `Builder.aux`),
  `ViennaBlock.ts` (`ledge`, `quoins`, `projection`, `dormers`, `balustrade`, `deckDetail`, `turret`).
- **Geometry and shader must agree on storey heights.** The shader drew its base, mezzanine and piano nobile from
  per-building hashes, so a base coloured in geometry would never line up. Fix: the JS side picks the heights and hands
  the top of the base (Manhattan) or of the mezzanine (Vienna) to the shader in `aux`; a negative `aux` marks an upper
  tier or a turret with no street floor. Anything that colours part of a wall in geometry needs the same trick.
- **A concave footprint hung a dark plate beside the roof.** `insetRing` mitred a roof's inset ring out of a concave
  corner and the flat deck was triangulated from it ("a dark pointed cap reads as a pyramid" in the Vienna review).
  Fix: an inset is refused unless every point lies inside the footprint and every edge still runs the way its wall does;
  the roof falls back to a flat deck. Where: `ViennaBlock.ts` `insetRing`.
- **A 100 m wide gabled roof was one tiled plane.** The University is tagged gabled with a 1 m rise: a ridge roof over
  50 m of half-width. Fix: above 900 m² a roof is a steep outer slope, a gentle second slope and a deck with skylight
  lanterns and a lead crest, whatever the tag says. Where: `ViennaBlock.ts` roof section, `deckDetail`.
- **Ledges round every edge of an outline cost more than the walls.** Chamfered and curved corners are runs of
  half-metre edges; a cornice (ten triangles) on each took Central Park's buildings from 1.4 M to 2.4 M triangles.
  Fix: no ledge on edges under 1.6 m, no fillet on houses under 30 m, belts and corner piers only on outlines with
  few edges, soffits dropped on belts, dormers capped per roof. Measure with `engine.world.buildings` (sum of mesh
  position counts / 3): Central Park 1.41 M to 1.71 M, Vienna 0.48 M to 0.76 M.
- **Parts of one tower must not get different characters.** A tower mapped as a stack of 3D parts is built part by part
  with a per-part seed. Fix: the character (pale concrete grid, dark glass, silvery glass, 1960s dark box) of a tagged
  glass tower comes from its tagged colour, which the parts share; untagged towers use a hash. Where: `Buildings.ts`
  `addManhattanBlock`, curtain-wall branch of the facade shader (`vAux` 1 to 4).
- **A custom camera is the way to look at a facade.** The `chase`, `side` and `drone` cams look along the road, so the
  buildings are a strip at the edge. `engine.cameraOverride` replaces the camera each frame: a capture script that sets
  it from route-relative offsets (along, right, up) reviews roof lines and skylines properly.

- **The same red pushchair was the nearest person in four of seven Central Park stills.** Everyone in the pool was put
  at a fixed distance ahead of the rider (`25 + r^1.8 * 665`) from a fixed random stream, so every start, whatever the
  position, dealt the same tableau. Worse, `Life.update` runs while the world is still being built: the first-frame
  placement ran on an empty pool and every group stayed at distance 0. Fix: a start or a jump (`jumped`, a move of
  more than 120 m between frames) reseeds the random stream from a hash of the rider's position (30 m buckets: a spot
  repeats, spots differ) and `deal()` shuffles the groups and spreads them evenly over the view ahead (denser near
  the rider). City routes hold the update (`pending`) until the crowd exists. The "red-and-white upright on the
  carriageway" in `r3-6400-drone-noon` was that pushchair and its parent in a red top, not scenery. Where: `Life.ts`
  `reseed`, `deal`, `jog`, `pending`.
- **Pedestrians on footways were spread over the whole route, not around the rider.** 46 walkers on a 9.8 km loop
  (90 on the Ring's 5.9 km) left "one to three people" in view. They are pooled now: a walker out of sight or new is put
  on a footway within 420 m of the rider (`relocate`). Where: `Life.ts`.
- **"One figure in 40 outfits."** The model is one mesh and the look pool only recoloured it. `PersonKit` now cuts
  `person-stand.glb` apart at the shoulders (body triangles with a vertex on the torso's 1.03 or 1.47 m rings are
  torso, the rest arm), elbows (1.17 m) and knees (0.49 m), and dresses it from 160 looks in four kinds (runner,
  park walker, city, beach): height and build factors, nine skin tones, hair colours, seven hair or hat shapes, sleeves
  cut with `splitY` (clean at any height, so shorts and short sleeves end in a line), shorts, tights, skirts, coats and
  dresses, shoes. Geometry is built once per look and shared. Runners have bent elbows and fold their knees (seven
  draw calls), walkers five, anyone standing or sitting is one baked mesh. Beyond 100 m a mover swaps to a one-piece
  stand-in (calls on Central Park fell from 2,500 to 1,900). Where: `People.ts`.
- **Groups chatting faced away from each other.** The park and street crowds turned each figure with
  `atan2(-cos a, -sin a)`; the figures face -Z, so the right turn towards the middle is `atan2(cos a, sin a)` (the
  Sydney code had it right). One `crowd()` helper now. Where: `Life.ts`.
- **Vienna had no cars.** The traffic pool was the mountain-road one: a car every 20 to 65 s from 650 m ahead.
  Vienna now builds its own set (nine hatchbacks in white, silver, black and grey, two cream taxis with roof signs,
  three vans with Austrian Post yellow, a red Wiener Linien bus, two scooters), seeds oncoming and receding traffic
  at load and after a jump (Sydney's `seedTraffic`, with a lane of 2.0 m for the 8.4 m carriageway), spawns a car
  every 2.5 to 6.5 s, parks 18 cars at kerb spaces where the ground is flat and clear of trunks (`osm.trees`), lamps,
  benches, tram track and side-street mouths, queues people on the mapped tram platforms (OSM `highway=platform`,
  turned to the nearest track) and rides cyclists along the mapped `highway=cycleway` lines. Where: `Life.ts`
  `buildStreet`, `streetSpots`, `tramStops`, `cycleTracks`, `pathRide`.
- **Kerb cars face the traffic of their side.** `kerb()` hard-coded left-hand traffic; it uses `keep` now, so Vienna's
  parked cars point the right way.
- **The "timber-rail fence" at Bondi was a row of benches.** OSM maps a bench node every few metres on the promenade
  (69 within 100 m of `r5-181`); `Props` placed them all, facing the road, and they read as a split-rail fence.
  Suburb routes keep one bench per 12 m. Where: `Props.ts` `build`.
- **Bondi Pavilion read as a motel.** It was a cream box with a flat dark strip where the arcade should be. It is now two
  storeys: a ground-floor arcade of white round arches (half discs over dark openings) under an entablature, windows in
  white frames above a string course, a taller centre block with pilasters, and hipped terracotta roofs that overhang
  the walls by two metres. Where: `Props.ts` `sydneyLandmarks`.
- **Central Park's boathouse, Dairy and sheds were flat grey boxes.** Low buildings (under 14 m) within 170 m of the drive
  are park buildings: schist or red brick on a darker plinth, a hipped slate or green roof with a 0.75 m overhang, a
  brick chimney, and a porch (platform, posts, lean-to roof) along a footprint longer than 11 m. The avenue blocks stand
  17 m and more, so the height test keeps them out. Where: `Buildings.ts` `lowParkBuilding`, `addParkBuilding`.
- **Bondi at 450 m showed nobody.** Sand was searched only 154 m either side of the route; the beach is 200 m away. 264 m
  now, and more lawn groups. Left-hand traffic is checked with a frozen frame: an oncoming car on the rider's right and
  an overtaking car passing on the right (`shots/sydney/r4-left-hand-chase.png`).
- **Steep ground beside a lidar road read as bare, dark, dotted rock.** The terrain shader called everything over 42
  degrees rock (the one-axis rock scan, with lichen speckle and cracks, plus the desaturated photo) and ground cover
  skipped slopes over 37 degrees, so cut banks were dark grey-green with scan boulders stuck on them. Fix: biome
  `banks` (Alpine, below the treeline fading out at 1450 to 1900 m): slopes of 26 to 55 degrees are an earth bank, a
  tri-planar read of a new `bank` texture (R crumbly soil, G moss, B fibres and roots, each stretched to a fixed spread
  and softened so it does not stair-step) at two scales, with patches of bare soil and marl on the steeper parts,
  straw, litter and roots under the canopy mask; only above ~55 degrees does a face turn to layered grey-brown rock
  (beds from `q.y`, calmer `rd`). Ground cover runs to 60 degrees with hanging tufts (a shade darker), ferns, a few
  saplings, and small rounded embedded stones (`stoneGeometry`) instead of the faceted scan; more cover at the foot and
  along the top edge, found by sampling the ground 3 m up and down the fall line. Where: `terrainMaterial.ts` (`lowland`,
  `bankW`), `groundTextures.ts` `bank`, `GroundCover.ts` bank branch. Gate any new Alpine look on `uBanks` and the
  treeline, so karst and city biomes stay as they were.
- **Dark photo shadow made shaded verges black-green.** Tree shadows in the orthophoto sit under the albedo floor.
  Fix: lowland ground below a luminance of about 0.085 is lifted to a warm forest-floor colour, the de-light floor
  is 0.105 there, and the shade fill (`uBanks * 0.17`) and warm indirect tint replace the blue-green skylight.
- **A flat verge colour next to a textured bank reads as a painted stripe.** The `photoRoad` verge was one colour with
  hardly any detail. Fix: it carries the bank texture's clumps and a little straw, and a patchy gravel seam (verge mask,
  noise threshold, 0.4 weight) breaks the edge. The mask is 4.5 m wide and blurred, so a real narrow ditch line needs
  geometry or a distance field, not this mask. Not done.
- **Paired devices were forgotten on every reload in Chrome on Windows.** Chrome 158 has no
  `navigator.bluetooth.getDevices()` (and no `watchAdvertisements`) unless the
  `enable-web-bluetooth-new-permissions-backend` flag is on, so the saved ids had nothing to match and the reconnect
  search quietly did nothing. The Mac app has its own `getDevices` (`electron/preload.ts`). Fix: the Devices panel
  says how to turn the flag on when `hub.remembers` is false, and the Windows launcher passes
  `--enable-features=WebBluetoothNewPermissionsBackend` (that only counts if Chrome wasn't running yet). Probe it with
  a real Chrome over CDP: Playwright's own launch has no `navigator.bluetooth` at all. Where: `devices/index.ts`
  `remembers`, `ui/home/shared.tsx`, `Serpentine-Windows.cmd`.
- **The desktop icon opened a white page with "Translate from German?"** `index.html` said `lang="de"` for an
  English UI, and on a cold start Vite bundles dependencies for about 9 s before React mounts, with nothing on the
  page meanwhile. Fix: `lang="en"`, `translate="no"` and `notranslate`; a dark "Starting Serpentine…" in `#root`
  that says to relaunch if the server stopped; the launcher asks for `/src/main.tsx` before it opens Chrome so
  the bundling happens first. Where: `index.html`, `Serpentine-Windows.cmd`.
- **Saved rides followed a pacer instead of the rider.** `pointAt` writes into a shared scratch object; the tick kept
  a reference to it as `here`, then reused it for the 4 m gradient look-ahead and for every pacer before the 1 Hz
  sample was recorded. The ride on screen was right; the saved GPS track and altitude were not. Fix: the rider's
  point gets its own object. Lesson: a result that has to survive the function must not live in a scratch object.
  Where: `src/sim/session.ts`.
- **The trainer could be sent, or left on, an ERG target the ride had left.** Three causes: writes queued first-in,
  first-out, so on a slow link old targets went out ahead of the newest; the FTMS write that takes a Zwift-protocol
  trainer out of ERG was never retried; and "control not permitted" replayed the refused bytes. Fix: skip any queued
  target a newer one has overtaken, repeat the ERG exit until it succeeds, and after a refusal send the current mode.
  Found by code review, tested with a fake trainer, not yet on a real one. Where: `src/devices/index.ts`.
- **The first real Bluetooth trace had no handshake.** The first trace (a Proform bridge and a TICKR
  strap, 23 min) has no Request Control, no Start and no feature reads, only notifications from 0.6 s on. Cause (the
  rider's account): a first ride was started and quit to add the strap, and ending a ride saves the trace and starts
  a fresh one, so the trainer's connection, made before it, was never in the second. Fix: every device's latest
  handshake (entries made between `beginSetup` and `endSetup`, marked `setup`) carries into the next trace with
  negative times, and recording starts in `main.tsx` before anything can connect, with a "recording started" marker.
  The trace was otherwise sound: bike data parses, average power 168.7 W against the FIT file's 169, every write
  answered `80 11 01` in 111 ms median. It is now `scripts/fixtures/bttrace-proform-ride.json` (first 215 s,
  strap renamed, heart rate made up) and `scripts/test-btrace-replay.ts` plays it through the hub. Where: `src/devices/btrace.ts`,
  `src/devices/index.ts` (`connectLink`), `src/main.tsx`.
- **The handshake is now in the trace (2026-12-12, 2 min ride).** Connecting to the Proform took 0.2 s: Request Control
  (answered `80 00 01` in 20 ms), Start (`80 07 01`), a read of Feature (`82 40 00 00 04 20 00 00`: cadence, resistance
  level, power; targets resistance and bike simulation, no target power, so no ERG), then the idle road write
  `11 0000 0000 28 33`. The first connection attempt failed at 2.8 s ("no longer in range": the bike wakes when
  pedalled) and the second worked. The hub also reads the Power Range characteristic (0x2AD8), which this firmware
  does not have (it has Resistance Range 0x2AD6); the failed read is not traced. Fixture
  `scripts/fixtures/bttrace-proform-handshake.json`, checked in `test-btrace-replay.ts`.
- **A segment is only active in the direction it was found for.** The ride back needs its own list and its own marks
  (`reverseRoute` flips the route and its spans, the marks are built on that), the profile flips with `st.dir`, and the
  minimap colours by `grade * dir`. Where: `segments.ts` (`findBack`), `Engine.ts` (`marksBack`), `Hud.tsx`.
- **The ghost rider looked half there beside the player.** It rides the same line as the player, so the two bodies interpenetrate.
  Fix: it eases 1.05 m sideways while it is within 16 m of the player in the same direction. Where: `Engine.ts` (`ghostLateral`).

## Central Park, 2026-12-13

- **Grass briefly covered the drive at launch.** A parent tile waits for all four children. Its distant
  children can fall outside the nearby request count. Check visible mesh resolution within 85 m before
  starting the park ride, keeping the existing 30 s timeout (`Terrain.visit`, `Engine.loadWorld`).
- **Midtown disappeared above the frame.** At 8.2 km the drone aimed down into the canopy. Look farther
  up, move back and widen the view for this route's drone only. Reset zoom on the next shot (`CameraRig`).
- **The trees looked alike from above.** Fork heights and the lighting normal followed one envelope.
  Stagger the forks, introduce hanging and upright shoots, blend normals by cluster and render the two
  extra variations into the distant atlas too (`treeModels`, `Vegetation`). Reduce the full geometry range.
- **The verge looked like a rough meadow with soil discs.** Lower the grass and break up the canopy mask.
  Put the leaves and bicycle stencil in road UVs to follow the kerb without depth fighting
  (`GroundCover`, `terrainMaterial`, `Road`, `parkDrive`).
- **Small park buildings read as warehouses.** Give the low park walls their own surface flag for
  arched windows and add a fascia. Use larger-scale shading for distant apartment bays (`Buildings`).
- **Walkers had square shoulders and heads.** Build a park body from tapered elliptical rings with the
  existing rig pivots and keep rings exactly at elbows and knees for the pose cuts (`People`, `Life`).
- **Wheels sank into the asphalt.** The route line is below the mesh surface. The road, cyclists
  and people on the drive now use the same `ASPHALT_LIFT`. Check the side view with both tyres
  visible, including the contact shadows. The chase camera can hide a 4 cm mismatch.
- **The skyline had twin towers on the wrong blocks.** Carry the OSM ID through parsing, including
  building parts and multipolygons. Check each paired crown against the actual avenue frontage.
  The longest footprint edge sometimes belongs to the courtyard.
- **Windows crossed corners.** Measure each wall from one end and fit a whole number of bays.
  A projection from the world origin alone cannot account for where a wall stops.

## Ride collection, December 2026

- **Chase shots on steep roads aimed below the bend.** The look target used the rider's elevation.
  Take the next road sample's position and elevation, and restore normal lens zoom on leaving
  the city drone view (`CameraRig`).
- **The distant valley briefly appeared walled off.** A coarse terrain parent waits for all four
  children. Give the siblings the parent's queue distance and count them together while the
  parent overlaps the near area (`Terrain`). Compare again after streaming settles.
- **Entrances floated over hillside foundations.** Check ground at the wall midpoint before drawing
  an entrance. Give timber upper storeys window bays as well (`Buildings`).
- **Village streets had meadow tufts and rural posts between front doors.** Derive yards from mapped
  footprints, then use the same built-up mask for paving, ground cover and post placement
  (`Engine`, `terrainMaterial`, `GroundCover`, `Roadside`).
- **Uniform yellow masses stood out at bicycle height.** Use layers of leaf cards over trellises
  with independently tinted bark. Check planted rows from both the road and the air. Parcel edges
  determine the rows, while a second distance test protects bends (`bake-fields.py`, `Plantings`,
  `treeModels`).
- **One sun position and palette flattened differences between regions.** Choose haze and skylight
  by region and put the Sydney midday sun in the north. Keep the rider's selected time, including
  dusk and inversion (`atmosphere`).

## Closed circuits, December 2026

- **The cyclist lurched on every Central Park lap.** The source trace closed, but resampling
  every 4 m left the last vertex 3.95 m short and the end heading about 15° off. Distribute
  the remainder across closed traces. Smooth across the join and use wrapped neighbours for
  grade, heading and bend radius. Keep the existing 9,796 m lap distance. Check both ends of
  the asphalt and sample 10 cm each side of the line (`geo/route.ts`, `scripts/test-session.ts`).
- **Check displacement alongside frame times.** At 9 m/s the original rider moved 4.62 m in
  a single 24.6 ms frame. The chase camera sampled the same gap again 5.15 m later. A replay
  after the fix showed continuous motion at the line. Splitting park furniture into smaller
  groups saved triangles without improving measured frame times, so keep the original grouping.
## Rio life hooks (rio-life)
- **Sunday seafront.** `Life.traffic` asks `RioLife.carLateral(s, dir, lateral)`: on km 0 to 6.6 cars go only on the
  land-side carriageway (found from OSM roads left of the route, median of five, `landLaneFrom`), against the route;
  cars going the rider's way are removed (they would pass through the `free()` pool check if merely hidden: `visible`
  is the pool's "in use" flag, so never hide a pooled vehicle, splice it). Parked kerb spots in the zone are dropped.
- **Beach furniture is merged per 250 m of route** (`rioProps.ts`, `Batch`): parasols, towels, kit people (their
  shared geometries, copied through a matrix) in one mesh per chunk with the PersonKit material. Statue height is
  re-read every 2 s in `onBeforeRender` (it hides at y = -4000 until the DEM answers), so a corrected terrain moves it.
- Beach placement uses `osm.shore.sand` polygons; until the ground agent's sea and sand land, the sand polygons lie
  under the drawn sea at Leblon, so the crowd stands in the water there.
- **Alpine height bands on a Rockies valley floor.** The terrain shader hard-coded the vegetated-bank band (1450 to 1900 m)
  and the snow band (1500 to 1950 m): at Banff's 1,400 to 1,510 m road they turned pale limestone into snow and green
  slopes into earth banks. Fix: `uBands` from `biome.lowlandBand` / `snowBand` (Alpine defaults unchanged). Where:
  `terrainMaterial.ts`, `biome.ts` BANFF.
- **The 30 m DEM (smoothed again for z13 and up) turns a 1,500 m limestone wall into a rounded hill, and the Esri photo
  on it is a green smear.** Fix (biome `rockies`): slopes above the valley are painted from geology (conifer forest below
  a wandering tree line, scree fans, bare rock in beds dipping south-west, snow only on summits), and `banffRock.ts`
  adds world-keyed ridged relief to the mesh (octaves fade in with mesh cell size so LOD borders do not crack).
  Keep photo luminance out of the rock colour (clamped, half weight): tile-to-tile imagery differences showed as pale seams.
- **Water streaks** came from stretched value noise in the generic water normals; the Rockies lake uses its own nearly flat
  normals, an opaque blue-green body colour and a lighter shallow band from the water mask edge.
## London streets (london-streets agent)

- **Sea-level water floods a 2 m city.** The terrain shader turns everything under ~1.6 m into water and `Engine` adds an
  ocean plane when `route.minEle < 40`. Biome flag `noSea` switches both off (`uNoSea`, `Engine.ts`). Where: `biome.ts` London block.
- **Thames colour.** The lake shader reflects the sky (bright blue). `murkyWater` (`uMurk`) mixes an opaque silt brown-green
  with sky only at grazing angles; the sun glint is cut to 6 % or it shows a white patch.
- **Missing parks mean grey ground.** The first London bake had no park or grass relations (Regent's Park, St James's):
  the `streets` ground is pavement outside OSM parks. `public/osm/london-extra.json` (fetched with
  scratchpad `fetch-streets.mjs`, merged in `loadOsmElements`) adds them, plus post boxes, phone boxes, bollards, crossings,
  Tube entrances. `landuse=grass` counts as park only for route id `london` (`parseOsm`).
- **Yellow kerb lines are measured from the kerb, not the ribbon.** In the street profile the asphalt runs on to
  `uHalf + STREET_LEDGE`; lines at `uHalf - 0.4` sat in mid carriageway.
- **Vehicles are Groups.** `Life.cars` is typed `THREE.Group[]`: wrap a procedural Mesh in a Group.
## Rio trees and buildings (2026-12)

- **Sea and beach cannot be read from the height model on Rio's seafront.** The road is flattened to ~0 m and the beach
  is ~0 m too, so `sydneyGround(heightAt)` called the whole avenue "sea" and every beach palm was culled. Fix: for
  `rioTrees` the zero set of `sydneyGround` is the OSM beach sand (`sandMask` in `rioTrees.ts`), i.e. `seaDist` means
  distance to the sand. Canopy "trees" standing in the sea (ships, buoys: their impostor top cards hung over the water
  as dark slivers) are dropped only within 250 m of the sand where the raw DEM is below 1 m; inland 0 m cells are land.
- **Palm trunk and frond sizes are in crown-width units** like every model here: coconut crown radius ~0.26, imperial
  ~0.15, almond ~0.4, forest dome ~0.36 to 0.42; fronds use the `grass` atlas region (long blades), almond and forest
  cards the `leaves` region. The first almond (tiers of flat sparse cards) read as a Norfolk pine from the side: tiers
  need thick overlapping cards with random tilt.
- **Rio facades** (`rioBlock.ts`, surfaces 17 and 18): `aux` of 17 = type*100 + storeys (+1000 on an elevated part);
  storeys come from the wall height so the roof closes on a floor. Balcony slab-and-rail boxes (surface 18, `aux` =
  the box's bottom y) are real relief only on walls whose outward side is nearer the route than their inward side, within
  140 m; elsewhere the shader paints the same band flat.
## Banff forest, town and life (banff-forest-town)
- A scene JSON without `"biome"` silently runs the default biome: `scenes/banff.json` had none, so every Banff biome field was dead. Check `biome` first when a route "ignores" its biome.
- `biomeTweaks` are spread over the biome, so an old tweak (`buildings:'savoie'`, `posts`, `centreLine:false`) overrides the route's own style.
- Baking trees: `--fill` with `--min-height 3` gave 384k trees on Banff (too many); `--min-height 7` gave 247k.
- OSM footprints in Banff are whole blocks. Cut them into bays (6.5 to 20 m) and give each its own cross-section, roof and colour (`banffBuildings.ts`).
- Townsite pavement: biome `townGround` paints only the route's built-up stretches into the mask B channel (`banffTown.ts`); the terrain shader then weights the `streets` ground by that channel (`uTown`).
- Yellow centre line: double solid where the heading changes more than 0.087 rad over 30 m, dashed on straights (`Road.ts`, `uYellow`).
## Landmark bridges and gates (London)

- Tower Bridge, Wellington Arch: hand-built in `src/engine/londonBridges.ts`, driven by data (`landmark: "tower"`, `towers`, `height`, overpass `style: "gate"`). Draw the chain as many short boxes (about 1.5 m); long ones show stair-steps from the slope.
- The DEM holds Tower Bridge's own piers as hills in the river. `lower` ranges in the bridge entry drop the terrain to the water within `lowerReach` of the route (Terrain.flatten hook, only runs for bridges that set it).
- OSM models such landmarks as floating building parts. `clear` circles (lon, lat, r) in the bridge file filter buildings out before `new Buildings`; a gate's plinth must leave the passage open or the road runs into a wall.
- **Pale discs of land round every Tower Bridge pier (fix round 1, london-fix-b).** The Thames relation maps piers and
  pontoons as inner rings (about 1000 m2); `buildWaterMask` fills them evenodd, so each pier stood on a pale "sand
  mound" in the drone view. `polygonsFrom` (`osm.ts`) drops water holes under 3500 m2 of bbox for London only.
- **Terrain beside a bridge's first metres kept the raw DEM.** `Terrain.flatten` returns the natural ground along the
  whole span (right for a river, wrong for an approach on land: at Tower Bridge km 18.6 a DEM hump rose past the deck
  and filled the lower right of the chase frame as a grey slab). Bridge entries take `level: [[from, to]]` ranges
  where the ground beside the deck is levelled like any verge. Where: `Terrain.ts`, `geo/bridges.ts`, `bridges/london.json`.
- **Arch bridges take `spans` and `balustrade`.** The Serpentine Bridge has five arches and a stone balustrade; the
  default is one arch per 34 m and a solid parapet. Where: `Bridges.ts` (`archProfile`, `parapets`).
- **A tree's trunk radius scales with its crown width** (the instance scale is the crown width), so a 36 m wide plane
  had a 0.8 m radius bole, 1.6 m at the flare. London's six crowns (`londonTrees.ts` `londonGeometries`) use slim
  trunk radii in crown units, a leader the limbs climb (`stagger`), and the width is capped at 30 m; baked trees
  within 4.2 m of the carriageway are pushed out so no trunk stands on the kerb. `parkTreeGeometry` takes a `ParkTweak`.
- **Walkers need pavements.** London's walkers only used OSM footways, so streets without one were empty.
  `londonPavementLines` lays 60 m footways along both sides of the whole route (on ground level with the road, never
  in a building) and `Life` adds them to `walkLines`.
- **Quadriga** (`londonBridges.ts`): built from rods (`rod`, four-sided tapering prisms), not axis-aligned boxes, so
  necks, raised forelegs and wings can slope; dark bronze reads as a silhouette against the sky.
## London buildings (london-built, 2026-12)

- **London was Vienna in yellow.** The `london` style started as a copy of Vienna's: ochre plaster, arched ground
  floors, Ringstrasse portals. Fix: `londonBlock.ts` picks a front per footprint from the district (metres along the
  route, via `RouteIndex.nearest` and the route step) and the OSM tags, and calls `addViennaBlock` with `ViennaOpts`
  (surface id, wall and roof colour, storey height 3.55 m, no rusticated base on brick, English monument test).
  Facade surfaces 17 brick (stock and red, courses, white sashes with bars, stone sills, flat-arch heads), 18 Portland
  stone (rusticated base, taller first floor with pediments), 19 cream stucco (giant order of columns); shop fronts
  with pilasters, bulkhead, mullions, fascia and sign band on retail blocks, black doors and fanlights on terraces.
  Where: `londonBlock.ts` (`LONDON_GLSL`), `ViennaBlock.ts` (`ViennaOpts`), `Buildings.ts` (`STYLES.london`).
- **OSM `building:colour` words that are not CSS** (`light_brown`, `darkbrown`, `yellow-brown`) logged "Unknown color"
  and fell back to the Vienna palette. A small table maps them (`londonColour`); saturation and lightness are tamed;
  tagged glass blues were ultramarine and are now grey-green.
- **Buildings stood in the Thames.** OSM maps piers, pontoons and boats as `building=yes` over water. Non-part
  footprints whose first point lies in a mapped water polygon are left out (27 buildings). Where: `Buildings.ts` `inWater`.
- **Terraces mapped at their eaves.** Nash terraces were two floors; stucco footprints in the Regent's Park zone are
  raised to 16 m (three floors and an attic), and the street-facing long fronts get a free-standing colonnade with
  entablature and a pediment over the middle (`colonnade`). The route-facing test uses the route index, not an
  orientation guess.
- **OSM already had Nelson's Column and the London Eye as 3D parts.** The Eye reads well as it is (rim, capsules,
  A-frame). Nelson's shaft is a stack of stone parts and got a window grid; the parts are switched off in the scene's
  `osmTags` (`building:part=no`) and a procedural column (`londonLandmarks.ts`, scene `procedural` entries) stands in.
  Also procedural: the National Gallery (OSM has it only as a tourism point), the Walkie-Talkie, the Victoria Memorial
  (the OSM polygon was a 26 m solid cylinder), Eros, the Monument, the Piccadilly screens. Where: `Landmarks.ts`
  (`procedural` hook), `londonLandmarks.ts`, `scenes/london.json`.
- **Measure buildings with the camera tool, not the chase cam.** A facade needs a custom camera 10 to 30 m off the road
  (`engine.cameraOverride`); the capture queue (`cap.sh`) makes captures wait for a slot.

## London landmarks round 1 (london-fix-a)
- **OSM parts that are right in plan can still read wrong: redraw them, keep the footprints.** St Paul's is ~110 stacked
  `building:part` ways (the dome is a pyramid of flat slabs) and from Ludgate Hill read as a white stepped tower; the Tower
  of London's walls and towers took the generic apartment-block facade (cream, arched windows); the London Eye is ~450
  stepped boxes. Fix: switch every element inside the footprint off in `scenes/london.json` `osmTags`
  (`building:part=no` / `building=no`) and build the landmark in code (`londonStPauls.ts`, `londonTower.ts`,
  `londonEye.ts`, shared `londonKit.ts`). The Tower is data-driven: `scripts/bake-london-tower.mjs` bakes the OSM
  footprints into `londonTowerData.ts` (re-run it, then patch the printed ids into `osmTags`), `londonTower.ts` classifies
  them (wall, round tower, D-tower, block, White Tower and turrets) and adds battlements, slits and cones.
- **A landmark behind a street's left wall is hidden at the standard frame.** From the saddle at km 16.15 the dome (111 m
  at 357 m) sits behind the corner building at the street's left edge; only the west tower shows. 16.0 km shows the dome.
  Likewise the London Eye lies right of the road at 22.1 to 22.45 km (York Road) and behind the rider on Westminster
  Bridge (22.85 km): hero frame is 22150 to 22300, not 22850. Compute the bearing and distance from the route before
  blaming a model for being "missing".
- **Placing a mirrored landmark: `rot` is added to a south-facing model.** In `Landmarks.build` a model's +Z faces bearing
  180 + `rot`; St Paul's west front faces bearing 264, so `rot` is 84. The Eye's wheel normal faces east (97 deg): `rot` -82.8.
## London street buildings (london-fix-c, 2026-12-06 round 1)

- **A smeared stripe across a brick front was two walls in one plane.** OSM footprints overlap: an outline drawn
  over parts that only half cover it (so `dropOutlines` kept it) and blocks mapped twice. The walls z-fought and
  the brick of one showed through the stone of the other (km 16.15). `londonOverlaps` (`londonOverlap.ts`) samples
  each outline on a grid and drops it when 45 % of it lies under 3D parts or 60 % under a larger outline
  (146 of 19669 dropped). It returns indices, so the seeds (`i + 1`) of every other building stay the same.
- **Buckingham Palace was a shop-fronted slab.** OSM has stepped parts; the stone branch gave them shop fronts.
  `londonPalace.ts` marks parts within 140 m of the east front as surface 28 (rusticated floor, no shops) and draws
  one layer on the 108 m front (found from the OSM outline's two ends via `lonLatToWorld`, not from the chunk
  geometry): end and central pavilions, four columns, entablature, pediment, balcony, balustrade and the railings
  with stone piers and gilt caps across the forecourt. Drawn once, by the first part built.
- **The terrace colonnade never drew at Cumberland Terrace**: it needed the road within 28 m of a point 25 m out,
  and the lawn is wider. Now the front must face the nearest route sample within 110 m. Columns stand 1.9 m out
  (3.2 m for the portico), with a deep entablature that reaches back to the wall: the shadow under it is what
  makes the order read. Pediment has a blue tympanum and white figures.
- **Blue ball on the skyline = City Hall's glass parts.** They carry no colour tag, so the Vienna glass palette
  applied, and the curtain shader reflects the open blue sky anyway. London glass now sets aux -1, which the curtain
  branch reads as overcast silver-grey reflection (`Buildings.ts`, one line), plus a grey-green tint.
- **Regent Street shops**: fascia colour is drawn per shop from seven paints, a shop is one or two units wide,
  and some have a striped awning. Neighbours no longer share the colour of the whole block.

## 2026-12-13 · Comparing the three loops at riding height

- Sparse Banff forests hid a placement error. A second pine inherited its neighbour's height across a
  slope. In Vegetation.ts and banffTrees.ts, check the candidate against water, buildings and roads
  and query the flattened ground at its own coordinates. Use the same rule for understory spruce.
- The Minnewanka reservoir looked level with a grassy field. GroundCover.ts streams stones on the
  water side of the crest. In terrainMaterial.ts, keep more of the glacial water colour at grazing
  angles and vary the limestone with the direction of the beds.
- Banff Avenue looked empty even with walkers present. One mapped footway can turn into a side street
  or run an entire block between samples. In banffTown.ts, split it at crossings, sample by distance
  and populate only the parallel sections. Face the short ends of shop lots towards the nearest road
  where appropriate in banffBuildings.ts.
- Rio's props loaded while the moving crowd was absent. Its city pavement disabled the suburban
  branch in Life.ts. Load RioLife independently and keep the crowd off the player's line. In
  rioTrees.ts, use the same promenade spans as the mosaic to fill gaps in the mapped strip of sand.
- London's upper windows jumped sideways across the mezzanine because the facade hash included the
  darker ground-storey paint. In londonBlock.ts, use shared building heights and attach projecting
  trim to the actual footprint from ViennaBlock.ts. In Life.ts, reduce the nearest-path bias and
  reject occupied positions when distributing walkers.
- Run scripts/e2e-loops.mjs with PORT set to an isolated preview. It advances the scenes and checks
  that pedestrians actually move. Menu playback alone cannot catch a disconnected scene component.

## 2026-12-27 · Gaisberg showpiece (`biome.showpiece`, on in `public/scenes/gaisberg.json`)

- **Trees read as stacks of giant leaves and as balls.** The atlas tile showed a whole mass of foliage, so one card was a
  leaf-shaped blob metres long. Fix: a tile is one twig of about a metre, drawn needle by needle and leaf by leaf
  (`scripts/bake-showpiece-atlas.py`), on trees built limb by limb (`heroTrees.ts`). Full trees (10,000 to 12,500
  triangles) stand within 78 m of the camera; both levels read one zone uniform and dither across its edge, so none doubles.
- **Leaves were flat and dark against the sun.** Fix: the leaf's light term adds saturated transmitted light when looking
  towards the sun, inside `RE_Direct`, so every shadow still dims it.
- **Tree shadows stopped 32 m from the rider.** Widening the sun's map blurs the rider's own shadow. Fix: a second
  directional light with no intensity carries a 130 m map, redrawn only every 9 m; the light loop skips it
  (`atmosphere.ts` `LIGHTS_WITH_SUNVIS`). The sunbeams (`sunShafts.ts`) march through the same map.
- **Grass sank into the ground or floated.** `groundHeight` is the ideal surface, the drawn mesh is coarser. Small plants
  use `Terrain.drawnHeight`, and a tile of plants is rebuilt when its terrain tile changes level.
- **A bare strip along the whole road.** `onOtherRoad` counted OSM's line of our own road, wider and metres off. Fix: near
  the edge only a road that is still there 5 m further out counts (`GroundCover.addHero`).
- **Grass looked sparse at 390 blades per m².** Blade area decides, not number: 13 blades of 8 mm covered about 15 %.
- **Marshmallow clouds.** Value-noise cells are round and the small octaves were too weak. Fix: warp the coverage, slower
  octave gain, and bake at 6144 × 1024 (2048 was under 6 pixels per degree).

## 2026-12-28 · Kitzbüheler Horn showpiece

- **A bank beside a hairpin had no grass and pale stripes.** OSM's line of our own road cuts across hairpins up to 7 m off the drawn asphalt, so the hero grass took it for a side road; the bare ground showed the photo's real road, smeared. Fix (`biome.cleanTurf`): segments that stay within 9 m of the route do not block grass (`GroundCover.addHero`), and the terrain near the camera is turf of one tone (`terrainMaterial.ts`, `uTurf`). Would likely help the other showpiece routes; not switched on there.
- **Looking into the sun over open ground, the beams were a flat veil.** A share of shade along one ray does not tell it (the hill itself shades the march) and an altitude band missed km 7. Fix: the march also stores how much of each ray is lit; a small image of that (and its square) is read over a wide ring, and only where the lit share *spreads* (something cuts the light) is the add full; elsewhere 45 %, and held under the ground's own brightness (`sunShafts.ts`).
- **Side streets drawn as ribbons did not show.** Filtering them by `coverAt === 2` kept only `landuse=residential`; the commercial street has none. Fix: choose by the route's height (`biome.villageStreets`).
- **Larches tinted gold stayed dark green.** The tint multiplies a dark spruce needle texture. Fix: lift it far above 1 (`LARCH_LIFT`, `Vegetation.ts`, `biome.larch`).
- **Village blocks read as white slabs on a grey base, standing in lawn.** Big footprints had one plaster quad per side, no balconies, and the storeys counted from the highest ground corner. Fix (`biome.villageHouses`): sections of about 12 m with their own plaster, timber upper storeys, balconies with flower boxes, plinth, eave shade, window size per house (`Buildings.ts`); forecourts painted into the surface mask (`biome.villageStreets`, `Engine.ts`), which also keeps the blades off.
- **Slanted pale streaks down the cut below the Alpenhaus.** The orthophoto stretched down the face (sunbeams, bump and grain ruled out by switching each off). Fix: near the camera a slope takes its colour from the face itself, as turf (`uTurf`). A limestone share by slope drew the coarse facets as zigzags.
- **Bald smooth blotches in the village lawn.** Three causes: built-up ground (`coverAt === 2`) threw away 60 % of the blades and was excluded from the turf tone; village footpaths without a ribbon and too-wide side-street clearances left strips without blades; and forecourt paint on sloping ground was half repainted by the cut turf. Fix: `builtLawn` (`heroGround.ts`), turf over built ground (`terrainMaterial.ts`), clearances match the ribbons (`GroundCover.ts`), and paving only below a gradient of about 1:3, the same limit in shader (`flatW`) and blades (`yardFlat`). Blade block and paint must always use one rule, or the difference shows as bare ground.
- **Forecourt paving read as a tile grid under a tall dark plinth.** Fix: 13 x 10 cm setts in uneven courses with toned stones, worn joints and a kerb on the mask's 0.5 contour; cars and benches on some forecourts (`Props.forecourts`); floor at most 15 cm above the lowest corner and a low, lighter plinth (`Buildings.ts`).

## Soft grey-green patches beside the road (shared)

- **Cause:** `photoRoad` (`terrainMaterial.ts`) repaints grey photo pixels in the road corridor with a flat verge green, at part strength, and ran after the forecourt paint and the grass tone, so both showed smooth soft blotches.
- **Fix:** `photoRoad` and the gravel seam skip paving and the showpiece sward (`uSward`, all or nothing under the blades, in their warm tone), and forecourts are setts only.

## Lessons: Wolfgangsee and the Gaisberg review points (2026-12-28)

- **Morning rides towards the sun were a white sheet.** The sunbeam march adds light wherever the wide shadow map is lit;
  with no crowns that is the whole view. Fix: the general rule in `sunShafts.ts` (beams where something cuts the light),
  plus `"beams": 0.4` in the route's showpiece block for the open valley.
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
- **A blank white drum (km 3) and a white block church.** Chapels and churches went through the house extrusion. Fix:
  `wolfgangChurch.ts` behind `biome.lakeChurches`, one hook in `Buildings.ts`.
- **The lake ended in a clean painted line.** `lakeShore.ts` walks the route, finds the waterline with the water mask and
  sets shingle, reeds, jetties and boats there.
- **A pale bare patch on a steep cut.** Ground cover gives up on steep faces, and a mapped path across the face blocked the
  rest. Turf must be spaced by distance along the surface (a 65 degree face is over twice its plan length), ignore paths
  there, and stand nearly upright so it hides the face.
- **Turf that looked like broad leaves.** The grass shader already widens blades with distance; do not widen the geometry too.
- **The square had holes.** Its paving skipped every mapped footprint, but `Buildings.ts` leaves out houses that reach the
  carriageway. Use the same test (`reachesRoad`) before keeping anything off a footprint.
- **Untextured setts read as grey sheets.** Cells of different greys are not paving: draw the stones and joints in the
  shader, and end the paving with a strip and kerb that follow the road, not with square cells.
- **Ground laid before the fine terrain arrived sank into it.** Re-drape on the drawn mesh when its tiles change.
- **A plinth with a level per bay is a sawtooth.** One sloped line from end to end of the wall.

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

## Lessons: Formentor and Sydney (showpiece, 2026-12-28)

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

## 2026-12-28 · London showpiece look

- **Towards a low sun the streets and the Thames went white.** `film`'s sunbeam mist marches the wide shadow map; with
  no crowns over a street or river every sample is lit. Fix: `biome.beams` scales it per route (London 0.2), `Engine.ts`.
- **Plane bark banded into rings.** `barkTube` mirrored the whole bark tile inside every short row. Fix: the tile runs
  on over the rows of a limb piece, plate colours are smooth noise sampled per vertex (`heroLondon.ts`).
- **The river was a flat olive sheet.** The shared water normals are too calm for a tidal river seen at 2 m. Fix: the
  `uMurk` branch of `terrainMaterial.ts` has its own wave field, wind slicks and glitter; granite walls follow the banks
  (`londonProps.ts` `riverWalls`).
- **Big Ben was a windowed shaft without dials.** Eighty OSM parts drawn by the facade shader. Fix: parts switched off
  in `osmTags`, the tower drawn in `londonBigBen.ts`.
- **A mint-green tower and white cubes in the parks.** OSM `building:colour` (`#f5f5dc`) in the brick shader, and tagged
  white parts counting as monuments. Fix: `londonBlock.ts` (no green walls, pale tags are stone, park huts are lodges).
- **City grass.** `heroGround` needs a lawn test: park cover only, not on footpaths, not within the pavement ledge
  (`GroundCover.addHero`).

- Ghost windows on stucco houses: the facade shader blended a 30% shop front over every stucco terrace (`retail` in `londonBlock.ts` LONDON_GLSL). Not z-fighting; raycast showed one opaque wall.
- Trees read as balls on stalks: crown narrower than about the tree's height, high crown base, one tuft per limb. Widen instances and add an outer shell of sprays (`heroLondon.ts`, `Vegetation.ts`).
- A red wall across the road at km 19.7 and storeys of red wall beside it: the generic `brick-arch` overpass has one opening and runs a solid wall and a descending embankment ramp everywhere else, which on a skewed, curving crossing lands on the road. London has its own `londonViaduct.ts`: arches the whole length, openings found from the distance to the road on each face, no ramps. Other routes keep Bridges.ts.
- Black blocks for ground-floor doors (km 22.5, 23.1, 23.5): the VMONUMENT shader's black carriage gate, made for Vienna palaces. London gets a narrow painted door with a fanlight.
- A double-decker filling a third of the view: oncoming buses drive by their kerb, and London buses never overtake (the pull-out swings them across the rider).
- `THREE.Color: Unknown color ba`: `parseColour` now takes only hex, rgb/hsl or a CSS name; anything else falls back.
- London's mottled plane bark comes from Central Park's leaf shader (`parkTrees`): gating it off turns the trunks blue. Big leaf cards up close were the spray size (`heroLondon.ts`).
- Sharp pale spots on the road at km 22.7 are sun through the crowns at golden hour: a noon frame of the same spot has none.
- Forecourts came out as brown mud: the triangles faced down, and three lights a double-sided back face as an underside. Wind ground triangles to the sky and leave them front-sided.
- Tall blank plinths under long buildings (km 24.1): one roof sample in the height model lifted the storeys. A London front is clamped to its lowest corner + 1.2 m.
- The OSM cache keeps only listed tag keys (`surface` is not one), so a filter on it matches nothing.
- Grey banks along the Westminster Bridge approach: the height model holds roofs and ramps. London terrain near the road is never above it.
- Bare beige plains from Southwark to Whitehall: that is the aerial photo where nothing is mapped. `londonForecourts.ts` lays paving to the walls with street furniture, and the gravel of Horse Guards Parade.
- A great black cone on Horse Guards: an OSM cupola part with `roof:height` above `height`.
- Stacked slabs on stone towers: every `building:part` stage got the full main cornice.
- Green wedges beside a bridge (km 19.8): the concrete decks' approaches were earth slopes. In London they are stock brick retaining walls with a coped parapet, down to the lower of their two edges; no London bridge gets a grass batter.
- Flags of no country on The Mall: the tricolours were made up. Union Flags only.
- A pale blue-grey Thames: the murky water still mirrored up to 55 % sky. The mirrored sky is stained brown and capped at 42 %; without the slicks' contrast the flat brown reads as a field.

## 2026-12-28 · Rio showpiece (`public/scenes/rio.json`, `heroRio.ts`)

- **A dark green wall filled half the screen at km 13.2 and hid the rider.** An automatic overpass near km 12.9 grew
  its embankment over the route where it hooks back. Fix: `overpasses: [{ lon, lat, skip: true }]` in the scene file.
  Found with a ray from the camera: the hit's material key named the mesh (`bridge:earth`).
- **Grey heaps of paving slabs beside the streets.** The street ground paves every slope. Fix: on Rio, sloping
  ground is growth and granite (`terrainMaterial.ts`), with real shrubs on it (`Vegetation.ts`). Noise on a steep
  face must use height as one axis, or it streaks.
- **Palms were dark spiky cut-outs.** Grass cards as fronds. Fix: built frond by frond, two blades per leaflet pair,
  from an atlas tile that is one leaflet (`heroRio.ts`, `scripts/bake-rio-atlas.py`). About 9,000 triangles near the
  camera, about 800 in the middle distance.
- **Sea, sand and white blocks washed out in the morning.** The film's mist plus a low sun straight ahead. Fix:
  `filmMist` 0.22, morning sun at 42 degrees from the north-east, less sun and ambient.
- **The Copacabana Palace styling sat on the blocks behind it.** The coordinates were 90 m off. Check a landmark's
  coordinates against its OSM footprint (relation 22756127), not against the neighbours.
- **Grey slabs floating on the lagoon.** Footpath ribbons drawn out over water. Fix: `GroundCover` skips them there.
- New files in `public/` need a Vite restart: without it the new atlas was a 404 and every tree vanished.
- **"Golden hour" looked like a blue afternoon away from the sun.** The sky's horizon away from the sun was a fixed
  blue-white, and it feeds the haze and the reflections. Fix: `coolHorizon` on a time of day (`atmosphere.ts`).
- **A wedge of paving lay across the road in a tight corner (km 13).** Not terrain: the road ribbon's own inner
  pavement folded over the carriageway. Fix: pavement vertices inside the asphalt go under it (`Road.ts`).
- **Jagged grey-green walls behind the Copacabana blocks and beside the lagoon.** The global height model holds the
  roofs. Fix: flat stretches are levelled in `Terrain.ts`. When raycasting to find a mesh, skip invisible tiles, or
  a hidden coarse tile answers.
- **Grey strips of paving down the cutting at km 12.** Footway ribbons draped over a 40 degree bank. Fix:
  `GroundCover` skips steep path points on Rio.
- **Blank pink walls on slopes.** The facade shader drew no storeys below the ground level of a block. Fix: they
  repeat downwards (`rioBlock.ts`).
- **Fine contour lines all over a bank.** The noise coordinates were blended between two projections, kilometres against
  metres, so a slight change of slope swept through many periods. Blend the noise values, never the coordinates.
- **The same bank then read as a smeared texture.** Value noise projected down a slope cannot pass for plants. Fix:
  photo grass on three planes in the shader, and real tufts and shrubs on top (`rioBank.ts`, chunked with `THREE.LOD`).
- **A lane line lay across the road where the route doubles back (km 13).** Both passes are drawn on the same ground.
  Fix: rows of samples that lie on another pass carry no paint (`Road.ts`, `roadOver`).
- **`toNonIndexed(): already non-indexed`.** `ExtrudeGeometry` has no index (`rioLandmarks.ts`).
- **The line at km 13 survived that fix, because it was not paint.** It was the pale lip of the other pass's kerb. Tinting
  paint, kerb lip and edge row in the shader for one frame showed it at once. Fix: `roadOver` carries one flag for the
  carriageway and one for each pavement side. Flagging the whole row also blanked our own good pavement.
- **A plinth painted from `hy` landed three storeys up.** On a slope a block's walls carry on below its ground level
  (see above), so the shader cannot tell where a wall meets the ground. Town houses got reveals and sills, no plinth.

## 2026-12-28 · Draw calls on the city routes

- **City routes stuttered, 5,000 draw calls in London.** Cause: each walker was five to seven meshes, each cyclist some
  sixty, every bus stop four, and each 250 m bucket of trees one mesh per species; most cast a shadow too. Fix:
  `batch.ts` draws look-alike meshes as one `BatchedMesh` (the originals stay, move and hide as before, on an unseen
  layer), distant trees are drawn a tile of 4 × 4 buckets at a time, and what never moves has its matrix updates off.
  Where: `batch.ts`, `Props.ts`, `Life.ts`, `Vegetation.ts`.
- **A custom vertex hook must know batching.** `patchMaterial` replaces `project_vertex`, so it applies
  `batchingMatrix` itself; without it every batched mesh sits at the world origin. Where: `atmosphere.ts`.
- **A batch is filled once.** A mesh whose geometry is swapped later (the cyclists' model loading) must be batched after
  the swap (`Rider.ready`), and a mirrored mesh needs a mirrored batch, or its faces are culled inside out.
- **A material drawn both batched and plain is rebuilt at every switch**, so a batch takes its own copy, with the
  `onBeforeCompile` hook that `Material.copy` leaves behind.

## 2026-12-29 · Bends and iPad

- **At 30 km/h the bike crept through tight bends at 5 to 10, and in the sharpest ones went backwards.** The HUD was
  right, the picture was not: the bike was drawn 1.7 m beside the centre line at the ride's own metre. On the inside of a
  bend that lane is far shorter, and smoothing had already pulled the line's 4 m samples together. Limiting the offset
  alone hardly helped. Fix: the bike moves along its own lane at an even pace, and what a bend is short of is spread over
  60 m on either side. Rider, ghost, pacers, group and camera all go through `lanePoint`. Where: `src/geo/lane.ts`,
  `scripts/test-lane.ts`.
- **An iPhone 17 Pro Max draws London at 30 fps for 15 s, then at about 20 to 25, at any sharpness.** The same fixed loop then takes
  two to three times as long, so iOS has lowered the clock. Extra work on the main thread or on a worker, breaks and
  fewer frames in the queue all looked like a cure in one run and failed in the next. Measure such a fix twice, and in
  the built app, before believing it.

- **Rio took 3.3 to 3.9 GB in the simulator, and the iPad closed the page.** Every parasol, towel and person on the beach was merged into one
  geometry, then copied again. In "Fast" each model is now kept once and placed as instances per 125 m: 0.8 GB. Many
  copies of one model belong in an `InstancedMesh`. Where: `src/engine/rioProps.ts`.
- **Riders went straight through beach kiosks in Rio.** OSM maps them 2 to 5 m from the route's line, and the lane is 1.7 m
  beside it. Check a mapped point against the road's width before placing a model there, with the model's own radius
  (`onRoad`). `scripts/ios-routes.sh` finds such places on every route.

- **The rider sank into the ground on a bridge in Rio (km 9.2).** Under a bridge the terrain keeps its natural height, and
  Rio's height model holds roofs and flyovers: up to 1.1 m above the deck. It is now held below the deck. Where: `flatten`
  in `src/engine/Terrain.ts`.
- **A railway bridge's ramp lay across the road in the Wachau (km 20.1 and 38.0).** Embankments ran on in a straight line for up to 150 m
  without asking where the route goes. They now stop before it (`roadIn` in `src/engine/Bridges.ts`).

- **The rider sank into the road where a route leaves a stretch it rides twice** (Banff km 19.0, Sydney km 7.4 and 14.85):
  each pass is smoothed along its own way, and where they part they came out up to 1.3 m apart. Both passes now meet
  halfway, at crossings too. Where: `src/geo/crossings.ts`, `scripts/test-crossings.ts`.

## Rides and accounts

- **A removed rider's rides stayed online for good.** The rider's item was deleted, their rides and plan weren't, and nobody
  could see or delete them. Now they go with the rider, and devices keep the recordings (`purge` in `src/sync/engine.ts`).
- **Two rides within one minute overwrote each other** on disk: the file is named after the minute, rider and road. Found
  only by running two browsers against the real servers; the tests with fake devices keep rides by id. Now the second file
  gets `_2` (`server/api.ts`).

## Sound

- **Every birdsong began with a beep, 16 dB louder than the bird.** The oscillator started 20 ms before the first value
  of its gain, and a new `GainNode` lets everything through. Set `gain.value = 0` when the node is made, and start a tone
  no earlier than its envelope. Where: `RideAudio.chirp`, `scripts/test-audio.ts` (a fake AudioContext checks every one-shot).
- **Climbs were silent, 21 dB under a descent.** Every layer grew with speed. `scripts/audio-levels.mjs` renders typical
  moments offline and prints their levels, `--wav=<folder>` keeps them to listen to.
- **Cowbells in Banff and on Mont Ventoux, no surf at Copacabana.** The sound knew three regions and everything else was
  "alpine". What belongs where is now in `src/audio/places.ts`, with every route in the test. Copacabana still had none:
  its sand is up to 500 m deep in the terrain, further than the sea was looked for, so the promenades count as shore.
- **A sound that follows an object needs an end of its own.** Updates stop with the picture (hidden tab, loading), and the
  last car would stand beside the rider and hum. Each update also schedules the fade a second later. Where: `Movers.ts`.
