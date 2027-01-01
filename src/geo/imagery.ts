// Aerial imagery tiles. National orthophotos where they exist (basemap.at in Austria, ~30 cm; IGN PNOA in Spain incl. the
// Balearics, 25 cm; both CC BY 4.0), Esri World Imagery everywhere else and as per-tile fallback.
//
// scripts/bake-offline.py can mirror every tile a route needs into public/offline/imagery/<source>/<z>/<x>/<y>.jpg (an
// index.json beside them lists what is there); a mirrored tile is read from disk. Esri's terms allow no bulk download, so
// the mirror has its own sources for the other regions (url: null, never asked over the network by the app). Keep ids,
// zoom limits and bounds in step with SOURCES in scripts/bake-offline.py.

import { OFFLINE_ONLY } from './offline.ts';

export interface ImagerySource {
  id: string;
  name: string;
  maxZoom: number;
  /** Coarser zooms come from the next source (NAIP is cut from 0.3-0.6 m rasters: below z13 the fallback is better). */
  minZoom?: number;
  attribution: string;
  /** [west, south, east, north] where the source has coverage. */
  bounds?: [number, number, number, number];
  /** Remote tile URL. null where the app reads the source from the local mirror only. */
  url: ((z: number, x: number, y: number) => string) | null;
}

export const BASEMAP_AT: ImagerySource = {
  id: 'basemap-at',
  name: 'basemap.at Orthofoto',
  maxZoom: 19,
  attribution: 'Orthofoto © basemap.at (CC BY 4.0)',
  bounds: [9.4, 46.3, 17.2, 49.1],
  url: (z, x, y) => `https://mapsneu.wien.gv.at/basemap/bmaporthofoto30cm/normal/google3857/${z}/${y}/${x}.jpeg`,
};

export const BZ_IT: ImagerySource = {
  id: 'bz-it',
  name: 'Provincia di Bolzano Orthofoto 2023',
  maxZoom: 19,
  attribution: 'Orthofoto © Provincia Autonoma di Bolzano - Alto Adige (open data)',
  bounds: [10.35, 46.17, 12.52, 47.14],
  url: null,
};

export const IGN_FR: ImagerySource = {
  id: 'ign-fr',
  name: 'IGN BD ORTHO',
  maxZoom: 19,
  attribution: 'Orthophotos © IGN (Géoplateforme), Licence Ouverte Etalab 2.0',
  bounds: [-5.5, 41.2, 9.8, 51.2],
  url: null,
};

export const PNOA: ImagerySource = {
  id: 'pnoa-es',
  name: 'PNOA Máxima Actualidad',
  maxZoom: 20,
  attribution: 'Ortofoto PNOA © Instituto Geográfico Nacional (CC BY 4.0)',
  bounds: [-18.5, 27.5, 4.6, 44.0],
  url: (z, x, y) =>
    `https://www.ign.es/wmts/pnoa-ma?request=GetTile&service=WMTS&VERSION=1.0.0&Layer=OI.OrthoimageCoverage&Style=default&Format=image/jpeg&TileMatrixSet=GoogleMapsCompatible&TileMatrix=${z}&TileRow=${y}&TileCol=${x}`,
};

export const NSW_AU: ImagerySource = {
  id: 'nsw-au',
  name: 'NSW Imagery',
  maxZoom: 19,
  attribution: 'Imagery © Department of Customer Service NSW (Spatial Services)',
  bounds: [140.9, -37.6, 153.7, -28.1],
  url: null,
};

export const NAIP_US: ImagerySource = {
  id: 'naip-us',
  name: 'USGS/USDA NAIP',
  maxZoom: 19,
  minZoom: 13,
  attribution: 'NAIP imagery, USDA Farm Service Agency (public domain)',
  bounds: [-125.0, 24.0, -66.5, 49.5],
  url: null,
};

export const S2_WORLD: ImagerySource = {
  id: 's2-world',
  name: 'Sentinel-2 cloudless 2016',
  maxZoom: 14,
  attribution: 'Sentinel-2 cloudless - https://s2maps.eu by EOX IT Services GmbH (Contains modified Copernicus Sentinel data 2016 & 2017)',
  url: null,
};

export const ESRI: ImagerySource = {
  id: 'esri',
  name: 'Esri World Imagery',
  maxZoom: 18,
  attribution: 'Imagery © Esri, Maxar, Earthstar Geographics',
  url: (z, x, y) => `https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/${z}/${y}/${x}`,
};

// order matters where boxes overlap (the province of Bolzano lies inside Austria's box, which answers it with white)
const NATIONAL = [BZ_IT, BASEMAP_AT, IGN_FR, PNOA, NSW_AU, NAIP_US];

/**
 * Sources for a world, best first. `prefer` (scenes/<id>.json "imagery") names the source to use where the national photo
 * is the wrong season or cast.
 */
export function sourcesFor(lon: number, lat: number, prefer?: string): ImagerySource[] {
  // offline there is no Esri: its place is taken by what the mirror holds
  if (prefer === ESRI.id && !OFFLINE_ONLY) return [ESRI];
  const chosen = NATIONAL.find((s) => s.id === prefer);
  if (chosen) return [chosen, S2_WORLD, ESRI];
  const out: ImagerySource[] = [];
  for (const src of NATIONAL) {
    const [w, s, e, n] = src.bounds!;
    if (!(lon > w && lon < e && lat > s && lat < n)) continue;
    out.push(src);
    // PNOA's box also covers southern France and Portugal: it answers those with blank tiles,
    // which loadImageryTile detects and falls back to the next source
    if (src.url) break;
  }
  return [...out, S2_WORLD, ESRI];
}

/** Whether a slippy tile touches a source's coverage box (the mirror skips the rest, so must the loader). */
function inCoverage(src: ImagerySource, z: number, x: number, y: number): boolean {
  if (!src.bounds) return true;
  const n = 2 ** z;
  const lat = (t: number) => (Math.atan(Math.sinh(Math.PI * (1 - (2 * t) / n))) * 180) / Math.PI;
  const [w, s, e, nn] = src.bounds;
  return !((x + 1) / n * 360 - 180 < w || (x / n) * 360 - 180 > e || lat(y + 1) > nn || lat(y) < s);
}

// --- the local mirror ---------------------------------------------------------------------------------------------
// public/offline/imagery/<id>/index.json: { tiles: { z: { y: [x0, x1, x0, x1, ...] } }, misses: same }. "misses" are tiles the
// source had nothing (or white) for when the mirror was made: no point asking its server again.

type Rows = Record<string, Record<string, number[]>>;
const indexes = new Map<string, Promise<{ tiles: Rows; misses: Rows } | null>>();

function localIndex(id: string) {
  let p = indexes.get(id);
  if (!p) {
    p = fetch(`/offline/imagery/${id}/index.json`)
      .then(async (r) => {
        if (!r.ok) return null;
        const j = await r.json();
        return { tiles: (j.tiles ?? {}) as Rows, misses: (j.misses ?? {}) as Rows };
      })
      .catch(() => null); // missing file, or the dev server's html fallback
    indexes.set(id, p);
  }
  return p;
}

function inRows(rows: Rows, z: number, x: number, y: number): boolean {
  const r = rows[z]?.[y];
  if (!r) return false;
  for (let i = 0; i < r.length; i += 2) if (x >= r[i] && x <= r[i + 1]) return true;
  return false;
}

/** 'have': in the mirror. 'miss': the source has nothing there. 'unknown': never mirrored. */
export async function localImageryState(id: string, z: number, x: number, y: number): Promise<'have' | 'miss' | 'unknown'> {
  const idx = await localIndex(id);
  if (!idx) return 'unknown';
  if (inRows(idx.tiles, z, x, y)) return 'have';
  return inRows(idx.misses, z, x, y) ? 'miss' : 'unknown';
}

// --- remote fallback, off when the network is ----------------------------------------------------------------------
let netFails = 0;
let offUntil = 0;
const remoteOk = () => (typeof navigator === 'undefined' || navigator.onLine !== false) && Date.now() > offUntil;
function netFailed() {
  // a few network errors in a row (not HTTP errors): stop asking for a while instead of waiting out every tile
  if (++netFails >= 4) {
    offUntil = Date.now() + 30_000;
    netFails = 0;
  }
}

// a national source that has only answered blank or missing tiles for this world (a route just
// outside its country, inside its bounds box) is skipped instead of asked again for every tile;
// keyed by the world's source list, so the next route starts fresh
const tally = new WeakMap<ImagerySource[], { misses: Map<string, number>; hits: Set<string> }>();

let probe: OffscreenCanvasRenderingContext2D | null = null;

/** Share of the tile that is the white fill basemap.at sends outside Austria. */
function blankShare(bmp: ImageBitmap): number {
  // CPU-backed canvas: reading back a GPU 2D canvas whitewashes WebGL on ANGLE/Metal
  probe ??= new OffscreenCanvas(24, 24).getContext('2d', { willReadFrequently: true });
  if (!probe) return 0;
  probe.drawImage(bmp, 0, 0, 24, 24);
  const d = probe.getImageData(0, 0, 24, 24).data;
  let n = 0;
  // Chrome decodes the fill as 253: near-white and neutral
  for (let i = 0; i < d.length; i += 4) if (Math.min(d[i], d[i + 1], d[i + 2]) >= 248 && Math.max(d[i], d[i + 1], d[i + 2]) - Math.min(d[i], d[i + 1], d[i + 2]) <= 4) n++;
  return n / (24 * 24);
}

export async function loadImageryTile(
  sources: ImagerySource[],
  z: number,
  x: number,
  y: number,
  signal?: AbortSignal,
): Promise<ImageBitmap> {
  let lastErr: unknown;
  let t = tally.get(sources);
  if (!t) tally.set(sources, (t = { misses: new Map(), hits: new Set() }));
  const { misses, hits } = t;
  for (const src of sources) {
    if (z > src.maxZoom || z < (src.minZoom ?? 0) || !inCoverage(src, z, x, y)) continue;
    const state = await localImageryState(src.id, z, x, y);
    if (state === 'have') {
      try {
        const res = await fetch(`/offline/imagery/${src.id}/${z}/${x}/${y}.jpg`, { signal });
        if (!res.ok) throw new Error(`${src.id} local ${res.status}`);
        return await createImageBitmap(await res.blob());
      } catch (e) {
        if (signal?.aborted) throw e;
        lastErr = e; // unreadable file: try the server
      }
    }
    if (state === 'miss' || !src.url || OFFLINE_ONLY || !remoteOk()) continue;
    if (src.bounds && !hits.has(src.id) && (misses.get(src.id) ?? 0) > 40) continue;
    try {
      let res: Response;
      try {
        res = await fetch(src.url(z, x, y), { signal });
        netFails = 0;
      } catch (e) {
        if (!signal?.aborted) netFailed();
        throw e;
      }
      if (!res.ok) throw new Error(`${src.id} ${res.status}`);
      const blob = await res.blob();
      // basemap.at answers out-of-coverage tiles with tiny placeholders
      if (blob.size < 800) throw new Error(`${src.id} empty`);
      const bmp = await createImageBitmap(blob);
      // ...or (zoom 12–15, 18) with white JPEGs: snow never saturates a tenth of a tile to neutral white
      if (src.bounds && blankShare(bmp) > 0.1) {
        bmp.close();
        throw new Error(`${src.id} blank`);
      }
      if (src.bounds) hits.add(src.id);
      return bmp;
    } catch (e) {
      if (signal?.aborted) throw e;
      if (src.bounds) misses.set(src.id, (misses.get(src.id) ?? 0) + 1);
      lastErr = e;
    }
  }
  throw lastErr ?? new Error('no imagery source');
}
