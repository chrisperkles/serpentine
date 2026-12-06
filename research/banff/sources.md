# Banff & Lake Minnewanka: data sources

All fetched 2026-12-06 with the User-Agent `serpentine-bake/0.1 (personal indoor cycling app)`. Raw downloads sit in
`research/banff/data/` (gitignored).

- **OSM (ODbL).** `node scripts/bake-osm.mjs banff` (Overpass: maps.mail.ru, overpass-api.de, kumi.systems, 420 m
  corridor in 1.5 km boxes; the last bake needed 7 requests). Result `public/osm/banff.json`: 5,005 elements, 2.28 MB:
  forests/woods 96 (87 ways, 9 relations), buildings 1,434, highways 1,647, water polygons 17 (3 relations: Lake
  Minnewanka 2048785, Cascade Ponds 385115, Bow River 8271012; Two Jack Lake is way 48295302), waterways 39 (Cascade
  River, Whiskey Creek, Bow River, Forty Mile Creek, Cascade Canal, 3 dams), railway ways 17 (12 rail), bridge ways 23,
  power lines 5 (+389 poles, 57 towers), 107 car parks, 40 picnic tables, 12 viewpoints, 5 camp/caravan sites, 74
  fences. Johnson Lake is outside the 420 m corridor and not in the file.
  `bake-osm.mjs` change (additive): KEEP gained `railway`, `ref`, `water`, `wildlife`; the query gained railways,
  camp/picnic/caravan sites and viewpoints (ways), car parks, leisure (golf, parks, pitches, playgrounds, picnic
  tables), recreation grounds and every `bridge`/`tunnel` way. No wildlife crossing or wildlife fence is mapped in the
  corridor (no `wildlife` tag in the file). The renderer ignores the extra tags for now; they are there for structures.md.
- **Trees.** Meta / WRI global canopy height v2 (DINOv3, ml3), 1 m, tiles `0212130313` and `0212130331` (zoom 10),
  read as HTTP windows from `dataforgood-fb-data.s3.amazonaws.com/forests/v2/global/dinov3_global_chm_v2_ml3/chm/`,
  mosaicked and warped to UTM 11N (EPSG:32611) at 1 m: 9,395 x 7,334 px, 55 % canopy, max 30 m. Licence reported by
  Meta/WRI as CC BY 4.0, not verified from the bucket. Commands:
  `python -I scripts/chm-mosaic.py public/routes/banff.json 32611 research/banff/data/banff_chm_v2_1m_utm11n.tif`
  `python -I scripts/bake-trees.py banff research/banff/data/banff_chm_v2_1m_utm11n.tif - --conifer 0.9 --corridor 350`
  Result 103,985 trees (93,557 conifer, 10,428 broadleaf, 5,072 open-ground), mean height 13.4 m, 1.25 MB. Tried:
  corridor 550 gives 155,357; 300 gives 90,212; `--fill` gives 330,000 (mean height 8.8 m, far too many). `--window`
  0.7 to 0.8 changes nothing at 1 m pixels. Species are guessed (no leaf-type layer): 90 % conifer.
- **Peaks.** Wikidata SPARQL (CC0) box query for mountains, `research/banff/peaks.json` (17 peaks; Mount Norquay's
  2,522 m is from Wikipedia, not in Wikidata). Overpass was rate-limited for this query.
- **Terrain.** Not improved: no 1-2 m lidar available, see below. Global tiles (Terrarium/Mapzen class) as for the other routes.
- **HRDEM (NRCan, OGL-Canada 2.0): does not cover the route.** STAC `https://datacube.services.geo.ca/pgstac/api/`
  (the `/stac/api/` path redirects to it): collections `hrdem-mosaic-1m`, `hrdem-mosaic-2m`, `hrdem-lidar` list one item
  each for the bbox (`3_3-mosaic-1m`, `3_3-mosaic-2m`, `BC-BC_East_Kootenay_UTM11_2015-1m`); the bbox is only the
  project's envelope. COG DTMs `https://canelevation-dem.s3.ca-central-1.amazonaws.com/hrdem-mosaic-1m/3_3-mosaic-1m-dtm.tif`
  (EPSG:3979) read with windows: 0 % valid pixels at the town, hoodoos, Cascade Ponds, the dam, Lake Minnewanka, Banff
  and Sunshine; 100 % at Canmore/Calgary/Fernie. The 1 m coverage edge runs from about 115.45 W 51.15 N south-east
  (valid cells only east of 115.45 W and south of 51.15 N). The same holds for the 2 m mosaic and the East Kootenay
  lidar item. So no lidar bake, no `public/dem` tiles; Banff keeps the global DEM. Not tried: Alberta's provincial
  lidar (Parks Canada Banff lidar) and the Canadian CDEM/CDSM 20 m; the faces of Cascade Mountain and Mount Rundle are
  also outside the HRDEM mosaic.
- **Imagery.** Esri World Imagery (the scene file sets `"imagery": "esri"`, which is also the automatic choice outside Austria).
- **Facts tables.** `node scripts/km-table.mjs banff` (km-table.md) and `node scripts/km-table.mjs banff --structures`
  (structures.md; hand-written findings in structures-notes.md).
