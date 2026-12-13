# Central Park: data sources

- **Buildings.** OpenStreetMap (ODbL). Besides `building` ways the bake now takes `building:part` ways and
  relations (own `height`, `min_height`, `building:colour`, `building:material`, `roof:shape`) and multipolygon
  buildings. Fetched 2026-11-21 from overpass-api.de in three queries: parts and relations around the park
  (40.7560,-73.9900 to 40.8050,-73.9420), everything in Midtown south of it (40.7480,-73.9960 to 40.7600,-73.9620)
  and park details (walls, street lamps, pitches, grass, bare rock, bridges). Merged with
  `node scripts/bake-osm.mjs central-park --add=<files>`. Result: 32,821 elements, 12,372 buildings and parts.
- **Trees.** Meta / WRI global canopy height v2, 1 m, tile `0320101101`
  (`dataforgood-fb-data.s3.amazonaws.com/forests/v2/global/dinov3_global_chm_v2_ml3/chm/`), cropped to the park and
  warped to UTM 18N. Described by Meta/WRI as CC BY 4.0; not verified from the bucket. Baked with
  `python scripts/bake-trees.py central-park <chm.tif> - --corridor 600 --window 0.8`: 13,952 trees, all broadleaf
  (there is no leaf-type layer outside Europe; the park is almost entirely deciduous). `--fill` gave 123,000 trees,
  far too many: the park has about 18,000.
- **No photo board yet.** Nothing was scraped.

## December 2026 architectural references

The existing OSM bake supplies the ground plans. These references informed the silhouettes and
materials. The models use approximate heights, bays and setbacks. No photographs are bundled.

- Central Park West, from south to north. The Century (way 265343858), Majestic (269247841),
  San Remo (269293207) and El Dorado (270879564) use separate podiums and paired crowns.
  See the [West Side historic district report](https://architecturaltrust.org/wp-content/uploads/2013/06/Report2_LPC_UWS_CPW.pdf),
  [San Remo designation report](https://s-media.nyc.gov/agencies/lpc/lp/1519.pdf) and
  [Skyscraper Museum timeline](https://www.skyscraper.org/sky-marks-landmarks/timeline/).
  The full profiles take precedence over a single extrusion. In particular, The Century uses a
  roughly [91 m top](https://en.wikipedia.org/wiki/The_Century_%28building%29) and El Dorado
  reaches [119 m with its crown](https://en.wikipedia.org/wiki/The_El_Dorado).
- Midtown. Match the finishes across the parts of the five towers in `midtownFinish`.
  [RAMSA's Central Park South tour](https://www.ramsa.com/pdf/OHNY%20Open%20Weekend%202020%2C%20RAMSA%20CPS%20Walking%20Tour.pdf)
  informed 220 Central Park South. See also the [Central Park Tower architects](https://www.smithgill.com/news/arch_mag_6_dec_22/).
- Inside the park. The [Swedish Cottage](https://cityparksfoundation.org/swedish-cottage-marionette-theatre/)
  (way 278363049) and [Tavern on the Green](https://www.centralparknyc.org/locations/tavern-on-the-green)
  (ways 265347579 and 362647331) use separate materials and roof treatments.
