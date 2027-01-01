#!/usr/bin/env python3
"""Mirror every remote map tile the world needs into public/, so Serpentine runs without a network.

  .venv/bin/python scripts/bake-offline.py plan  [route-id ...|--all]    work out which tiles each route needs, fetch the DEM
  .venv/bin/python scripts/bake-offline.py fetch [route-id ...|--all]    download the imagery for those plans
  .venv/bin/python scripts/bake-offline.py index                         rebuild public/imagery/<source>/index.json
  .venv/bin/python scripts/bake-offline.py status                        sizes and counts

Setup once:  python3 -m venv .venv && .venv/bin/pip install rasterio pyproj numpy pillow requests

Why a planner: the terrain is a quadtree (src/engine/Terrain.ts). Which tiles it asks for depends only on where the
camera is, so the request set is a pure function of the route. `plan` replays Terrain.visit() along each route,
using the real DEM heights for the node bounds, and a deliberately generous camera (the high preset's detail, the
hysteresis factor, the camera anywhere within +-TOL m of the road height). Over-fetching costs disk; a miss costs a
grey tile in the middle of a ride. scripts/verify-offline.mjs replays a ride with the network cut and lists misses.

Layout. Everything this script writes is under public/offline/ (served by Vite, ignored by git, and left out of the
Mac app build by scripts/release-app.sh); the committed, hand-baked public/dem/ is only read, and wins over the mirror:
  public/offline/dem/<z>/<x>/<y>.png               Terrarium heights from AWS, for every tile the plans need
  public/offline/dem/index.json                    which of those exist (src/geo/elevation.ts asks it before AWS)
  public/offline/imagery/<source>/<z>/<x>/<y>.jpg  aerial photo tiles, one folder per dataset
  public/offline/imagery/<source>/index.json       tiles held (and tiles the source has nothing for), as per-zoom row ranges
  public/offline/imagery/sources.json, README.md   datasets, licences, attribution
  public/offline/plans/<route>.json                the planner's output (nodes by zoom, source chain)
"""
import argparse
import json
import math
import os
import sys
import threading
import time
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

import numpy as np
import requests

ROOT = Path(__file__).resolve().parent.parent
PUB = ROOT / 'public'
OFFLINE = PUB / 'offline'
BAKED_DEM = PUB / 'dem'  # committed lidar and national DEM tiles (bake-dem.py): read only here
DEM_DIR = OFFLINE / 'dem'
IMG_DIR = OFFLINE / 'imagery'
PLAN_DIR = OFFLINE / 'plans'
WORKERS = int(os.environ.get('BAKE_WORKERS', '20'))  # parallel tile requests; one ride keeps ~14 tiles x 4 in flight
UA = 'serpentine-offline-bake/1.0 (personal offline map mirror)'

EARTH = 6378137.0
M = math.pi * EARTH
DEM_MAX_Z = 15
# mirrors src/engine/Terrain.ts
ROOT_Z, MAX_Z, FINE_Z, ROOT_MARGIN, IMG_MAX_Z = 8, 18, 19, 45000.0, 19
# Terrain detail per quality tier (Engine.ts QUALITY): a tile splits when the camera is nearer than size * detail.
# The plan covers one tier (default balanced: a trainer PC) times the engine's 1.12 hysteresis on a node that has
# children; a ride at a higher tier asks for finer tiles than the plan holds and, offline, shows coarser ones.
QUALITY_DETAIL = {'low': 1.8, 'medium': 2.4, 'high': 3.0}
HYSTERESIS = 1.25  # the engine's 1.12 plus slack: a ride's quadtree is not the same at every visit to a spot
DETAIL = QUALITY_DETAIL['medium'] * HYSTERESIS
TOL_Y = 15.0  # camera height may differ from the route's profile by this much (m) without changing the plan
CAM_STEP = 10.0  # m between camera samples along the route

# ---------------------------------------------------------------------------------------------------------------------
# imagery sources: mirrored in src/geo/imagery.ts (ids, zoom limits, bounds). `chain` below picks them per route.

S2 = 'tiles.maps.eox.at/wmts/1.0.0/s2cloudless_3857/default/g'
SOURCES = {
    'basemap-at': dict(max=19, bounds=(9.4, 46.3, 17.2, 49.1),
                       url='https://mapsneu.wien.gv.at/basemap/bmaporthofoto30cm/normal/google3857/{z}/{y}/{x}.jpeg'),
    'ign-fr': dict(max=19, bounds=(-5.5, 41.2, 9.8, 51.2),
                   url='https://data.geopf.fr/wmts?SERVICE=WMTS&REQUEST=GetTile&VERSION=1.0.0&LAYER=ORTHOIMAGERY.ORTHOPHOTOS'
                       '&STYLE=normal&FORMAT=image/jpeg&TILEMATRIXSET=PM&TILEMATRIX={z}&TILEROW={y}&TILECOL={x}'),
    'bz-it': dict(max=19, bounds=(10.35, 46.17, 12.52, 47.14),
                  url='https://geoservices.buergernetz.bz.it/mapproxy/wmts/p_bz-Orthoimagery:Aerial-2023-RGB/EPSG_3857/{z}/{x}/{y}.png'),
    'pnoa-es': dict(max=19, bounds=(-18.5, 27.5, 4.6, 44.0),
                    url='https://www.ign.es/wmts/pnoa-ma?request=GetTile&service=WMTS&VERSION=1.0.0&Layer=OI.OrthoimageCoverage'
                        '&Style=default&Format=image/jpeg&TileMatrixSet=GoogleMapsCompatible&TileMatrix={z}&TileRow={y}&TileCol={x}'),
    'nsw-au': dict(max=19, bounds=(140.9, -37.6, 153.7, -28.1),
                   url='https://maps.six.nsw.gov.au/arcgis/rest/services/public/NSW_Imagery/MapServer/tile/{z}/{y}/{x}'),
    # tiled from the COGs on Planetary Computer (see naip_*); coarser than z13 comes from s2-world
    'naip-us': dict(max=19, min=13, bounds=(-125.0, 24.0, -66.5, 49.5), url=None),
    's2-world': dict(max=14, bounds=None, url=f'https://{S2}/{{z}}/{{y}}/{{x}}.jpg'),
}
# route → national source ahead of the worldwide fallback
ROUTE_SOURCE = {
    'grossglockner': 'basemap-at', 'gaisberg': 'basemap-at', 'kitzbueheler-horn': 'basemap-at', 'wachau': 'basemap-at',
    'neusiedler-see': 'basemap-at', 'wolfgangsee': 'basemap-at', 'vienna-ring': 'basemap-at',
    'alpe-dhuez': 'ign-fr', 'ventoux': 'ign-fr', 'stelvio': 'bz-it',
    'formentor': 'pnoa-es', 'sa-calobra': 'pnoa-es',
    'central-park': 'naip-us', 'sydney': 'nsw-au',
}


META = {
    'basemap-at': ('basemap.at Orthofoto', 'Orthofoto © basemap.at (CC BY 4.0)', 'CC BY 4.0'),
    'ign-fr': ('IGN BD ORTHO', 'Orthophotos © IGN (Géoplateforme), Licence Ouverte Etalab 2.0', 'Licence Ouverte 2.0'),
    'bz-it': ('Provincia di Bolzano Orthofoto 2023', 'Orthofoto © Provincia Autonoma di Bolzano - Alto Adige (open data)', 'open data (CC0 per the province)'),
    'pnoa-es': ('PNOA Máxima Actualidad', 'Ortofoto PNOA © Instituto Geográfico Nacional (CC BY 4.0)', 'CC BY 4.0'),
    'nsw-au': ('NSW Imagery', 'Imagery © Department of Customer Service NSW (Spatial Services)', 'copyright NSW; licence unclear, personal use'),
    'naip-us': ('USGS/USDA NAIP', 'NAIP imagery, USDA Farm Service Agency (public domain)', 'public domain'),
    's2-world': ('Sentinel-2 cloudless 2016 (EOX)', 'Sentinel-2 cloudless - https://s2maps.eu by EOX IT Services GmbH (Contains modified Copernicus Sentinel data 2016 & 2017)', 'CC BY-NC-SA 4.0, personal use only'),
}


def chain_for(route_id):
    # a route outside every national dataset (Banff, London, Rio) has the worldwide one only, as in the app
    national = ROUTE_SOURCE.get(route_id)
    return [national, 's2-world'] if national else ['s2-world']


# ---------------------------------------------------------------------------------------------------------------------
# geometry

def lonlat_to_merc(lon, lat):
    return EARTH * math.radians(lon), EARTH * math.log(math.tan(math.pi / 4 + math.radians(lat) / 2))


def tile_bounds(z, x, y):
    s = 2 * M / 2 ** z
    x0, y1 = -M + x * s, M - y * s
    return x0, y1 - s, x0 + s, y1


def merc_to_tile(mx, my, z):
    s = 2 * M / 2 ** z
    return (mx + M) / s, (M - my) / s


def lonlat_to_tile(lon, lat, z):
    return merc_to_tile(*lonlat_to_merc(lon, lat), z)


def tile_lonlat_bounds(z, x, y):
    x0, y0, x1, y1 = tile_bounds(z, x, y)
    f = lambda mx, my: (math.degrees(mx / EARTH), math.degrees(2 * math.atan(math.exp(my / EARTH)) - math.pi / 2))
    (w, s), (e, n) = f(x0, y0), f(x1, y1)
    return w, s, e, n


def walk(coords, out):
    """Every [lon, lat, ele?] triple in a nested route structure (main line, lead-in, turnarounds)."""
    if isinstance(coords, list):
        if coords and isinstance(coords[0], (int, float)) and len(coords) >= 2:
            out.append(coords)
        else:
            for c in coords:
                walk(c, out)
    elif isinstance(coords, dict):
        for v in coords.values():
            walk(v, out)


def load_route(route_id):
    data = json.loads((PUB / 'routes' / f'{route_id}.json').read_text())
    raw = data['coords']
    lon0, lat0 = raw[0][0], raw[0][1]
    mx0, my0 = lonlat_to_merc(lon0, lat0)
    k = math.cos(math.radians(lat0))
    pts = []
    for key in ('coords', 'leadIn', 'turnStart', 'turnEnd'):
        if key in data:
            walk(data[key], pts)
    # main line densified, the rest as given (lead-in and turnarounds are already finely sampled)
    cams = []
    prev = None
    for p in raw:
        mx, my = lonlat_to_merc(p[0], p[1])
        ele = p[2] if len(p) > 2 else 0.0
        if prev is not None:
            seg = math.hypot(mx - prev[0], my - prev[1]) * k
            n = max(1, int(seg / CAM_STEP))
            for i in range(1, n):
                t = i / n
                cams.append((prev[0] + (mx - prev[0]) * t, prev[1] + (my - prev[1]) * t, prev[2] + (ele - prev[2]) * t))
        cams.append((mx, my, ele))
        prev = (mx, my, ele)
    for p in pts:
        mx, my = lonlat_to_merc(p[0], p[1])
        cams.append((mx, my, p[2] if len(p) > 2 else cams[0][2]))
    a = np.array(cams)
    px, pz, py = (a[:, 0] - mx0) * k, -(a[:, 1] - my0) * k, a[:, 2] + 3.0
    return dict(id=route_id, k=k, mx0=mx0, my0=my0, px=px, pz=pz, py=py, lon0=lon0, lat0=lat0)


def load_focus(route_id, r):
    f = PUB / 'scenes' / f'{route_id}.json'
    if not f.exists():
        return []
    out = []
    for d in json.loads(f.read_text()).get('terrainFocus', []):
        mx, my = lonlat_to_merc(d['lon'], d['lat'])
        out.append(dict(x=(mx - r['mx0']) * r['k'], z=-(my - r['my0']) * r['k'], r=d['r'], maxZ=d.get('maxZ', 17), range=d.get('range', 9000)))
    return out


# ---------------------------------------------------------------------------------------------------------------------
# DEM

SESSION = requests.Session()
SESSION.headers['User-Agent'] = UA
SESSION.mount('https://', requests.adapters.HTTPAdapter(pool_connections=16, pool_maxsize=16))
DEM_URL = 'https://s3.amazonaws.com/elevation-tiles-prod/terrarium/{z}/{x}/{y}.png'
_dem_cache = {}
_dem_lock = threading.Lock()
_baked = None
_mirror = None


def _read_index(f):
    return set(json.loads(f.read_text())['tiles']) if f.exists() else set()


def baked_index():
    global _baked
    if _baked is None:
        _baked = _read_index(BAKED_DEM / 'index.json')
    return _baked


def mirror_index():
    global _mirror
    if _mirror is None:
        _mirror = _read_index(DEM_DIR / 'index.json')
    return _mirror


def dem_path(z, x, y):
    key = f'{z}/{x}/{y}'
    return (BAKED_DEM if key in baked_index() else DEM_DIR) / str(z) / str(x) / f'{y}.png'


def http_get(url, tries=5):
    for i in range(tries):
        try:
            r = SESSION.get(url, timeout=60)
            if r.status_code == 200:
                return r.content
            if r.status_code in (404, 400, 403, 204):
                return None
            if r.status_code != 429 and r.status_code < 500:
                return None
        except requests.RequestException:
            pass
        time.sleep(1.5 * (i + 1))
    raise RuntimeError(f'giving up on {url}')


def ensure_dem(z, x, y):
    """Local file path for a DEM tile, fetching it from AWS first when we do not have it."""
    path = dem_path(z, x, y)
    if path.exists():
        if path.is_relative_to(DEM_DIR):
            mirror_index().add(f'{z}/{x}/{y}')
        return path
    body = http_get(DEM_URL.format(z=z, x=x, y=y))
    if body is None:
        return None
    path.parent.mkdir(parents=True, exist_ok=True)
    tmp = path.with_suffix('.tmp')
    tmp.write_bytes(body)
    tmp.rename(path)
    with _dem_lock:
        mirror_index().add(f'{z}/{x}/{y}')
    return path


def dem_array(z, x, y):
    key = (z, x, y)
    with _dem_lock:
        if key in _dem_cache:
            return _dem_cache[key]
    from PIL import Image
    path = ensure_dem(z, x, y)
    if path is None:
        arr = None
    else:
        px = np.asarray(Image.open(path).convert('RGB'), dtype=np.float64)
        arr = px[..., 0] * 256 + px[..., 1] + px[..., 2] / 256 - 32768
        arr[arr < -32767] = np.nan  # "no data" in a fine local tile
        arr[(arr < -450) | (arr > 8900)] = np.nan  # junk over water (elevation.ts sanitize)
    with _dem_lock:
        if len(_dem_cache) > 4000:
            _dem_cache.clear()
        _dem_cache[key] = arr
    return arr


def write_dem_index():
    tiles = sorted(mirror_index(), key=lambda t: tuple(int(v) for v in t.split('/')))
    DEM_DIR.mkdir(parents=True, exist_ok=True)
    tmp = DEM_DIR / 'index.json.tmp'
    tmp.write_text(json.dumps({'tiles': tiles}))
    tmp.rename(DEM_DIR / 'index.json')


def pick_dz(z, x, y):
    """The tile zoom Terrain.load takes heights from: the finest local tile above 15 that covers the node, else min(z, 15)."""
    idx = baked_index()
    for zz in range(min(z, 17), DEM_MAX_Z, -1):
        s = z - zz
        if f'{zz}/{x >> s}/{y >> s}' in idx:
            return zz
    return min(z, DEM_MAX_Z)


def height_range(z, x, y):
    dz = pick_dz(z, x, y)
    s = z - dz
    arr = dem_array(dz, x >> s, y >> s)
    if arr is None:
        return None, dz
    n = 2 ** s
    fx, fy = (x - ((x >> s) << s)) / n, (y - ((y >> s) << s)) / n
    w = 256 / n
    c0, c1 = int(math.floor(fx * 256)), int(math.ceil(fx * 256 + w))
    r0, r1 = int(math.floor(fy * 256)), int(math.ceil(fy * 256 + w))
    sub = arr[max(r0 - 1, 0):min(r1 + 1, 256), max(c0 - 1, 0):min(c1 + 1, 256)]
    if sub.size == 0 or np.all(np.isnan(sub)):
        return None, dz
    return (float(np.nanmin(sub)), float(np.nanmax(sub))), dz


# ---------------------------------------------------------------------------------------------------------------------
# the plan: Terrain.visit() replayed along the route

def plan_route(route_id, workers=12):
    r = load_route(route_id)
    focus = load_focus(route_id, r)
    px, pz, py = r['px'], r['pz'], r['py']
    k = r['k']
    n = 2 ** ROOT_Z
    to_root = lambda wx, wz: (int(math.floor((wx / k + r['mx0'] + M) / (2 * M) * n)), int(math.floor((M - (-wz / k + r['my0'])) / (2 * M) * n)))
    x0, y0 = to_root(px.min() - ROOT_MARGIN, pz.min() - ROOT_MARGIN)
    x1, y1 = to_root(px.max() + ROOT_MARGIN, pz.max() + ROOT_MARGIN)
    # note: the engine's z8 roots cover its route.bounds, which include turnarounds; the camera samples include them too
    all_idx = np.arange(len(px))
    level = [(ROOT_Z, tx, ty, all_idx, (0.0, 4000.0)) for ty in range(y0, y1 + 1) for tx in range(x0, x1 + 1)]
    loaded = {}  # z → set((x, y))
    t0 = time.time()
    pool = ThreadPoolExecutor(workers)
    while level:
        # heights first: one parallel pass over the DEM tiles this level needs
        needs = set()
        for z, x, y, _, _ in level:
            dz = pick_dz(z, x, y)
            s = z - dz
            needs.add((dz, x >> s, y >> s))
        list(pool.map(lambda t: dem_array(*t), needs))
        nxt = []
        for z, x, y, idx, inherit in level:
            loaded.setdefault(z, set()).add((x, y))
            hr, dz = height_range(z, x, y)
            minH, maxH = hr if hr else inherit
            bx0, by0, bx1, by1 = tile_bounds(z, x, y)
            minX, maxX = (bx0 - r['mx0']) * k, (bx1 - r['mx0']) * k
            minZ, maxZ = -(by1 - r['my0']) * k, -(by0 - r['my0']) * k
            size = maxX - minX
            cx, cz, cy = px[idx], pz[idx], py[idx]
            d = np.hypot(np.hypot(np.maximum(np.maximum(minX - cx, 0), cx - maxX), np.maximum(np.maximum(minZ - cz, 0), cz - maxZ)),
                         np.maximum(np.maximum(minH - (cy + TOL_Y), 0), (cy - TOL_Y) - maxH))
            fine = dz >= 17 and z >= MAX_Z
            split = (z < MAX_Z and bool((d < size * DETAIL).any())) or (z < FINE_Z and fine and bool((d < size * DETAIL * 0.45).any()))
            for f in focus:
                if z < f['maxZ'] and bool((d < f['range']).any()):
                    fdx, fdz = max(minX - f['x'], 0, f['x'] - maxX), max(minZ - f['z'], 0, f['z'] - maxZ)
                    if fdx * fdx + fdz * fdz < f['r'] ** 2:
                        split = True
            if not split:
                continue
            # cameras that can matter to the children: a child's threshold is half of ours, its distance no smaller
            reach = max(size * DETAIL, max((f['range'] for f in focus), default=0.0))
            keep = idx[d < reach]
            for q in range(4):
                nxt.append((z + 1, x * 2 + (q & 1), y * 2 + (q >> 1), keep, (minH, maxH)))
        level = nxt
        print(f'  {route_id}: z{max(loaded)} {len(loaded[max(loaded)])} nodes  ({time.time() - t0:.0f}s)', end='\r', file=sys.stderr)
    print(file=sys.stderr)
    # DEM along the road at z15, as prefetch.ts does: route.ts and object placement read heights there
    # (already inside the plan for any route whose z15 nodes were visited, but it costs nothing to be sure)
    nodes = {z: sorted(v) for z, v in sorted(loaded.items())}
    return dict(route=route_id, chain=chain_for(route_id), detail=DETAIL, nodes={str(z): [list(t) for t in v] for z, v in nodes.items()})


def img_requests(plan):
    """Tile coordinates the engine asks the source chain for, per zoom: the four children of every loaded node."""
    out = {}
    for zs, lst in plan['nodes'].items():
        z = int(zs)
        iz = z + 1
        if iz > IMG_MAX_Z:
            out.setdefault(z, set()).update(map(tuple, lst))
            continue
        for x, y in lst:
            for q in range(4):
                out.setdefault(iz, set()).add((x * 2 + (q & 1), y * 2 + (q >> 1)))
    return out


def cmd_plan(args):
    PLAN_DIR.mkdir(parents=True, exist_ok=True)
    for rid in route_ids(args):
        t = time.time()
        plan = plan_route(rid)
        (PLAN_DIR / f'{rid}.json').write_text(json.dumps(plan, separators=(',', ':')))
        req = img_requests(plan)
        tot = sum(len(v) for v in req.values())
        print(f'{rid}: {sum(len(v) for v in plan["nodes"].values())} nodes, {tot} imagery tiles requested '
              f'({", ".join(f"z{z}:{len(v)}" for z, v in sorted(req.items()))}), {time.time() - t:.0f}s')
        write_dem_index()


# ---------------------------------------------------------------------------------------------------------------------
# imagery download

def tile_path(src, z, x, y):
    return IMG_DIR / src / str(z) / str(x) / f'{y}.jpg'


def intersects(src, z, x, y):
    b = SOURCES[src]['bounds']
    if not b:
        return True
    w, s_, e, n = tile_lonlat_bounds(z, x, y)
    return not (e < b[0] or w > b[2] or n < b[1] or s_ > b[3])


def blank_share(jpeg_bytes):
    """Share of near-white neutral pixels, as imagery.ts blankShare (basemap.at and PNOA answer outside their country with white)."""
    import io
    from PIL import Image
    im = np.asarray(Image.open(io.BytesIO(jpeg_bytes)).convert('RGB').resize((24, 24)), dtype=np.int32)
    mn, mx = im.min(axis=2), im.max(axis=2)
    return float(((mn >= 248) & (mx - mn <= 4)).mean())


class Misses:
    """Tiles a source has answered with nothing or a blank: remembered across runs, so a rerun does not ask again."""

    def __init__(self):
        self.lock = threading.Lock()
        self.sets = {}
        for s in SOURCES:
            f = PLAN_DIR / f'misses-{s}.txt'
            self.sets[s] = set(f.read_text().split()) if f.exists() else set()

    def has(self, src, z, x, y):
        return f'{z}/{x}/{y}' in self.sets[src]

    def add(self, src, z, x, y):
        with self.lock:
            self.sets[src].add(f'{z}/{x}/{y}')

    def save(self):
        PLAN_DIR.mkdir(parents=True, exist_ok=True)
        for s, v in self.sets.items():
            if v:
                (PLAN_DIR / f'misses-{s}.txt').write_text('\n'.join(sorted(v)))


MISSES = None
STATS = dict(fetched=0, bytes=0, miss=0, have=0)
_stat_lock = threading.Lock()
_host_sem = {}


def host_sem(src):
    if src not in _host_sem:
        _host_sem[src] = threading.Semaphore(WORKERS)
    return _host_sem[src]


def fetch_tile(src, z, x, y):
    """True when the tile is on disk (already, or just downloaded) for a plain tile-service source."""
    path = tile_path(src, z, x, y)
    if path.exists():
        with _stat_lock:
            STATS['have'] += 1
        return True
    if MISSES.has(src, z, x, y):
        return False
    meta = SOURCES[src]
    with host_sem(src):
        body = http_get(meta['url'].format(z=z, x=x, y=y))
    ok = body is not None and len(body) >= 800 and body[:2] == b'\xff\xd8'
    if ok and meta['bounds'] and src != 'nsw-au' and blank_share(body) > 0.1:
        ok = False
    if not ok:
        MISSES.add(src, z, x, y)
        with _stat_lock:
            STATS['miss'] += 1
        return False
    path.parent.mkdir(parents=True, exist_ok=True)
    tmp = path.with_suffix('.tmp')
    tmp.write_bytes(body)
    tmp.rename(path)
    with _stat_lock:
        STATS['fetched'] += 1
        STATS['bytes'] += len(body)
    return True


def eligible(src, z, x, y):
    m = SOURCES[src]
    return z <= m['max'] and z >= m.get('min', 0) and intersects(src, z, x, y)


def have(src, z, x, y):
    return tile_path(src, z, x, y).exists()


def fetch_from_chain(chain, z, x, y):
    """The loader's loop (imagery.ts loadImageryTile): the first source that has the tile wins. Returns its id or None."""
    for src in chain:
        if not eligible(src, z, x, y):
            continue
        if SOURCES[src]['url'] is None:
            if have(src, z, x, y):
                return src
            continue
        if fetch_tile(src, z, x, y):
            return src
    return None


def run_pool(fn, items, workers, label):
    done = [0]
    t0 = time.time()
    lock = threading.Lock()

    def wrap(it):
        r = fn(it)
        with lock:
            done[0] += 1
            if done[0] % 500 == 0 or done[0] == len(items):
                el = time.time() - t0
                print(f'  {label}: {done[0]}/{len(items)}  {done[0] / max(el, 1e-6):.1f}/s  {STATS["bytes"] / 1e6:.0f} MB', end='\r', file=sys.stderr)
        return r

    with ThreadPoolExecutor(workers) as pool:
        out = list(pool.map(wrap, items))
    print(file=sys.stderr)
    return out


# --- NAIP: tiled straight from the COGs ------------------------------------------------------------------------------

PC = 'https://planetarycomputer.microsoft.com/api'
_token = dict(value=None, exp=0.0)
_tok_lock = threading.Lock()
_stac_cache = {}
_stac_lock = threading.Lock()


def sas_token():
    with _tok_lock:
        if time.time() > _token['exp'] - 300:
            j = SESSION.get(f'{PC}/sas/v1/token/naip', timeout=30).json()
            _token['value'] = j['token']
            _token['exp'] = time.mktime(time.strptime(j['msft:expiry'], '%Y-%m-%dT%H:%M:%SZ')) - time.timezone
        return _token['value']


def naip_items(w, s, e, n):
    """STAC items over a lon/lat box, finest ground sample first, then newest."""
    key = tuple(round(v, 2) for v in (w, s, e, n))
    with _stac_lock:
        if key in _stac_cache:
            return _stac_cache[key]
    items, url, body = [], f'{PC}/stac/v1/search', {'collections': ['naip'], 'bbox': [w, s, e, n], 'limit': 200}
    while url:
        r = SESSION.post(url, json=body, timeout=90).json()
        items += r['features']
        nxt = [l for l in r.get('links', []) if l.get('rel') == 'next']
        url, body = (nxt[0]['href'], nxt[0].get('body')) if nxt else (None, None)
    items.sort(key=lambda f: (f['properties'].get('gsd', 1.0), -int(f['properties']['datetime'][:4]), f['id']))
    with _stac_lock:
        _stac_cache[key] = items
    return items


_tls = threading.local()


def naip_open(item):
    import rasterio
    cache = getattr(_tls, 'ds', None)
    if cache is None:
        cache = _tls.ds = {}
    key = item['id']
    if key in cache:
        return cache[key]
    if len(cache) > 12:
        for d in cache.values():
            d[0].close()
        cache.clear()
    href = item['assets']['image']['href'] + '?' + sas_token()
    ds = rasterio.open(href)
    cache[key] = (ds, ds.overviews(1))
    return cache[key]


def naip_block(args):
    """Render an n×n block of tiles at zoom z from the best NAIP items and write the ones the plan asks for."""
    import io
    import rasterio
    from rasterio.enums import Resampling
    from rasterio.transform import from_bounds
    from rasterio.warp import reproject, transform_bounds
    from PIL import Image
    z, bx, by, size, wanted = args
    x0, y0 = bx * size, by * size
    mx0, my0, _, _ = tile_bounds(z, x0, y0 + size - 1)
    _, _, mx1, my1 = tile_bounds(z, x0 + size - 1, y0)
    px = size * 256
    dst_t = from_bounds(mx0, my0, mx1, my1, px, px)
    w, s, e, n = tile_lonlat_bounds(z, x0, y0 + size - 1)[0], tile_lonlat_bounds(z, x0, y0 + size - 1)[1], tile_lonlat_bounds(z, x0 + size - 1, y0)[2], tile_lonlat_bounds(z, x0 + size - 1, y0)[3]
    out = np.zeros((3, px, px), np.uint8)
    filled = np.zeros((px, px), bool)
    target = (mx1 - mx0) / px  # mercator m per output pixel
    for it in naip_items(w, s, e, n):
        if filled.all():
            break
        for attempt in range(3):
            try:
                ds, ovs = naip_open(it)
                break
            except Exception:
                _tls.ds = {}
                time.sleep(2 * (attempt + 1))
        else:
            continue
        try:
            bb = transform_bounds('EPSG:3857', ds.crs, mx0, my0, mx1, my1)
            if bb[2] < ds.bounds.left or bb[0] > ds.bounds.right or bb[3] < ds.bounds.bottom or bb[1] > ds.bounds.top:
                continue
        except Exception:
            continue
        tmp = np.zeros((3, px, px), np.uint8)
        # the coarsest overview that still has at least the output's resolution (ground metres ≈ mercator metres × cos(lat))
        ground = target * math.cos(math.radians((s + n) / 2))
        lvl = None
        for i, f in enumerate(ovs):
            if ds.res[0] * f <= ground * 1.01:
                lvl = i
        for attempt in range(3):
            try:
                src = rasterio.open(ds.name, overview_level=lvl) if lvl is not None else ds
                reproject(source=rasterio.band(src, [1, 2, 3]), destination=tmp, dst_transform=dst_t, dst_crs='EPSG:3857',
                          resampling=Resampling.bilinear)
                break
            except Exception:
                _tls.ds = {}
                time.sleep(2 * (attempt + 1))
                try:
                    ds, ovs = naip_open(it)
                except Exception:
                    break
        valid = tmp.max(axis=0) > 0
        take = valid & ~filled
        out[:, take] = tmp[:, take]
        filled |= take
    written = 0
    for tx, ty in wanted:
        j, i = ty - y0, tx - x0
        m = filled[j * 256:(j + 1) * 256, i * 256:(i + 1) * 256]
        if m.mean() < 0.5:  # mostly outside the imagery: leave it to the next source
            MISSES.add('naip-us', z, tx, ty)
            continue
        tile = np.moveaxis(out[:, j * 256:(j + 1) * 256, i * 256:(i + 1) * 256], 0, 2)
        buf = io.BytesIO()
        Image.fromarray(tile).save(buf, 'JPEG', quality=86, optimize=True)
        path = tile_path('naip-us', z, tx, ty)
        path.parent.mkdir(parents=True, exist_ok=True)
        tmp_p = path.with_suffix('.tmp')
        tmp_p.write_bytes(buf.getvalue())
        tmp_p.rename(path)
        written += 1
        with _stat_lock:
            STATS['fetched'] += 1
            STATS['bytes'] += buf.tell()
    return written


def fetch_naip(tiles):
    """tiles: set of (z, x, y) to render. Grouped into blocks so each COG window is read once."""
    todo = [t for t in tiles if not have('naip-us', *t) and not MISSES.has('naip-us', *t)]
    blocks = {}
    for z, x, y in todo:
        size = 8 if z >= 17 else 4
        blocks.setdefault((z, x // size, y // size, size), []).append((x, y))
    jobs = [(z, bx, by, size, w) for (z, bx, by, size), w in sorted(blocks.items())]
    print(f'  naip-us: {len(todo)} tiles in {len(jobs)} blocks', file=sys.stderr)
    import os as _os
    _os.environ.setdefault('GDAL_DISABLE_READDIR_ON_OPEN', 'EMPTY_DIR')
    _os.environ.setdefault('CPL_VSIL_CURL_ALLOWED_EXTENSIONS', '.tif')
    _os.environ.setdefault('GDAL_HTTP_MAX_RETRY', '4')
    run_pool(naip_block, jobs, 4, 'naip blocks')


# --- the fetch command -----------------------------------------------------------------------------------------------

def cmd_fetch(args):
    global MISSES
    PLAN_DIR.mkdir(parents=True, exist_ok=True)
    MISSES = Misses()
    plans = []
    for rid in route_ids(args):
        f = PLAN_DIR / f'{rid}.json'
        if not f.exists():
            sys.exit(f'no plan for {rid}: run `plan` first')
        plans.append(json.loads(f.read_text()))
    # (1) every tile the engine asks for first, per source chain
    want = {}  # chain tuple → set of (z, x, y)
    for p in plans:
        req = img_requests(p)
        s = want.setdefault(tuple(p['chain']), set())
        for z, v in req.items():
            s.update((z, x, y) for x, y in v)
    tot = sum(len(v) for v in want.values())
    print(f'{tot} tiles requested over {len(plans)} routes')
    try:
        # NAIP tiles are rendered in blocks, ahead of the chain walk
        naip = {t for ch, v in want.items() if ch[0] == 'naip-us' for t in v if eligible('naip-us', *t)}
        if naip:
            fetch_naip(naip)
        for chain, tiles in want.items():
            tiles = sorted(tiles)
            print(f'chain {"→".join(chain)}: {len(tiles)} tiles')
            first = [t for t in tiles if SOURCES[chain[0]]['url'] and eligible(chain[0], *t)]
            run_pool(lambda t: fetch_tile(chain[0], *t), first, WORKERS, chain[0])
            # whatever the national source lacked goes down the chain
            rest = [t for t in tiles if not have(chain[0], *t)]
            run_pool(lambda t: fetch_from_chain(chain, *t), rest, WORKERS, 'fallbacks')
        # (2) nodes whose four children are not all there: the engine falls back to the node's own tile, then to an ancestor
        extra = {}
        for p in plans:
            chain = tuple(p['chain'])
            for zs, lst in p['nodes'].items():
                z = int(zs)
                for x, y in lst:
                    kids = [(z + 1, x * 2 + (q & 1), y * 2 + (q >> 1)) for q in range(4)] if z + 1 <= IMG_MAX_Z else []
                    if kids and all(any(have(s, *t) for s in chain) for t in kids):
                        continue
                    ex = extra.setdefault(chain, set())
                    ex.add((z, x, y))
                    # ancestors at each source's finest zoom (the engine's last resort)
                    for s in chain:
                        top = SOURCES[s]['max']
                        if z > top:
                            sh = z - top
                            ex.add((top, x >> sh, y >> sh))
        for chain, tiles in extra.items():
            tiles = sorted(tiles)
            print(f'chain {"→".join(chain)}: {len(tiles)} fallback tiles (nodes without a full quad)')
            run_pool(lambda t: fetch_from_chain(chain, *t), tiles, WORKERS, 'node fallbacks')
    finally:
        MISSES.save()
        print(f'fetched {STATS["fetched"]} tiles ({STATS["bytes"] / 1e6:.0f} MB), {STATS["miss"]} misses, {STATS["have"]} already on disk')
    build_indexes()


# ---------------------------------------------------------------------------------------------------------------------
# indexes, sources.json, README

def ranges(xs):
    xs = sorted(xs)
    out, a, b = [], xs[0], xs[0]
    for v in xs[1:]:
        if v == b + 1:
            b = v
        else:
            out += [a, b]
            a = b = v
    return out + [a, b]


def build_indexes():
    """public/imagery/<source>/index.json: {"tiles": {z: {y: [x0, x1, x0, x1, ...]}}}. The app asks it before it asks the disk."""
    present = {}
    for src in SOURCES:
        d = IMG_DIR / src
        if not d.is_dir():
            continue
        tiles = {}
        n = 0
        for zdir in d.iterdir():
            if not (zdir.is_dir() and zdir.name.isdigit()):
                continue
            rows = {}
            for xdir in zdir.iterdir():
                if not xdir.is_dir():
                    continue
                x = int(xdir.name)
                for f in xdir.iterdir():
                    if f.suffix == '.jpg':
                        rows.setdefault(int(f.stem), []).append(x)
                        n += 1
            if rows:
                tiles[zdir.name] = {str(y): ranges(xs) for y, xs in sorted(rows.items())}
        if n:
            miss = {}
            for key in Misses().sets[src]:
                z_, x_, y_ = key.split('/')
                miss.setdefault(z_, {}).setdefault(y_, []).append(int(x_))
            miss = {z_: {y_: ranges(xs) for y_, xs in sorted(rows.items(), key=lambda kv: int(kv[0]))} for z_, rows in miss.items()}
            (d / 'index.json').write_text(json.dumps({'version': 1, 'tiles': tiles, 'misses': miss}, separators=(',', ':')))
            present[src] = n
    meta = {s: dict(name=META[s][0], attribution=META[s][1], licence=META[s][2], maxZoom=SOURCES[s]['max'],
                    minZoom=SOURCES[s].get('min', 0), bounds=SOURCES[s]['bounds'], tiles=present.get(s, 0)) for s in SOURCES}
    (IMG_DIR / 'sources.json').write_text(json.dumps(meta, indent=1, ensure_ascii=False))
    lines = ['# Local imagery mirror', '',
             'Aerial photo tiles the world draws as its ground texture, mirrored from the services below so Serpentine runs offline.',
             'Written by `scripts/bake-offline.py`; the app reads them through `src/geo/imagery.ts` (local first, remote as fallback).',
             'Layout: `<source>/<z>/<x>/<y>.jpg` (slippy-map tiles), `<source>/index.json` (what is there, and what the source lacks); `../plans/` holds what each route needs.',
             'public/offline/ is not committed (size, licences). Rebuild it with `bake-offline.py plan --all && bake-offline.py fetch --all`.', '',
             '| folder | dataset | licence | tiles |', '| --- | --- | --- | ---: |']
    for s, m in meta.items():
        lines.append(f'| `{s}` | {m["name"]} | {m["licence"]} | {m["tiles"]} |')
    lines += ['', 'Attribution strings are in `sources.json`. `s2-world` (EOX Sentinel-2 cloudless 2016, CC BY-NC-SA 4.0) and `nsw-au`',
              '(NSW Spatial Services, licence unclear) are for private use only: do not publish or redistribute those folders.']
    (IMG_DIR / 'README.md').write_text('\n'.join(lines) + '\n')
    print('indexes:', ', '.join(f'{k} {v}' for k, v in present.items()))


def dir_size(p):
    return sum(f.stat().st_size for f in Path(p).rglob('*') if f.is_file())


def cmd_status(args):
    print('imagery:')
    for src in SOURCES:
        d = IMG_DIR / src
        if d.is_dir():
            n = sum(1 for _ in d.rglob('*.jpg'))
            print(f'  {src:12} {n:8} tiles  {dir_size(d) / 1e6:8.0f} MB')
    print(f'dem mirror: {len(mirror_index())} tiles  {dir_size(DEM_DIR) / 1e6:.0f} MB  (baked, committed: {len(baked_index())})')
    for f in sorted(PLAN_DIR.glob('*.json')):
        plan = json.loads(f.read_text())
        req = img_requests(plan)
        ch = plan['chain']
        have_n = sum(1 for v in req.values() for z, x, y in [(0, 0, 0)] if False)
        missing = 0
        total = 0
        for z, v in req.items():
            for x, y in v:
                total += 1
                if not any(tile_path(s, z, x, y).exists() for s in ch):
                    missing += 1
        print(f'  plan {plan["route"]:18} {total:6} requested, {missing:6} not on disk')


def parse_tile_url(u):
    """(source id | 'dem', z, x, y) for a URL one of the sources would be asked, else None."""
    import re
    from urllib.parse import urlparse, parse_qs
    p = urlparse(u)
    q = {k.lower(): v[0] for k, v in parse_qs(p.query).items()}
    if p.hostname == 'mapsneu.wien.gv.at':
        z, y, x = re.search(r'/(\d+)/(\d+)/(\d+)\.jpe?g$', p.path).groups(); return 'basemap-at', int(z), int(x), int(y)
    if p.hostname == 'data.geopf.fr':
        return 'ign-fr', int(q['tilematrix']), int(q['tilecol']), int(q['tilerow'])
    if p.hostname == 'www.ign.es':
        return 'pnoa-es', int(q['tilematrix']), int(q['tilecol']), int(q['tilerow'])
    if p.hostname == 'geoservices.buergernetz.bz.it':
        z, x, y = re.search(r'/(\d+)/(\d+)/(\d+)\.png$', p.path).groups(); return 'bz-it', int(z), int(x), int(y)
    if p.hostname == 'maps.six.nsw.gov.au':
        z, y, x = re.search(r'/tile/(\d+)/(\d+)/(\d+)$', p.path).groups(); return 'nsw-au', int(z), int(x), int(y)
    if p.hostname == 'tiles.maps.eox.at':
        z, y, x = re.search(r'/g/(\d+)/(\d+)/(\d+)\.jpg$', p.path).groups(); return 's2-world', int(z), int(x), int(y)
    if p.hostname == 's3.amazonaws.com':
        z, x, y = re.search(r'/terrarium/(\d+)/(\d+)/(\d+)\.png$', p.path).groups(); return 'dem', int(z), int(x), int(y)
    return None


def cmd_urls(args):
    """Fetch exactly the tiles listed (one URL per line) in a file written by verify-offline.mjs --missing."""
    global MISSES
    PLAN_DIR.mkdir(parents=True, exist_ok=True)
    MISSES = Misses()
    jobs, odd = set(), 0
    for line in Path(args.file).read_text().split():
        t = parse_tile_url(line)
        if t: jobs.add(t)
        else: odd += 1
    print(f'{len(jobs)} distinct tiles to fetch ({odd} urls not recognised)')
    def one(t):
        src, z, x, y = t
        if src == 'dem':
            return ensure_dem(z, x, y) is not None
        return fetch_tile(src, z, x, y)
    try:
        res = run_pool(one, sorted(jobs), WORKERS, 'missing tiles')
    finally:
        MISSES.save()
        write_dem_index()
    print(f'stored {sum(1 for r in res if r)}, source has nothing for {sum(1 for r in res if not r)} (recorded as misses)')
    build_indexes()


def route_ids(args):
    if args.all or not args.routes:
        return sorted(p.stem for p in (PUB / 'routes').glob('*.json') if p.stem != 'index')
    return args.routes


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    sub = ap.add_subparsers(dest='cmd', required=True)
    for name in ('plan', 'fetch'):
        p = sub.add_parser(name)
        p.add_argument('routes', nargs='*')
        p.add_argument('--all', action='store_true')
        if name == 'plan':
            p.add_argument('--quality', choices=sorted(QUALITY_DETAIL), default='medium', help='graphics tier to cover (default medium = Balanced)')
    sub.add_parser('index')
    pu = sub.add_parser('urls', help='fetch the tiles in a verify-offline.mjs --missing file')
    pu.add_argument('file')
    sub.add_parser('status')
    args = ap.parse_args()
    if getattr(args, 'quality', None):
        global DETAIL
        DETAIL = QUALITY_DETAIL[args.quality] * HYSTERESIS
    {'plan': cmd_plan, 'fetch': cmd_fetch, 'index': lambda a: build_indexes(), 'urls': cmd_urls, 'status': cmd_status}[args.cmd](args)


if __name__ == '__main__':
    main()
