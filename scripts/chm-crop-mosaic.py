# python scripts/chm-crop-mosaic.py <route json> <epsg> <out.tif>: crops Meta/WRI 1 m CHM tiles to the route bbox, mosaicking all quadkey tiles into one UTM grid
import mercantile, rasterio, numpy as np, sys, json
from rasterio.windows import from_bounds
from rasterio.warp import transform_bounds, calculate_default_transform, reproject, Resampling
from rasterio.transform import from_origin
from pyproj import Transformer
rj, epsg, out = sys.argv[1:4]
c = json.load(open(rj))['coords']
W = min(p[0] for p in c) - 0.01; E = max(p[0] for p in c) + 0.01; S = min(p[1] for p in c) - 0.007; N = max(p[1] for p in c) + 0.007
dst = f'EPSG:{epsg}'
x0, y0, x1, y1 = transform_bounds('EPSG:4326', dst, W, S, E, N)
x0, y0 = np.floor(x0), np.floor(y0); x1, y1 = np.ceil(x1), np.ceil(y1)
T = from_origin(x0, y1, 1.0, 1.0); w, h = int(x1 - x0), int(y1 - y0)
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
        part = np.zeros((h, w), np.uint8)
        reproject(a, part, src_transform=tr, src_crs=src.crs, dst_transform=T, dst_crs=dst, resampling=Resampling.nearest)
        o = np.maximum(o, part)
        print(qk, a.shape, a.max(), round(float((a > 0).mean()), 2), 'cover in mosaic', round(float((part > 0).mean()), 3))
with rasterio.open(out, 'w', driver='GTiff', height=h, width=w, count=1, dtype='uint8', crs=dst, transform=T, compress='deflate') as f: f.write(o, 1)
print('wrote', out, o.shape, 'canopy>=3m', round(float((o >= 3).mean()), 3))
