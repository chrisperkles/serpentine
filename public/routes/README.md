# Route presets

Baked by `node scripts/bake-routes.mjs [id|--all]` from BRouter (OSM routing, `fastbike` unless noted). Elevation comes from BRouter's SRTM data; `hm` is BRouter's filtered ascent. `category` is `climb | rolling | flat | city`; climbs are trimmed at their highest point, loops end exactly at their start.

| id | name | category | km | hm | loop | source notes |
| --- | --- | --- | ---: | ---: | --- | --- |
| grossglockner | Großglockner Hochalpenstraße | climb | 26.81 | 1860 | no | one via point. Fusch to the Hochtor: rides through the Mittertörl and Hochtor tunnels and turns at the viewpoint past the south portal (the BRouter line stopped inside the Hochtor tunnel) |
| gaisberg | Gaisberg | climb | 10.03 | 704 | no | |
| kitzbueheler-horn | Kitzbüheler Horn | climb | 10.13 | 936 | no | Kitzbühel up the Panoramastraße to the Alpenhaus (the BRouter line turned off 680 m below it onto a track and the Karstweg footpath; the paved road on to the Alpenhaus is added from OSM) |
| alpe-dhuez | Alpe d'Huez | climb | 14.70 | 1135 | no | |
| stelvio | Passo dello Stelvio | climb | 25.32 | 1855 | no | |
| ventoux | Mont Ventoux (Bédoin) | climb | 21.22 | 1589 | no | |
| wachau | Wachau | flat | 38.94 | 71 | no | Melk, Danube bridge to Emmersdorf, B3 on the north bank via Spitz, Weißenkirchen (B3 climbs inland over Wösendorf/Joching hill) and Dürnstein, to Krems |
| neusiedler-see | Neusiedler See | flat | 25.75 | 4 | no | `trekking` profile. Weiden am See, Podersdorf, Illmitz, Apetlon on lakeside and Seewinkel cycle paths |
| wolfgangsee | Wolfgangsee | rolling | 18.22 | 104 | no | St. Gilgen, B158 to Strobl, then the east shore to St. Wolfgang. No road link back along the north shore, so one-way |
| formentor | Cap de Formentor | rolling | 19.40 | 556 | no | Port de Pollença to the lighthouse on Ma-2210 (Mirador es Colomer at ~5.4 km); the hairpin at the very end is the lighthouse turnaround |
| sa-calobra | Sa Calobra | climb | 9.69 | 686 | no | Port road end to the Ma-2141/Ma-10 junction at Coll dels Reis; includes the "knot" (an `underpasses` entry), and a false ramp at 2.7 km is a `cuts` span |
| central-park | Central Park Loop | city | 9.89 | 55 | yes | Counter-clockwise: East Drive north, around Harlem Meer, West Drive south, Center Drive east. Start at 72nd St / East Drive |
| sydney | Sydney Coast & Park | city | 17.66 | 228 | yes | Bondi Beach, Tamarama, Bronte, Clovelly, Coogee, Randwick, through Centennial Park, Oxford St back to Bondi. Roads only, no steps |
| vienna-ring | Wiener Ringstraße | city | 5.88 | 16 | yes | Clockwise from Stubenring over Parkring, Kärntner Ring, Opernring, Burgring, Universitätsring, Schottenring and Franz-Josefs-Kai |
| banff | Banff & Lake Minnewanka | rolling | 28.6 | 255 | yes | From Buffalo Street up Banff Avenue straight at Cascade Mountain, under the Trans-Canada, Lake Minnewanka Scenic Drive clockwise (Bankhead, the lake, the dam, Two Jack Lake), back under the highway, Tunnel Mountain Road past the hoodoos, Wolf Street and Beaver Street back to the start. About 2 km of Banff Avenue / Lake Minnewanka Road around the interchange are ridden in both directions |
| london | London Parks & Thames | city | 24.31 | 45 | yes | Rides on the left. The Mall, Constitution Hill, Hyde Park's carriage drives, Baker Street, Regent's Park Outer Circle clockwise, Portland Place, Regent Street, Trafalgar Square, Strand, Fleet Street, St Paul's, Tower Hill, over Tower Bridge, Tooley Street, Southwark Street, Stamford Street, over Westminster Bridge, Parliament Square, Horse Guards Road |
| rio | Rio Beaches & Lagoa | city | 19.40 | 115 | yes | Leblon and Ipanema seafront east, Arpoador, Copacabana (Av. Atlântica), Túnel Novo, Botafogo, Rua São Clemente, Humaitá, the Lagoa's east and south shore back to Leblon. `tunnels: [[7305, 7570]]` is the Túnel Novo (OSM ways 14800589/14800593 for the roadway, 964679040 `cycleway`, `tunnel=yes`, layer -1; the route rides the cycleway bore, 265 m). `cuts` `[6300, 8000]` also levels the hill road before and after it, `[11000, 12500]` the São Clemente/Humaitá roofs and `[17800, 19368]` the Leblon towers; the terrain under all of it is the bare-earth DEM from `scripts/dem-bare-earth.py` (see `research/rio/sources.md`) |

Notes: the six climbs and their numbers were not re-fetched, only `category`/`loop` were added. `bake-routes.mjs` keeps `tunnels`, `cuts`, `underpasses` and `leadIn` of an existing file when it re-bakes a route (their metres refer to the old line: check them after a re-bake). Do not put via points on side streets or footways next to the road; BRouter turns them into out-and-back spurs.

Hand-added fields (not from the bake): `underpasses` lists where the road passes under itself, as `[lon, lat]` near the crossing, the clearance and the bridge model. The earlier pass goes under: the route finds the crossing, drops the lower pass, and builds a short underpass with the model as its bore (`route.ts`, `Tunnel.ts`). `cuts` are spans in metres where the DEM is the rock above a road cutting rather than the road; the profile takes its lower hull there, as it does across every tunnel.

Bridges: `node scripts/bake-bridges.mjs <id>` writes `public/bridges/<id>.json`, the OSM `bridge=*` ways (roads, paths, railways) within 90 m of the route. At load the route finds the stretches it rides over a bridge (the deck gets its own profile, the terrain keeps its shape under it) and the bridges that cross over it (a deck is drawn above the road). A route without that file has no bridges. Corrections per route go in `public/scenes/<id>.json` (`bridges`, `overpasses`, `bridgesAuto`): see `docs/bridges.md`.
