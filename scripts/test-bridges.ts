// Bridge detection and the deck profile (src/geo/bridges.ts) on a synthetic route: a river crossed from flat banks,
// a stream bridge, a motorway overpass with two carriageways, a footbridge that only touches the road.
import { Frame, gothicTower, type QuadSink } from '../src/engine/londonBridges.ts';
import assert from 'node:assert/strict';
import { cutUnderOverpasses, findOverpasses, findRouteBridges, finishOverpasses, shapeDeck, type BridgeWay } from '../src/geo/bridges.ts';
import { lonLatToWorld, makeFrame } from '../src/geo/mercator.ts';

const frame = makeFrame(14, 48);
const step = 4;
// the route runs east along z = 0 for 2 km; world metres → lon/lat by the frame
const n = 501;
const x = new Float32Array(n), z = new Float32Array(n);
for (let i = 0; i < n; i++) x[i] = i * step;
const ll = (px: number, pz: number): [number, number] => {
  const k = frame.k;
  const mx = px / k + frame.mx0, my = -pz / k + frame.my0;
  const lon = (mx / 6378137) * (180 / Math.PI);
  const lat = (2 * Math.atan(Math.exp(my / 6378137)) - Math.PI / 2) * (180 / Math.PI);
  return [lon, lat];
};
const way = (id: number, tags: Record<string, string>, pts: [number, number][]): BridgeWay => ({ id, tags, geometry: pts.map(([a, b]) => ll(a, b)) });
void lonLatToWorld;

const ways: BridgeWay[] = [
  // the river bridge the road rides on: 600–1000 m
  way(1, { highway: 'primary', bridge: 'yes', layer: '1', lanes: '2' }, [[600, 0], [800, 0], [1000, 0]]),
  // a stream bridge 1400–1424
  way(2, { highway: 'tertiary', bridge: 'yes' }, [[1400, 0], [1416, 0]]),
  // a motorway over the road at x = 1700: two carriageways 20 m apart, 60 m long each
  way(3, { highway: 'motorway', bridge: 'yes', layer: '1' }, [[1700, -40], [1700, 20]]),
  way(4, { highway: 'motorway', bridge: 'yes', layer: '1' }, [[1720, -40], [1720, 20]]),
  // a path that starts at the road and goes off it: not an overpass
  way(5, { highway: 'path', bridge: 'yes' }, [[300, 0], [300, 40]]),
  // a railway viaduct crossing at 1300 at 70 degrees
  way(6, { railway: 'rail', bridge: 'viaduct', layer: '1' }, [[1300 - 40, -110], [1300 + 40, 110]]),
];

// 1. spans
const bridges = findRouteBridges(ways, frame, x, z, step);
assert.equal(bridges.length, 2, JSON.stringify(bridges.map((b) => [b.a, b.b])));
assert.ok(Math.abs(bridges[0].a - 600) < 8 && Math.abs(bridges[0].b - 1000) < 8, `river span ${bridges[0].a}-${bridges[0].b}`);
assert.equal(bridges[0].style, 'girder');
assert.equal(bridges[1].style, 'plain');

// 2. a scene entry overrides style and clearance; skip removes a span
const over = findRouteBridges(ways, frame, x, z, step, [{ from: 620, to: 980, style: 'arch', clearance: 6 }, { from: 1400, to: 1416, skip: true }]);
assert.equal(over.length, 1);
assert.equal(over[0].style, 'arch');
assert.equal(over[0].clearance, 6);
const added = findRouteBridges([], frame, x, z, step, [{ from: 100, to: 200, name: 'Added' }]);
assert.equal(added.length, 1);
assert.equal(added[0].name, 'Added');
const shifted = findRouteBridges([], frame, x, z, step, [{ from: 100, to: 200 }], 50);
assert.equal(shifted[0].a, 150);

// 3. the deck over flat banks with a river dip: lifted to the clearance, ramps no steeper than maxGrade
const ele = new Float32Array(n).fill(100);
for (let i = 0; i < n; i++) if (x[i] > 640 && x[i] < 960) ele[i] = 97; // the river bed
const b0 = { ...bridges[0], clearance: 8 };
shapeDeck(ele, step, [b0]);
let steepest = 0;
for (let i = 1; i < n; i++) steepest = Math.max(steepest, (Math.abs(ele[i] - ele[i - 1]) / step) * 100);
assert.ok(steepest <= b0.maxGrade + 0.1, `steepest ${steepest.toFixed(2)} %`);
const mid = ele[Math.round(800 / step)];
assert.ok(mid >= 97 + 8 - 0.01, `mid-span deck ${mid} must clear the river bed by 8 m`);
assert.ok(b0.rampA > 30);
// outside the ramps the DEM is untouched
assert.equal(ele[0], 100);
assert.equal(ele[n - 1], 100);

// a road already high above its valley is not lifted: the deck is the line between the abutments
const hi = new Float32Array(n).fill(100);
for (let i = 0; i < n; i++) if (x[i] > 640 && x[i] < 960) hi[i] = 60;
const b1 = { ...bridges[0], clearance: 8 };
shapeDeck(hi, step, [b1]);
assert.ok(Math.abs(hi[Math.round(800 / step)] - 100) < b1.camber + 0.01);
assert.equal(b1.rampA, 0);

// 4. overpasses: the motorway pair is one deck; the railway crosses at an angle; the path does not count
const ops = findOverpasses(ways, frame, x, z, step, bridges);
assert.equal(ops.length, 2, JSON.stringify(ops.map((o) => [o.s, o.kind, o.ways])));
const mw = ops.find((o) => o.kind === 'road')!;
assert.deepEqual([...mw.ways].sort(), [3, 4]);
assert.ok(Math.abs(mw.s - 1710) < 8, `merged at ${mw.s}`);
assert.ok(mw.width > 20 + 13 - 1, `merged width ${mw.width}`);
assert.ok(mw.startEnd && mw.endEnd);
const rl = ops.find((o) => o.kind === 'rail')!;
assert.equal(rl.style, 'brick-arch');
assert.ok(Math.abs(rl.angle - (70 * Math.PI) / 180) < 0.1, `angle ${rl.angle}`);
// the route under the crossing is lowered out of the embankment bump, then the deck stands clearance + slab above it
const bump = new Float32Array(n).fill(50);
for (let i = 0; i < n; i++) bump[i] += 6 * Math.exp(-(((x[i] - 1710) / 12) ** 2));
const hull = (e: Float32Array, st: number, a: number, b: number) => {
  for (let i = Math.floor(a / st); i <= Math.ceil(b / st); i++) e[i] = 50;
};
cutUnderOverpasses(bump, step, [mw], hull);
assert.ok(bump[Math.round(1710 / step)] < 51);
finishOverpasses([mw], bump, step);
assert.ok(mw.deckY > 50 + 5.5, `deck at ${mw.deckY}`);

// 5. a scene can drop or add an overpass
const [px, pz] = [1710, 0];
const [lon, lat] = ll(px, pz);
assert.equal(findOverpasses(ways, frame, x, z, step, bridges, [{ lon, lat, skip: true }]).length, 1);
const [l2, a2] = ll(500, 0);
assert.equal(findOverpasses(ways, frame, x, z, step, bridges, [{ lon: l2, lat: a2, heading: 0, length: 60, kind: 'rail', tracks: 2 }]).length, 3);

// The lancets on the bridge approach used to collapse to vertical lines.
// Count the dark window panes by face, including a rotated tower.
for (const angle of [0, Math.PI / 3]) {
  const f = new Frame(0, 0, Math.cos(angle), Math.sin(angle));
  const faces = new Set<string>();
  const sink: QuadSink = {
    box() {},
    quad(a, b, c, d, colour) {
      if (colour[0] > 0.03 || a[1] >= c[1] || (a[1] !== b[1] && a[1] !== d[1])) return;
      const width = Math.hypot(a[0] - c[0], a[2] - c[2]);
      if (width < 1) return;
      const u = a[0] * f.fx + a[2] * f.fz;
      const v = a[0] * f.rx + a[2] * f.rz;
      if (Math.abs(u) > 10.5) faces.add('end' + Math.sign(u));
      if (Math.abs(v) > 14) faces.add('side' + Math.sign(v));
    },
  };
  gothicTower({ stone: sink, steel: sink, concrete: sink }, f,
    { deckY: 10, waterY: 0, passage: 6.5, height: 56, halfL: 10.5, halfW: 14 });
  assert.equal(faces.size, 4, 'window panes on all four tower faces');
}

console.log('bridges: ok');
