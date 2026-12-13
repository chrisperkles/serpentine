"""Bake the planting rows near Austria's lowland routes from a Geofabrik OSM extract.
Run python scripts/bake-fields.py austria.osm.pbf with osmium and shapely installed.
Field boundaries come from OSM. Row directions and spacing are estimates.
"""
import json
import math
import sys
from pathlib import Path

import osmium as osm
from shapely import LineString, Polygon, get_parts, intersection, prepare
from shapely.affinity import rotate

public = Path(__file__).resolve().parents[1] / 'public'
routes = ['wachau', 'neusiedler-see', 'wolfgangsee']
spacing = {'vineyard': 2.65, 'orchard': 6, 'wetland': 3.4}
plants = list(spacing) + ['hedge', 'tree_row']


def extract(path):
    result = {key: [] for key in routes}
    tags = [('landuse', k) for k in ('vineyard', 'orchard', 'residential', 'meadow', 'farmland')]
    tags.extend([('natural', 'wetland'), ('natural', 'tree_row'), ('barrier', 'hedge')])
    ways = (osm.FileProcessor(path).with_locations('flex_mem')
            .with_filter(osm.filter.EntityFilter(osm.osm.WAY))
            .with_filter(osm.filter.TagFilter(*tags)))
    for way in ways:
        if len(way.nodes) < 2 or not way.nodes[0].location.valid():
            continue
        x, y = way.nodes[0].lon, way.nodes[0].lat
        if 15.30 < x < 15.63 and 48.20 < y < 48.43:
            key = 'wachau'
        elif 16.77 < x < 16.9 and 47.72 < y < 47.95:
            key = 'neusiedler-see'
        elif 13.33 < x < 13.51 and 47.69 < y < 47.8:
            key = 'wolfgangsee'
        else:
            continue
        kind = way.tags.get('landuse') or way.tags.get('natural') or way.tags.get('barrier')
        if kind == 'wetland' and way.tags.get('wetland') not in ('reedbed', 'marsh'):
            continue
        if key == 'wolfgangsee' and kind not in plants:
            continue
        result[key].append((kind, way.id, [(n.lon, n.lat) for n in way.nodes if n.location.valid()]))
    return result


def bake(key, features):
    points = json.loads((public / 'routes' / (key + '.json')).read_text())['coords']
    lon, lat = points[0][:2]
    dx = 111320 * math.cos(math.radians(lat))

    def local(p):
        return ((p[0] - lon) * dx, (p[1] - lat) * 111320)

    def degrees(p):
        return [round(lon + p[0] / dx, 6), round(lat + p[1] / 111320, 6)]

    line = LineString(list(map(local, points))).simplify(0.65)
    zone = line.buffer(110).difference(line.buffer(5.5))
    prepare(zone)
    rows, land = [], []

    def emit(kind, geom):
        for part in get_parts(geom):
            if part.geom_type != 'LineString':
                continue
            for a, b in zip(part.coords, list(part.coords)[1:]):
                if math.dist(a, b) > 1:
                    rows.append([plants.index(kind), *degrees(a), *degrees(b)])

    for kind, _, coords in features:
        if len(coords) < 2:
            continue
        path = LineString(list(map(local, coords)))
        if kind in ('hedge', 'tree_row'):
            emit(kind, intersection(path, zone))
            continue
        if not path.is_closed or len(coords) < 4:
            continue
        parcel = Polygon(path).buffer(0)
        if not zone.intersects(parcel):
            continue
        if kind in ('residential', 'farmland', 'meadow', 'orchard', 'vineyard') and key != 'wolfgangsee':
            for poly in get_parts(parcel.simplify(1.0)):
                land.append([kind == 'residential', [n for p in list(poly.exterior.coords)[:-1] for n in degrees(p)]])
        if kind not in spacing:
            continue
        corners = list(parcel.minimum_rotated_rectangle.exterior.coords)
        a, b = max(zip(corners, corners[1:]), key=lambda edge: math.dist(*edge))
        angle = math.atan2(b[1] - a[1], b[0] - a[0])
        crop = intersection(parcel.buffer(-1.25), zone)
        if crop.is_empty:
            continue
        flat = rotate(crop, -angle, (0, 0), use_radians=True)
        left, low, right, high = flat.bounds
        y = low + spacing[kind] / 2
        while y < high:
            scan = intersection(LineString([(left, y), (right, y)]), flat)
            emit(kind, rotate(scan, angle, (0, 0), use_radians=True))
            y += spacing[kind]
    folder = public / 'fields'
    folder.mkdir(exist_ok=True)
    (folder / (key + '.json')).write_text(json.dumps(dict(rows=rows, land=land), separators=(',', ':')) + '\n')
    print(key, len(rows), 'rows', len(land), 'land parcels')


if __name__ == '__main__':
    for name, data in extract(sys.argv[1]).items():
        bake(name, data)
