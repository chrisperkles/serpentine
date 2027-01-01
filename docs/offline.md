# Running Serpentine with no network

Optional. Every map tile a ride needs can be mirrored under `public/offline/` (git-ignored: GBs of third-party tiles). A
mirrored tile is read from disk, everything else comes from the servers as usual. With `?offline=1` in the address
(`src/geo/offline.ts`) the app never asks a server for tiles, heights or map data: a tile the mirror lacks is a coarser
patch, not a request, and the route builder, which needs a live map and routing service, is off.

Esri World Imagery, the app's usual photo source outside Austria and Spain, allows no bulk download. The mirror uses the
sources below instead, so mirrored routes there look a little different.

| What | Where | Source |
| --- | --- | --- |
| Heights | `public/offline/dem/` (+ the committed lidar bakes in `public/dem/`) | AWS Terrain Tiles |
| Aerial photos | `public/offline/imagery/<source>/` | one folder per dataset, see `sources.json` there |
| What each route needs | `public/offline/plans/<route>.json` | output of the planner |

Photo sources by region: Austria basemap.at (`basemap-at`), South Tyrol / Stelvio `bz-it`, France `ign-fr`, Mallorca
`pnoa-es`, USA NAIP `naip-us` (rendered from the 0.3 m 2023 rasters on Microsoft Planetary Computer; z13 and finer),
Sydney `nsw-au`, and `s2-world` (Sentinel-2 cloudless, 10 m, zoom 14 and coarser) for the far horizon everywhere.
Licences are in `public/offline/imagery/README.md`; `s2-world` (CC BY-NC-SA) and `nsw-au` (unclear) are for private use:
do not publish or share those folders.

## Making or refreshing the mirror

    python3 -m venv .venv && .venv/bin/pip install rasterio pyproj numpy pillow requests
    .venv/bin/python scripts/bake-offline.py plan --all      # replay the terrain quadtree along each route; fetches DEM tiles
    .venv/bin/python scripts/bake-offline.py fetch --all     # download imagery (resumable: reruns skip what is on disk)
    .venv/bin/python scripts/bake-offline.py status

The plan covers the Balanced graphics tier plus margin (`--quality low|medium|high`; Beautiful rides want `--quality high`). To prove a route works offline, start a
dev server that is not serving a ride and run `node scripts/verify-offline.mjs <route> --port=<port>`: it blocks
everything that leaves localhost and lists any tile the app still asked for (`--online=0` loads it exactly as shipped). Exit 1 means
a gap: `--missing=urls.txt` saves the URLs and `bake-offline.py urls urls.txt` fetches exactly those.

## A new route or source

Add the route to `ROUTE_SOURCE` in `bake-offline.py`, then plan, fetch and verify. A new photo source goes in both
`SOURCES` there and `src/geo/imagery.ts` (ids, zoom limits and bounds must match; the planner mirrors the loader's
fallback order). A route in a country with no source here gets only Sentinel-2 (10 m) until one is added.

## Shipping it

The Mac app build leaves `public/offline` out (`electron-builder.yml`). To ride on a machine with no internet, copy the
whole project folder (including `public/offline` and, for the same OS, `node_modules`) and start it with the launcher.
