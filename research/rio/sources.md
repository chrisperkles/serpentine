# Rio Beaches & Lagoa: data sources

All fetched 2026-12-06. Raw downloads are in `research/rio/data/` (gitignored); everything is repeatable with the commands at the end.

- **Route.** BRouter (OSM, `fastbike`), `scripts/bake-routes.mjs rio`: 19.37 km loop (19.40 in the index), Leblon start at
  Av. Delfim Moreira. The elevation BRouter stores (SRTM, 115 m of "gain") is not used by the engine (it samples the DEM)
  and is wrong in places (21 m at the Leblon start, 65 m before the Túnel Novo).
- **Tunnel.** From the OSM bake: `tunnel=yes` ways, the route matched within 8 m (`scripts/route-structures.mjs rio`):
  cycleway way 964679040 (layer -1), route metres 7305 to 7570. `public/routes/rio.json` `tunnels: [[7305, 7570]]`.
- **OSM (ODbL).** `node scripts/bake-osm.mjs rio` (Overpass, corridor 420 m, plus the city skyline query: tall buildings
  2.5 km around), then 3D data and street details in route-following boxes (`scripts/fetch-city-osm.mjs rio`, the
  Overpass API with the project User-Agent, every box cached; a 200 answer with a `remark` is rejected as half-finished)
  and merged with `--add=`:
  - `parts` (16 boxes of 1.2 km, 650 m margin): `building:part` ways and relations, `relation[building]`:
    4,843 part ways, 215 part relations, 1,642 multipolygon buildings (5,044 parts carry a height or levels, 163 a `min_height`).
  - `shore` (7 boxes of 3 km): `natural` beach, sand, coastline, water, bare_rock, cliff, scree, rock; waterways; piers, groynes, breakwaters.
  - `land`: forest, wood, scrub, grassland, parks, gardens, pitches, playgrounds, cemetery, recreation grounds.
  - `nodes`: street lamps, bus stops, benches, kiosks and fast food, cafes, restaurants, bars, toilets, bicycle rental, fitness
    stations, lifeguard posts, tourism/historic nodes, masts and towers, cable-car stations, 4,018 `natural=tree` nodes.
  - `ways`: kiosks and lifeguard posts as buildings, sport pitches by sport, tree rows, walls, fences, hedges, retaining walls,
    cycleways and paths, bridges, tunnels, attractions, cable-car lines, tram and rail.
  - `landmarks` (the whole route box plus 4.5 km): peaks, hills, named landmarks, aerialways.
  Result: **39,972 elements, 19.7 MB** in `public/osm/rio.json` (Central Park: 13 MB). Counts: 20,891 building ways, 1,642 building
  relations, 4,843 + 215 part ways/relations, 4,996 roads (incl. 95 cycleways), 261 street lamps, 96 benches, 246 `kiosk`/`fast_food`,
  4 lifeguard posts (+ 21 other `emergency` nodes, mostly hydrants), 182 pitches (7 volleyball), 12 beach/sand polygons
  (Leblon, Ipanema, Arpoador, Copacabana as a relation, Leme, Forte, Diabo, Vidigal, Botafogo), 21 coastline ways, 21 water
  polygons (the Lagoa is relation 2138398), 10 canal ways (Jardim de Alah), 33 bare_rock + 7 cliff + 2 scree, 102 peaks, 8 aerialway
  stations and the Sugarloaf cable car.
  - **Bake changes.** `bake-osm.mjs` KEEP gains `ele`, `emergency`, `lifeguard`, `water` (peak heights, lifeguard posts, the
    lagoon). It now drops `man_made=mast` + `tower:type=lighting` (108 sports-ground floodlights that the engine would draw as
    transmitter towers).
  - **Not in OSM or not enough.** Only 4 lifeguard posts and no `amenity=kiosk` (kiosks are `fast_food`); the 5 "Posto" lifeguard
    stations of Copacabana/Ipanema are not mapped as such. Volleyball nets on the sand: 7 pitches. Pedra da Gávea is outside the
    baked box (about 6 km west of the start). The Cristo Redentor statue is one `tourism=attraction` node (no footprint, no
    parts). The Sugarloaf cable-car stations are buildings without parts. Forte de Copacabana: 0 parts. Copacabana Palace: 16 parts.
    Cantagalo/Pavão-Pavãozinho and Babilônia are `landuse=residential` polygons; their houses are mostly not mapped as buildings
    (the buildings on those hills come from the few that are).
- **Trees.** Meta / WRI global canopy height v2, 1 m, tile `2112000123`
  (`dataforgood-fb-data.s3.amazonaws.com/forests/v2/global/dinov3_global_chm_v2_ml3/chm/`; CC BY 4.0 as stated by Meta/WRI, not
  verified from the bucket), cropped to the route box plus 1.1 km east/west and 0.8 km north/south and warped to UTM 23S
  (EPSG:32723) with `scripts/chm-crop.py` (which now mosaics several quadkey tiles; Rio needs one). Baked with
  `bake-trees.py rio <chm.tif> - --corridor 1500 --window 0.6`: **50,697 trees**, all broadleaf (no leaf-type layer outside
  Europe; the flag `--conifer` stays 0: no conifers in the Atlantic forest, palms are in the canopy model as ordinary crowns),
  mean height 13.3 m, 0.61 MB. Tried: corridor 600 / window 0.8 = 22,019; 800 / 1.0 = 26,296; 1500 / 1.0 = 42,521;
  1500 / 0.5 = 51,607; `--fill` (corridor 1200 to 1500) = 310,000 to 344,000 (too many for a city; Formentor has 233,000).
- **Terrain.** The global Terrarium tiles (AWS, SRTM class, 30 m) are unusable here, so a bare-earth DEM replaces them for
  the route box and 3 km around it: `scripts/dem-bare-earth.py`. Why: (1) the Terrarium z15 tiles hold whole squares of one
  constant height where the source had voids (the Lagoa reads 85, 38 and 97 m in different squares and -24 m in the
  middle; the sea off Copacabana +4, +15, +20 m; Botafogo cove 28 m), which put the route 94 m up in the air along the
  lagoon; (2) they carry the roofs of 30 to 100 m towers, so a flat beach avenue had 20 to 37 m bumps and 25 % grades.
  Base: Copernicus GLO-30 DSM (ESA, free and open licence with attribution; COG on
  `copernicus-dem-30m.s3.amazonaws.com`), hydro-flattened (water = 0). The OSM building heights (tagged height, levels x 3 + 1,
  else 12 m for a building and 9 m for a part), smoothed to the 30 m footprint (sigma 14 m), times 1.3, and the canopy height
  model, smoothed the same way, times 0.6, are taken off it; land never drops below 3 m (promenades stand 3 to 4 m up; the terrain shader paints ground under about 1.6 m as water and
  a 1.8 m floor still left wet-looking avenues); water is 0. Result: 110 local z15 tiles, 7.7 MB in `public/dem/15/124xx/`
  (`bake-dem.py rio ... --zoom 15 --margin 3000`). The factors 1.3 and 0.6 were chosen by eye against a profile that should
  be flat on the beach avenues; there is no ground truth in the repo. FABDEM (a learned bare-earth model) would be better but
  its licence is non-commercial share-alike, so it was not used.
  Peaks are low in every 30 m model: Sugarloaf 330 m (real 396), Corcovado 632 (710), Irmão Maior 446 (539).
- **Profile fixes.** With the bare DEM the route's profile is within 0 to 15 m on the avenues; what is left of roofs and hills is
  flattened with `cuts` (lower hull): 6300 to 8000 (Princesa Isabel hill, the tunnel and the hill after it), 11000 to 12500
  (São Clemente and Humaitá) and 17800 to 19368 (Leblon towers), and the tunnel hull for 7305 to 7570.
- **Imagery.** The existing source for the coordinates (`sourcesFor`): not changed. No photo board; nothing was scraped.

## Commands

```
# route and OSM
node scripts/bake-routes.mjs rio                      # keeps tunnels/cuts/underpasses/leadIn of the existing file
node scripts/bake-osm.mjs rio
node scripts/fetch-city-osm.mjs rio --groups=parts    # default chunk 1200 m, margin 650 m
node scripts/fetch-city-osm.mjs rio --chunk=3000 --groups=shore,land,nodes,ways,landmarks
D=research/rio/data
node scripts/bake-osm.mjs rio --add=$D/city-parts.json,$D/city-shore.json,$D/city-land.json,$D/city-nodes.json,$D/city-ways.json,$D/city-landmarks.json
# canopy and trees
python scripts/chm-crop.py rio 32723 $TMP/rio-chm.tif
python scripts/bake-trees.py rio $TMP/rio-chm.tif - --corridor 1500 --window 0.6
# terrain
python scripts/dem-bare-earth.py rio $TMP/rio-chm.tif $TMP/bare.tif --west 0.075 --margin 0.03,0.06   # west reach: Pedra da Gavea
python scripts/bake-dem.py rio $TMP/bare.tif --zoom 15 --margin 8500
# tables
node scripts/route-structures.mjs rio > (the table in research/rio/structures.md)
node scripts/km-table-city.mjs rio > research/rio/km-table.md      # reads research/rio/landmarks.json
```

Python is the geo venv (rasterio, numpy, scipy, pyproj, mercantile, pillow); run it with `-I`.
