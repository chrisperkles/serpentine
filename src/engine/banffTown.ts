// Banff's townsite ground. The terrain's `streets` ground (pavement unless OSM says lawn) was made for Vienna and
// applies to a whole route; here only the stretches of the route that run through built-up streets are painted into
// the land-cover mask's built-up channel (Engine.buildWaterMask), and the terrain shader reads that channel to
// decide where pavement replaces meadow (terrainMaterial.ts, biome.townGround).

import type { OsmWorld } from '../geo/osm.ts';
import type { Route, RouteIndex } from '../geo/route.ts';

/** Route sample ranges [from, to] (inclusive) that run through the town: many buildings within ~70 m. */
export function banffTownRanges(route: Route, osm: OsmWorld): [number, number][] {
  const CELL = 70;
  const grid = new Map<number, number>();
  const key = (cx: number, cz: number) => cx * 100003 + cz;
  for (const b of osm.buildings) {
    // small outbuildings do not make a street
    if (b.ring.length < 8) continue;
    const k = key(Math.floor(b.ring[0] / CELL), Math.floor(b.ring[1] / CELL));
    grid.set(k, (grid.get(k) ?? 0) + 1);
  }
  const every = Math.max(1, Math.round(15 / route.step));
  const inTown: boolean[] = [];
  for (let i = 0; i < route.n; i += every) {
    const cx = Math.floor(route.x[i] / CELL), cz = Math.floor(route.z[i] / CELL);
    let c = 0;
    for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) c += grid.get(key(cx + a, cz + b)) ?? 0;
    inTown.push(c >= 14);
  }
  // close gaps shorter than 150 m, drop stretches shorter than 120 m
  const gap = Math.round(150 / (every * route.step));
  const minLen = Math.round(120 / (every * route.step));
  const out: [number, number][] = [];
  let start = -1, lastIn = -1;
  for (let k = 0; k <= inTown.length; k++) {
    if (k < inTown.length && inTown[k]) {
      if (start < 0) start = k;
      lastIn = k;
    } else if (start >= 0 && (k === inTown.length || k - lastIn > gap)) {
      if (lastIn - start >= minLen) out.push([start * every, Math.min(route.n - 1, lastIn * every)]);
      start = -1;
    }
  }
  return out;
}

/**
 * Paint the town into the built-up (blue) channel: a band along the route, soft at its edge (the shader reads the
 * channel through a smoothstep). `toPx` maps world metres to canvas pixels.
 */
export function paintBanffTown(
  ctx: CanvasRenderingContext2D, route: Route, ranges: [number, number][], x0: number, z0: number, res: number,
) {
  ctx.lineJoin = ctx.lineCap = 'round';
  // widest first, each pass adds a third: 0.33, 0.66, 1.0 towards the road
  for (const [width, a] of [[170, 0.34], [130, 0.34], [96, 0.34]] as const) {
    ctx.strokeStyle = `rgba(0,0,255,${a})`;
    ctx.lineWidth = width / res;
    for (const [i0, i1] of ranges) {
      ctx.beginPath();
      for (let i = i0; i <= i1; i += 2) {
        const px = (route.x[i] - x0) / res, pz = (route.z[i] - z0) / res;
        if (i === i0) ctx.moveTo(px, pz);
        else ctx.lineTo(px, pz);
      }
      ctx.stroke();
    }
  }
}

/** Split at crossings and corners, keeping just the stretches parallel to Banff Avenue. */
export function banffPavements(route: Route, index: RouteIndex, osm: OsmWorld, hw: number): Float32Array[] {
  const paths: Float32Array[] = [];
  for (const { kind, pts } of osm.roads) {
    if (kind !== 'footway' && kind !== 'pedestrian') continue;
    const run: number[] = [];
    const finish = () => {
      if (run.length >= 10) paths.push(Float32Array.from(run));
      run.length = 0;
    };
    for (let j = 0; j + 3 < pts.length; j += 2) {
      const dx = pts[j + 2] - pts[j], dz = pts[j + 3] - pts[j + 1];
      const length = Math.hypot(dx, dz);
      const n = Math.ceil(length / 4);
      for (let k = 0; k < n; k++) {
        const x = pts[j] + dx * (k + 0.5) / n, z = pts[j + 1] + dz * (k + 0.5) / n;
        const near = index.nearest(x, z, 21);
        if (near.index < 0 || near.dist < hw + 2.2 || near.f * route.step > 1450) {
          finish();
          continue;
        }
        const h = route.heading[near.index];
        if (Math.abs(dx * Math.cos(h) + dz * Math.sin(h)) > 0.53 * length) finish();
        else run.push(x, z);
      }
    }
    finish();
  }
  return paths;
}
