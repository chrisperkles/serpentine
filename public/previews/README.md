# Ride previews

Road flyover is the default. Each eight-second shot follows a representative
stretch of road, with the camera framing chosen for the scenery. Render these
with `scripts/bake-road-previews.mjs`. The start distance (metres), speed (m/s),
lighting and camera are in `src/ui/home/roadShots.json`.

Full route is an orbit of the complete course. Its gold line traces the route
using the timing in `src/ui/home/flyoverTiming.json`. See `scripts/bake-previews.mjs`
for server setup and generation. Both views exclude the optional warm-up and
use local video files. Rendering new clips requires the terrain tile services.

Scene data © OpenStreetMap contributors (https://www.openstreetmap.org/copyright).
Terrain imagery includes Orthofoto © basemap.at and Ortofoto PNOA © Instituto
Geográfico Nacional (https://creativecommons.org/licenses/by/4.0/), projected
onto the terrain and shaded in game. Imagery © Esri, Maxar, Earthstar Geographics.
