"""Crop the Meta/WRI v2 canopy height tiles for a route box and warp to one UTM grid at 1 m, mosaicking all quadkey tiles
(the zoom-10 tiles are ~175 MB each; only the window is read over HTTP).
  python -I scripts/chm-mosaic.py public/routes/<id>.json <utm epsg> research/<id>/data/<id>_chm_v2_1m.tif [margin_deg]
Then: python -I scripts/bake-trees.py <id> <that tif> - --conifer 0.9 --corridor 350"""
import mercantile, rasterio, numpy as np, sys, json
from rasterio.windows import from_bounds
from rasterio.warp import transform_bounds, reproject, Resampling
from rasterio.transform import from_origin
route, epsg, out = sys.argv[1:4]
m = float(sys.argv[4]) if len(sys.argv) > 4 else 0.01
c = json.load(open(route))['coords']
W = min(p[0] for p in c) - m; E = max(p[0] for p in c) + m; S = min(p[1] for p in c) - m * 0.7; N = max(p[1] for p in c) + m * 0.7
dst = f'EPSG:{epsg}'
x0, y0, x1, y1 = transform_bounds('EPSG:4326', dst, W, S, E, N)
x0, y0 = np.floor(x0), np.floor(y0); x1, y1 = np.ceil(x1), np.ceil(y1)
w, h = int(x1 - x0), int(y1 - y0)
T = from_origin(x0, y1, 1.0, 1.0)
o = np.zeros((h, w), np.uint8)
for t in mercantile.tiles(W, S, E, N, 10):
    qk = mercantile.quadkey(t)
    url = f'/vsicurl/https://dataforgood-fb-data.s3.amazonaws.com/forests/v2/global/dinov3_global_chm_v2_ml3/chm/{qk}.tif'
    with rasterio.Env(GDAL_HTTP_USERAGENT='serpentine-bake/0.1 (personal indoor cycling app)'), rasterio.open(url) as src:
        b = transform_bounds('EPSG:4326', src.crs, W, S, E, N)
        tb = src.bounds
        b = (max(b[0], tb.left), max(b[1], tb.bottom), min(b[2], tb.right), min(b[3], tb.top))
        win = from_bounds(*b, src.transform).round_offsets().round_lengths()
        a = src.read(1, window=win); tr = src.window_transform(win)
        tmp = np.zeros((h, w), np.uint8)
        reproject(a, tmp, src_transform=tr, src_crs=src.crs, dst_transform=T, dst_crs=dst, resampling=Resampling.nearest)
        o = np.maximum(o, tmp)
        print(qk, a.shape, int(a.max()), round(float((a > 0).mean()), 2))
with rasterio.open(out, 'w', driver='GTiff', height=h, width=w, count=1, dtype='uint8', crs=dst, transform=T, compress='deflate') as f: f.write(o, 1)
print('wrote', out, o.shape, 'canopy share', round(float((o > 0).mean()), 2))
