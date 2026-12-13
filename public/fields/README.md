# Austrian field data

© [OpenStreetMap contributors](https://www.openstreetmap.org/copyright), available under the
[Open Database License 1.0](https://opendatacommons.org/licenses/odbl/1-0/).
Source is the [Geofabrik Austria extract](https://download.geofabrik.de/europe/austria/)
`austria-261212.osm.pbf`, MD5 `2ef5e9d0b5c6609f1a1fbeacc6978331`.

Run `python scripts/bake-fields.py austria-261212.osm.pbf` from the repository root with
osmium 4.4 and shapely 2.2. The JSON files are derived databases under the same licence.

The bake uses ways near the route. Each land polygon records whether it is residential and
a flat list of longitude/latitude pairs. Each row gives the planting type and two endpoints
in longitude/latitude. Types in order from zero are vineyard, orchard, reeds, hedge and tree row.
Hedges and tree rows follow mapped lines. Other rows use estimated spacing and the long
axis of the mapped parcel. Coverage excludes unmapped plantings and multipolygon relations.
