"""A bare-earth DEM for a city whose 30 m global tiles carry roofs and voids (Rio de Janeiro), as a GeoTIFF for bake-dem.py.

  python scripts/dem-bare-earth.py <route id> <chm.tif> <out.tif> [--margin 0.03,0.025] [--building 1.3] [--canopy 0.6]
  python scripts/bake-dem.py <route id> <out.tif> --zoom 15 --margin 3000

Why: the AWS terrain tiles (Terrarium) hold SRTM-class heights with whole 1 km squares of one constant value where the
data had voids (the Lagoa read 85, 38 and 97 m, the sea off Copacabana +4 m) and the roofs of 30 to 100 m towers; a flat
beach road climbed 20 m over them. Copernicus GLO-30 (open, hydro-flattened: water is exactly 0) is the base. It is still
a surface model, so the OSM building heights and the canopy height model, smoothed to its 30 m footprint, are taken off
it (what FABDEM does with a learned model). Land never drops below 3 m (the real promenades stand 3 to 4 m up): the terrain shader paints ground under about
1.6 m as water and the road is flattened into the ground, so a road at 0 to 1 m made the beach avenues wet. Output: EPSG:3857, aligned to the zoom 15 tile grid.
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
W_, E_ = min(p[0] for p in c) - ml, max(p[0] for p in c) + ml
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
name = f"Copernicus_DSM_COG_10_{'S' if la < 0 else 'N'}{abs(la):02d}_00_{'W' if lo < 0 else 'E'}{abs(lo):03d}_00_DEM"
with rasterio.open(f'/vsicurl/https://copernicus-dem-30m.s3.amazonaws.com/{name}/{name}.tif') as s:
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
cs = ndimage.gaussian_filter(cc, sig)

land = wmask < 0.5
dtm = dsm - KB * bs - KC * cs
dtm = np.where(land, np.maximum(dtm, FLOOR), 0.0).astype(np.float32)
print(f'{name}: grid {Wp}x{Hp} at {px:.2f} m, {len(shapes)} building shapes, water {100 * (~land).mean():.0f} %, '
      f'dsm {dsm.min():.0f}..{dsm.max():.0f}, bare {dtm.min():.0f}..{dtm.max():.0f}')
with rasterio.open(out, 'w', driver='GTiff', height=Hp, width=Wp, count=1, dtype='float32', crs='EPSG:3857', transform=T, compress='deflate') as f:
    f.write(dtm, 1)
