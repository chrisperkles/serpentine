# London Parks & Thames: data sources

- **Buildings, roads, water, details.** OpenStreetMap (ODbL), fetched 2026-12-06 from maps.mail.ru and overpass-api.de
  (other mirrors were down or refused: kumi.systems answered with a database error, private.coffee with HTML).
  Base: `node scripts/bake-osm.mjs london` (corridor 420 m around the route in 1.5 km boxes, three boxes per query;
  about 6 minutes) plus the bake's own skyline query (`way[building]` with height >= 30 m or levels >= 9, 2.5 km
  around the route's bounding box: 1,064 ways). That query takes no `building:part` and no `relation[building]`, so
  it is not enough for the famous towers: the extras below add them.
- **Extras (`scripts/../research/london/data/extra-*.json`, gitignored).** `research/london/fetch-extras.mjs` sends one query per 1.5 km route box, 600 m padding, 16 tiles, 2 s apart: railways
  (`rail|light_rail|subway|tram|narrow_gauge|platform`), `way[bridge]` that are not highways, `man_made=bridge` ways and
  relations, `leisure=pitch|playground|garden|park|nature_reserve`, `landuse=commercial|retail|railway|industrial|
  cemetery|religion`, `natural=tree_row`, `historic=monument|memorial|castle`, `tourism=attraction`,
  `relation[building:part]`; and one skyline query over the route's bounding box plus 1.5 km: `way[building:part]`,
  `relation[building]` and `relation[building:part]` with `height >= 45`. 5,037 unique elements (tile 6 failed once and was
  re-fetched into `extra-tile6.json`; it turned out to be inside the main file already). Merged with
  `node scripts/bake-osm.mjs london --add=research/london/data/extra-london.json`.
- **KEEP list extended** in `scripts/bake-osm.mjs`: `railway`, `bridge:structure`, `species`, `genus`, `roof:levels`,
  `wikidata`. The first bake had dropped them (no viaduct could be told from a road, and the 2,591 trees that have a
  species or genus lost it). Nothing reads them yet except `scripts/structures.mjs`; the look agents can.
- **Result.** 95,187 elements, 29.6 MB (JSON, one line). Buildings 23,654 (316 relations), building parts 7,510
  (1,062 with height >= 45 m), OSM tree nodes 12,452 (2,591 with species or genus), lamps 710, benches 2,212,
  barriers 4,417, bridge ways 1,214, `man_made=bridge` 138, railway ways 1,828, road ways 38,806 (21,227 of them
  footways: 5.1 MB), water elements 101 (Thames riverbank relation 28934, Serpentine, Long Water, Regent's Park lake,
  St James's Park lake relation 276130, canals, docks, fountains). Composition by size: buildings 12.0 MB, footways 5.1 MB,
  parts 4.0 MB, trees 1.5 MB, landuse 1.4 MB, barriers 1.2 MB.
- **Trees.** Meta / WRI global canopy height v2, 1 m, tile `0313131311` (the route's box fits one quadkey tile),
  cropped to the route box (+0.01 deg east-west, +0.007 deg north-south) and warped to UTM 30N (EPSG:32630) by
  `scripts/chm-crop-mosaic.py` (the city crop script rewritten to mosaic all tiles of the box into one UTM grid
  instead of writing only the largest). Described by Meta/WRI as CC BY 4.0; not verified from the bucket. Baked with
  `python scripts/bake-trees.py london <chm.tif> - --corridor 600 --window 0.8`: 25,184 trees, all broadleaf, 10,420
  open-ground, mean height 10.3 m, 0.30 MB. 16 % of the box is canopy >= 3 m.
- **Route.** `public/routes/london.json` (BRouter, 24.3 km loop), untouched.
- **GLA London Public Realm Trees** (not used): London Datastore, Open Government Licence v3, 1.14 million trees with
  species, height, canopy and girth, compiled from the boroughs, City of London, TfL and The Royal Parks. The CSV
  (`Borough_tree_list_2025Nov.csv`, 209 MB) does contain Royal Parks rows for Westminster (checked with range requests:
  1,069 "The Royal Parks" rows in a 400 kB slice of the Westminster block). Not downloaded.
- **Tools run.** `node scripts/structures.mjs london > research/london/structures.md`,
  `node scripts/km-table-london.mjs london --landmarks=<json> > research/london/km-table.md` (needs no network).
- **No photo board yet.** Nothing was scraped.

## Commands to repeat the bake

```
node scripts/bake-osm.mjs london                                  # 6 min, Overpass
node research/london/fetch-extras.mjs "$PWD"                    # 16 tiles + skyline, writes research/london/data/extra-london.json
node scripts/bake-osm.mjs london --add=research/london/data/extra-london.json
python scripts/chm-crop-mosaic.py public/routes/london.json 32630 chm.tif
python scripts/bake-trees.py london chm.tif - --corridor 600 --window 0.8
```
