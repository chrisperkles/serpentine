// Where a Rio footprint stands, and the three things OSM mislabels there: kiosks, lifeguard posts and toilets that
// are mapped as plain buildings on the beach and promenade (they must read as low pavilions, not town houses), the
// Copacabana Palace (parts carry no name), and building=roof canopies (a slab on posts, never a house).

import type { OsmWorld, Polygon } from '../geo/osm.ts';
import type { Route, RouteIndex } from '../geo/route.ts';
import { lonLatToWorld } from '../geo/mercator.ts';

/** Route metres of the seafront avenues: the sea lies on the right of the route from km 0 to this. */
export const SEAFRONT_END = 6700;

let route: Route | null = null;
let index: RouteIndex | null = null;
let sand: Polygon[] = [];
let palace: [number, number][] = [];

export function setRioSites(idx: RouteIndex | null, osm?: OsmWorld) {
  index = idx;
  route = idx?.route ?? null;
  sand = osm?.shore?.sand ?? [];
  // the Copacabana Palace's three wings (OSM ways 1041128647, 1041128648, 1041128653 and their parts)
  palace = route
    ? ([[-43.17853, -22.96636], [-43.17837, -22.96662], [-43.17828, -22.96688]] as const).map(([lo, la]) => lonLatToWorld(route!.frame, lo, la))
    : [];
}

function inRing(ring: Float32Array, x: number, z: number) {
  let inside = false;
  for (let i = 0, j = ring.length - 2; i < ring.length; j = i, i += 2) {
    const xi = ring[i], zi = ring[i + 1], xj = ring[j], zj = ring[j + 1];
    if (zi > z !== zj > z && x < ((xj - xi) * (z - zi)) / (zj - zi) + xi) inside = !inside;
  }
  return inside;
}

export function onSand(x: number, z: number): boolean {
  for (const p of sand) {
    const b = p.bbox;
    if (x < b[0] || x > b[2] || z < b[1] || z > b[3]) continue;
    if (inRing(p.outer, x, z) && !p.holes.some((h) => inRing(h, x, z))) return true;
  }
  return false;
}

export interface Site {
  /** Route metres of the nearest route point; NaN when no route is near. */
  s: number;
  /** Metres to the route. */
  dist: number;
  /** +1 on the right of the route (the sea side on the seafront), -1 on the left. */
  side: number;
}

export function siteOf(x: number, z: number, reach = 160): Site {
  if (!index || !route) return { s: NaN, dist: Infinity, side: 0 };
  const h = index.nearest(x, z, reach);
  if (h.index < 0 || h.turn) return { s: NaN, dist: Infinity, side: 0 };
  const i = Math.min(Math.max(Math.floor(h.f), 0), route.n - 2);
  const tx = route.x[i + 1] - route.x[i], tz = route.z[i + 1] - route.z[i];
  const l = Math.hypot(tx, tz) || 1;
  // the world has x east and z south: the right-hand normal of a heading (tx, tz) is (-tz, tx)
  const side = ((x - route.x[i]) * -tz + (z - route.z[i]) * tx) / l >= 0 ? 1 : -1;
  return { s: h.f * route.step, dist: h.dist, side };
}

export function isPalace(x: number, z: number, height: number): boolean {
  if (height < 25) return false;
  for (const [px, pz] of palace) if ((x - px) ** 2 + (z - pz) ** 2 < 32 * 32) return true;
  return false;
}
