"""Crop and mosaic the Meta/WRI canopy height v2 tiles (1 m, quadkey zoom 10) around a route into one UTM GeoTIFF
for bake-trees.py. Several tiles are warped onto one shared grid (the earlier single-tile version dropped all but one).
  python scripts/chm-crop.py <route id> <epsg> <out.tif> [--margin-lon 0.01] [--margin-lat 0.007]
"""
import json, sys
import mercantile, numpy as np, rasterio
from rasterio.windows import from_bounds
from rasterio.warp import transform_bounds, calculate_default_transform, reproject, Resampling

rid, epsg, out = sys.argv[1:4]
ml = float(sys.argv[sys.argv.index('--margin-lon') + 1]) if '--margin-lon' in sys.argv else 0.01
mt = float(sys.argv[sys.argv.index('--margin-lat') + 1]) if '--margin-lat' in sys.argv else 0.007
c = json.load(open(f'public/routes/{rid}.json'))['coords']
W = min(p[0] for p in c) - ml; E = max(p[0] for p in c) + ml; S = min(p[1] for p in c) - mt; N = max(p[1] for p in c) + mt
dst = f'EPSG:{epsg}'
ub = transform_bounds('EPSG:4326', dst, W, S, E, N)
left, bottom = np.floor(ub[0]), np.floor(ub[1])
w, h = int(np.ceil(ub[2] - left)), int(np.ceil(ub[3] - bottom))
T = rasterio.transform.from_origin(left, bottom + h, 1.0, 1.0)
o = np.zeros((h, w), np.uint8)
for t in mercantile.tiles(W, S, E, N, 10):
    qk = mercantile.quadkey(t)
    url = f'/vsicurl/https://dataforgood-fb-data.s3.amazonaws.com/forests/v2/global/dinov3_global_chm_v2_ml3/chm/{qk}.tif'
    with rasterio.open(url) as src:
        b = transform_bounds('EPSG:4326', src.crs, W, S, E, N)
        tb = src.bounds
        b = (max(b[0], tb.left), max(b[1], tb.bottom), min(b[2], tb.right), min(b[3], tb.top))
        if b[0] >= b[2] or b[1] >= b[3]: continue
        win = from_bounds(*b, src.transform).round_offsets().round_lengths()
        a = src.read(1, window=win); tr = src.window_transform(win)
        print(rid, qk, a.shape, a.max(), round(float((a > 0).mean()), 2), src.nodata, src.crs)
        part = np.zeros((h, w), np.uint8)
        reproject(a, part, src_transform=tr, src_crs=src.crs, dst_transform=T, dst_crs=dst, resampling=Resampling.nearest)
        o = np.maximum(o, part)
with rasterio.open(out, 'w', driver='GTiff', height=h, width=w, count=1, dtype='uint8', crs=dst, transform=T, compress='deflate') as f: f.write(o, 1)
print('wrote', out, o.shape, 'canopy share', round(float((o >= 3).mean()), 3))
