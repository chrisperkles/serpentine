// Where a bike is drawn. The ride counts metres along the route's centre line, but the bike rides beside it: on the
// inside of a tight bend its lane is much shorter, and the line itself is cut short where it was smoothed. Drawn at the
// ride's own metre, a bike at 30 km/h crept through a hairpin at 5 to 10, and in the sharpest ones went backwards. So it
// moves along its own lane at an even pace, and what a bend is short of is spread over the road before and after it.
// Only the picture: speed, distance and gradient stay the ride's.

import { pointAt, type Route, type RoutePoint } from './route.ts';

/** The lanes the tables are made for, m to the right of the centre line. Others lie in between. */
const LANES = [-1.7, -1.1, -0.55, 0, 0.55, 1.1, 1.7];
/** Metres between two entries. */
const FINE = 0.5;
/** A bend is evened out over this much road on either side, m. */
const SPREAD = 60;
/** The bike keeps at least this share of a bend's radius to the bend's centre. */
const KEEP = 0.4;
/** How fast it moves over for that, m per m of road. */
const DRIFT = 0.12;

interface Lanes {
  /** Furthest offset to the right and to the left at every sample of the route, m. */
  room: [Float32Array, Float32Array];
  /** How far ahead of the ride's metre the bike is drawn, m, for each of LANES. */
  shift: Float32Array[];
}

const known = new WeakMap<Route, Lanes>();
const tmp: Partial<RoutePoint> = {};

const read = (a: Float32Array, at: number) => {
  const f = Math.min(Math.max(at, 0), a.length - 1.0001);
  const i = Math.floor(f);
  return a[i] + (a[i + 1] - a[i]) * (f - i);
};

function roomBeside(route: Route, side: 1 | -1): Float32Array {
  const { n, step, heading } = route;
  const room = new Float32Array(n).fill(100);
  for (let i = 0; i < n - 1; i++) {
    const turn = heading[i + 1] - heading[i];
    const bend = (side * Math.atan2(Math.sin(turn), Math.cos(turn))) / step;
    if (bend <= 0) continue;
    const most = (1 - KEEP) / bend;
    room[i] = Math.min(room[i], most);
    room[i + 1] = Math.min(room[i + 1], most);
  }
  // move over in time; twice, because a loop's bend at the start reaches back over the finish
  for (let round = 0; round < 2; round++) {
    if (route.loop) room[0] = room[n - 1] = Math.min(room[0], room[n - 1]);
    for (let i = 1; i < n; i++) room[i] = Math.min(room[i], room[i - 1] + DRIFT * step);
    for (let i = n - 2; i >= 0; i--) room[i] = Math.min(room[i], room[i + 1] + DRIFT * step);
  }
  return room;
}

const offset = (route: Route, room: Lanes['room'], s: number, lateral: number) =>
  Math.sign(lateral) * Math.min(Math.abs(lateral), read(room[lateral > 0 ? 0 : 1], s / route.step));

function evenPace(route: Route, room: Lanes['room'], lateral: number): Float32Array {
  const n = Math.round(route.length / FINE) + 1;
  const gap = route.length / (n - 1);
  // length of the drawn lane up to every entry
  const len = new Float64Array(n);
  let px = 0, pz = 0;
  for (let i = 0; i < n; i++) {
    const s = i * gap;
    // the last point of a loop is its first one: stay on this side of the finish
    const p = pointAt(route, Math.min(s, route.length - 1e-3), tmp);
    const l = offset(route, room, s, lateral);
    const x = p.x + Math.cos(p.heading) * l, z = p.z + Math.sin(p.heading) * l;
    // never quite nothing, so that every length belongs to one place
    if (i) len[i] = len[i - 1] + Math.max(gap * 0.01, Math.hypot(x - px, z - pz));
    px = x;
    pz = z;
  }
  const total = len[n - 1];
  // sums of all lengths up to an entry, so that a window costs two reads
  const sums = new Float64Array(n + 1);
  for (let i = 0; i < n; i++) sums[i + 1] = sums[i] + len[i];
  const around = (i: number) => {
    if (!route.loop) return len[i];
    const lap = Math.floor(i / (n - 1));
    return len[i - lap * (n - 1)] + lap * total;
  };
  // around(0) + … + around(i - 1), also before the start of a loop and past its finish
  const upTo = (i: number) => {
    if (!route.loop) return sums[i];
    const lap = Math.floor(i / (n - 1));
    const rest = i - lap * (n - 1);
    return lap * sums[n - 1] + (total * (n - 1) * lap * (lap - 1)) / 2 + sums[rest] + rest * lap * total;
  };
  const reach = Math.round(SPREAD / gap);
  const shift = new Float32Array(n);
  let j = -reach;
  for (let i = 0; i < n; i++) {
    // the window closes towards the ends of an open road, where the bike has to be where the ride is
    const w = route.loop ? reach : Math.min(reach, i, n - 1 - i);
    const want = (upTo(i + w + 1) - upTo(i - w)) / (2 * w + 1);
    if (!route.loop) j = Math.max(j, 0);
    while ((route.loop || j < n - 2) && around(j + 1) < want) j++;
    const a = around(j), b = around(j + 1);
    shift[i] = (j + Math.min(1, Math.max(0, (want - a) / (b - a))) - i) * gap;
  }
  return shift;
}

function lanesOf(route: Route): Lanes {
  let lanes = known.get(route);
  if (!lanes) {
    const room: Lanes['room'] = [roomBeside(route, 1), roomBeside(route, -1)];
    lanes = { room, shift: LANES.map((l) => evenPace(route, room, l)) };
    known.set(route, lanes);
  }
  return lanes;
}

/**
 * The point on the road for a bike at `s`, `lateral` metres to the right of the centre line as it rides (`dir`).
 * `heading` is the way it rides.
 */
export function lanePoint(route: Route, s: number, dir: 1 | -1, lateral: number, out: Partial<RoutePoint> = {}): RoutePoint {
  // beyond an open road's end lies the turning loop, which has its own shape
  const onRoad = route.loop || (s >= 0 && s <= route.length);
  let l = lateral * dir;
  if (onRoad) {
    const lanes = lanesOf(route);
    const at = route.loop ? ((s % route.length) + route.length) % route.length : s;
    let b = 1;
    while (b < LANES.length - 1 && l > LANES[b]) b++;
    const share = Math.min(1, Math.max(0, (l - LANES[b - 1]) / (LANES[b] - LANES[b - 1])));
    const fine = (at / route.length) * (lanes.shift[b].length - 1);
    const near = read(lanes.shift[b - 1], fine);
    s = at + near + (read(lanes.shift[b], fine) - near) * share;
    const there = route.loop ? ((s % route.length) + route.length) % route.length : s;
    l = offset(route, lanes.room, there, l);
  }
  const p = pointAt(route, s, out);
  p.x += Math.cos(p.heading) * l;
  p.z += Math.sin(p.heading) * l;
  if (dir < 0) p.heading += Math.PI;
  return p;
}
