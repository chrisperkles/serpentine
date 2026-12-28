// London's traffic: the red double-decker bus and the black cab, built from boxes and one extruded profile (the way
// the Vienna tram is), and the palette the other cars drive in. Forward is -Z, as for every model here.

import * as THREE from 'three';
import type { OsmWorld } from '../geo/osm.ts';
import { pointAt, type Route } from '../geo/route.ts';
import { patchMaterial } from './atmosphere.ts';
import { mergeColored } from './Road.ts';

const srgb = (r: number, g: number, b: number) => new THREE.Color().setRGB(r, g, b, THREE.SRGBColorSpace);

/** London drives silver, black, white and grey, a few dark blues and reds. */
export const LON_CARS = ['#d9dbdd', '#1f2329', '#f2f2ef', '#9ea3a8', '#1f2329', '#2d4a6b', '#c9ccd0', '#8c1c13', '#f2f2ef'];

/**
 * A Routemaster-successor double-decker, 11.2 m x 2.55 m x 4.4 m: red all over, two rows of windows with red pillars,
 * a pale advertising band over the lower windows, destination blinds front and back, black skirts and wheels.
 */
export function londonBusGeometry(): THREE.BufferGeometry {
  const red = srgb(0.74, 0.07, 0.06), dark = srgb(0.1, 0.11, 0.13), glass = srgb(0.1, 0.13, 0.17), black = srgb(0.06, 0.06, 0.07);
  const amber = srgb(0.98, 0.66, 0.18), ad = srgb(0.86, 0.82, 0.74), white = srgb(0.9, 0.9, 0.88);
  const W = 2.55, L = 11.2;
  const parts: [THREE.BufferGeometry, THREE.Color][] = [];
  const box = (w: number, h: number, d: number, x: number, y: number, z: number, c: THREE.Color) =>
    parts.push([new THREE.BoxGeometry(w, h, d).translate(x, y + h / 2, z), c]);
  box(W - 0.1, 0.5, L - 0.4, 0, 0.3, 0, dark);
  box(W, 1.55, L, 0, 0.75, 0, red);
  // lower windows: a glass band with red pillars; the front door bay is solid
  box(W + 0.03, 0.8, L - 3.6, 0, 1.28, 0.6, glass);
  for (let z = -4.2; z < 5.2; z += 1.3) box(W + 0.05, 0.8, 0.12, 0, 1.28, z, red);
  box(W + 0.03, 0.34, L - 1.0, 0, 2.3, 0, ad);
  box(W, 0.26, L, 0, 2.3, 0, red);
  // upper deck
  box(W - 0.02, 1.0, L - 0.2, 0, 2.56, 0, red);
  box(W + 0.03, 0.78, L - 0.8, 0, 2.68, 0, glass);
  for (let z = -4.8; z < 5.2; z += 1.1) box(W + 0.05, 0.78, 0.1, 0, 2.68, z, red);
  box(W - 0.2, 0.5, L - 0.1, 0, 3.56, 0, red);
  box(W - 0.5, 0.3, L - 0.3, 0, 4.1, 0, red);
  // front: windscreens, destination blind, headlamps; rear: window and blind
  box(W - 0.2, 0.8, 0.06, 0, 1.28, -L / 2 - 0.02, glass);
  box(W - 0.2, 0.78, 0.06, 0, 2.68, -L / 2 - 0.02, glass);
  box(1.5, 0.26, 0.07, 0, 3.54, -L / 2 - 0.03, black);
  box(1.2, 0.12, 0.08, 0, 3.6, -L / 2 - 0.04, amber);
  box(0.4, 0.14, 0.08, -0.95, 0.8, -L / 2 - 0.02, white);
  box(0.4, 0.14, 0.08, 0.95, 0.8, -L / 2 - 0.02, white);
  box(W - 0.2, 0.7, 0.06, 0, 2.68, L / 2 + 0.02, glass);
  box(1.0, 0.2, 0.07, 0, 3.5, L / 2 + 0.03, black);
  // side blinds over the front door
  box(0.07, 0.2, 1.0, W / 2 + 0.02, 3.5, -3.6, black);
  box(0.07, 0.2, 1.0, -W / 2 - 0.02, 3.5, -3.6, black);
  // wheels
  for (const z of [-3.5, 3.3]) for (const x of [-1.1, 1.1]) parts.push([new THREE.CylinderGeometry(0.5, 0.5, 0.3, 14).rotateZ(Math.PI / 2).translate(x, 0.5, z), black]);
  return mergeColored(parts);
}

/**
 * The black cab (LEVC TX / Fairway profile), 4.6 m x 1.8 m x 1.8 m: one rounded side profile extruded for the body, a
 * dark glass band, and the amber TAXI light on the roof.
 */
export function londonCabGeometry(): THREE.BufferGeometry {
  const body = srgb(0.04, 0.045, 0.05), glass = srgb(0.1, 0.13, 0.17), black = srgb(0.03, 0.03, 0.03), amber = srgb(1.0, 0.68, 0.15), lamp = srgb(0.95, 0.93, 0.8);
  const profile = (pts: [number, number][], width: number, bevel: number) => {
    const sh = new THREE.Shape(pts.map(([u, v]) => new THREE.Vector2(u, v)));
    const depth = width - 2 * bevel;
    const geo = new THREE.ExtrudeGeometry(sh, { depth, bevelEnabled: bevel > 0, bevelThickness: bevel, bevelSize: bevel, bevelSegments: 2, steps: 1 });
    // shape x (length) onto -Z forward, the extrusion onto the width, centred
    return geo.translate(0, 0, -depth / 2).rotateY(-Math.PI / 2);
  };
  const parts: [THREE.BufferGeometry, THREE.Color][] = [
    [profile([[2.3, 0.32], [2.36, 0.8], [2.25, 1.2], [1.95, 1.62], [1.6, 1.72], [-0.3, 1.72], [-0.95, 1.52], [-1.4, 1.02], [-2.2, 0.96], [-2.38, 0.75], [-2.34, 0.32]], 1.7, 0.08), body],
    [profile([[1.9, 1.16], [1.7, 1.58], [-0.25, 1.58], [-0.82, 1.46], [-1.22, 1.08]], 1.78, 0.0), glass],
  ];
  for (const x of [-0.7, 0.7]) for (const z of [-1.5, 1.4]) parts.push([new THREE.CylinderGeometry(0.33, 0.33, 0.24, 12).rotateZ(Math.PI / 2).translate(x * 1.2, 0.33, z), black]);
  parts.push([new THREE.BoxGeometry(0.62, 0.17, 0.2).translate(0, 1.88, 0.2), amber]);
  parts.push([new THREE.BoxGeometry(0.3, 0.1, 0.06).translate(-0.58, 0.78, -2.4), lamp], [new THREE.BoxGeometry(0.3, 0.1, 0.06).translate(0.58, 0.78, -2.4), lamp]);
  return mergeColored(parts);
}

export const londonVehicleMaterial = () =>
  patchMaterial(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.38, metalness: 0.25 }), { key: 'londonveh' });

/** Where the tourists are (m along the route, half-length of the crowd's stretch). */
export const HOTSPOTS: [number, number][] = [
  [620, 90], [13050, 70], [13700, 80], [18700, 90], [22950, 110], [23250, 60],
  // The Mall, the Serpentine Bridge, Constitution Hill, Ludgate Hill and the Embankment: busy at any hour
  [250, 200], [3530, 90], [1100, 120], [16150, 170], [14900, 120], [21000, 120],
  // Hyde Park's drives and the climb to Ludgate Circus
  [2250, 320], [4600, 260], [15850, 130],
];

export interface CrowdSpot {
  x: number;
  z: number;
  y: number;
  s: number;
}

/**
 * Standing places on the pavements within the hotspots: a few metres beyond the kerb, on level ground, never inside a
 * building. Spaced about 4 m apart so groups do not overlap; the caller deals groups onto them.
 */
export function londonCrowdSpots(
  route: Route, osm: OsmWorld, groundAt: (x: number, z: number) => number, hw: number, rand: () => number,
): CrowdSpot[] {
  const rings = osm.buildings.filter((b) => !b.part || b.minHeight === undefined || b.minHeight < 2);
  const inside = (x: number, z: number) => {
    for (const b of rings) {
      const r = b.ring;
      let c = false;
      for (let i = 0, j = r.length - 2; i < r.length; j = i, i += 2) {
        if (r[i + 1] > z !== r[j + 1] > z && x < ((r[j] - r[i]) * (z - r[i + 1])) / (r[j + 1] - r[i + 1]) + r[i]) c = !c;
      }
      if (c) return true;
    }
    return false;
  };
  const out: CrowdSpot[] = [];
  for (const [s0, half] of HOTSPOTS) {
    // only buildings within reach of this stretch matter
    const p0 = pointAt(route, s0);
    const near = osm.buildings.filter((b) => b.ring.length >= 6 && Math.hypot(b.ring[0] - p0.x, b.ring[1] - p0.z) < half + 80);
    rings.length = 0;
    rings.push(...near);
    for (let s = Math.max(5, s0 - half); s < Math.min(route.length - 5, s0 + half); s += 3.5) {
      const p = pointAt(route, s);
      const rx = Math.cos(p.heading), rz = Math.sin(p.heading);
      for (const side of [-1, 1]) {
        const lat = hw + 1.6 + rand() * 4.5;
        const x = p.x + rx * side * lat, z = p.z + rz * side * lat;
        const y = groundAt(x, z);
        if (!Number.isFinite(y) || Math.abs(y - p.ele) > 0.5 || inside(x, z)) continue;
        out.push({ x, z, y, s });
      }
    }
  }
  return out;
}

export interface PavementLine {
  pts: Float32Array;
  mx: number;
  mz: number;
}

/**
 * Footways for walkers along both pavements of the whole route, in 60 m pieces: where OSM maps no footway beside the
 * road a chase frame showed nobody. Points sit 2 to 4.5 m outside the carriageway on ground level with the road,
 * never inside a building and never on water or a bridge approach's fill.
 */
export function londonPavementLines(
  route: Route, osm: OsmWorld, groundAt: (x: number, z: number) => number, hw: number, rand: () => number,
): PavementLine[] {
  const CELL = 40;
  const grid = new Map<number, OsmWorld['buildings']>();
  const key = (cx: number, cz: number) => cx * 100003 + cz;
  for (const b of osm.buildings) {
    if (b.part && b.minHeight !== undefined && b.minHeight >= 2) continue;
    const r = b.ring;
    let x0 = Infinity, z0 = Infinity, x1 = -Infinity, z1 = -Infinity;
    for (let i = 0; i < r.length; i += 2) {
      x0 = Math.min(x0, r[i]); x1 = Math.max(x1, r[i]); z0 = Math.min(z0, r[i + 1]); z1 = Math.max(z1, r[i + 1]);
    }
    for (let cx = Math.floor(x0 / CELL); cx <= Math.floor(x1 / CELL); cx++) {
      for (let cz = Math.floor(z0 / CELL); cz <= Math.floor(z1 / CELL); cz++) {
        const l = grid.get(key(cx, cz));
        if (l) l.push(b);
        else grid.set(key(cx, cz), [b]);
      }
    }
  }
  const inside = (x: number, z: number) => {
    for (const b of grid.get(key(Math.floor(x / CELL), Math.floor(z / CELL))) ?? []) {
      const r = b.ring;
      let c = false;
      for (let i = 0, j = r.length - 2; i < r.length; j = i, i += 2) {
        if (r[i + 1] > z !== r[j + 1] > z && x < ((r[j] - r[i]) * (z - r[i + 1])) / (r[j + 1] - r[i + 1]) + r[i]) c = !c;
      }
      if (c) return true;
    }
    return false;
  };
  const out: PavementLine[] = [];
  for (let s0 = 20; s0 < route.length - 80; s0 += 55 + rand() * 20) {
    for (const side of [-1, 1]) {
      const lat = hw + 2.2 + rand() * 2.2;
      const pts: number[] = [];
      let ok = 0, tried = 0;
      for (let s = s0; s <= s0 + 60 && s < route.length - 5; s += 6) {
        const p = pointAt(route, s);
        const x = p.x + Math.cos(p.heading) * side * lat, z = p.z + Math.sin(p.heading) * side * lat;
        tried++;
        const y = groundAt(x, z);
        if (!Number.isFinite(y) || Math.abs(y - p.ele) > 0.6 || inside(x, z)) continue;
        ok++;
        pts.push(x, z);
      }
      // a piece with gaps would have walkers step through a hedge or a wall: keep whole pieces only
      if (ok >= 8 && ok === tried) out.push({ pts: Float32Array.from(pts), mx: pts[Math.floor(pts.length / 4) * 2], mz: pts[Math.floor(pts.length / 4) * 2 + 1] });
    }
  }
  return out;
}
