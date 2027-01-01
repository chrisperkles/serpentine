// Things that move: paragliders thermalling over the real Gaisberg take-off sites (OSM
// sport=free_flying), Pinzgauer cattle grazing on OSM meadows, a flock of jackdaws at the
// summit, and road traffic (oncoming cars and motorbikes, the odd car overtaking). On Mallorca:
// goats, sailboats, tour coaches and other cyclists.

import * as THREE from 'three';
import type { OsmWorld } from '../geo/osm.ts';
import { pointAt, type Route, type RouteIndex, type RoutePoint } from '../geo/route.ts';
import { patchMaterial } from './atmosphere.ts';
import { loadModel } from './Landmarks.ts';
import { type CarKind, carModel, parkingBay } from './cars.ts';
import type { Biome } from './biome.ts';
import type { Heard, SourceKind } from '../audio/space.ts';
import { type LookKind, accessoryMaterial, dogGeometry, leashGeometry, pedicabGeometry, Person, PersonKit, strollerGeometry, surfboardGeometry, taxiSignGeometry, towelGeometry } from './People.ts';
import { parkBenches, type BenchSpot } from './Props.ts';
import { ASPHALT_LIFT } from './Road.ts';
import { Rider } from './Rider.ts';
import { tramAt, tramGeometry, tramLines, tramMaterial, type TramLine } from './Tram.ts';
import { WorldGroup } from './dispose.ts';
import { RioLife, rioMotorbike } from './rioLife.ts';
import { batchMeshes } from './batch.ts';
import { LON_CARS, londonBusGeometry, londonCrowdSpots, londonPavementLines, londonVehicleMaterial } from './londonLife.ts';
import { banffPavements } from './banffTown.ts';
import { banffParked, banffTraffic, buildBanffWildlife } from './banffLife.ts';

const CANOPIES = ['#f5a11a', '#d7263d', '#1b98e0', '#2bb673', '#f4d35e', '#7b2cbf', '#ff6b35', '#e0e0e0'];
const KITS = ['#e63946', '#1d3557', '#2a9d8f', '#f4a261', '#f1f1ee', '#111214', '#ffb703', '#8338ec'];
// city cyclists: more kits, shorts and bikes than the island's club riders
const CITY_KITS = [...KITS, '#e11d48', '#0ea5e9', '#84cc16', '#f97316', '#334155', '#f8fafc'];
const CITY_SHORTS = ['#111214', '#111214', '#1d3557', '#f1f1ee', '#e63946', '#2a9d8f'];
const CITY_BIKES = ['#e9e9e4', '#1a1c1f', '#c0392b', '#2c3e50', '#2a9d8f'];
// Vienna drives white, silver, black and grey; taxis are cream; the post is yellow
// (tinted() converts bus and people colours to linear twice; car paints only once)
const VIE_CARS = ['#f2f2ef', '#d9dbdd', '#9ea3a8', '#1f2329', '#1f2329', '#2d4a6b', '#f2f2ef', '#8c1c13', '#c9ccd0'];
// Australia drives white, silver and grey
const SYD_CARS = ['#f2f2ef', '#d9dbdd', '#9ea3a8', '#1f2329', '#8c1c13', '#2d4a6b', '#f2f2ef', '#c7a25a'];
const CAR_COLOURS = ['#5d6f86', '#b8bcc2', '#1f2329', '#8c1c13', '#f2f2ef', '#2d4a6b', '#4a5d3a', '#c7a25a'];

function rng(seed: number) {
  let s = seed >>> 0 || 1;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const MIX: CarKind[] = ['hatch', 'estate', 'suv', 'hatch', 'estate'];
const TAXI = ['#efe6c8', '#e8c40d'];
let mixCount = 0;

/** A parked car gets the asphalt of its bay under it: `edge` metres from its middle to the kerb. */
function bayed(o: THREE.Group, keep: number, edge: number): THREE.Group {
  o.add(parkingBay(-keep, edge, 1.15));
  return o;
}

/** Clone a model and give the listed materials their own colour. */
export function tinted(src: THREE.Group, names: string[], colour: string): THREE.Group {
  // a row of "hatchbacks" is a mix of bodies; taxis stay hatchbacks, their roof sign sits at that height
  const mixed = src.userData.car === 'hatch' && !TAXI.includes(colour);
  const o = mixed ? carModel(MIX[mixCount++ % MIX.length]) : src.clone(true);
  o.traverse((c) => {
    const m = c as THREE.Mesh;
    if (!m.isMesh) return;
    const swap = (mat: THREE.Material) => {
      if (!names.includes(mat.name)) return mat;
      const cl = mat.clone() as THREE.MeshStandardMaterial;
      cl.color.set(colour);
      // set() already converts from sRGB; the second conversion turns dark car paints black (other models are tuned to it)
      if (!mat.name.startsWith('car-')) cl.color.convertSRGBToLinear();
      if (/_body$/.test(mat.name)) {
        cl.metalness = 0.12;
        cl.roughness = 0.32;
      }
      patchMaterial(cl, { key: `tint:${mat.name}` });
      return cl;
    };
    m.material = Array.isArray(m.material) ? m.material.map(swap) : swap(m.material);
    m.castShadow = true;
  });
  return o;
}

interface Glider {
  obj: THREE.Object3D;
  cx: number;
  cz: number;
  base: number;
  r: number;
  w: number; // rad/s, sign = turn direction
  a: number;
  climb: number;
  drift: THREE.Vector2;
}

interface Cow {
  obj: THREE.Object3D;
  /** What may wear a bell (audio/places.ts decides where they do); deer and elk have none. */
  bell?: 'cow' | 'goat';
  yaw: number;
  turn: number;
  t: number;
}

interface Bird {
  obj: THREE.Group;
  wings: THREE.Object3D[];
  a: number;
  r: number;
  h: number;
  w: number;
  flap: number;
}

interface Walker {
  obj: THREE.Object3D;
  pts: Float32Array;
  seg: number;
  t: number;
  dir: 1 | -1;
  speed: number;
  phase: number;
  /** Rigged park person: legs swing instead of the whole figure bobbing. */
  rig?: Person;
  run?: boolean;
  /** City pavements: not yet put on a path near the rider. */
  fresh?: boolean;
  /** Fixed footway on Banff Avenue, outside the mobile crowd pool. */
  town?: boolean;
}

/** Someone on foot on a car-free drive: walking or running along the lane at the edge. */
interface Jogger {
  obj: THREE.Group;
  /** Everyone in the group (a runner, a pair, a dog walker, a parent with a pushchair). */
  people: Person[];
  run: boolean;
  /** A dog trotting beside the group (bobs with the stride). */
  dog?: THREE.Object3D;
  s: number;
  dir: 1 | -1;
  speed: number;
  lateral: number;
  phase: number;
  /** Not yet put on the road around the rider. */
  fresh: boolean;
  /** Where it starts in the view ahead at load and after a jump (m ahead of the rider; a hash of the rider's position shuffles who gets which). */
  slot: number;
  /** Sydney pavements: which side of the road (+1 right of the route heading, -1 left). */
  side?: 1 | -1;
}

/** Someone sitting on one of the park benches, kept on the benches near the rider. */
interface Sitter {
  obj: THREE.Object3D;
  seat: number;
}

/** A few people standing about on the lawn beside the drive, kept near the rider. */
interface Cluster {
  obj: THREE.Group;
  placed: boolean;
  s: number;
  /** Index into the spot list it stands on (Sydney beach and parking spots). */
  spot?: number;
}

/** A place beside the route where something can stand: a kerb space, a patch of sand. */
interface Spot {
  x: number;
  z: number;
  y: number;
  /** Route distance (m); spot lists are sorted by it. */
  s: number;
  /** Route heading there (rad). */
  h: number;
  /** Which side of the route: +1 right of its heading, -1 left. */
  side: 1 | -1;
  /** Sand at the water's edge (surfers) rather than dry beach. */
  wet?: boolean;
  /** Direction people stand facing (tram stops: towards the track), rad as for an object's rotation.y. */
  face?: number;
}

/** A footway or promenade near the route that pedestrians are put on, with its middle for finding the ones near the rider. */
interface WalkLine {
  pts: Float32Array;
  mx: number;
  mz: number;
}

/** A cyclist riding a mapped cycle path (the Ring's cycle tracks). */
interface PathRider {
  obj: Rider;
  line: number;
  d: number;
  dir: 1 | -1;
  speed: number;
  on: boolean;
}

/** A mapped cycle path with its length and the route distance of its middle. */
interface CycleLine {
  pts: Float32Array;
  cum: Float32Array;
  len: number;
  s: number;
}

/** A pedicab on the drive: a rider pedalling and sometimes passengers. */
interface Pedicab {
  obj: THREE.Group;
  rider: Person;
  s: number;
  speed: number;
  phase: number;
  lateral: number;
  on: boolean;
}

interface Vehicle {
  obj: THREE.Object3D;
  s: number;
  dir: 1 | -1;
  speed: number;
  lateral: number;
  targetLateral: number;
  overtaking: boolean;
}

/** The runs of a polyline (flat x, z) that keep `clear` metres from the route's centre line, sampled every 2 m. */
function offRoad(pts: ArrayLike<number>, index: RouteIndex, clear: number): number[][] {
  const out: number[][] = [];
  let run: number[] = [];
  const flush = () => {
    if (run.length >= 6) out.push(run);
    run = [];
  };
  for (let i = 0; i + 3 < pts.length; i += 2) {
    const ax = pts[i], az = pts[i + 1], dx = pts[i + 2] - ax, dz = pts[i + 3] - az;
    const n = Math.max(1, Math.ceil(Math.hypot(dx, dz) / 2));
    for (let k = i ? 1 : 0; k <= n; k++) {
      const x = ax + (dx * k) / n, z = az + (dz * k) / n;
      const on = index.nearest(x, z, clear);
      if (on.index >= 0 && on.dist < clear) flush();
      else run.push(x, z);
    }
  }
  flush();
  return out;
}

export class Life extends WorldGroup {
  private gliders: Glider[] = [];
  private cows: Cow[] = [];
  private birds: Bird[] = [];
  private vehicles: Vehicle[] = [];
  private walkers: Walker[] = [];
  private boats: { obj: THREE.Object3D; vx: number; vz: number; heel: number }[] = [];
  private groundAt: (x: number, z: number) => number = () => NaN;
  private cars: THREE.Group[] = [];
  private nextOncoming = 6;
  private nextOvertake = 40;
  private nextAhead = 15;
  private rand = rng(99);
  private route: Route | null = null;
  private tmp: Partial<RoutePoint> = {};
  private tmpR: Partial<RoutePoint> = {};
  /** Coaches drive slower than cars. */
  private coaches = new Set<THREE.Object3D>();
  private motos = new Set<THREE.Object3D>();
  private cyclistPool: Rider[] = [];
  private cyclists: { obj: Rider; s: number; dir: 1 | -1; speed: number; lateral: number; climbing: boolean }[] = [];
  private nextDescender = 6;
  private nextClimber = 2;
  private carFree = false;
  /** +1 drive on the right, -1 on the left (biome.leftHand). */
  private keep = 1;
  private suburb = false;
  /** Lane centre of other traffic (m from the route line, to the right of its own heading): city carriageways are wider. */
  private lane = 1.6;
  /** Vienna: people on the pavements, cyclists, cars stay (biome.streetLife). */
  private streetLife = false;
  /** London: red buses, black cabs, a British palette (biome.id). */
  private london = false;
  /** London: tourists standing about at the Palace, Piccadilly Circus, Trafalgar Square, Tower Bridge and Westminster (shown near the rider). */
  private crowds: { obj: THREE.Group; s: number }[] = [];
  private standSpots: { x: number; z: number; s: number; h: number }[] = [];
  /** Tram track pieces with the route distance every 15 m along them, and the trams running on them. */
  private tramTracks: { line: TramLine; ss: number[] }[] = [];
  private trams: { obj: THREE.Mesh; track: number; s: number; speed: number; on: boolean }[] = [];
  private halfWidth = 3.1;
  private joggers: Jogger[] = [];
  private benches: BenchSpot[] = [];
  private sitters: Sitter[] = [];
  private seatTaken = new Set<number>();
  private clusters: Cluster[] = [];
  private pedicabs: Pedicab[] = [];
  private index: RouteIndex | null = null;
  /** Sydney: last rider position (a jump re-seeds the traffic), kerb spaces, parked cars, beach spots and the beach crowd. */
  private lastS = NaN;
  private parkSpots: Spot[] = [];
  private parked: Cluster[] = [];
  private beachSpots: Spot[] = [];
  private wetSpots: Spot[] = [];
  private beachers: Cluster[] = [];
  private surfers: Cluster[] = [];
  /** Per route sample: sand within ~150 m, so pavements near the beach are busier. */
  private coastal: Uint8Array | null = null;
  private coverAt: (x: number, z: number) => number = () => 0;
  /** The route moved by more than a view since the last frame (or this is the first): the crowd is dealt out again. */
  private jumped = true;
  /** A city's crowd is still being built: nothing moves yet, so the first deal happens once everyone exists. */
  private pending = false;
  get ready() { return !this.pending; }
  /** City streets and Sydney are busy: traffic every few seconds, not every half minute. */
  private busy = false;
  /** Footways near the route where pedestrians are pooled around the rider. */
  private walkLines: WalkLine[] = [];
  private cycleLines: CycleLine[] = [];
  private pathRiders: PathRider[] = [];
  /** Vienna tram stops: platforms near the route, spots along them and the groups waiting there. */
  private stopSpots: Spot[] = [];
  private stops: Cluster[] = [];
  /** Rio's Sunday seafront, taxis, lagoon and birds (rioLife.ts). */
  private rio: RioLife | null = null;

  async build(...args: Parameters<Life['populate']>) {
    await this.populate(...args);
    // the cyclists swap in their model when it has loaded: batched before, they would keep the primitive shapes
    await Promise.all(this.children.map((o) => (o instanceof Rider ? o.ready : null)));
    batchMeshes(this);
  }

  private async populate(
    route: Route,
    index: RouteIndex,
    osm: OsmWorld,
    groundAt: (x: number, z: number) => number,
    coverAt: (x: number, z: number) => number,
    biome?: Biome,
    halfWidth = 3.1,
  ) {
    this.route = route;
    this.groundAt = groundAt;
    this.carFree = biome?.carFree === true;
    this.keep = biome?.leftHand ? -1 : 1;
    this.suburb = biome?.suburb === true;
    this.streetLife = biome?.streetLife === true;
    this.london = biome?.id === 'london';
    // Rio uses a flush city pavement but has its own moving beach and lagoon life.
    this.busy = this.suburb || this.streetLife || biome?.id === 'rio';
    this.pending = this.busy || this.carFree;
    if (this.streetLife) this.lane = 2.0;
    this.halfWidth = halfWidth;
    const r = rng(7);
    // --- paragliders over the take-off sites
    const takeoffs = osm.pois.filter((p) => p.kind === 'takeoff');
    if (takeoffs.length) {
      const glider = await loadModel('paraglider.glb');
      const peak = osm.pois.find((p) => p.kind === 'peak') ?? takeoffs[0];
      for (let i = 0; i < 6; i++) {
        const t = takeoffs[i % takeoffs.length];
        // out over the slope below the take-off, away from the summit
        let dx = t.x - peak.x, dz = t.z - peak.z;
        const dl = Math.hypot(dx, dz) || 1;
        dx /= dl;
        dz /= dl;
        const out = 180 + r() * 380;
        const cx = t.x + dx * out + (r() - 0.5) * 200;
        const cz = t.z + dz * out + (r() - 0.5) * 200;
        const g = groundAt(t.x, t.z);
        const obj = tinted(glider, ['pg_a'], CANOPIES[i % CANOPIES.length]);
        obj.scale.setScalar(1);
        this.add(obj);
        this.gliders.push({
          obj, cx, cz, base: (Number.isFinite(g) ? g : 1250) + 60 + r() * 260, r: 45 + r() * 70,
          w: (r() < 0.5 ? -1 : 1) * (9.5 + r() * 2) / (45 + r() * 70), a: r() * Math.PI * 2, climb: r() * 10,
          drift: new THREE.Vector2(r() - 0.5, r() - 0.5).multiplyScalar(0.6),
        });
      }
    }
    if (biome?.id === 'mediterranean') await this.buildMediterranean(route, index, groundAt, coverAt, r);
    if (this.suburb) {
      // a suburb: no cattle, gliders or jackdaws; cars on the left, people on the paths
      this.index = index;
      this.coverAt = coverAt;
      await this.buildSuburb(index, osm, r);
      this.pending = false;
      return;
    }
    if (this.carFree) {
      // a city park: no cattle, no cars; people instead
      this.index = index;
      this.coverAt = coverAt;
      await this.buildPark(route, index, osm, r);
      this.pending = false;
      return;
    }
    // --- cattle: herds on meadows near the road (not in a city: its lawns are parks)
    const cow = await loadModel('cow.glb');
    let herds = 0;
    // the Rockies have no cattle: elk, deer and bighorn sheep graze and turn their heads the same way
    if (biome?.banffLife) {
      // Walking routes in the townsite share the normal pedestrian animation.
      // Anchor them to mapped paths so they never respawn in the wilderness.
      const kit = PersonKit.forPark();
      const rand = rng(731);
      for (const pts of banffPavements(route, index, osm, halfWidth)) {
        const n = pts.length / 2 - 1;
        const count = Math.min(7, Math.ceil(n / 6));
        for (let k = 0; k < count; k++) {
          const p = kit.rigged(kit.look('city', rand), 0.9 + rand() * 0.18, 'walk');
          this.add(p);
          // Spread people by distance. An OSM segment can span a whole block.
          const f = (k + 0.15 + rand() * 0.7) * n / count;
          this.walkers.push({ obj: p, rig: p, pts, seg: Math.floor(f), t: f % 1,
            dir: rand() < 0.5 ? 1 : -1, speed: 0.99 + rand() * 0.48, phase: rand() * 6.28, town: true });
        }
      }
      this.add(...banffParked(route, osm, halfWidth));
      for (const o of buildBanffWildlife(route, index, groundAt, coverAt, halfWidth)) {
        this.add(o);
        this.cows.push({ obj: o, yaw: o.rotation.y, turn: 0, t: r() * 15 });
      }
    }
    for (let tries = 0; tries < 400 && herds < 6 && !biome?.streets && !biome?.banffLife; tries++) {
      const i = Math.floor(r() * route.n);
      const h = route.heading[i];
      const side = r() < 0.5 ? -1 : 1;
      const d = 35 + r() * 160;
      const hx = route.x[i] + Math.cos(h) * d * side;
      const hz = route.z[i] + Math.sin(h) * d * side;
      if (coverAt(hx, hz) !== 1) continue;
      if (index.nearest(hx, hz, 30).index >= 0) continue;
      const count = 3 + Math.floor(r() * 5);
      let placed = 0;
      for (let k = 0; k < count * 3 && placed < count; k++) {
        const x = hx + (r() - 0.5) * 50, z = hz + (r() - 0.5) * 50;
        if (coverAt(x, z) !== 1) continue;
        const y = groundAt(x, z);
        const y2 = groundAt(x + 2, z);
        if (!Number.isFinite(y) || Math.abs(y2 - y) > 1.0) continue;
        const o = cow.clone(true);
        o.position.set(x, y - 0.02, z);
        const yaw = r() * Math.PI * 2;
        o.rotation.y = yaw;
        o.scale.setScalar(0.92 + r() * 0.16);
        o.traverse((c) => ((c as THREE.Mesh).castShadow = true));
        this.add(o);
        this.cows.push({ obj: o, bell: 'cow', yaw, turn: 0, t: r() * 20 });
        placed++;
      }
      if (placed) herds++;
    }
    // --- jackdaws around the summit
    const peak = osm.pois.find((p) => p.kind === 'peak');
    if (peak) {
      const y0 = groundAt(peak.x, peak.z);
      const black = patchMaterial(new THREE.MeshLambertMaterial({ color: 0x141416, side: THREE.DoubleSide }), { key: 'bird' });
      const body = new THREE.ConeGeometry(0.07, 0.36, 5).rotateX(Math.PI / 2);
      const wingGeo = new THREE.BufferGeometry();
      wingGeo.setAttribute('position', new THREE.Float32BufferAttribute([0, 0, 0.1, 0.38, 0, -0.02, 0, 0, -0.12], 3));
      wingGeo.computeVertexNormals();
      for (let i = 0; i < 16; i++) {
        const g = new THREE.Group();
        g.add(new THREE.Mesh(body, black));
        const wings: THREE.Object3D[] = [];
        for (const s of [1, -1]) {
          const w = new THREE.Mesh(wingGeo, black);
          w.scale.x = s;
          g.add(w);
          wings.push(w);
        }
        g.scale.setScalar(1.6);
        this.add(g);
        this.birds.push({
          obj: g, wings, a: r() * Math.PI * 2, r: 30 + r() * 60, h: (Number.isFinite(y0) ? y0 : 1280) + 15 + r() * 45,
          w: (0.25 + r() * 0.2) * (r() < 0.8 ? 1 : -1), flap: r() * 10,
        });
        g.userData.cx = peak.x - 60;
        g.userData.cz = peak.z - 40;
      }
    }
    // --- hikers: groups at the summit, viewpoints and take-offs; walkers on the footpaths around it
    if (peak) {
      const [standSrc, walkSrc] = await Promise.all([loadModel('person-stand.glb'), loadModel('person-walk.glb')]);
      const JACKETS = ['#c0392b', '#e67e22', '#2e86de', '#f1c40f', '#27ae60', '#8e44ad', '#7f8c8d', '#16a085', '#d35400', '#34495e'];
      const spots = osm.pois.filter((p) => ['peak', 'viewpoint', 'takeoff', 'cross', 'bench', 'board'].includes(p.kind) && Math.hypot(p.x - peak.x, p.z - peak.z) < 700);
      let k = 0;
      for (const sp of spots) {
        const n = sp.kind === 'peak' || sp.kind === 'viewpoint' ? 3 + Math.floor(r() * 3) : sp.kind === 'takeoff' ? 2 + Math.floor(r() * 2) : r() < 0.5 ? 1 : 0;
        for (let i = 0; i < n; i++) {
          const a = r() * Math.PI * 2, d = 2 + r() * 6;
          const x = sp.x + Math.cos(a) * d, z = sp.z + Math.sin(a) * d;
          const y = groundAt(x, z);
          if (!Number.isFinite(y) || index.nearest(x, z, 6).index >= 0) continue;
          const o = tinted(standSrc, ['person_body'], JACKETS[k++ % JACKETS.length]);
          o.position.set(x, y - 0.03, z);
          // looking out over the view, away from the summit
          o.rotation.y = Math.atan2(x - peak.x, -(z - peak.z)) * -1 + (r() - 0.5) * 0.8;
          o.scale.setScalar(0.92 + r() * 0.14);
          this.add(o);
        }
      }
      const paths = osm.roads.filter(
        (l) => ['path', 'footway', 'track'].includes(l.kind) && l.pts.length >= 4 && Math.hypot(l.pts[0] - peak.x, l.pts[1] - peak.z) < 900,
      );
      for (let i = 0; i < 18 && paths.length; i++) {
        const l = paths[Math.floor(r() * paths.length)];
        const o = tinted(walkSrc, ['person_body'], JACKETS[(k++ * 3) % JACKETS.length]);
        o.scale.setScalar(0.92 + r() * 0.14);
        this.add(o);
        this.walkers.push({
          obj: o, pts: l.pts, seg: Math.floor(r() * (l.pts.length / 2 - 1)), t: r(), dir: r() < 0.5 ? 1 : -1,
          speed: 1.0 + r() * 0.4, phase: r() * 10,
        });
      }
    }
    // --- vehicle models for traffic (a city street builds its own set)
    if (!this.streetLife) {
      const [hatch, van, moto] = await Promise.all([loadModel('car-hatchback.glb'), loadModel('car-van.glb'), loadModel('motorbike.glb')]);
      for (let i = 0; i < 4; i++) this.cars.push(tinted(hatch, ['car-hatchback_body'], CAR_COLOURS[i * 2 % CAR_COLOURS.length]));
      for (let i = 0; i < 2; i++) this.cars.push(tinted(van, ['car-van_body'], CAR_COLOURS[(i * 3 + 4) % CAR_COLOURS.length]));
      for (let i = 0; i < 3; i++) this.addMoto(biome?.id === 'rio' ? rioMotorbike(CANOPIES[i + 1]) : tinted(moto, ['moto_tank'], CANOPIES[i + 1]));
      if (biome?.banffLife) {
        // pickups, SUVs and motorhomes, and the white tour coaches of the lake and the hot springs
        for (const v of banffTraffic()) this.cars.push(v);
        const coach = tinted(await loadModel('bus.glb'), ['bus_body'], '#f4f4f0');
        this.cars.push(coach);
        this.coaches.add(coach);
      }
      for (const c of this.cars) {
        c.visible = false;
        this.add(c);
      }
    }
    if (biome?.id === 'rio') {
      this.index = index;
      this.coverAt = coverAt;
      await this.buildRio(index, osm);
      this.pending = false;
    }
    if (this.streetLife) {
      this.index = index;
      await this.buildStreet(route, index, osm, r);
      this.pending = false;
    }
  }

  /**
   * A city street (Vienna Ring): traffic on the carriageway and cars at the kerb from the first frame, people on the
   * pavements mapped as footways (pooled around the rider), small groups standing about, queues at the tram stops,
   * cyclists on the mapped cycle paths and in the carriageway. Everyone keeps clear of the asphalt.
   */
  private async buildStreet(route: Route, index: RouteIndex, osm: OsmWorld, r: () => number) {
    const [kit, hatch, van, moto, bus] = await Promise.all([
      PersonKit.forPark(), loadModel('car-hatchback.glb'), loadModel('car-van.glb'), loadModel('motorbike.glb'), loadModel('bus.glb'),
    ]);
    const acc = accessoryMaterial();
    const clear = this.halfWidth + 2.2;
    const busGeo = this.london ? londonBusGeometry() : null, vehMat = this.london ? londonVehicleMaterial() : null;
    // --- traffic and parked cars: tinted bases are cloned, so the clones share geometry and materials
    const lon = this.london;
    const taxi = () => {
      if (lon) return carModel('cab', '#0e0f12');
      const o = tinted(hatch, ['car-hatchback_body'], '#efe6c8');
      const sign = new THREE.Mesh(taxiSignGeometry(), acc);
      sign.position.set(0, 1.48, 0);
      o.add(sign);
      return o;
    };
    const carColours = lon ? LON_CARS : VIE_CARS;
    for (const c of carColours) this.cars.push(tinted(hatch, ['car-hatchback_body'], c));
    this.cars.push(taxi(), taxi());
    // Austrian Post is yellow; London's vans are white
    for (const c of lon ? ['#f2f2ef', '#f2f2ef', '#9ea3a8'] : ['#f2f2ef', '#ffd200', '#d9dbdd']) this.cars.push(tinted(van, ['car-van_body'], c));
    if (lon) {
      // cabs and buses are most of what a rider meets on Regent Street and the Strand
      for (let i = 0; i < 4; i++) this.cars.push(taxi());
      for (let i = 0; i < 6; i++) {
        const b = new THREE.Mesh(busGeo!, vehMat!);
        b.castShadow = true;
        const holder = new THREE.Group().add(b) as THREE.Group;
        this.cars.push(holder);
        this.coaches.add(holder);
      }
    } else {
      // Wiener Linien buses are red and white
      const vbus = tinted(tinted(bus, ['bus_body'], '#c1121f'), ['bus_stripe'], '#f4f4f2');
      this.cars.push(vbus);
      this.coaches.add(vbus);
    }
    for (let i = 0; i < 2; i++) this.addMoto(tinted(moto, ['moto_tank'], CANOPIES[i + 1]));
    for (const c of this.cars) {
      c.visible = false;
      this.add(c);
    }
    const bases = [...(this.london ? LON_CARS : VIE_CARS).map((c) => tinted(hatch, ['car-hatchback_body'], c)), tinted(van, ['car-van_body'], '#f2f2ef'), tinted(van, ['car-van_body'], this.london ? '#9ea3a8' : '#ffd200'), taxi()];
    for (let i = 0; i < 18; i++) {
      const o = bayed(bases[(i * 5) % bases.length].clone(true), this.keep, 1.25);
      o.visible = false;
      this.add(o);
      this.parked.push({ obj: o, placed: false, s: 0 });
    }
    const lines = tramLines(osm, index, this.halfWidth + 0.4);
    this.streetSpots(route, index, osm, lines);
    // --- pavements: footways near the route whose every node is off the carriageway, long enough not to pace to and fro
    for (const l of osm.roads) {
      if (!['footway', 'pedestrian', 'path'].includes(l.kind) || l.pts.length < 6) continue;
      let len = 0, ok = true;
      for (let i = 0; i < l.pts.length; i += 2) {
        if (i) len += Math.hypot(l.pts[i] - l.pts[i - 2], l.pts[i + 1] - l.pts[i - 1]);
        if (index.nearest(l.pts[i], l.pts[i + 1], clear).index >= 0) { ok = false; break; }
      }
      if (!ok || len < 40) continue;
      const m = Math.floor(l.pts.length / 4) * 2;
      if (index.nearest(l.pts[m], l.pts[m + 1], 110).index < 0) continue;
      this.walkLines.push({ pts: l.pts, mx: l.pts[m], mz: l.pts[m + 1] });
    }
    // London: pavements everywhere, so a chase frame on any street has people walking on it
    if (this.london) this.walkLines.push(...londonPavementLines(route, osm, this.groundAt, this.halfWidth, r));
    for (let i = 0; i < (this.london ? 230 : 84) && this.walkLines.length; i++) {
      const run = r() < (this.london ? 0.14 : 0.09);
      const p = kit.rigged(kit.look(run ? 'run' : 'city', r), 0.93 + r() * 0.12, run ? 'run' : 'walk');
      p.visible = false;
      this.add(p);
      this.walkers.push({
        obj: p, rig: p, run, pts: this.walkLines[0].pts, seg: 0, t: 0, dir: r() < 0.5 ? 1 : -1,
        speed: run ? 2.4 + r() * 0.8 : 1.0 + r() * 0.5, phase: r() * 10, fresh: true,
      });
    }
    // places to stand: points along those pavements, found once and handed out ahead of the rider
    for (const l of this.walkLines) {
      for (let i = 0; i + 3 < l.pts.length; i += 2) {
        const x = (l.pts[i] + l.pts[i + 2]) / 2, z = (l.pts[i + 1] + l.pts[i + 3]) / 2;
        const near = index.nearest(x, z, 60);
        if (near.index < 0 || near.dist < clear + 0.8) continue;
        this.standSpots.push({ x, z, s: near.index * route.step, h: route.heading[near.index] });
      }
    }
    for (let i = 0; i < (this.london ? 80 : 30); i++) {
      const g = this.crowd(kit, 'city', 1 + Math.floor(r() * 3.2), r, 0.2);
      g.visible = false;
      this.add(g);
      this.clusters.push({ obj: g, placed: false, s: 0 });
    }
    if (this.london) {
      for (const sp of londonCrowdSpots(route, osm, this.groundAt, this.halfWidth, r)) {
        if (r() > 0.2) continue;
        const g = this.crowd(kit, 'city', 1 + Math.floor(r() * 4), r, 0.2);
        g.position.set(sp.x, sp.y, sp.z);
        g.rotation.y = r() * Math.PI * 2;
        g.visible = false;
        this.add(g);
        this.crowds.push({ obj: g, s: sp.s });
      }
    }
    // waiting at the tram stops: two to five people in a row along the platform, facing the track
    this.tramStops(route, index, osm, lines);
    for (let i = 0; this.stopSpots.length && i < 12; i++) {
      const g = new THREE.Group();
      const n = 2 + Math.floor(r() * 3.6);
      for (let k = 0; k < n; k++) {
        const m = kit.standing(kit.look('city', r), 0.94 + r() * 0.1);
        m.position.set((k - (n - 1) / 2) * 0.85 + (r() - 0.5) * 0.3, 0, (r() - 0.5) * 0.35);
        m.rotation.y = (r() - 0.5) * 0.6;
        g.add(m);
      }
      g.visible = false;
      this.add(g);
      this.stops.push({ obj: g, placed: false, s: 0 });
    }
    // cyclists ride the mapped cycle paths beside the carriageway (cars share it with trams and buses, not with riders)
    this.cycleTracks(route, index, osm);
    if (this.cycleLines.length) {
      for (let i = 0; i < 7; i++) {
        const c = new Rider({ kit: CITY_KITS[Math.floor(r() * CITY_KITS.length)], accent: CITY_SHORTS[Math.floor(r() * CITY_SHORTS.length)], bike: CITY_BIKES[Math.floor(r() * CITY_BIKES.length)] });
        c.visible = false;
        this.add(c);
        this.pathRiders.push({ obj: c, line: 0, d: 0, dir: 1, speed: 4 + r() * 2.5, on: false });
      }
    }
    // London: other cyclists on the road (the carriageways are the bike lanes of The Mall and the Embankment)
    if (this.london) this.makeCyclists(10, r);
    // trams on the track Props laid (the same pieces: cut where they would cross the carriageway)
    const tmp = { x: 0, z: 0, dx: 0, dz: 0 };
    for (const line of lines) {
      if (line.len < 80) continue;
      const ss: number[] = [];
      for (let d = 0; d <= line.len; d += 15) {
        tramAt(line, Math.min(d, line.len - 0.01), tmp);
        const nr = index.nearest(tmp.x, tmp.z, 260);
        ss.push(nr.index < 0 ? -1 : nr.index * route.step);
      }
      this.tramTracks.push({ line, ss });
    }
    if (this.tramTracks.length) {
      const geo = tramGeometry(), mat = tramMaterial();
      for (let i = 0; i < 2; i++) {
        const m = new THREE.Mesh(geo, mat);
        m.castShadow = true;
        m.visible = false;
        this.add(m);
        this.trams.push({ obj: m, track: 0, s: 0, speed: 6 + r() * 3, on: false });
      }
    }
  }

  /** A few people standing about, turned in towards each other like friends chatting (alone: looking any way). */
  private crowd(kit: PersonKit, look: LookKind, n: number, r: () => number, kids = 0.15): THREE.Group {
    const g = new THREE.Group();
    const rad = 0.55 + r() * 0.35, a0 = r() * Math.PI * 2;
    for (let k = 0; k < n; k++) {
      const kid = n > 1 && k === n - 1 && r() < kids;
      const m = kit.standing(kit.look(look, r), kid ? 0.62 : 0.93 + r() * 0.1);
      const a = a0 + (k / n) * Math.PI * 2;
      m.position.set(n === 1 ? 0 : Math.cos(a) * rad, 0, n === 1 ? 0 : Math.sin(a) * rad);
      // the figures face -Z: this turns them in towards the middle of the group
      m.rotation.y = n === 1 ? (r() - 0.5) * 1.4 : Math.atan2(Math.cos(a), Math.sin(a)) + (r() - 0.5) * 0.7;
      g.add(m);
    }
    return g;
  }

  /** `n` cyclists for the carriageway, each with their own kit, shorts and bike. */
  private makeCyclists(n: number, r: () => number) {
    for (let i = 0; i < n; i++) {
      const c = new Rider({ kit: CITY_KITS[Math.floor(r() * CITY_KITS.length)], accent: CITY_SHORTS[Math.floor(r() * CITY_SHORTS.length)], bike: CITY_BIKES[Math.floor(r() * CITY_BIKES.length)] });
      c.visible = false;
      this.add(c);
      this.cyclistPool.push(c);
    }
  }

  /**
   * Kerb spaces beside a city carriageway where a car can stand: flat ground off the road, clear of trunks, lamps,
   * benches, tram track and the mouths of side streets.
   */
  private streetSpots(route: Route, index: RouteIndex, osm: OsmWorld, tram: TramLine[]) {
    const hw = this.halfWidth;
    const cell = 12;
    const grid = (xs: number[]) => {
      const g = new Map<number, number[]>();
      for (let i = 0; i < xs.length; i += 2) {
        const k = Math.floor(xs[i] / cell) * 100003 + Math.floor(xs[i + 1] / cell);
        const l = g.get(k);
        if (l) l.push(xs[i], xs[i + 1]);
        else g.set(k, [xs[i], xs[i + 1]]);
      }
      return g;
    };
    const near = (g: Map<number, number[]>, x: number, z: number, d: number) => {
      for (let a = Math.floor((x - d) / cell); a <= Math.floor((x + d) / cell); a++) {
        for (let b = Math.floor((z - d) / cell); b <= Math.floor((z + d) / cell); b++) {
          const l = g.get(a * 100003 + b);
          if (l) for (let i = 0; i < l.length; i += 2) if (Math.hypot(l[i] - x, l[i + 1] - z) < d) return true;
        }
      }
      return false;
    };
    const solid: number[] = [];
    for (let i = 0; i + 1 < osm.trees.length; i += 2) solid.push(osm.trees[i], osm.trees[i + 1]);
    for (const p of osm.pois) if (['street_lamp', 'bench', 'bus_stop', 'shelter'].includes(p.kind)) solid.push(p.x, p.z);
    const track: number[] = [];
    for (const l of tram) {
      for (let d = 0; d <= l.len; d += 2.5) {
        const o = { x: 0, z: 0, dx: 0, dz: 0 };
        tramAt(l, Math.min(d, l.len - 0.01), o);
        track.push(o.x, o.z);
      }
    }
    const side: number[] = [];
    for (const l of osm.roads) {
      if (['path', 'footway', 'pedestrian', 'cycleway', 'steps', 'track', 'corridor', 'platform', 'busway'].includes(l.kind)) continue;
      for (let i = 0; i + 3 < l.pts.length; i += 2) {
        const ax = l.pts[i], az = l.pts[i + 1], bx = l.pts[i + 2], bz = l.pts[i + 3];
        const n = Math.max(1, Math.ceil(Math.hypot(bx - ax, bz - az) / 4));
        for (let k = 0; k < n; k++) {
          const x = ax + ((bx - ax) * k) / n, z = az + ((bz - az) * k) / n;
          if (index.nearest(x, z, 40).index < 0 || index.nearest(x, z, hw + 1.5).index >= 0) continue;
          side.push(x, z);
        }
      }
    }
    const solidG = grid(solid), trackG = grid(track), sideG = grid(side);
    const hash = (i: number, k: number) => {
      const x = Math.sin(i * 12.9898 + k * 78.233) * 43758.5453;
      return x - Math.floor(x);
    };
    const stepI = Math.max(1, Math.round(7 / route.step));
    for (let i = 2; i < route.n - 2; i += stepI) {
      const h = route.heading[i], rx = Math.cos(h), rz = Math.sin(h), fx = Math.sin(h), fz = -Math.cos(h);
      const s = i * route.step;
      for (const sd of [-1, 1] as const) {
        if (hash(i, sd + 5) > 0.55) continue;
        const x = route.x[i] + rx * sd * (hw + 1.25), z = route.z[i] + rz * sd * (hw + 1.25);
        const clearOf = (g: Map<number, number[]>, d: number) => [-1.7, 0, 1.7].every((o) => !near(g, x + fx * o, z + fz * o, d));
        if (!clearOf(solidG, 1.5) || !clearOf(trackG, 2.2) || near(sideG, x, z, 8)) continue;
        if ([-2, 2].some((o) => index.nearest(x + fx * o, z + fz * o, hw + 0.4).index >= 0)) continue;
        const y = this.groundAt(x, z);
        if (!Number.isFinite(y) || Math.abs(y - route.ele[i]) > 0.5) continue;
        this.parkSpots.push({ x, z, y, s, h, side: sd });
      }
    }
  }

  /** Spots along the mapped tram platforms (OSM highway=platform) near the route, each turned to the nearest track. */
  private tramStops(route: Route, index: RouteIndex, osm: OsmWorld, tram: TramLine[]) {
    const hw = this.halfWidth;
    const o = { x: 0, z: 0, dx: 0, dz: 0 };
    const tracks: number[] = [];
    for (const l of tram) {
      for (let d = 0; d <= l.len; d += 3) {
        tramAt(l, Math.min(d, l.len - 0.01), o);
        tracks.push(o.x, o.z);
      }
    }
    for (const l of osm.roads) {
      if (l.kind !== 'platform' || l.pts.length < 4) continue;
      for (let i = 0; i + 3 < l.pts.length; i += 2) {
        const ax = l.pts[i], az = l.pts[i + 1], bx = l.pts[i + 2], bz = l.pts[i + 3];
        const len = Math.hypot(bx - ax, bz - az);
        for (let d = 2; d < len - 1; d += 6) {
          const x = ax + ((bx - ax) * d) / len, z = az + ((bz - az) * d) / len;
          const nr = index.nearest(x, z, 70);
          if (nr.index < 0 || nr.dist < hw + 1.2) continue;
          let best = 1e9, tx = 0, tz = 0;
          for (let k = 0; k < tracks.length; k += 2) {
            const dd = Math.hypot(tracks[k] - x, tracks[k + 1] - z);
            if (dd < best) { best = dd; tx = tracks[k]; tz = tracks[k + 1]; }
          }
          if (best > 14) continue;
          const y = this.groundAt(x, z);
          if (!Number.isFinite(y)) continue;
          // facing the track: the figures face -Z, so turn -Z onto the way to the track
          this.stopSpots.push({ x, z, y, s: nr.index * route.step, h: route.heading[nr.index], side: 1, face: Math.atan2(-(tx - x), -(tz - z)) });
        }
      }
    }
    this.stopSpots.sort((a, b) => a.s - b.s);
  }

  /** Mapped cycle paths (OSM highway=cycleway) beside the carriageway: long enough to ride, never entering the road. */
  private cycleTracks(route: Route, index: RouteIndex, osm: OsmWorld) {
    const hw = this.halfWidth;
    for (const l of osm.roads) {
      if (l.kind !== 'cycleway' || l.pts.length < 6) continue;
      const n = l.pts.length / 2;
      const cum = new Float32Array(n);
      let ok = true;
      for (let i = 0; i < n; i++) {
        if (i) cum[i] = cum[i - 1] + Math.hypot(l.pts[i * 2] - l.pts[i * 2 - 2], l.pts[i * 2 + 1] - l.pts[i * 2 - 1]);
        if (index.nearest(l.pts[i * 2], l.pts[i * 2 + 1], hw + 0.6).index >= 0) { ok = false; break; }
      }
      if (!ok || cum[n - 1] < 35) continue;
      const m = Math.floor(n / 2) * 2;
      const nr = index.nearest(l.pts[m], l.pts[m + 1], 60);
      if (nr.index < 0) continue;
      this.cycleLines.push({ pts: l.pts, cum, len: cum[n - 1], s: nr.index * route.step });
    }
  }

  /** Trams run along their track at the speed of a city tram and are set down again ahead of the rider when they leave the picture. */
  private tram(dt: number, route: Route, riderS: number, riderDir: 1 | -1) {
    const L = route.length;
    const relOf = (s: number) => {
      let rel = (s - riderS) * riderDir;
      if (route.loop) rel = ((((rel + L / 2) % L) + L) % L) - L / 2;
      return rel;
    };
    const tmp = { x: 0, z: 0, dx: 0, dz: 0 };
    for (const t of this.trams) {
      if (t.on) {
        t.s += t.speed * dt;
        const tr = this.tramTracks[t.track];
        const sr = tr.ss[Math.min(tr.ss.length - 1, Math.floor(t.s / 15))];
        const rel = sr < 0 ? 9999 : relOf(sr);
        if (t.s >= tr.line.len - 14 || rel < -150 || rel > 650) t.on = false;
      }
      if (!t.on) {
        t.obj.visible = false;
        for (let tries = 0; tries < 20; tries++) {
          const ti = Math.floor(this.rand() * this.tramTracks.length);
          const tr = this.tramTracks[ti];
          const k = Math.floor(this.rand() * tr.ss.length);
          if (tr.ss[k] < 0 || k * 15 > tr.line.len - 60 || k * 15 < 14) continue;
          const rel = relOf(tr.ss[k]);
          if (rel < 70 || rel > 420) continue;
          t.track = ti;
          t.s = k * 15;
          t.on = true;
          break;
        }
        if (!t.on) continue;
      }
      const line = this.tramTracks[t.track].line;
      tramAt(line, t.s, tmp);
      const y = this.groundAt(tmp.x, tmp.z);
      if (!Number.isFinite(y)) { t.obj.visible = false; continue; }
      t.obj.position.set(tmp.x, y + 0.1, tmp.z);
      t.obj.rotation.y = Math.atan2(-tmp.dx, -tmp.dz);
      t.obj.visible = true;
    }
  }

  /** Groups standing on the pavements, set down ahead of the rider as the old ones fall behind. */
  private gatherStreet(route: Route, riderS: number, riderDir: 1 | -1) {
    if (!this.standSpots.length) return;
    const L = route.length;
    const relOf = (s: number) => {
      let rel = (s - riderS) * riderDir;
      if (route.loop) rel = ((((rel + L / 2) % L) + L) % L) - L / 2;
      return rel;
    };
    for (const c of this.clusters) {
      if (c.placed && relOf(c.s) > -80) continue;
      c.placed = false;
      c.obj.visible = false;
      for (let tries = 0; tries < 24; tries++) {
        const sp = this.standSpots[Math.floor(this.rand() * this.standSpots.length)];
        const rel = relOf(sp.s);
        if (rel < (c.s === 0 ? 15 : 60) || rel > (c.s === 0 ? 520 : 460)) continue;
        if (this.clusters.some((o) => o !== c && o.placed && Math.hypot(o.obj.position.x - sp.x, o.obj.position.z - sp.z) < 18)) continue;
        const y = this.groundAt(sp.x, sp.z);
        if (!Number.isFinite(y)) continue;
        c.obj.position.set(sp.x, y, sp.z);
        c.obj.rotation.y = this.rand() * Math.PI * 2;
        c.obj.visible = true;
        c.placed = true;
        c.s = sp.s;
        break;
      }
    }
  }

  /**
   * Central Park's drives are closed to cars: runners (alone, in pairs, trios and club packs), walkers, dog walkers and
   * parents with pushchairs keep to the lane on the inside of the loop; people sit on the benches and stand
   * about on the lawns; pedicabs and cyclists share the drive; the footpaths beside it are busy too.
   * Who stands where is dealt out from the rider's position (jog, gather, sit), so no two starts show the same scene.
   */
  private async buildPark(route: Route, index: RouteIndex, osm: OsmWorld, r: () => number) {
    const kit = PersonKit.forPark();
    const acc = accessoryMaterial();
    const person = (run: boolean, sc = 0.93 + r() * 0.12) => kit.rigged(kit.look(run ? 'run' : 'walk', r), sc, run ? 'run' : 'walk');
    const DOGS: [string, string][] = [['#b8864b', '#5a3b1c'], ['#1c1b1b', '#0d0d0d'], ['#e6dfd0', '#a89b84'], ['#6b4a2f', '#2d1d10'], ['#9a9a96', '#4d4d4a']];
    const STROLLERS = ['#243a5e', '#3d3f44', '#8a2f2a', '#2c5a47', '#c9a227', '#5a6b7a'];
    // on the drive, by share: a lone runner, a pair, a trio, a club pack, a lone walker, walkers, a dog walker,
    // a runner with a dog, a parent with a pushchair, a parent and child
    type Kind = 'solo' | 'pair' | 'trio' | 'pack' | 'walker' | 'walkers' | 'dog' | 'rundog' | 'pram' | 'kid';
    const KINDS: [number, Kind][] = [[0.3, 'solo'], [0.15, 'pair'], [0.05, 'trio'], [0.06, 'pack'], [0.13, 'walker'], [0.08, 'walkers'], [0.08, 'dog'], [0.05, 'rundog'], [0.05, 'pram'], [0.05, 'kid']];
    for (let i = 0; i < 66; i++) {
      const g = new THREE.Group();
      let x = r(), kind: Kind = 'solo';
      for (const [w, k] of KINDS) {
        kind = k;
        if ((x -= w) < 0) break;
      }
      const people: Person[] = [];
      let run = kind === 'solo' || kind === 'pair' || kind === 'trio' || kind === 'pack' || kind === 'rundog' || (kind === 'pram' && r() < 0.25);
      let dog: THREE.Object3D | undefined;
      let inset = 1.3 + r() * 1.1;
      const put = (px: number, pz: number, rn = run, sc?: number) => {
        const p = person(rn, sc);
        p.position.set(px, 0, pz);
        g.add(p);
        people.push(p);
      };
      const addDog = () => {
        const [coat, dark] = DOGS[Math.floor(r() * DOGS.length)];
        const d = new THREE.Mesh(dogGeometry(coat, dark), acc);
        d.position.set(1.0, 0, -0.5);
        d.scale.setScalar(0.8 + r() * 0.35);
        d.castShadow = true;
        g.add(d);
        g.add(new THREE.Mesh(leashGeometry(new THREE.Vector3(0.22, 0.85, -0.2), new THREE.Vector3(0.98, 0.68, -0.8)), acc));
        dog = d;
      };
      let speed = run ? 2.5 + r() * 1.2 : 1.1 + r() * 0.35;
      if (kind === 'solo' || kind === 'walker') put(0, 0);
      else if (kind === 'pair' || kind === 'walkers') {
        put(-0.5, 0);
        put(0.5, 0.1);
      } else if (kind === 'trio') {
        put(-0.55, 0);
        put(0.5, 0.35);
        put(0, -0.9);
      } else if (kind === 'pack') {
        // a running club: two abreast, in step, the lane's width
        const n = 4 + Math.floor(r() * 3);
        for (let k = 0; k < n; k++) put(k % 2 ? 0.55 : -0.55, Math.floor(k / 2) * 1.0 + (r() - 0.5) * 0.25);
        inset = 1.9 + r() * 0.5;
        speed = 3.0 + r() * 0.5;
      } else if (kind === 'dog' || kind === 'rundog') {
        put(0, 0);
        addDog();
      } else if (kind === 'pram') {
        put(0, 0);
        const s = new THREE.Mesh(strollerGeometry(STROLLERS[Math.floor(r() * STROLLERS.length)]), acc);
        s.position.set(0, 0, -0.85);
        s.castShadow = true;
        g.add(s);
      } else {
        // a parent and a child, the child trotting along
        put(-0.3, 0, run);
        put(0.35, 0.1, false, 0.6);
        speed = 1.1 + r() * 0.2;
      }
      this.add(g);
      this.joggers.push({
        obj: g, people, run, dog, s: r() * route.length, dir: r() < 0.7 ? 1 : -1, speed,
        lateral: this.halfWidth - inset, phase: r() * 10, fresh: true, slot: 0,
      });
    }
    // on the footpaths within sight of the drive, pooled around the rider like everyone else
    for (const l of osm.roads) {
      if (!['path', 'footway', 'pedestrian'].includes(l.kind) || l.pts.length < 6) continue;
      // Paths are cut at the drive's kerb, so walkers turn back there: they sank into the road slab (the park maps
      // stretches of the drive as footway) or strolled across it through the rider.
      for (const pts of offRoad(l.pts, index, this.halfWidth + 0.8)) {
        const m = Math.floor(pts.length / 4) * 2;
        if (index.nearest(pts[m], pts[m + 1], 160).index >= 0) this.walkLines.push({ pts: Float32Array.from(pts), mx: pts[m], mz: pts[m + 1] });
      }
    }
    for (let i = 0; i < 40 && this.walkLines.length; i++) {
      const run = r() < 0.25;
      const p = person(run);
      p.visible = false;
      this.add(p);
      this.walkers.push({
        obj: p, rig: p, run, pts: this.walkLines[0].pts, seg: 0, t: 0, dir: r() < 0.5 ? 1 : -1,
        speed: run ? 2.4 + r() * 1.0 : 1.0 + r() * 0.5, phase: r() * 10, fresh: true,
      });
    }
    // sitting on the benches Props drew
    this.benches = parkBenches(route, this.halfWidth);
    for (let i = 0; i < 24 && this.benches.length; i++) {
      const p = kit.seated(kit.look('walk', r), 0.94 + r() * 0.1, 'bench', 0.05 + r() * 0.12);
      p.visible = false;
      this.add(p);
      this.sitters.push({ obj: p, seat: -1 });
    }
    // standing about on the lawns: friends chatting, a parent with a child, someone looking at the view
    for (let i = 0; i < 18; i++) {
      const g = this.crowd(kit, 'walk', 1 + Math.floor(r() * 3.4), r, 0.3);
      g.visible = false;
      this.add(g);
      this.clusters.push({ obj: g, placed: false, s: 0 });
    }
    // pedicabs hunting for fares
    for (let i = 0; i < 4; i++) {
      const g = new THREE.Group();
      const body = new THREE.Mesh(pedicabGeometry(['#d9b43a', '#c93a2c', '#2d6a9f', '#e8e4d8'][i], ['#1d1d1f', '#f1f1ee', '#2d4a3a', '#8a2f2a'][i]), acc);
      body.castShadow = true;
      g.add(body);
      const rider = kit.rigged(kit.look('walk', r), 1, 'pedal');
      rider.position.set(0, -0.02, -1.0);
      rider.torso.rotation.x = -0.25;
      g.add(rider);
      if (r() < 0.75) {
        for (const x of r() < 0.5 ? [-0.2, 0.2] : [0]) {
          const pax = kit.seated(kit.look('walk', r), 0.95, 'bench', 0.05);
          pax.position.set(x, 0.66 - 0.82 * 0.95, 0.5);
          g.add(pax);
        }
      }
      g.visible = false;
      this.add(g);
      this.pedicabs.push({ obj: g, rider, s: 0, speed: 3 + r() * 1.2, phase: r() * 6, lateral: 1.3, on: false });
    }
    this.makeCyclists(10, r);
  }

  /** Rio: taxis and buses join the traffic pool, the closed seafront drops its kerbside cars, the rest is RioLife's own. */
  private async buildRio(index: RouteIndex, osm: OsmWorld) {
    const rio = new RioLife();
    await rio.build(this.route!, index, osm, this.groundAt, this.halfWidth);
    this.add(rio);
    for (const o of [...rio.taxis, ...rio.buses]) {
      o.visible = false;
      this.add(o);
      this.cars.push(o);
    }
    for (const b of rio.buses) this.coaches.add(b);
    this.parkSpots = this.parkSpots.filter((sp) => rio.closed(sp.s) < 0.5);
    this.rio = rio;
  }

  /**
   * Sydney's streets: traffic, cars parked at the kerb, people on the pavements, the beaches and the lawns, surfers at
   * Bondi, a few cyclists. Everything is pooled around the rider (about 190 people, 11 moving and 22 parked vehicles).
   */
  private async buildSuburb(index: RouteIndex, osm: OsmWorld, r: () => number) {
    const route = this.route!;
    const [hatch, van, moto, bus, kit] = await Promise.all([
      loadModel('car-hatchback.glb'), loadModel('car-van.glb'), loadModel('motorbike.glb'), loadModel('bus.glb'), PersonKit.forPark(),
    ]);
    const acc = accessoryMaterial();
    for (let i = 0; i < 6; i++) this.cars.push(tinted(hatch, ['car-hatchback_body'], SYD_CARS[i % SYD_CARS.length]));
    for (let i = 0; i < 3; i++) this.cars.push(tinted(van, ['car-van_body'], SYD_CARS[(i * 3 + 1) % SYD_CARS.length]));
    for (let i = 0; i < 2; i++) this.addMoto(tinted(moto, ['moto_tank'], CANOPIES[i + 1]));
    // Sydney's buses are blue and white
    const sbus = tinted(tinted(bus, ['bus_body'], '#1f5aa6'), ['bus_stripe'], '#f4f4f2');
    this.cars.push(sbus);
    this.coaches.add(sbus);
    for (const c of this.cars) {
      c.visible = false;
      this.add(c);
    }
    // cars at the kerb: tinted bases are cloned, so the clones share geometry and materials
    const bases = [
      ...SYD_CARS.map((c) => tinted(hatch, ['car-hatchback_body'], c)),
      ...[SYD_CARS[0], SYD_CARS[3], SYD_CARS[2]].map((c) => tinted(van, ['car-van_body'], c)),
    ];
    for (let i = 0; i < 22; i++) {
      const o = bayed(bases[i % bases.length].clone(true), this.keep, 0.5);
      o.visible = false;
      this.add(o);
      this.parked.push({ obj: o, placed: false, s: 0 });
    }
    this.sydneySpots(route, index, osm);
    // people on the pavements beside the road: runners, pairs, dog walkers, pushchairs; busier near the beaches
    const DOGS: [string, string][] = [['#b8864b', '#5a3b1c'], ['#1c1b1b', '#0d0d0d'], ['#e6dfd0', '#a89b84'], ['#6b4a2f', '#2d1d10']];
    const person = (run: boolean, sc = 0.93 + r() * 0.12) => kit.rigged(kit.look(run ? 'run' : r() < 0.8 ? 'beach' : 'walk', r), sc, run ? 'run' : 'walk');
    for (let i = 0; i < 34; i++) {
      const g = new THREE.Group();
      const kind = r();
      const people: Person[] = [];
      let run = r() < 0.3;
      let dog: THREE.Object3D | undefined;
      const put = (x: number, z: number) => {
        const q = person(run);
        q.position.set(x, 0, z);
        g.add(q);
        people.push(q);
      };
      if (kind < 0.46) put(0, 0);
      else if (kind < 0.72) { put(-0.5, 0); put(0.5, 0.1); }
      else if (kind < 0.8) { put(-0.55, 0); put(0.5, 0.35); put(0, -0.9); }
      else if (kind < 0.92) {
        run = false;
        put(0, 0);
        const [coat, dark] = DOGS[Math.floor(r() * DOGS.length)];
        const d = new THREE.Mesh(dogGeometry(coat, dark), acc);
        d.position.set(1.0, 0, -0.5);
        d.scale.setScalar(0.8 + r() * 0.35);
        d.castShadow = true;
        g.add(d);
        g.add(new THREE.Mesh(leashGeometry(new THREE.Vector3(0.22, 0.85, -0.2), new THREE.Vector3(0.98, 0.68, -0.8)), acc));
        dog = d;
      } else {
        run = false;
        put(0, 0);
        const sm = new THREE.Mesh(strollerGeometry(['#243a5e', '#3d3f44', '#8a2f2a'][Math.floor(r() * 3)]), acc);
        sm.position.set(0, 0, -0.85);
        sm.castShadow = true;
        g.add(sm);
      }
      g.visible = false;
      this.add(g);
      this.joggers.push({
        obj: g, people, run, dog, s: 0, dir: r() < 0.5 ? 1 : -1, speed: run ? 2.5 + r() * 1.0 : 1.1 + r() * 0.35,
        lateral: this.halfWidth + 0.9 + r() * 1.8, phase: r() * 10, fresh: true, slot: 0, side: r() < 0.5 ? 1 : -1,
      });
    }
    // footpaths and promenades within sight of the route: the coastal walk, beach fronts, park paths
    for (const l of osm.roads) {
      if (!['path', 'footway', 'pedestrian', 'cycleway', 'steps'].includes(l.kind) || l.pts.length < 6) continue;
      const m = Math.floor(l.pts.length / 4) * 2;
      if (index.nearest(l.pts[m], l.pts[m + 1], 140).index >= 0) this.walkLines.push({ pts: l.pts, mx: l.pts[m], mz: l.pts[m + 1] });
    }
    for (let i = 0; i < 48 && this.walkLines.length; i++) {
      const run = r() < 0.25;
      const p = person(run);
      p.visible = false;
      this.add(p);
      this.walkers.push({
        obj: p, rig: p, run, pts: this.walkLines[0].pts, seg: 0, t: 0, dir: r() < 0.5 ? 1 : -1,
        speed: run ? 2.4 + r() * 1.0 : 1.0 + r() * 0.5, phase: r() * 10, fresh: true,
      });
    }
    const group = (n: number, kids = 0.15) => this.crowd(kit, 'beach', n, r, kids);
    /** People sitting on a rug or towel, facing in, the way a picnic or a beach group does. */
    const sitters = (n: number, colour: string, stripe: string) => {
      const g = new THREE.Group();
      const rug = new THREE.Mesh(towelGeometry(colour, stripe), acc);
      rug.scale.set(n > 2 ? 1.7 : 1.2, 1, n > 2 ? 1.2 : 1);
      rug.rotation.y = Math.PI / 2;
      g.add(rug);
      for (let k = 0; k < n; k++) {
        const sc = 0.9 + r() * 0.12;
        const q = kit.seated(kit.look('beach', r), sc, 'ground', 0.05 + r() * 0.12);
        const a = (k / n) * Math.PI * 2 + r() * 0.5;
        q.position.set(Math.cos(a) * 0.6, 0.2 - 0.9 * q.scale.y, Math.sin(a) * 0.6);
        q.rotation.y = Math.atan2(Math.cos(a), Math.sin(a));
        g.add(q);
      }
      return g;
    };
    const RUGS: [string, string][] = [['#d94f3d', '#f2efe6'], ['#2f7fc1', '#f2efe6'], ['#f2c14e', '#2f7fc1'], ['#e8e4d8', '#d94f3d'], ['#3a9d7c', '#f2efe6']];
    // groups standing about on lawns and the grass above the beaches, and picnics in the parks (gather)
    for (let i = 0; i < 24; i++) {
      const g = group(1 + Math.floor(r() * 3.4));
      g.visible = false;
      this.add(g);
      this.clusters.push({ obj: g, placed: false, s: 0 });
    }
    for (let i = 0; i < 7; i++) {
      const [c, st] = RUGS[i % RUGS.length];
      const g = sitters(2 + Math.floor(r() * 2.5), c, st);
      g.visible = false;
      this.add(g);
      this.clusters.push({ obj: g, placed: false, s: 0 });
    }
    // on the sand: groups standing and sitting on towels, surfers with their boards
    for (let i = 0; i < 10; i++) {
      const g = group(1 + Math.floor(r() * 3));
      g.visible = false;
      this.add(g);
      this.beachers.push({ obj: g, placed: false, s: 0 });
    }
    for (let i = 0; i < 9; i++) {
      const [c, st] = RUGS[(i + 2) % RUGS.length];
      const g = sitters(2 + Math.floor(r() * 2), c, st);
      g.visible = false;
      this.add(g);
      this.beachers.push({ obj: g, placed: false, s: 0 });
    }
    const BOARDS: [string, string][] = [['#f4f2ea', '#1b6fb5'], ['#f2c230', '#f4f2ea'], ['#1b6fb5', '#f4f2ea'], ['#e9632b', '#f4f2ea'], ['#f4f2ea', '#d94f3d']];
    for (let i = 0; i < 6; i++) {
      const g = new THREE.Group();
      const q = kit.standing(kit.look('beach', r), 0.95 + r() * 0.1);
      g.add(q);
      const [bc, bs] = BOARDS[i % BOARDS.length];
      const board = new THREE.Mesh(surfboardGeometry(bc, bs), acc);
      board.position.set(0.5, 0, 0.05);
      board.rotation.z = -0.07;
      board.castShadow = true;
      g.add(board);
      if (i % 2) {
        // a second surfer beside the first
        const q2 = kit.standing(kit.look('beach', r), 0.95);
        q2.position.set(-0.9, 0, 0.3);
        g.add(q2);
      }
      g.visible = false;
      this.add(g);
      this.surfers.push({ obj: g, placed: false, s: 0 });
    }
    this.makeCyclists(8, r);
  }

  /**
   * Places beside the route where things can stand, found once: kerb spaces in front of houses (not at a side
   * street, not on an embankment, not in a tunnel) and patches of sand within sight of the route.
   */
  private sydneySpots(route: Route, index: RouteIndex, osm: OsmWorld) {
    const hw = this.halfWidth;
    const cell = 24;
    const key = (x: number, z: number) => Math.floor(x / cell) * 100003 + Math.floor(z / cell);
    const grid = new Map<number, number[]>();
    const addTo = (g: Map<number, number[]>, x: number, z: number) => {
      const k = key(x, z);
      const l = g.get(k);
      if (l) l.push(x, z);
      else g.set(k, [x, z]);
    };
    for (const b of osm.buildings) {
      if (b.part || b.ring.length < 6) continue;
      let cx = 0, cz = 0;
      for (let i = 0; i < b.ring.length; i += 2) { cx += b.ring[i]; cz += b.ring[i + 1]; }
      addTo(grid, cx / (b.ring.length / 2), cz / (b.ring.length / 2));
    }
    // side streets: vertices of other roads near the route, to keep cars out of junction mouths
    const side = new Map<number, number[]>();
    for (const l of osm.roads) {
      if (['path', 'footway', 'pedestrian', 'cycleway', 'steps', 'track', 'corridor'].includes(l.kind)) continue;
      for (let i = 0; i + 3 < l.pts.length; i += 2) {
        const ax = l.pts[i], az = l.pts[i + 1], bx = l.pts[i + 2], bz = l.pts[i + 3];
        const n = Math.max(1, Math.ceil(Math.hypot(bx - ax, bz - az) / 4));
        for (let k = 0; k < n; k++) {
          const x = ax + ((bx - ax) * k) / n, z = az + ((bz - az) * k) / n;
          if (index.nearest(x, z, 40).index < 0 || index.nearest(x, z, hw + 1.5).index >= 0) continue;
          addTo(side, x, z);
        }
      }
    }
    const anyWithin = (g: Map<number, number[]>, x: number, z: number, d: number) => {
      const c0 = Math.floor((x - d) / cell), c1 = Math.floor((x + d) / cell), r0 = Math.floor((z - d) / cell), r1 = Math.floor((z + d) / cell);
      for (let a = c0; a <= c1; a++) {
        for (let b = r0; b <= r1; b++) {
          const l = g.get(a * 100003 + b);
          if (!l) continue;
          for (let i = 0; i < l.length; i += 2) if (Math.hypot(l[i] - x, l[i + 1] - z) < d) return true;
        }
      }
      return false;
    };
    const inTunnel = (s: number) => route.tunnels.some(([a, b]) => s > a - 10 && s < b + 10);
    const hash = (i: number, k: number) => {
      const x = Math.sin(i * 12.9898 + k * 78.233) * 43758.5453;
      return x - Math.floor(x);
    };
    const stepI = Math.max(1, Math.round(8 / route.step));
    for (let i = 2; i < route.n - 2; i += stepI) {
      const h = route.heading[i], rx = Math.cos(h), rz = Math.sin(h);
      const s = i * route.step;
      if (inTunnel(s)) continue;
      for (const sd of [-1, 1] as const) {
        if (hash(i, sd + 3) > 0.42) continue;
        const x = route.x[i] + rx * sd * (hw + 0.5), z = route.z[i] + rz * sd * (hw + 0.5);
        if (!anyWithin(grid, route.x[i] + rx * sd * (hw + 14), route.z[i] + rz * sd * (hw + 14), 20)) continue;
        if (anyWithin(side, x, z, 7)) continue;
        const y = this.groundAt(x, z);
        if (!Number.isFinite(y) || Math.abs(y - route.ele[i]) > 0.7) continue;
        this.parkSpots.push({ x, z, y, s, h, side: sd });
      }
    }
    // sand within sight of the route: dry beach, and the wet strip near the waterline where surfers stand
    const sand = osm.shore?.sand ?? [];
    const inRing = (ring: Float32Array, x: number, z: number) => {
      let inside = false;
      for (let i = 0, j = ring.length - 2; i < ring.length; j = i, i += 2) {
        const xi = ring[i], zi = ring[i + 1], xj = ring[j], zj = ring[j + 1];
        if (zi > z !== zj > z && x < ((xj - xi) * (z - zi)) / (zj - zi) + xi) inside = !inside;
      }
      return inside;
    };
    const onSand = (x: number, z: number) => {
      for (const poly of sand) {
        const bb = poly.bbox;
        if (x < bb[0] || x > bb[2] || z < bb[1] || z > bb[3]) continue;
        if (!inRing(poly.outer, x, z)) continue;
        if (poly.holes.some((h) => inRing(h, x, z))) continue;
        return true;
      }
      return false;
    };
    this.coastal = new Uint8Array(route.n);
    const stepS = Math.max(1, Math.round(20 / route.step));
    for (let i = 0; i < route.n; i += stepS) {
      const h = route.heading[i], rx = Math.cos(h), rz = Math.sin(h);
      let near = false;
      for (let k = 0; k < 14; k++) {
        const sd = k % 2 ? 1 : -1, d = 10 + Math.floor(k / 2) * 22 + hash(i, k) * 12;
        const x = route.x[i] + rx * sd * d, z = route.z[i] + rz * sd * d;
        if (!onSand(x, z)) continue;
        near = true;
        const y = this.groundAt(x, z);
        if (!Number.isFinite(y) || y < 0.25 || y > 9) continue;
        this.beachSpots.push({ x, z, y, s: i * route.step, h, side: sd, wet: y < 1.3 });
      }
      if (near) for (let j = Math.max(0, i - stepS * 4); j < Math.min(route.n, i + stepS * 4); j++) this.coastal[j] = 1;
    }
    // surfers stand where the sand is lowest (the DEM may not resolve the waterline: take the lowest quarter then)
    this.wetSpots = this.beachSpots.filter((sp) => sp.wet);
    if (this.wetSpots.length < 8) {
      const ys = this.beachSpots.map((sp) => sp.y).sort((a, b) => a - b);
      const cut = ys[Math.floor(ys.length / 4)] ?? 0;
      this.wetSpots = this.beachSpots.filter((sp) => sp.y <= cut);
    }
  }

  /** People on the pavements beside the road; the ones left behind come back in ahead, more of them near the beaches. */
  private stroll(dt: number, route: Route, riderS: number, riderDir: 1 | -1) {
    const L = route.length;
    for (const j of this.joggers) {
      j.s += j.speed * j.dir * dt;
      if (route.loop) j.s = ((j.s % L) + L) % L;
      let rel = (j.s - riderS) * riderDir;
      if (route.loop) rel = ((((rel + L / 2) % L) + L) % L) - L / 2;
      if (j.fresh || rel < -120 || rel > 620) {
        // out of sight: step back in ahead (at the start: anywhere along the view, mostly near)
        let s = 0, ok = false;
        for (let tries = 0; tries < 7 && !ok; tries++) {
          s = riderS + (j.fresh ? 20 + this.rand() ** 1.5 * 520 : 380 + this.rand() * 230) * riderDir;
          if (route.loop) s = ((s % L) + L) % L;
          else if (s < 0 || s > L) continue;
          ok = !this.coastal || this.coastal[Math.min(route.n - 1, Math.round(s / route.step))] === 1 || this.rand() < 0.3;
        }
        j.fresh = false;
        j.s = s;
        j.side = this.rand() < 0.5 ? 1 : -1;
        j.lateral = this.halfWidth + 0.9 + this.rand() * 1.8;
        if (!ok) { j.obj.visible = false; continue; }
      }
      const p = pointAt(route, j.s, this.tmp);
      const sd = j.side ?? 1;
      const x = p.x + Math.cos(p.heading) * sd * j.lateral, z = p.z + Math.sin(p.heading) * sd * j.lateral;
      const y = this.groundAt(x, z);
      // no one on a bank or a cliff edge beside the road
      if (!Number.isFinite(y) || Math.abs(y - p.ele) > 2.0) { j.obj.visible = false; continue; }
      j.obj.visible = true;
      j.phase += dt * j.speed * (j.run ? 3.0 : 4.2);
      j.obj.position.set(x, y + 0.02 + Math.abs(Math.sin(j.phase)) * (j.run ? 0.05 : 0.025), z);
      const fx = Math.sin(p.heading) * j.dir, fz = -Math.cos(p.heading) * j.dir;
      j.obj.rotation.y = Math.atan2(-fx, -fz);
      const far = Math.abs(rel) > 100;
      j.people.forEach((q, k) => {
        q.setFar(far);
        if (!far) q.gait(j.phase + k * 1.7, j.run);
      });
      if (j.dog) j.dog.position.y = Math.abs(Math.sin(j.phase * 1.1)) * 0.04;
    }
  }

  /**
   * A start, or a jump along the route: everything pooled around the rider is dealt out again from a hash of where the
   * rider is. The same spot always gets the same scene, different spots get different ones.
   */
  private reseed(route: Route, riderS: number) {
    const bucket = Math.round(riderS / 30);
    this.rand = rng((Math.imul(bucket + 1, 0x9e3779b1) ^ Math.imul(Math.round(route.length), 0x85ebca6b)) >>> 0);
    for (const c of [...this.clusters, ...this.stops, ...this.parked, ...this.beachers, ...this.surfers]) {
      c.placed = false;
      c.spot = undefined;
      c.s = 0;
      c.obj.visible = false;
    }
    for (const st of this.sitters) {
      st.seat = -1;
      st.obj.visible = false;
    }
    this.seatTaken.clear();
    for (const c of this.pedicabs) c.on = false;
    for (const c of this.pathRiders) c.on = false;
    for (const w of this.walkers) w.fresh = true;
    for (const j of this.joggers) j.fresh = true;
  }

  /** Give every group on the drive a place in the view ahead: shuffled, then spread evenly (denser near the rider) so no stretch is empty and no kind is always first. */
  private deal() {
    const n = this.joggers.length, order = this.joggers.map((_, i) => i);
    for (let i = n - 1; i > 0; i--) {
      const k = Math.floor(this.rand() * (i + 1));
      [order[i], order[k]] = [order[k], order[i]];
    }
    order.forEach((ji, idx) => {
      this.joggers[ji].slot = -25 + ((idx + this.rand()) / n) ** 1.35 * 705;
    });
  }

  /** A pedestrian who is new or out of sight goes onto a footway near the rider. */
  private relocate(w: Walker, rx: number, rz: number) {
    w.fresh = false;
    const near: number[] = [];
    let nearest = -1, best = 1e9;
    this.walkLines.forEach((l, i) => {
      const d = Math.hypot(l.mx - rx, l.mz - rz);
      if (d < 420) near.push(i);
      if (d < best) { best = d; nearest = i; }
    });
    if (!near.length) {
      w.obj.visible = false;
      return;
    }
    // London has 230 walkers. Sending a fifth to a single short pavement
    // created a queue even on quiet streets. Sample across the neighbourhood.
    w.obj.visible = false;
    for (let attempt = 0; attempt < (this.london ? 4 : 1); attempt++) {
      const l = this.walkLines[this.rand() < (this.london ? 0.026 : 0.2) ? nearest : near[Math.floor(this.rand() * near.length)]];
      w.pts = l.pts;
      w.seg = Math.floor(this.rand() * (l.pts.length / 2 - 1));
      w.t = this.rand();
      w.dir = this.rand() < 0.5 ? 1 : -1;
      const j = w.seg * 2;
      const x = l.pts[j] + (l.pts[j + 2] - l.pts[j]) * w.t;
      const z = l.pts[j + 1] + (l.pts[j + 3] - l.pts[j + 1]) * w.t;
      if (this.london && this.walkers.some(({ obj }) => obj.visible &&
        (obj.position.x - x) ** 2 + (obj.position.z - z) ** 2 < 2.25)) continue;
      const y = this.groundAt(x, z);
      if (!Number.isFinite(y)) continue;
      w.obj.position.set(x, y, z);
      w.obj.visible = true;
      return;
    }
  }

  /** People waiting at the tram stops near the rider, standing on the platforms and facing the track. */
  private waiting(route: Route, riderS: number, riderDir: 1 | -1) {
    this.spotPlace(this.stops, this.stopSpots, route, riderS, riderDir, 15, 560, (c, sp) => {
      c.obj.position.set(sp.x, sp.y, sp.z);
      c.obj.rotation.y = sp.face ?? 0;
    }, 1.8);
  }

  /** Cyclists on the mapped cycle paths: set down on a path in sight, ride it to its end, then somewhere else. */
  private pathRide(dt: number, route: Route, riderS: number, riderDir: 1 | -1) {
    if (!this.pathRiders.length) return;
    const tmp = { x: 0, z: 0, dx: 0, dz: 0 };
    for (const c of this.pathRiders) {
      if (c.on) {
        c.d += c.speed * c.dir * dt;
        const rel = this.relOf(route, this.cycleLines[c.line].s, riderS, riderDir);
        if (c.d < 0 || c.d > this.cycleLines[c.line].len || rel < -150 || rel > 650) c.on = false;
      }
      if (!c.on) {
        c.obj.visible = false;
        for (let tries = 0; tries < 14 && !c.on; tries++) {
          const li = Math.floor(this.rand() * this.cycleLines.length), l = this.cycleLines[li];
          const rel = this.relOf(route, l.s, riderS, riderDir);
          if (rel < 10 || rel > 520) continue;
          c.line = li;
          c.dir = this.rand() < 0.5 ? 1 : -1;
          c.d = l.len * (0.1 + 0.8 * this.rand());
          c.speed = 4 + this.rand() * 2.5;
          c.on = true;
        }
        if (!c.on) continue;
      }
      const l = this.cycleLines[c.line];
      tramAt(l, Math.min(Math.max(c.d, 0), l.len - 0.01), tmp);
      const y = this.groundAt(tmp.x, tmp.z);
      if (!Number.isFinite(y)) { c.obj.visible = false; continue; }
      const h = Math.atan2(tmp.dx * c.dir, -tmp.dz * c.dir);
      c.obj.position.set(tmp.x, y + 0.02, tmp.z);
      c.obj.rotation.set(0, Math.PI - h, 0, 'YXZ');
      c.obj.visible = true;
      c.obj.update(dt, c.speed, 80, 0.45, 0);
    }
  }

  /** Route position -> signed distance ahead of the rider (wrapped on a loop). */
  private relOf(route: Route, s: number, riderS: number, riderDir: 1 | -1) {
    const L = route.length;
    let rel = (s - riderS) * riderDir;
    if (route.loop) rel = ((((rel + L / 2) % L) + L) % L) - L / 2;
    return rel;
  }

  /** The spot nearest a route distance in a list sorted by it. */
  private spotIndex(spots: Spot[], s: number) {
    let lo = 0, hi = spots.length - 1;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (spots[mid].s < s) lo = mid + 1;
      else hi = mid;
    }
    return lo;
  }

  /** Hand the pool members that fell behind (or were never placed) a free spot between lo and hi metres ahead. */
  private spotPlace(pool: Cluster[], spots: Spot[], route: Route, riderS: number, riderDir: 1 | -1, lo: number, hi: number, put: (c: Cluster, sp: Spot) => void, power = 1.4) {
    if (!spots.length) return;
    const L = route.length;
    for (const c of pool) {
      if (c.placed && c.spot !== undefined) {
        const rel = this.relOf(route, c.s, riderS, riderDir);
        if (rel > -90 && rel < hi + 150) continue;
        c.placed = false;
        c.obj.visible = false;
      }
      for (let tries = 0; tries < 5 && !c.placed; tries++) {
        const first = c.spot === undefined;
        let s = riderS + (first ? 10 + this.rand() ** power * (hi - 10) : lo + this.rand() * (hi - lo)) * riderDir;
        if (route.loop) s = ((s % L) + L) % L;
        else if (s < 0 || s > L) continue;
        const k = Math.min(spots.length - 1, this.spotIndex(spots, s) + Math.floor(this.rand() * 4));
        if (pool.some((o) => o !== c && o.placed && o.spot === k)) continue;
        const sp = spots[k];
        const rel = this.relOf(route, sp.s, riderS, riderDir);
        if (rel < lo * 0.5 || rel > hi + 60) continue;
        c.spot = k;
        c.s = sp.s;
        c.placed = true;
        put(c, sp);
        c.obj.visible = true;
      }
    }
  }

  /** Cars at the kerb in front of houses, facing the way traffic on their side of the road goes (the left). */
  private kerb(route: Route, riderS: number, riderDir: 1 | -1) {
    this.spotPlace(this.parked, this.parkSpots, route, riderS, riderDir, 20, 420, (c, sp) => {
      // cars stand in the direction of the traffic on their side: along the route on the side where it keeps to
      const facing = sp.side * this.keep > 0 ? 1 : -1;
      const h = sp.h + (facing < 0 ? Math.PI : 0);
      const jit = (this.rand() - 0.5) * 2.4;
      c.obj.position.set(sp.x + Math.sin(sp.h) * jit, sp.y + 0.04, sp.z - Math.cos(sp.h) * jit);
      c.obj.rotation.set(0, -h + (this.rand() - 0.5) * 0.05, 0, 'YXZ');
      if (this.streetLife) {
        // the city pavement lies level with the asphalt, above the ground: the lay-by and its car go on top of it
        const p = pointAt(route, sp.s, this.tmp);
        c.obj.position.y = p.ele + ASPHALT_LIFT + 0.05;
        c.obj.rotation.x = Math.atan((p.grade * facing) / 100);
      }
    }, this.streetLife ? 2 : 1.4);
  }

  /** Beachgoers and surfers on the sand within sight of the route. */
  private sand(route: Route, riderS: number, riderDir: 1 | -1) {
    this.spotPlace(this.beachers, this.beachSpots, route, riderS, riderDir, 20, 480, (c, sp) => {
      c.obj.position.set(sp.x, sp.y, sp.z);
      c.obj.rotation.y = this.rand() * Math.PI * 2;
    });
    this.spotPlace(this.surfers, this.wetSpots, route, riderS, riderDir, 20, 600, (c, sp) => {
      c.obj.position.set(sp.x, sp.y, sp.z);
      // turned side-on to the water, the way people stand with a board
      c.obj.rotation.y = sp.h + (this.rand() < 0.5 ? 0 : Math.PI) + (this.rand() - 0.5) * 0.8;
    });
  }

  /** People on a car-free drive: kept around the rider, the ones left behind come back in ahead. */
  private jog(dt: number, route: Route, riderS: number, riderDir: 1 | -1) {
    const L = route.length;
    if (this.jumped) this.deal();
    for (const j of this.joggers) {
      j.s += j.speed * j.dir * dt;
      if (route.loop) j.s = ((j.s % L) + L) % L;
      let rel = (j.s - riderS) * riderDir;
      if (route.loop) rel = ((((rel + L / 2) % L) + L) % L) - L / 2;
      if (j.fresh || rel < -120 || rel > 700) {
        // out of sight: step back in beyond the view ahead (at the start: the slot dealt to it, spread over the view)
        j.s = riderS + (j.fresh ? j.slot : 450 + this.rand() * 240) * riderDir;
        j.fresh = false;
        if (route.loop) j.s = ((j.s % L) + L) % L;
        else if (j.s < 0 || j.s > L) { j.obj.visible = false; continue; }
      }
      j.obj.visible = true;
      const p = pointAt(route, j.s, this.tmp);
      // the lane for people on foot is on the left of the loop's direction, whichever way they run
      const side = -j.lateral * riderDir;
      j.phase += dt * j.speed * (j.run ? 3.0 : 4.2);
      j.obj.position.set(
        p.x + Math.cos(p.heading) * side, p.ele + ASPHALT_LIFT + Math.abs(Math.sin(j.phase)) * (j.run ? 0.05 : 0.025),
        p.z + Math.sin(p.heading) * side,
      );
      const fx = Math.sin(p.heading) * j.dir, fz = -Math.cos(p.heading) * j.dir;
      j.obj.rotation.y = Math.atan2(-fx, -fz);
      const far = Math.abs(rel) > 100;
      j.people.forEach((q, k) => {
        q.setFar(far);
        if (!far) q.gait(j.phase + k * 1.7, j.run);
      });
      if (j.dog) j.dog.position.y = Math.abs(Math.sin(j.phase * 1.1)) * 0.04;
    }
  }

  /** Benches near the rider get sitters; ones the rider has passed are handed on to benches ahead. */
  private sit(route: Route, riderS: number, riderDir: 1 | -1) {
    if (!this.sitters.length) return;
    const L = route.length;
    const relOf = (s: number) => {
      let rel = (s - riderS) * riderDir;
      if (route.loop) rel = ((((rel + L / 2) % L) + L) % L) - L / 2;
      return rel;
    };
    for (const st of this.sitters) {
      if (st.seat >= 0 && relOf(this.benches[st.seat >> 1].s) > -90) continue;
      if (st.seat >= 0) {
        this.seatTaken.delete(st.seat);
        st.seat = -1;
      }
      // pick a free seat 40–460 m ahead (a few tries per frame is plenty)
      for (let tries = 0; tries < 6; tries++) {
        const bi = Math.floor(this.rand() * this.benches.length);
        const rel = relOf(this.benches[bi].s);
        const seat = bi * 2 + (this.rand() < 0.5 ? 0 : 1);
        if (rel < 40 || rel > 460 || this.seatTaken.has(seat)) continue;
        const b = this.benches[bi];
        const y = this.groundAt(b.x, b.z);
        if (!Number.isFinite(y)) continue;
        this.seatTaken.add(seat);
        st.seat = seat;
        const lx = (seat & 1 ? 0.45 : -0.45), lz = 0.05, c = Math.cos(b.yaw), sn = Math.sin(b.yaw);
        st.obj.position.set(b.x + c * lx + sn * lz, y + 0.5 - 0.83 * st.obj.scale.y, b.z - sn * lx + c * lz);
        st.obj.rotation.y = b.yaw;
        st.obj.visible = true;
        break;
      }
      if (st.seat < 0) st.obj.visible = false;
    }
  }

  /** Little groups standing on the lawn beside the drive, set down ahead of the rider as the old ones fall behind. */
  private gather(route: Route, riderS: number, riderDir: 1 | -1) {
    const index = this.index;
    if (!index) return;
    const L = route.length;
    for (const c of this.clusters) {
      let rel = (c.s - riderS) * riderDir;
      if (route.loop) rel = ((((rel + L / 2) % L) + L) % L) - L / 2;
      if (c.placed && rel > -80) continue;
      c.placed = false;
      c.obj.visible = false;
      for (let tries = 0; tries < 14; tries++) {
        const s = riderS + (c.s === 0 ? 20 + this.rand() ** 1.6 * 480 : 60 + this.rand() * 440) * riderDir;
        const ws = route.loop ? ((s % L) + L) % L : s;
        if (ws < 0 || ws > L) continue;
        const i = Math.min(route.n - 1, Math.round(ws / route.step));
        const h = route.heading[i];
        const side = this.rand() < 0.5 ? -1 : 1;
        const d = this.halfWidth + 5 + this.rand() ** 1.3 * 55;
        const x = route.x[i] + Math.cos(h) * d * side, z = route.z[i] + Math.sin(h) * d * side;
        if (index.nearest(x, z, this.halfWidth + 4).index >= 0 || this.coverAt(x, z) !== 1) continue;
        // spread out: not a queue of groups along one lawn
        if (this.clusters.some((o) => o !== c && o.placed && Math.hypot(o.obj.position.x - x, o.obj.position.z - z) < 30)) continue;
        const y = this.groundAt(x, z);
        if (!Number.isFinite(y)) continue;
        c.obj.position.set(x, y, z);
        // mostly turned to the drive, a few looking away across the lawn
        c.obj.rotation.y = Math.atan2(Math.cos(h) * side, Math.sin(h) * side) + (this.rand() - 0.5) * 2.2;
        c.obj.visible = true;
        c.placed = true;
        c.s = ws;
        break;
      }
    }
  }

  /** Pedicabs drift along the drive; one at a time is brought in ahead of the rider. */
  private pedi(dt: number, route: Route, riderS: number, riderDir: 1 | -1) {
    const L = route.length;
    for (const c of this.pedicabs) {
      if (c.on) {
        c.s += c.speed * riderDir * dt;
        if (route.loop) c.s = ((c.s % L) + L) % L;
      }
      let rel = (c.s - riderS) * riderDir;
      if (route.loop) rel = ((((rel + L / 2) % L) + L) % L) - L / 2;
      if (!c.on || rel < -120 || rel > 700) {
        c.s = riderS + (40 + this.rand() * 560) * riderDir;
        if (route.loop) c.s = ((c.s % L) + L) % L;
        else if (c.s < 0 || c.s > L) {
          c.obj.visible = false;
          continue;
        }
        c.on = true;
      }
      const p = pointAt(route, c.s, this.tmp);
      c.phase += dt * c.speed * 2.2;
      // keeps to the right of its own direction, like the cyclists
      const h = p.heading + (riderDir < 0 ? Math.PI : 0);
      c.obj.position.set(p.x + Math.cos(h) * c.lateral, p.ele + ASPHALT_LIFT, p.z + Math.sin(h) * c.lateral);
      c.obj.rotation.set(0, -h, 0);
      c.obj.visible = true;
      c.rider.pedal(c.phase);
    }
  }

  /** Feral goats on the slopes and the road near the cape, sailboats on the bay. */
  private async buildMediterranean(
    route: Route,
    index: RouteIndex,
    groundAt: (x: number, z: number) => number,
    coverAt: (x: number, z: number) => number,
    r: () => number,
  ) {
    const [goat, boat] = await Promise.all([loadModel('goat.glb'), loadModel('sailboat.glb')]);
    const spot = (x: number, z: number) => {
      const y = groundAt(x, z);
      if (!Number.isFinite(y) || y < 1 || coverAt(x, z) === 3) return null;
      return y;
    };
    // groups of 2–6, more of them on the last third (the cape, where they roam the road)
    for (let g = 0; g < 14; g++) {
      const s = route.length * (g < 6 ? 0.66 + r() * 0.34 : r());
      const i = Math.min(route.n - 1, Math.floor(s / route.step));
      const h = route.heading[i];
      const onRoad = g < 3;
      const side = r() < 0.5 ? -1 : 1;
      const d = onRoad ? r() * 2.5 * side : (6 + r() * 60) * side;
      const cx = route.x[i] + Math.cos(h) * d, cz = route.z[i] + Math.sin(h) * d;
      const n = 2 + Math.floor(r() * 5);
      for (let k = 0; k < n; k++) {
        const x = cx + (r() - 0.5) * (onRoad ? 6 : 14), z = cz + (r() - 0.5) * (onRoad ? 6 : 14);
        const y = onRoad ? route.ele[i] + 0.05 : spot(x, z);
        if (y === null || (!onRoad && index.nearest(x, z, 3.5).index >= 0)) continue;
        const o = goat.clone(true);
        o.position.set(x, y - 0.02, z);
        o.rotation.y = r() * Math.PI * 2;
        o.scale.setScalar(0.85 + r() * 0.3);
        o.traverse((c) => ((c as THREE.Mesh).castShadow = true));
        this.add(o);
        this.cows.push({ obj: o, bell: 'goat', yaw: o.rotation.y, turn: 0, t: r() * 15 });
      }
    }
    // sailboats: open water 150 m+ off the coast, within sight of the road
    let placed = 0;
    for (let tries = 0; tries < 600 && placed < 14; tries++) {
      const i = Math.floor(r() * route.n);
      const a = r() * Math.PI * 2, d = 300 + r() * 3200;
      const x = route.x[i] + Math.cos(a) * d, z = route.z[i] + Math.sin(a) * d;
      const deep = [[0, 0], [150, 0], [-150, 0], [0, 150], [0, -150]].every(([ox, oz]) => {
        const y = groundAt(x + ox, z + oz);
        return !Number.isFinite(y) || y < 0.4;
      });
      if (!deep) continue;
      const o = boat.clone(true);
      const heading = r() * Math.PI * 2;
      o.position.set(x, -0.2, z);
      o.rotation.set(0, -heading, 0, 'YXZ');
      o.scale.setScalar(0.8 + r() * 0.6);
      this.add(o);
      const sp = 1.2 + r() * 2.2;
      this.boats.push({ obj: o, vx: Math.sin(heading) * sp, vz: -Math.cos(heading) * sp, heel: 0.08 + r() * 0.1 });
      placed++;
    }
    // the island's climbs are full of cyclists: descenders coasting past, climbers to catch
    for (let i = 0; i < 6; i++) {
      const c = new Rider({ kit: KITS[i], accent: '#111214', bike: i % 2 ? '#e9e9e4' : '#1a1c1f' });
      c.visible = false;
      this.add(c);
      this.cyclistPool.push(c);
    }
    // and white tour coaches squeezing through the hairpins
    const coach = tinted(await loadModel('bus.glb'), ['bus_body'], '#f2f2ef');
    coach.visible = false;
    this.add(coach);
    this.cars.push(coach);
    this.coaches.add(coach);
  }

  update(dt: number, riderS: number, riderDir: 1 | -1, riderSpeed: number, time: number) {
    for (const b of this.boats) {
      b.obj.position.x += b.vx * dt;
      b.obj.position.z += b.vz * dt;
      b.obj.position.y = -0.2 + Math.sin(time * 0.9 + b.obj.position.x * 0.01) * 0.12;
      b.obj.rotation.z = b.heel + Math.sin(time * 0.7 + b.obj.position.z * 0.01) * 0.03;
    }
    const route = this.route;
    if (!route || this.pending) return;
    let jump = Math.abs(riderS - this.lastS);
    if (route.loop) jump = Math.min(jump, route.length - jump);
    this.jumped = !(jump < 120);
    this.lastS = riderS;
    if (this.jumped && (this.carFree || this.busy)) this.reseed(route, riderS);
    // gliders: circle in thermals, drift with the wind, bank into the turn
    for (const g of this.gliders) {
      g.a += g.w * dt;
      g.cx += g.drift.x * dt;
      g.cz += g.drift.y * dt;
      g.climb += dt;
      const y = g.base + Math.sin(g.climb * 0.05) * 40;
      const x = g.cx + Math.cos(g.a) * g.r;
      const z = g.cz + Math.sin(g.a) * g.r;
      g.obj.position.set(x, y, z);
      // velocity direction is the tangent; model forward is -Z
      const vx = -Math.sin(g.a) * Math.sign(g.w), vz = Math.cos(g.a) * Math.sign(g.w);
      g.obj.rotation.set(0, Math.atan2(-vx, -vz), 0, 'YXZ');
      g.obj.rotateZ(-Math.sign(g.w) * 0.32);
    }
    // cows: graze, now and then turn a little
    for (const c of this.cows) {
      c.t -= dt;
      if (c.t < 0) {
        c.turn = (this.rand() - 0.5) * 0.6;
        c.t = 6 + this.rand() * 18;
      }
      if (c.t > 4) continue;
      c.yaw += c.turn * dt * 0.25;
      c.obj.rotation.y = c.yaw;
    }
    // birds: loose circles with flapping and gliding
    for (const b of this.birds) {
      b.a += b.w * dt;
      b.flap += dt;
      const cx = b.obj.userData.cx as number, cz = b.obj.userData.cz as number;
      b.obj.position.set(cx + Math.cos(b.a) * b.r, b.h + Math.sin(b.a * 2.3) * 6, cz + Math.sin(b.a) * b.r * 0.7);
      b.obj.rotation.set(0, -b.a - (b.w > 0 ? 0 : Math.PI), Math.sign(b.w) * 0.35, 'YXZ');
      const flapping = Math.sin(b.flap * 0.4) > -0.2;
      const ang = flapping ? Math.sin(b.flap * 14) * 0.6 : 0.08;
      b.wings[0].rotation.z = ang;
      b.wings[1].rotation.z = -ang;
    }
    const ri = Math.min(route.n - 1, Math.max(0, Math.round(riderS / route.step)));
    const rp = this.walkLines.length ? pointAt(route, riderS, this.tmpR) : null;
    for (const w of this.walkers) {
      const townDistance = w.town ? Math.hypot(w.pts[w.seg * 2] - route.x[ri], w.pts[w.seg * 2 + 1] - route.z[ri]) : 0;
      if (w.town) {
        w.obj.visible = townDistance <= 245;
        if (!w.obj.visible) continue;
      }
      if (rp && (w.fresh || Math.hypot(w.obj.position.x - rp.x, w.obj.position.z - rp.z) > 520)) {
        this.relocate(w, rp.x, rp.z);
        if (!w.obj.visible) continue;
      }
      const p = w.pts;
      const nseg = p.length / 2 - 1;
      const ax = p[w.seg * 2], az = p[w.seg * 2 + 1], bx = p[w.seg * 2 + 2], bz = p[w.seg * 2 + 3];
      const len = Math.hypot(bx - ax, bz - az) || 1;
      w.t += (w.speed * dt * w.dir) / len;
      if (w.t > 1 || w.t < 0) {
        w.seg += w.dir;
        w.t = w.dir > 0 ? 0 : 1;
        if (w.seg < 0 || w.seg >= nseg) {
          // turn around at the end of the path
          w.dir = (-w.dir) as 1 | -1;
          w.seg = Math.min(Math.max(w.seg, 0), nseg - 1);
        }
        continue;
      }
      const x = ax + (bx - ax) * w.t, z = az + (bz - az) * w.t;
      const y = this.groundAt(x, z);
      if (w.rig) {
        w.phase += dt * w.speed * (w.run ? 3.0 : 4.2);
        w.obj.position.set(x, (Number.isFinite(y) ? y : w.obj.position.y) + Math.abs(Math.sin(w.phase)) * (w.run ? 0.05 : 0.025), z);
        const far = townDistance > 100 || rp !== null && Math.hypot(w.obj.position.x - rp.x, w.obj.position.z - rp.z) > 110;
        w.rig.setFar(far);
        if (!far) w.rig.gait(w.phase, !!w.run);
      } else {
        w.phase += dt * w.speed * 1.9;
        w.obj.position.set(x, (Number.isFinite(y) ? y : w.obj.position.y) + Math.abs(Math.sin(w.phase * Math.PI)) * 0.04, z);
      }
      const hx = (bx - ax) * w.dir, hz = (bz - az) * w.dir;
      w.obj.rotation.y = Math.atan2(-hx, -hz);
    }
    this.traffic(dt, route, riderS, riderDir, riderSpeed, time);
    this.rio?.update(dt, riderS, riderDir, riderSpeed, time);
    if (this.carFree) {
      this.jog(dt, route, riderS, riderDir);
      this.sit(route, riderS, riderDir);
      this.gather(route, riderS, riderDir);
      this.pedi(dt, route, riderS, riderDir);
    } else if (this.suburb) {
      this.gather(route, riderS, riderDir);
      this.stroll(dt, route, riderS, riderDir);
      this.kerb(route, riderS, riderDir);
      this.sand(route, riderS, riderDir);
    }
    if (this.streetLife) {
      this.gatherStreet(route, riderS, riderDir);
      for (const c of this.crowds) c.obj.visible = Math.abs(c.s - riderS) < 380;
      this.kerb(route, riderS, riderDir);
      this.waiting(route, riderS, riderDir);
      this.pathRide(dt, route, riderS, riderDir);
      if (this.trams.length) this.tram(dt, route, riderS, riderDir);
    }
    this.ride(dt, route, riderS, riderDir, riderSpeed);
  }

  private addMoto(o: THREE.Group) {
    this.cars.push(o);
    this.motos.add(o);
  }

  /** Adds what moves near the rider, and the animals within earshot, for the sound (src/audio). */
  sounds(out: Pick<Heard, 'sources' | 'grazers'>, x: number, z: number) {
    const add = (obj: THREE.Object3D, kind: SourceKind, speed: number) => {
      const p = obj.position;
      if (obj.visible) out.sources.push({ key: obj, kind, x: p.x, y: p.y, z: p.z, speed });
    };
    for (const v of this.vehicles) add(v.obj, this.motos.has(v.obj) ? 'moto' : this.coaches.has(v.obj) ? 'bus' : 'car', v.speed);
    for (const t of this.trams) if (t.on) add(t.obj, 'tram', t.speed);
    for (const c of this.cyclists) add(c.obj, 'bike', c.speed);
    for (const c of this.pathRiders) if (c.on) add(c.obj, 'bike', c.speed);
    this.cows.forEach((c, id) => {
      const p = c.obj.position;
      if (c.bell && Math.hypot(p.x - x, p.z - z) < (c.bell === 'cow' ? 320 : 160)) out.grazers.push({ kind: c.bell, id, x: p.x, y: p.y, z: p.z });
    });
  }

  private ride(dt: number, route: Route, riderS: number, riderDir: 1 | -1, riderSpeed = 0) {
    if (!this.cyclistPool.length) return;
    if (this.carFree || this.streetLife) return this.parkRide(dt, route, riderS, riderDir, riderSpeed);
    const free = this.cyclistPool.filter((c) => !c.visible);
    const inRoute = (s: number) => route.loop || (s > 0 && s < route.length);
    this.nextDescender -= dt;
    this.nextClimber -= dt;
    if (this.nextDescender < 0) {
      this.nextDescender = 10 + this.rand() * 25;
      const s = riderS + 450 * riderDir;
      const obj = free.pop();
      if (obj && inRoute(s)) {
        obj.visible = true;
        this.cyclists.push({ obj, s, dir: (-riderDir) as 1 | -1, speed: 9 + this.rand() * 4, lateral: 1.4 + this.rand() * 0.6, climbing: false });
      }
    }
    if (this.nextClimber < 0) {
      this.nextClimber = 20 + this.rand() * 40;
      const s = riderS + (70 + this.rand() * 130) * riderDir;
      const obj = free.pop();
      if (obj && inRoute(s)) {
        obj.visible = true;
        this.cyclists.push({ obj, s, dir: riderDir, speed: 2.8 + this.rand() * 1.0, lateral: 2.3, climbing: true });
      }
    }
    for (let i = this.cyclists.length - 1; i >= 0; i--) {
      const c = this.cyclists[i];
      const p = pointAt(route, c.s, this.tmp);
      const g = p.grade * c.dir;
      // climbers slow on the steep ramps, descenders brake into the hairpins
      const v = c.climbing ? c.speed * Math.max(0.6, 1 - Math.max(0, g) * 0.025) : Math.min(c.speed, 4 + p.radius * 0.35);
      c.s += v * c.dir * dt;
      const rel = (c.s - riderS) * riderDir;
      if (rel < -160 || rel > 900 || !inRoute(c.s)) {
        c.obj.visible = false;
        this.cyclists.splice(i, 1);
        continue;
      }
      const h = p.heading + (c.dir < 0 ? Math.PI : 0);
      c.obj.position.set(p.x + Math.cos(h) * c.lateral * this.keep, p.ele + ASPHALT_LIFT, p.z + Math.sin(h) * c.lateral * this.keep);
      c.obj.rotation.set(-Math.atan(g / 100), Math.PI - h, 0, 'YXZ');
      c.obj.update(dt, v, c.climbing ? 82 : 0, c.climbing ? 0.7 : 0.15, g);
    }
  }

  /** A one-way park loop: slower riders ahead to pass, now and then a faster one coming through on the left. */
  private parkRide(dt: number, route: Route, riderS: number, riderDir: 1 | -1, riderSpeed: number) {
    const L = route.length;
    const wrap = (s: number) => (route.loop ? ((s % L) + L) % L : s);
    if (this.jumped) {
      // at a start or after a jump: riders already on the drive, a few to catch and one coming through
      for (const c of this.cyclists) c.obj.visible = false;
      this.cyclists.length = 0;
      const pool = this.cyclistPool.filter((c) => !c.visible);
      let d = 40 + this.rand() * 60;
      for (let k = 0; k < 4 && pool.length > 1; k++, d += 50 + this.rand() * 80) {
        const obj = pool.pop()!;
        obj.visible = true;
        this.cyclists.push({ obj, s: wrap(riderS + d * riderDir), dir: riderDir, speed: 4.5 + this.rand() * 3, lateral: 0.4 + this.rand() * 2.2, climbing: true });
      }
      const fast = pool.pop();
      if (fast) {
        fast.visible = true;
        this.cyclists.push({ obj: fast, s: wrap(riderS + (6 + this.rand() * 16) * riderDir), dir: riderDir, speed: Math.max(riderSpeed + 2.5, 9) + this.rand() * 2, lateral: -1.6, climbing: false });
      }
      this.nextClimber = 9 + this.rand() * 16;
      this.nextDescender = 20 + this.rand() * 30;
    }
    const free = this.cyclistPool.filter((c) => !c.visible);
    this.nextClimber -= dt;
    this.nextDescender -= dt;
    if (this.nextClimber < 0) {
      this.nextClimber = 9 + this.rand() * 16;
      const obj = free.pop();
      if (obj) {
        obj.visible = true;
        this.cyclists.push({ obj, s: wrap(riderS + (260 + this.rand() * 200) * riderDir), dir: riderDir, speed: 4.5 + this.rand() * 3, lateral: 0.4 + this.rand() * 2.2, climbing: true });
      }
    }
    if (this.nextDescender < 0) {
      this.nextDescender = 22 + this.rand() * 35;
      const obj = free.pop();
      if (obj) {
        obj.visible = true;
        this.cyclists.push({ obj, s: wrap(riderS - 90 * riderDir), dir: riderDir, speed: Math.max(riderSpeed + 2.5, 9) + this.rand() * 2, lateral: -1.6, climbing: false });
      }
    }
    for (let i = this.cyclists.length - 1; i >= 0; i--) {
      const c = this.cyclists[i];
      const p = pointAt(route, c.s, this.tmp);
      const g = p.grade * c.dir;
      const v = c.speed * Math.max(0.6, 1 - Math.max(0, g) * 0.04);
      c.s = wrap(c.s + v * c.dir * dt);
      let rel = (c.s - riderS) * riderDir;
      if (route.loop) rel = ((((rel + L / 2) % L) + L) % L) - L / 2;
      if (rel < -140 || rel > 750 || (!route.loop && (c.s < 0 || c.s > L))) {
        c.obj.visible = false;
        this.cyclists.splice(i, 1);
        continue;
      }
      const h = p.heading + (c.dir < 0 ? Math.PI : 0);
      c.obj.position.set(p.x + Math.cos(h) * c.lateral, p.ele + ASPHALT_LIFT, p.z + Math.sin(h) * c.lateral);
      c.obj.rotation.set(-Math.atan(g / 100), Math.PI - h, 0, 'YXZ');
      c.obj.update(dt, v, 80, c.climbing ? 0.4 : 0.7, g);
    }
  }

  /**
   * Sydney and the city streets: traffic is already on the road at load, and again after any jump along the route (a
   * capture, a restart): oncoming vehicles spread over the view ahead, slower ones driving away in front of the
   * rider, and in Sydney a cyclist each way.
   */
  private seedTraffic(route: Route, riderS: number, riderDir: 1 | -1) {
    for (const v of this.vehicles) v.obj.visible = false;
    this.vehicles.length = 0;
    for (const c of this.cyclists) c.obj.visible = false;
    this.cyclists.length = 0;
    const L = route.length;
    const at = (d: number) => {
      const s = riderS + d * riderDir;
      return route.loop ? ((s % L) + L) % L : s;
    };
    const inRoute = (s: number) => route.loop || (s > 0 && s < L);
    const take = () => {
      const pool = this.cars.filter((c) => !c.visible);
      return pool.length ? pool[Math.floor(this.rand() * pool.length)] : null;
    };
    const city = this.streetLife;
    const lane = this.lane;
    let d = 30 + this.rand() * 40;
    for (let i = 0; i < (city ? 7 : 5); i++, d += (city ? 55 : 85) + this.rand() * (city ? 80 : 110)) {
      const obj = take(), s = at(d);
      if (!obj || !inRoute(s)) continue;
      obj.visible = true;
      const speed = this.coaches.has(obj) ? 7 + this.rand() * 2 : 11 + this.rand() * 5;
      this.vehicles.push({ obj, s, dir: (-riderDir) as 1 | -1, speed, lateral: lane, targetLateral: lane, overtaking: false });
    }
    // vehicles driving away ahead in the rider's direction (a touch faster than a rider, which shares its lane)
    const ahead = city ? [26 + this.rand() * 30, 110 + this.rand() * 80, 250 + this.rand() * 120] : [130 + this.rand() * 90];
    for (const dd of ahead) {
      const obj = take(), s = at(dd);
      if (!obj || !inRoute(s)) continue;
      obj.visible = true;
      this.vehicles.push({ obj, s, dir: riderDir, speed: 9 + this.rand() * 2, lateral: lane, targetLateral: lane, overtaking: false });
    }
    if (this.suburb) {
      const free = this.cyclistPool.filter((c) => !c.visible);
      const down = free.pop(), up = free.pop();
      if (down && inRoute(at(260))) {
        down.visible = true;
        this.cyclists.push({ obj: down, s: at(260), dir: (-riderDir) as 1 | -1, speed: 9 + this.rand() * 3, lateral: 1.4 + this.rand() * 0.6, climbing: false });
      }
      if (up && inRoute(at(90))) {
        up.visible = true;
        this.cyclists.push({ obj: up, s: at(90), dir: riderDir, speed: 3.4 + this.rand(), lateral: 2.3, climbing: true });
      }
    }
    this.nextOncoming = 4 + this.rand() * 6;
    this.nextOvertake = 20 + this.rand() * 25;
  }

  private traffic(dt: number, route: Route, riderS: number, riderDir: 1 | -1, riderSpeed: number, _time: number) {
    if (this.busy && this.jumped) this.seedTraffic(route, riderS, riderDir);
    const free = () => this.cars.filter((c) => !c.visible);
    this.nextOncoming -= dt;
    this.nextOvertake -= dt;
    const ahead = (d: number) => riderS + d * riderDir;
    const inRoute = (s: number) => route.loop || (s > 0 && s < route.length);
    if (this.nextOncoming < 0) {
      // a suburb or a city street is busier: one every 4 to 10 s, appearing about 500 m out (they cross the view in under 25 s)
      this.nextOncoming = this.streetLife ? 2.5 + this.rand() * 4 : this.busy ? 4 + this.rand() * 6 : 20 + this.rand() * 45;
      const pool = free();
      const s = ahead(this.busy ? 450 + this.rand() * 150 : 650);
      if (pool.length && inRoute(s)) {
        const obj = pool[Math.floor(this.rand() * pool.length)];
        obj.visible = true;
        const speed = this.coaches.has(obj) ? 7 + this.rand() * 2 : 11 + this.rand() * 5;
        this.vehicles.push({ obj, s, dir: (-riderDir) as 1 | -1, speed, lateral: this.lane, targetLateral: this.lane, overtaking: false });
      }
    }
    if (this.busy) {
      this.nextAhead -= dt;
      if (this.nextAhead < 0) {
        // a car driving away ahead of the rider now and then (never slower than the rider: it shares the rider's lane)
        this.nextAhead = this.streetLife ? 7 + this.rand() * 9 : 22 + this.rand() * 25;
        const pool = free();
        const s = ahead(this.streetLife ? 50 + this.rand() * 110 : 160 + this.rand() * 120);
        if (pool.length && inRoute(s)) {
          const obj = pool[Math.floor(this.rand() * pool.length)];
          obj.visible = true;
          this.vehicles.push({ obj, s, dir: riderDir, speed: Math.max(riderSpeed + 2, 8) + this.rand() * 2, lateral: this.lane, targetLateral: this.lane, overtaking: false });
        }
      }
    }
    if (this.nextOvertake < 0) {
      this.nextOvertake = this.busy ? 30 + this.rand() * 40 : 50 + this.rand() * 70;
      // never a London bus: overtaking, it swings across the lane and passes within an arm's length
      const pool = free().filter((c) => !(this.london && this.coaches.has(c)));
      const s = ahead(-220);
      const oncomingNear = this.vehicles.some((v) => v.dir !== riderDir && Math.abs(v.s - riderS) < (this.busy ? 260 : 400));
      if (pool.length && inRoute(s) && !oncomingNear) {
        const obj = pool[Math.floor(this.rand() * pool.length)];
        obj.visible = true;
        this.vehicles.push({ obj, s, dir: riderDir, speed: Math.max(riderSpeed + 7, 12), lateral: this.lane, targetLateral: this.lane, overtaking: true });
      }
    }
    for (let i = this.vehicles.length - 1; i >= 0; i--) {
      const v = this.vehicles[i];
      v.s += v.speed * v.dir * dt;
      if (route.loop) v.s = ((v.s % route.length) + route.length) % route.length;
      const rel = (v.s - riderS) * riderDir;
      if (v.overtaking) {
        // pull out to pass, back in once well clear of the rider
        v.targetLateral = rel > -25 && rel < 20 ? -this.lane : this.lane;
      }
      v.lateral += (v.targetLateral - v.lateral) * (1 - Math.exp(-dt * 1.2));
      // a slow car the rider has left far behind is gone too
      const gone = v.dir === riderDir ? rel > 800 || rel < -320 : rel < -160;
      if (gone || (!route.loop && (v.s < 0 || v.s > route.length))) {
        v.obj.visible = false;
        this.vehicles.splice(i, 1);
        continue;
      }
      // Rio's closed seafront: cars only on the land-side carriageway, none going the rider's way
      const lat = this.rio ? this.rio.carLateral(v.s, v.dir, v.lateral) : v.lateral;
      if (lat === null) {
        v.obj.visible = false;
        this.vehicles.splice(i, 1);
        continue;
      }
      const p = pointAt(route, v.s, this.tmp);
      const h = p.heading + (v.dir < 0 ? Math.PI : 0);
      // keep right: offset to the right of the vehicle's own direction
      // an oncoming London bus drives by its kerb: in the lane's middle it filled a third of the view in passing
      const wide = this.london && v.dir !== riderDir && this.coaches.has(v.obj) ? Math.max(lat, this.halfWidth - 1.3) : lat;
      v.obj.position.set(p.x + Math.cos(h) * wide * this.keep, p.ele + 0.04, p.z + Math.sin(h) * wide * this.keep);
      v.obj.rotation.set(Math.atan((p.grade * v.dir) / 100), -h, 0, 'YXZ');
    }
  }
}
