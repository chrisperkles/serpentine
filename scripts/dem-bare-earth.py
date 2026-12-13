"""A bare-earth DEM for a city whose 30 m global tiles carry roofs and voids (Rio de Janeiro), as a GeoTIFF for bake-dem.py.

  python scripts/dem-bare-earth.py <route id> <chm.tif> <out.tif> [--margin 0.03,0.025] [--west 0.075] [--building 1.3] [--canopy 0.6]
  python scripts/bake-dem.py <route id> <out.tif> --zoom 15 --margin 3000

Why: the AWS terrain tiles (Terrarium) hold SRTM-class heights with whole 1 km squares of one constant value where the
data had voids (the Lagoa read 85, 38 and 97 m, the sea off Copacabana +4 m) and the roofs of 30 to 100 m towers; a flat
beach road climbed 20 m over them. Copernicus GLO-30 (open, hydro-flattened: water is exactly 0) is the base. It is still
a surface model, so the OSM building heights and the canopy height model, smoothed to its 30 m footprint, are taken off
it (what FABDEM does with a learned model). Land never drops below 3 m (the real promenades stand 3 to 4 m up): the terrain shader paints ground under about
1.6 m as water and the road is flattened into the ground, so a road at 0 to 1 m made the beach avenues wet. GLO-30 also marks the beach and the beach
avenues as water (they read 0 to 1 m), so land is GLO land plus every OSM beach polygon plus 14 m around each non-bridge road; beaches then rise from the
water line at 4.5 % to the promenade and other shores at 28 %, so the sea, the lagoon and the sand have a shore instead of a 3 m step. The named peaks are
set to their surveyed heights (a 30 m model rounds a granite dome off by 20 to 70 m): a gaussian of 70 m. Water deepens from the shore at 3 % to -1.5 m. Output: EPSG:3857, aligned to the zoom 15 tile grid.
"""
import json, math, sys
import numpy as np
import rasterio
from pyproj import Transformer
from rasterio.features import rasterize
from rasterio.transform import Affine, from_bounds
from rasterio.warp import Resampling, reproject
from rasterio.windows import from_bounds as win_bounds
from scipy import ndimage

rid, chm_path, out = sys.argv[1:4]
arg = lambda k, d: float(sys.argv[sys.argv.index(k) + 1]) if k in sys.argv else d
ml, mt = (float(v) for v in sys.argv[sys.argv.index('--margin') + 1].split(',')) if '--margin' in sys.argv else (0.03, 0.025)
KB, KC = arg('--building', 1.3), arg('--canopy', 0.6)
FLOOR = arg('--floor', 3.0)
Z = 15
R = 6378137.0
M = math.pi * R
c = json.load(open(f'public/routes/{rid}.json'))['coords']
W_, E_ = min(p[0] for p in c) - arg('--west', ml), max(p[0] for p in c) + ml
S_, N_ = min(p[1] for p in c) - mt, max(p[1] for p in c) + mt
n = 2 ** Z
tx = lambda lon: int((lon + 180) / 360 * n)
ty = lambda lat: int((1 - math.asinh(math.tan(math.radians(lat))) / math.pi) / 2 * n)
x0, x1, y0, y1 = tx(W_), tx(E_), ty(N_), ty(S_)
Wp, Hp = (x1 - x0 + 1) * 256, (y1 - y0 + 1) * 256
mx0, mx1 = x0 / n * 2 * M - M, (x1 + 1) / n * 2 * M - M
my1, my0 = M - y0 / n * 2 * M, M - (y1 + 1) / n * 2 * M
T = from_bounds(mx0, my0, mx1, my1, Wp, Hp)
px = (mx1 - mx0) / Wp
to_ll = Transformer.from_crs('EPSG:3857', 'EPSG:4326', always_xy=True)
lon0, lat0 = to_ll.transform(mx0, my0)
lon1, lat1 = to_ll.transform(mx1, my1)

# Copernicus GLO-30 tile (1 degree), COG on the open AWS bucket (Copernicus licence: free, attribution)
la, lo = math.floor((lat0 + lat1) / 2), math.floor((lon0 + lon1) / 2)
tile_name = f"Copernicus_DSM_COG_10_{'S' if la < 0 else 'N'}{abs(la):02d}_00_{'W' if lo < 0 else 'E'}{abs(lo):03d}_00_DEM"
with rasterio.open(f'/vsicurl/https://copernicus-dem-30m.s3.amazonaws.com/{tile_name}/{tile_name}.tif') as s:
    win = win_bounds(lon0 - 0.002, lat0 - 0.002, lon1 + 0.002, lat1 + 0.002, s.transform).round_offsets().round_lengths()
    a = s.read(1, window=win).astype(np.float32)
    gt = s.window_transform(win)
dsm = np.zeros((Hp, Wp), np.float32)
reproject(a, dsm, src_transform=gt, src_crs='EPSG:4326', dst_transform=T, dst_crs='EPSG:3857', resampling=Resampling.cubic)
wmask = np.zeros((Hp, Wp), np.float32)
reproject((a <= 0.05).astype(np.float32), wmask, src_transform=gt, src_crs='EPSG:4326', dst_transform=T, dst_crs='EPSG:3857', resampling=Resampling.bilinear)

# building heights from the baked OSM (parts and buildings; tagged height, levels * 3 m, else a default)
tr = Transformer.from_crs('EPSG:4326', 'EPSG:3857', always_xy=True)
def ring(g):
    xs, ys = tr.transform([p['lon'] for p in g], [p['lat'] for p in g])
    return list(zip(xs, ys))
def height(t):
    for k, f in (('height', lambda v: float(str(v).replace('m', '').strip())), ('building:levels', lambda v: float(v) * 3 + 1)):
        try:
            if t.get(k): return f(t[k])
        except ValueError:
            pass
    return 9.0 if t.get('building:part') else 12.0
shapes = []
for e in json.load(open(f'public/osm/{rid}.json')):
    t = e.get('tags', {})
    if not (t.get('building') or t.get('building:part')) or t.get('min_height'): continue
    h = height(t)
    polys = []
    if e['type'] == 'way' and len(e.get('geometry', [])) >= 4: polys = [ring(e['geometry'])]
    elif e['type'] == 'relation': polys = [ring(m['geometry']) for m in e.get('members', []) if m.get('role') == 'outer' and len(m.get('geometry') or []) >= 4]
    shapes += [({'type': 'Polygon', 'coordinates': [r]}, h) for r in polys]
shapes.sort(key=lambda s: s[1])  # the taller one wins where they overlap
hb = rasterize(shapes, out_shape=(Hp, Wp), transform=T, fill=0, dtype='float32')
sig = 14.0 / px
bs = ndimage.gaussian_filter(hb, sig)
with rasterio.open(chm_path) as ch:
    cc = np.zeros((Hp, Wp), np.float32)
    reproject(rasterio.band(ch, 1), cc, dst_transform=T, dst_crs='EPSG:3857', resampling=Resampling.average)
    cov = np.zeros((Hp, Wp), np.float32)
    reproject(np.ones((ch.height, ch.width), np.float32), cov, src_transform=ch.transform, src_crs=ch.crs, dst_transform=T, dst_crs='EPSG:3857', resampling=Resampling.bilinear)
cs = ndimage.gaussian_filter(cc, sig)
# the canopy model ends at the route box; the forested hills beyond it (the west, to Pedra da Gavea) keep a typical crown
cov = ndimage.gaussian_filter(cov, 10)
cs = np.where(cov > 0.5, cs, np.maximum(cs, 13.0 * np.clip((dsm - 30) / 120, 0, 1)))

# land: GLO land, every OSM beach polygon, and a strip around each road that is not on a bridge or in a tunnel
from shapely.geometry import LineString, mapping
from shapely.ops import unary_union
def area_rings(e):
    if e['type'] == 'way' and len(e.get('geometry', [])) >= 4: return [ring(e['geometry'])]
    if e['type'] == 'relation': return [ring(m['geometry']) for m in e.get('members', []) if m.get('role') == 'outer' and len(m.get('geometry') or []) >= 4]
    return []
osm = json.load(open(f'public/osm/{rid}.json'))
beach_shapes, road_lines, peaks = [], [], []
for e in osm:
    t = e.get('tags', {})
    if t.get('natural') in ('beach', 'sand'):
        beach_shapes += [({'type': 'Polygon', 'coordinates': [r]}, 1) for r in area_rings(e)]
    elif t.get('highway') in ('motorway', 'trunk', 'primary', 'secondary', 'tertiary', 'residential', 'unclassified', 'living_street', 'service', 'cycleway', 'pedestrian', 'primary_link', 'secondary_link', 'tertiary_link', 'trunk_link') \
            and e['type'] == 'way' and len(e.get('geometry', [])) >= 2 and not t.get('bridge') and not t.get('tunnel'):
        road_lines.append(LineString(ring(e['geometry'])))
    elif e['type'] == 'node' and t.get('natural') == 'peak' and t.get('ele'):
        try: peaks.append((e['lon'], e['lat'], float(str(t['ele']).replace(',', '.')), t.get('name', '')))
        except ValueError: pass
# surveyed summits that OSM does not carry or has a little low (Pedra da Gavea lies outside the OSM box; Sugarloaf is 396 m)
peaks = [p for p in peaks if p[3] not in ('Pão de Açúcar',)] + [(-43.2847, -22.9930, 842.0, 'Pedra da Gávea'), (-43.1566, -22.9495, 396.0, 'Pão de Açúcar')]
beach = rasterize(beach_shapes, out_shape=(Hp, Wp), transform=T, fill=0, dtype='uint8') > 0 if beach_shapes else np.zeros((Hp, Wp), bool)
roads = rasterize([(mapping(unary_union(road_lines).buffer(14.0)), 1)], out_shape=(Hp, Wp), transform=T, fill=0, dtype='uint8') > 0
roads &= dsm < 120  # nothing to do on the hill roads, and the strip must not turn a water cell far from the shore into land

land = (wmask < 0.5) | beach | roads
dtm = dsm - KB * bs - KC * cs
# what the building and canopy models missed (towers without a height, blocks the footprint of which OSM lacks) are bumps
# narrower than 120 m; a morphological opening takes those off the plain and leaves every hill alone
wd0 = ndimage.distance_transform_edt(land) * px
opened = ndimage.grey_opening(dtm, size=(25, 25))
dtm = np.where((wd0 < 2200) & (dtm < 80), np.minimum(dtm, opened + 1.0), dtm)
dtm = np.maximum(dtm, FLOOR)
# a shore: the ground climbs from the water line (0.3 m) at 4.5 % over a beach, at 28 % elsewhere; the roads keep their level
dist = ndimage.distance_transform_edt(land) * px
rise = np.where(beach, 0.045, 0.28)
# (hills and rock heads that stand at a shore, Sugarloaf, Arpoador, keep their own height: the ramp only levels flat ground)
flat = 1.0 - np.clip((dtm - 6.0) / 14.0, 0, 1)
dtm = np.where(roads & ~beach, dtm, np.minimum(dtm, 0.3 + rise * dist + 1000.0 * (1.0 - flat)))
# the sand tops out at 2.6 m, a step under the promenade and the streets (3 m): the terrain shader reads low flat ground as sand
dtm = np.where(beach & ~roads, np.minimum(dtm, 2.6), dtm)
# roads on the coastal plain (within 1.5 km of water) stand at most 6 m up: the streets there are as flat as the beach avenues, and what is left
# above that in a 30 m surface model is towers and hill shoulders the building and canopy models missed (the route start read 9 m)
dwater = ndimage.distance_transform_edt(land) * px
dtm = np.where(roads & ~beach & (dwater < 1500), np.minimum(dtm, 6.0), dtm)
# the sea and the lagoon deepen from the shore, 3 % to 1.5 m: the terrain shader reads that as depth (shallow green, surf lines) and
# the open-sea plane (y = -2) stays below it. Beyond 1.5 m the water is flat.
dsea = ndimage.distance_transform_edt(~land) * px
dtm = np.where(land, dtm, -np.minimum(1.5, 0.03 * dsea))
# named summits to their surveyed height
yy, xx = np.mgrid[0:Hp, 0:Wp]
for lon, lat, ele, name in peaks:
    if ele < 150: continue
    X, Y = tr.transform(lon, lat)
    col, row = ~T * (X, Y)
    col, row = int(col), int(row)
    if not (0 <= col < Wp and 0 <= row < Hp): continue
    # the mapped point can sit on a shoulder: raise the highest cell within 250 m (400 m for the big rock of Gavea)
    r = int((400 if ele > 700 else 250) / px)
    r0, c0 = max(0, row - r), max(0, col - r)
    win = dtm[r0:row + r + 1, c0:col + r + 1]
    k = np.unravel_index(np.argmax(win), win.shape)
    row, col, cur = r0 + k[0], c0 + k[1], float(win.max())
    if ele - cur > 3:
        g = np.exp(-(((xx - col) ** 2 + (yy - row) ** 2) * px * px) / (2 * 70.0 ** 2))
        dtm = dtm + (ele - cur) * g.astype(np.float32)
        print(f'  peak {name}: {cur:.0f} -> {ele:.0f}')
dtm = dtm.astype(np.float32)
print(f'{tile_name}: grid {Wp}x{Hp} at {px:.2f} m, {len(shapes)} building shapes, water {100 * (~land).mean():.0f} %, '
      f'dsm {dsm.min():.0f}..{dsm.max():.0f}, bare {dtm.min():.0f}..{dtm.max():.0f}')
with rasterio.open(out, 'w', driver='GTiff', height=Hp, width=Wp, count=1, dtype='float32', crs='EPSG:3857', transform=T, compress='deflate') as f:
    f.write(dtm, 1)
