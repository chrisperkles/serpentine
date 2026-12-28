// Rio's moving life: the Sunday on the closed seafront (km 0 to 6.6: the beach-side carriageway is given to runners,
// walkers, skaters, families and riders; cars only on the land-side carriageway), yellow taxis and city buses for the
// rest of the loop, pedal swans and rowing shells on the Lagoa, egrets and capybaras at its edge, surfers waiting off
// Arpoador, and black vultures and frigatebirds circling over the hills and the beach. Life.ts owns the traffic pool and
// calls into this class at four points (docs/lessons.md, "Rio life hooks").

import * as THREE from 'three';
import type { OsmWorld, Polygon } from '../geo/osm.ts';
import { lonLatToWorld } from '../geo/mercator.ts';
import { pointAt, type Route, type RouteIndex, type RoutePoint } from '../geo/route.ts';
import { patchMaterial } from './atmosphere.ts';
import { loadModel } from './Landmarks.ts';
import { tinted } from './Life.ts';
import { type Person, PersonKit, accessoryMaterial, strollerGeometry, taxiSignGeometry } from './People.ts';
import { ASPHALT_LIFT } from './Road.ts';
import { RIO } from './biome.ts';
import { promenadeAt } from './rioGround.ts';
import { Rider } from './Rider.ts';
import { WorldGroup } from './dispose.ts';
import { Batch, box, compose, piece, srgb, type Piece } from './rioProps.ts';

/** The beach-side carriageway is closed to cars from the start of the loop to the end of Leme (m along the route). */
const CLOSED_END = 6600;
const smooth = (t: number) => {
  const x = Math.min(Math.max(t, 0), 1);
  return x * x * (3 - 2 * x);
};

interface Agent {
  obj: THREE.Object3D;
  people: Person[];
  kind: 'run' | 'walk' | 'skate' | 'family';
  s: number;
  /** +1 along the route's direction, -1 against it. */
  dir: 1 | -1;
  speed: number;
  /** Metres right of the route line. */
  lat: number;
  phase: number;
  fresh: boolean;
}

interface Pedaler {
  obj: THREE.Mesh;
  x: number;
  z: number;
  y: number;
  yaw: number;
  seed: number;
}

interface Shell {
  obj: THREE.Mesh;
  s: number;
  d: number;
  dir: 1 | -1;
  speed: number;
  bob: number;
}

interface Soarer {
  obj: THREE.Group;
  wings: THREE.Object3D[];
  cx: number;
  cz: number;
  h: number;
  r: number;
  a: number;
  w: number;
  flap: number;
  /** Looked up on the terrain once it is loaded; metres above it. */
  above: number;
  ground: number;
}

export class RioLife extends WorldGroup {
  /** Taxis and buses for Life's traffic pool (Life adds them to itself). */
  taxis: THREE.Group[] = [];
  buses: THREE.Group[] = [];
  private route!: Route;
  private groundAt: (x: number, z: number) => number = () => NaN;
  private halfWidth = 3.1;
  private landLane: Float32Array = new Float32Array(0);
  private landStep = 20;
  private agents: Agent[] = [];
  private riders: { obj: Rider; s: number; dir: 1 | -1; speed: number; lat: number; fresh: boolean }[] = [];
  private pedalers: Pedaler[] = [];
  private shells: Shell[] = [];
  private soarers: Soarer[] = [];
  private rand = rng(404);
  private tmp: Partial<RoutePoint> = {};
  private lastS = NaN;

  /** 1 where the beach-side carriageway is closed to cars, easing to 0 at the end of Leme and over the first metres. */
  closed(s: number) {
    return smooth(s / 60) * (1 - smooth((s - (CLOSED_END - 160)) / 160));
  }

  /**
   * Where other traffic drives (metres from the route line in the vehicle's own frame) on the closed stretch: cars
   * use the land-side carriageway beyond the median, only in its own direction (against the route). null: remove
   * this vehicle (a car going the rider's way has no lane here).
   */
  carLateral(s: number, dir: 1 | -1, lat: number): number | null {
    const w = this.closed(s);
    if (w < 0.02) return lat;
    if (dir > 0) return w > 0.5 ? null : lat;
    const f = Math.min(Math.max(s / this.landStep, 0), this.landLane.length - 1.001);
    const i = Math.floor(f);
    const land = this.landLane[i] + (this.landLane[i + 1] - this.landLane[i]) * (f - i);
    return lat + (land - lat) * w;
  }

  async build(route: Route, index: RouteIndex, osm: OsmWorld, groundAt: (x: number, z: number) => number, halfWidth: number) {
    this.route = route;
    this.groundAt = groundAt;
    this.halfWidth = halfWidth;
    const kit = await PersonKit.load();
    const [hatch, bus] = await Promise.all([loadModel('car-hatchback.glb'), loadModel('bus.glb')]);
    this.landLaneFrom(route, osm);
    this.vehicles(hatch, bus);
    this.sundayCrowd(kit);
    this.lagoon(kit, index, osm);
    this.arpoador(kit, osm);
    this.soaring();
  }

  // --- the road

  /** The land-side carriageway: the first mapped road to the left of the route, 8 to 70 m out, found every 20 m. */
  private landLaneFrom(route: Route, osm: OsmWorld) {
    const cell = 16;
    const grid = new Map<number, number[]>();
    const key = (x: number, z: number) => Math.floor(x / cell) * 100003 + Math.floor(z / cell);
    for (const l of osm.roads) {
      if (!['trunk', 'trunk_link', 'primary', 'secondary', 'tertiary', 'residential', 'unclassified', 'living_street'].includes(l.kind)) continue;
      for (let i = 0; i + 3 < l.pts.length; i += 2) {
        const ax = l.pts[i], az = l.pts[i + 1], bx = l.pts[i + 2], bz = l.pts[i + 3];
        const n = Math.max(1, Math.ceil(Math.hypot(bx - ax, bz - az) / 3));
        for (let k = 0; k <= n; k++) {
          const x = ax + ((bx - ax) * k) / n, z = az + ((bz - az) * k) / n;
          const kk = key(x, z);
          const a = grid.get(kk);
          if (a) a.push(x, z);
          else grid.set(kk, [x, z]);
        }
      }
    }
    const hit = (x: number, z: number, r: number) => {
      for (let a = Math.floor((x - r) / cell); a <= Math.floor((x + r) / cell); a++) {
        for (let b = Math.floor((z - r) / cell); b <= Math.floor((z + r) / cell); b++) {
          const l = grid.get(a * 100003 + b);
          if (l) for (let i = 0; i < l.length; i += 2) if (Math.hypot(l[i] - x, l[i + 1] - z) < r) return true;
        }
      }
      return false;
    };
    const n = Math.ceil(CLOSED_END / this.landStep) + 2;
    const raw = new Float32Array(n);
    for (let j = 0; j < n; j++) {
      const i = Math.min(route.n - 1, Math.round((j * this.landStep) / route.step));
      const h = route.heading[i], rx = Math.cos(h), rz = Math.sin(h);
      let found = 0;
      for (let d = this.halfWidth + 5; d < 70 && !found; d += 1.5) if (hit(route.x[i] - rx * d, route.z[i] - rz * d, 2.2)) found = d;
      raw[j] = found || 15;
    }
    // the median of five: a side street or a driveway is not the carriageway
    this.landLane = new Float32Array(n);
    for (let j = 0; j < n; j++) {
      const w: number[] = [];
      for (let k = -2; k <= 2; k++) w.push(raw[Math.min(n - 1, Math.max(0, j + k))]);
      w.sort((a, b) => a - b);
      this.landLane[j] = w[2];
    }
  }

  /** Yellow taxis with a blue stripe (Rio's livery) and white city buses with a coloured band, for Life's pool. */
  private vehicles(hatch: THREE.Group, bus: THREE.Group) {
    const acc = accessoryMaterial();
    for (let i = 0; i < 6; i++) {
      // tinted() converts to linear itself and a yellow wants a paler word than it should look
      const o = tinted(hatch, ['car-hatchback_body'], '#e8c40d');
      const sign = new THREE.Mesh(taxiSignGeometry(), acc);
      sign.position.set(0, 1.48, 0);
      o.add(sign);
      o.add(new THREE.Mesh(stripeGeometry(), acc));
      this.taxis.push(o);
    }
    const BANDS: [string, string][] = [['#f2f2ef', '#d62828'], ['#f2f2ef', '#1d4fd8'], ['#f4f4f0', '#2a9d5c']];
    for (let i = 0; i < 3; i++) {
      const b = tinted(tinted(bus, ['bus_body'], BANDS[i][0]), ['bus_stripe'], BANDS[i][1]);
      this.buses.push(b);
    }
  }

  // --- Sunday

  private sundayCrowd(kit: PersonKit) {
    const r = this.rand;
    const acc = accessoryMaterial();
    const person = (kind: 'run' | 'walk', sc = 0.93 + r() * 0.12) =>
      kit.rigged(kit.look(kind === 'run' ? 'run' : r() < 0.6 ? 'beach' : 'walk', r), sc, kind);
    const make = (kind: Agent['kind']) => {
      const g = new THREE.Group();
      const people: Person[] = [];
      const put = (x: number, z: number, p: Person) => {
        p.position.set(x, 0, z);
        g.add(p);
        people.push(p);
      };
      if (kind === 'run') put(0, 0, person('run'));
      else if (kind === 'skate') put(0, 0, person('walk'));
      else if (kind === 'walk') {
        put(-0.5, 0, person('walk'));
        if (r() < 0.55) put(0.5, 0.1, person('walk'));
      } else {
        // a family: parents and a child, or a pushchair
        put(-0.55, 0, person('walk'));
        put(0.55, 0.05, person('walk'));
        put(0, -0.6, person('walk', 0.58 + r() * 0.1));
        if (r() < 0.4) {
          const sm = new THREE.Mesh(strollerGeometry(['#243a5e', '#3d3f44', '#8a2f2a'][Math.floor(r() * 3)]), acc);
          sm.position.set(1.4, 0, -0.5);
          g.add(sm);
        }
      }
      g.visible = false;
      this.add(g);
      const speed = kind === 'run' ? 2.5 + r() * 1.1 : kind === 'skate' ? 4 + r() * 2 : 1.0 + r() * 0.4;
      this.agents.push({ obj: g, people, kind, s: 0, dir: r() < 0.5 ? 1 : -1, speed, lat: 0, phase: r() * 10, fresh: true });
    };
    for (let i = 0; i < 10; i++) make('run');
    for (let i = 0; i < 9; i++) make('walk');
    for (let i = 0; i < 4; i++) make('skate');
    for (let i = 0; i < 4; i++) make('family');
    // riders on the closed lanes, club riders and families on city bikes
    const KITS = ['#e63946', '#1d3557', '#2a9d8f', '#f4a261', '#f1f1ee', '#ffb703', '#8338ec', '#0ea5e9', '#84cc16'];
    for (let i = 0; i < 6; i++) {
      const c = new Rider({ kit: KITS[i % KITS.length], accent: ['#111214', '#1d3557', '#f1f1ee'][i % 3], bike: ['#e9e9e4', '#1a1c1f', '#c0392b', '#2a9d8f'][i % 4] });
      c.visible = false;
      this.add(c);
      this.riders.push({ obj: c, s: 0, dir: r() < 0.5 ? 1 : -1, speed: 4.5 + r() * 3.5, lat: 0, fresh: true });
    }
  }

  /** Put an agent back in sight: ahead of the rider on the closed stretch, off the rider's own line. */
  private place(a: { s: number; lat: number; dir: 1 | -1; fresh: boolean }, riderS: number, riderDir: 1 | -1, fresh: boolean) {
    const L = this.route.length;
    for (let tries = 0; tries < 6; tries++) {
      let s = riderS + riderDir * (fresh ? 15 + this.rand() ** 1.4 * 560 : 400 + this.rand() * 220);
      if (this.route.loop) s = ((s % L) + L) % L;
      if (this.closed(s) < 0.9) continue;
      const hw = this.halfWidth;
      // Reserve the player's line for the entire pass, even after a fast approach.
      // People on foot use the mosaic side. Their offset follows its changing width.
      const pavement = 'kind' in a && (a.kind === 'walk' || a.kind === 'family' || (a.kind === 'run' && this.rand() < 0.6));
      const lat = pavement ? hw + 1.18 + this.rand() * 5.2
        : riderDir * (a.dir === riderDir ? 0.38 - this.rand() * 0.83 : -1.15 - this.rand() * (hw - 1.75));
      a.s = s;
      a.lat = lat;
      a.fresh = false;
      return true;
    }
    return false;
  }

  // --- Lagoa

  /** Water polygons: is this point on the lagoon? */
  private lagoon(kit: PersonKit, index: RouteIndex, osm: OsmWorld) {
    const route = this.route;
    const inRing = (ring: Float32Array, x: number, z: number) => {
      let inside = false;
      for (let i = 0, j = ring.length - 2; i < ring.length; j = i, i += 2) {
        const xi = ring[i], zi = ring[i + 1], xj = ring[j], zj = ring[j + 1];
        if (zi > z !== zj > z && x < ((xj - xi) * (z - zi)) / (zj - zi) + xi) inside = !inside;
      }
      return inside;
    };
    const inWater = (x: number, z: number) => osm.water.some((p: Polygon) => {
      const bb = p.bbox;
      return x >= bb[0] && x <= bb[2] && z >= bb[1] && z <= bb[3] && inRing(p.outer, x, z) && !p.holes.some((h) => inRing(h, x, z));
    });
    // the stretch of route with the lagoon beside it, and for each sample which side and how far out the water starts
    const water: { s: number; sd: 1 | -1; d: number; x: number; z: number; rx: number; rz: number; i: number }[] = [];
    const stepI = Math.round(25 / route.step);
    for (let i = 0; i < route.n; i += stepI) {
      const s = i * route.step;
      if (s < 12400 || s > 17600) continue;
      const h = route.heading[i], rx = Math.cos(h), rz = Math.sin(h);
      for (const sd of [1, -1] as const) {
        for (let d = this.halfWidth + 6; d < 160; d += 5) {
          if (inWater(route.x[i] + rx * sd * d, route.z[i] + rz * sd * d)) {
            water.push({ s, sd, d, x: route.x[i], z: route.z[i], rx, rz, i });
            break;
          }
        }
      }
    }
    if (!water.length) return;
    const mat = kit.material;
    const white = '#f4f4f0';
    // pedal swan: white hull, a long neck with a head and an orange beak, a folded tail, two people on the bench
    const swanBase = compose([
      [box(1.1, 0.5, 1.9, 0, 0, 0.0), white],
      [box(0.8, 0.3, 0.5, 0, 0.1, -1.1), white],
      [box(0.18, 0.7, 0.18, 0, 0.4, -1.25).rotateX(-0.2), white],
      [box(0.16, 0.5, 0.16, 0, 1.0, -1.38).rotateX(0.35), white],
      [box(0.2, 0.18, 0.28, 0, 1.45, -1.52), white],
      [box(0.09, 0.07, 0.2, 0, 1.5, -1.74), '#f08a24'],
      [box(0.9, 0.2, 0.7, 0, 0.45, 1.0).rotateX(0.35), white],
      [box(0.95, 0.06, 0.6, 0, 0.5, 0.0), '#d9d6ca'],
    ]);
    const swan = (ppl: number) => {
      const b = new Batch();
      const m = new THREE.Matrix4();
      b.add(swanBase, m.identity());
      for (let k = 0; k < ppl; k++) {
        const s = kit.seated(kit.look('beach', this.rand), 0.9, 'bench', 0.05);
        m.compose(new THREE.Vector3((k - (ppl - 1) / 2) * 0.42, 0.52 - 0.45 * s.scale.y, 0.15), new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), Math.PI), s.scale);
        b.add(piece(s.geometry), m);
      }
      const g = b.build();
      return new THREE.Mesh(g, mat);
    };
    const shellBase = compose([
      [box(0.38, 0.22, 7.6, 0, 0.0, 0), '#f1efe6'],
      [box(0.42, 0.06, 7.6, 0, 0.18, 0), '#1d3f9a'],
      [box(1.7, 0.03, 0.05, 0, 0.3, -1.6), '#2b2d33'],
      [box(1.7, 0.03, 0.05, 0, 0.3, -0.4), '#2b2d33'],
      [box(1.7, 0.03, 0.05, 0, 0.3, 0.8), '#2b2d33'],
      [box(1.7, 0.03, 0.05, 0, 0.3, 2.0), '#2b2d33'],
    ]);
    const shell = () => {
      const b = new Batch();
      const m = new THREE.Matrix4();
      b.add(shellBase, m.identity());
      for (let k = 0; k < 4; k++) {
        const s = kit.seated(kit.look('run', this.rand), 0.95, 'bench', 0.25);
        m.compose(new THREE.Vector3(0, 0.3 - 0.45 * s.scale.y, -1.6 + k * 1.2), new THREE.Quaternion(), s.scale);
        b.add(piece(s.geometry), m);
      }
      return new THREE.Mesh(b.build(), mat);
    };
    // a handful of swans inside the water the route can see, spread along the shore
    const seen = new Set<number>();
    const lakeside = water.filter((w) => w.s > 12800 && w.s < 17200);
    for (let k = 0, tries = 0; k < 14 && tries < 80 && lakeside.length; tries++) {
      const w = lakeside[Math.floor(this.rand() * lakeside.length)];
      const slot = Math.floor(w.s / 90);
      if (seen.has(slot)) continue;
      const d = w.d + 12 + this.rand() * 28;
      const x = w.x + w.rx * w.sd * d, z = w.z + w.rz * w.sd * d;
      if (!inWater(x, z) || !inWater(x + w.rx * w.sd * 8, z + w.rz * w.sd * 8)) continue;
      seen.add(slot);
      const y = this.groundAt(x, z);
      const o = swan(2);
      o.castShadow = true;
      this.add(o);
      this.pedalers.push({ obj: o, x, z, y: Number.isFinite(y) ? y : 0, yaw: this.rand() * Math.PI * 2, seed: this.rand() * 10 });
      k++;
    }
    // rowing shells running along the shore, a little way out
    for (let k = 0; k < 3 && lakeside.length; k++) {
      const w = lakeside[Math.floor(lakeside.length * (0.15 + 0.3 * k))];
      const o = shell();
      o.castShadow = true;
      this.add(o);
      this.shells.push({ obj: o, s: w.s, d: w.sd * (w.d + 32), dir: k % 2 ? 1 : -1, speed: 3 + this.rand(), bob: this.rand() * 10 });
    }
    this.lakeWater = inWater;
    this.egretsAndCapybaras(kit, index, osm, water, inWater);
    void index;
  }
  private lakeWater: (x: number, z: number) => boolean = () => false;

  private egretsAndCapybaras(
    kit: PersonKit, index: RouteIndex, osm: OsmWorld,
    water: { s: number; sd: 1 | -1; d: number; x: number; z: number; rx: number; rz: number; i: number }[],
    inWater: (x: number, z: number) => boolean,
  ) {
    void kit; void index; void osm;
    const batch = new Batch();
    const m = new THREE.Matrix4(), q = new THREE.Quaternion(), up = new THREE.Vector3(0, 1, 0), p = new THREE.Vector3(), sc = new THREE.Vector3(1, 1, 1);
    const egret = compose([
      [box(0.03, 0.42, 0.03, -0.04, 0, 0), '#2b2b2b'],
      [box(0.03, 0.42, 0.03, 0.04, 0, 0), '#2b2b2b'],
      [new THREE.SphereGeometry(1, 6, 5).scale(0.12, 0.13, 0.28).translate(0, 0.55, 0), '#f6f6f2'],
      [box(0.045, 0.45, 0.045, 0, 0.55, -0.2).rotateX(0.35), '#f6f6f2'],
      [new THREE.SphereGeometry(0.06, 5, 4).translate(0, 1.0, -0.33), '#f6f6f2'],
      [box(0.025, 0.025, 0.2, 0, 0.98, -0.45), '#e8b923'],
    ]);
    const capy = compose([
      [new THREE.SphereGeometry(1, 7, 6).scale(0.24, 0.24, 0.55).translate(0, 0.38, 0), '#7b5a3c'],
      [new THREE.SphereGeometry(1, 6, 5).scale(0.15, 0.17, 0.2).translate(0, 0.4, -0.55), '#6d4f34'],
      [box(0.2, 0.1, 0.12, 0, 0.3, -0.72), '#5a4029'],
      [box(0.09, 0.2, 0.09, -0.14, 0, -0.3), '#5a4029'],
      [box(0.09, 0.2, 0.09, 0.14, 0, -0.3), '#5a4029'],
      [box(0.09, 0.2, 0.09, -0.14, 0, 0.32), '#5a4029'],
      [box(0.09, 0.2, 0.09, 0.14, 0, 0.32), '#5a4029'],
    ]);
    const put = (pc: Piece, x: number, z: number, yaw: number, scale: number) => {
      const y = this.groundAt(x, z);
      if (!Number.isFinite(y)) return;
      q.setFromAxisAngle(up, yaw);
      m.compose(p.set(x, y, z), q, sc.set(scale, scale, scale));
      batch.add(pc, m);
    };
    const shore = water.filter((w) => w.s > 12900 && w.s < 17100 && w.d > this.halfWidth + 6);
    // egrets on the grass at the water's edge, in twos and threes
    for (let k = 0, g = 0; g < 7 && k < 60 && shore.length; k++) {
      const w = shore[Math.floor(this.rand() * shore.length)];
      const n = 1 + Math.floor(this.rand() * 3);
      for (let c = 0; c < n; c++) {
        const d = w.d - 1.5 - this.rand() * 2;
        const x = w.x + w.rx * w.sd * d + (this.rand() - 0.5) * 3, z = w.z + w.rz * w.sd * d + (this.rand() - 0.5) * 3;
        put(egret, x, z, this.rand() * Math.PI * 2, 0.9 + this.rand() * 0.3);
      }
      g++;
    }
    // capybaras: a family or two grazing on the grass between the path and the lake
    for (let k = 0, g = 0; g < 4 && k < 60 && shore.length; k++) {
      const w = shore[Math.floor(this.rand() * shore.length)];
      if (w.d < this.halfWidth + 12) continue;
      const d = w.d - 6 - this.rand() * 4;
      const cx = w.x + w.rx * w.sd * d, cz = w.z + w.rz * w.sd * d;
      if (inWater(cx, cz)) continue;
      const n = 3 + Math.floor(this.rand() * 3);
      const yaw0 = this.rand() * Math.PI * 2;
      for (let c = 0; c < n; c++) {
        put(capy, cx + (this.rand() - 0.5) * 5, cz + (this.rand() - 0.5) * 5, yaw0 + (this.rand() - 0.5) * 1.2, c > 2 ? 0.55 : 0.95 + this.rand() * 0.15);
      }
      g++;
    }
    if (!batch.empty) {
      const mesh = new THREE.Mesh(batch.build(), accessoryMaterial());
      mesh.castShadow = true;
      this.add(mesh);
    }
  }

  // --- Arpoador

  /** Surfers waiting on their boards in the water off the rock, where the Brazilian storm swell breaks. */
  private arpoador(kit: PersonKit, osm: OsmWorld) {
    void osm;
    const route = this.route;
    const target = 3150;
    const i0 = Math.round(target / route.step);
    const batch = new Batch();
    const m = new THREE.Matrix4(), q = new THREE.Quaternion(), up = new THREE.Vector3(0, 1, 0), p = new THREE.Vector3();
    const board = (c: string) => compose([[new THREE.SphereGeometry(1, 8, 6).scale(0.27, 0.04, 1.05).translate(0, 0.03, 0), c]]);
    const BOARDS = ['#f4f2ea', '#f2c230', '#1b6fb5', '#e9632b'];
    let placed = 0;
    for (let tries = 0; tries < 160 && placed < 9; tries++) {
      const i = Math.min(route.n - 3, Math.max(2, i0 + Math.round((this.rand() - 0.5) * 360 / route.step)));
      const h = route.heading[i], rx = Math.cos(h), rz = Math.sin(h);
      const d = 70 + this.rand() * 90;
      const x = route.x[i] + rx * d, z = route.z[i] + rz * d;
      const y = this.groundAt(x, z);
      // open water only: no rock, no sand
      if (!Number.isFinite(y) || y > 0.25) continue;
      const yaw = Math.atan2(-rx, -rz) + (this.rand() - 0.5) * 0.9;
      q.setFromAxisAngle(up, yaw);
      m.compose(p.set(x, y + 0.05, z), q, new THREE.Vector3(1, 1, 1));
      batch.add(board(BOARDS[placed % BOARDS.length]), m);
      const s = kit.seated(kit.look('beach', this.rand), 0.95, 'ground', 0.1);
      m.compose(p.set(x, y + 0.08 - 0.9 * 0.95 + 0.2, z), q, s.scale);
      batch.add(piece(s.geometry), m);
      placed++;
    }
    if (!batch.empty) {
      const mesh = new THREE.Mesh(batch.build(), kit.material);
      mesh.castShadow = true;
      mesh.name = 'rio-arpoador-surfers';
      this.add(mesh);
    }
  }

  // --- birds

  /** Black vultures riding thermals over Corcovado and Dois Irmãos, frigatebirds over the surf. */
  private soaring() {
    const make = (span: number, colour: string, tail: boolean) => {
      const black = patchMaterial(new THREE.MeshLambertMaterial({ color: new THREE.Color(colour).convertSRGBToLinear(), side: THREE.DoubleSide }), { key: `rio-bird-${colour}` });
      const g = new THREE.Group();
      g.add(new THREE.Mesh(new THREE.ConeGeometry(0.1, 0.55, 5).rotateX(Math.PI / 2), black));
      if (tail) g.add(new THREE.Mesh(new THREE.ConeGeometry(0.14, 0.5, 3).rotateX(-Math.PI / 2).translate(0, 0, 0.5), black));
      const wingGeo = new THREE.BufferGeometry();
      // a broad-fingered wing for the vulture, a long pointed one for the frigatebird
      const pts = tail
        ? [0, 0, 0.12, 0.5, 0, -0.1, 0, 0, -0.14, 0.5, 0, -0.1, 1.0, 0, 0.12, 0, 0, 0.12]
        : [0, 0, 0.2, 0.55, 0, 0.1, 0, 0, -0.25, 0.55, 0, 0.1, 0.55, 0, -0.18, 0, 0, -0.25];
      wingGeo.setAttribute('position', new THREE.Float32BufferAttribute(pts, 3));
      wingGeo.computeVertexNormals();
      const wings: THREE.Object3D[] = [];
      for (const sd of [1, -1]) {
        const w = new THREE.Mesh(wingGeo, black);
        w.scale.x = sd;
        g.add(w);
        wings.push(w);
      }
      g.scale.setScalar(span);
      return { g, wings };
    };
    const centre = (lon: number, lat: number) => lonLatToWorld(this.route.frame, lon, lat);
    const sets: [number, number, number, number, number, boolean][] = [
      // lon, lat, count, metres above the ground, radius, frigate
      [-43.2105, -22.9519, 6, 130, 140, false],
      [-43.2410, -22.9890, 5, 160, 180, false],
      [-43.1880, -22.9420, 3, 90, 90, false],
      [-43.1935, -22.9890, 6, 38, 150, true],
      [-43.2230, -22.9930, 4, 34, 120, true],
    ];
    for (const [lon, lat, n, above, radius, frigate] of sets) {
      const [cx, cz] = centre(lon, lat);
      for (let i = 0; i < n; i++) {
        const { g, wings } = make(frigate ? 2.6 : 2.2, frigate ? '#1b1d22' : '#17181a', frigate);
        this.add(g);
        this.soarers.push({
          obj: g, wings, cx: cx + (this.rand() - 0.5) * 40, cz: cz + (this.rand() - 0.5) * 40, h: 0, r: radius * (0.6 + this.rand() * 0.6), a: this.rand() * 6.28,
          w: (frigate ? 0.14 : 0.1) * (0.8 + this.rand() * 0.5) * (this.rand() < 0.85 ? 1 : -1), flap: this.rand() * 10, above: above * (0.7 + this.rand() * 0.6), ground: NaN,
        });
      }
    }
  }

  // --- per frame

  update(dt: number, riderS: number, riderDir: 1 | -1, riderSpeed: number, time: number) {
    const route = this.route;
    if (!route) return;
    let jump = Math.abs(riderS - this.lastS);
    if (route.loop) jump = Math.min(jump, route.length - jump);
    const jumped = !(jump < 120);
    this.lastS = riderS;
    const L = route.length;
    const ahead = riderS + 500 * riderDir;
    const nearZone = this.closed(riderS) > 0.02 || this.closed(route.loop ? (ahead + L) % L : ahead) > 0.02;
    for (const a of this.agents) {
      a.s += a.speed * a.dir * dt;
      let rel = (a.s - riderS) * riderDir;
      if (route.loop) rel = ((((rel + L / 2) % L) + L) % L) - L / 2;
      if (a.fresh || jumped || rel < -90 || rel > 640 || this.closed(a.s) < 0.5) {
        if (!nearZone || !this.place(a, riderS, riderDir, a.fresh || jumped)) { a.obj.visible = false; a.fresh = true; continue; }
      }
      const p = pointAt(route, a.s, this.tmp);
      const lat = a.lat > this.halfWidth
        ? Math.min(a.lat, this.halfWidth + promenadeAt(RIO, a.s).width - 1.82)
        : a.lat;
      const x = p.x + Math.cos(p.heading) * lat, z = p.z + Math.sin(p.heading) * lat;
      a.obj.visible = true;
      a.phase += dt * a.speed * (a.kind === 'run' ? 3.0 : a.kind === 'skate' ? 1.1 : 4.2);
      const bob = a.kind === 'run' ? Math.abs(Math.sin(a.phase)) * 0.05 : a.kind === 'skate' ? 0 : Math.abs(Math.sin(a.phase)) * 0.025;
      a.obj.position.set(x, p.ele + ASPHALT_LIFT + bob, z);
      const fx = Math.sin(p.heading) * a.dir, fz = -Math.cos(p.heading) * a.dir;
      a.obj.rotation.y = Math.atan2(-fx, -fz);
      const far = Math.abs(rel) > 100;
      a.people.forEach((q, k) => {
        q.setFar(far);
        if (far) return;
        if (a.kind === 'skate') {
          // a glide: one leg back, a lean forward, arms out for balance
          const sw = Math.sin(a.phase + k);
          q.legL.rotation.x = 0.15 + sw * 0.35;
          q.legR.rotation.x = -0.25 - sw * 0.3;
          q.torso.rotation.x = -0.25;
          q.armL.rotation.x = -0.4 * sw;
          q.armR.rotation.x = 0.4 * sw;
        } else q.gait(a.phase + k * 1.7, a.kind === 'run');
      });
    }
    for (const c of this.riders) {
      c.s += c.speed * c.dir * dt;
      let rel = (c.s - riderS) * riderDir;
      if (route.loop) rel = ((((rel + L / 2) % L) + L) % L) - L / 2;
      if (c.fresh || jumped || rel < -90 || rel > 700 || this.closed(c.s) < 0.5) {
        if (!nearZone || !this.place(c, riderS, riderDir, c.fresh || jumped)) { c.obj.visible = false; c.fresh = true; continue; }
        c.obj.visible = true;
      }
      const p = pointAt(route, c.s, this.tmp);
      c.obj.position.set(p.x + Math.cos(p.heading) * c.lat, p.ele + ASPHALT_LIFT, p.z + Math.sin(p.heading) * c.lat);
      c.obj.rotation.set(-Math.atan((p.grade ?? 0) / 100) * c.dir, Math.PI - p.heading - (c.dir < 0 ? Math.PI : 0), 0, 'YXZ');
      c.obj.update(dt, c.speed, 80, 0.3, 0);
    }
    // the lagoon: swans drift, shells run along the shore
    for (const b of this.pedalers) {
      b.obj.position.set(b.x + Math.sin(time * 0.15 + b.seed) * 2.5, b.y + 0.02 + Math.sin(time * 0.8 + b.seed) * 0.03, b.z + Math.cos(time * 0.13 + b.seed) * 2.5);
      b.obj.rotation.y = b.yaw + Math.sin(time * 0.1 + b.seed) * 0.5;
    }
    for (const sh of this.shells) {
      sh.s += sh.speed * sh.dir * dt;
      if (sh.s < 12500 || sh.s > 17400) sh.dir = (-sh.dir) as 1 | -1;
      const p = pointAt(route, sh.s, this.tmp);
      const sd = sh.d > 0 ? 1 : -1;
      const x = p.x + Math.cos(p.heading) * sh.d, z = p.z + Math.sin(p.heading) * sh.d;
      // keep the shell on the water: where the shore bends in, it turns back out
      if (!this.lakeWater(x, z)) { sh.d += sd * 8 * dt; sh.obj.visible = true; }
      const y = this.groundAt(x, z);
      sh.obj.position.set(x, (Number.isFinite(y) ? y : 0) + 0.02 + Math.sin(time * 1.2 + sh.bob) * 0.02, z);
      // the hull lies along -Z: its nose goes where the shell goes
      const fx = Math.sin(p.heading) * sh.dir, fz = -Math.cos(p.heading) * sh.dir;
      sh.obj.rotation.y = Math.atan2(-fx, -fz);
      sh.obj.visible = Math.abs(sh.s - riderS) < 900;
    }
    // birds
    for (const b of this.soarers) {
      if (!Number.isFinite(b.ground)) {
        const g = this.groundAt(b.cx, b.cz);
        b.ground = Number.isFinite(g) ? g : NaN;
        if (!Number.isFinite(b.ground)) { b.obj.visible = false; continue; }
      }
      b.obj.visible = true;
      b.a += b.w * dt;
      b.flap += dt;
      b.obj.position.set(b.cx + Math.cos(b.a) * b.r, Math.max(b.ground, 0) + b.above + Math.sin(b.a * 2.3) * 5, b.cz + Math.sin(b.a) * b.r * 0.7);
      b.obj.rotation.set(0, -b.a - (b.w > 0 ? 0 : Math.PI), Math.sign(b.w) * 0.3, 'YXZ');
      const flapping = Math.sin(b.flap * 0.35) > 0.7;
      const ang = flapping ? Math.sin(b.flap * 9) * 0.5 : 0.1;
      b.wings[0].rotation.z = ang;
      b.wings[1].rotation.z = -ang;
    }
    void riderSpeed;
  }
}

/** The taxi's blue band along both flanks: a thin slab each side, centred on the car's length. */
function stripeGeometry(): THREE.BufferGeometry {
  const c = srgb('#1d3f9a');
  const parts: [THREE.BufferGeometry, THREE.Color][] = [
    [new THREE.BoxGeometry(0.02, 0.1, 3.5).translate(0.93, 0.78, 0.05), c],
    [new THREE.BoxGeometry(0.02, 0.1, 3.5).translate(-0.93, 0.78, 0.05), c],
  ];
  return mergeParts(parts);
}

function mergeParts(parts: [THREE.BufferGeometry, THREE.Color][]): THREE.BufferGeometry {
  const b = new Batch();
  const m = new THREE.Matrix4();
  for (const [g, c] of parts) b.add(piece(g, c), m.identity());
  return b.build();
}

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

/** A small road motorbike with its rider, front to -Z: tyres, fairing, tank, seat, exhaust, and a figure whose limbs reach the bars and pegs. */
export function rioMotorbike(colour: THREE.ColorRepresentation): THREE.Group {
  const paint = new THREE.Color(colour), black = srgb('#17181a'), steel = srgb('#8d9094'), jeans = srgb('#2c3e5c');
  const shirt = srgb('#d8d3c8'), skin = srgb('#a8714e'), lamp = srgb('#fff4cf'), red = srgb('#b3201c');
  const rod = (a: [number, number, number], b: [number, number, number], r: number) => {
    const A = new THREE.Vector3(...a), d = new THREE.Vector3(...b).sub(A), len = d.length();
    return new THREE.CylinderGeometry(r * 0.82, r, len, 8)
      .applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), d.normalize()))
      .translate(a[0] + (d.x * len) / 2, a[1] + (d.y * len) / 2, a[2] + (d.z * len) / 2);
  };
  const ball = (r: number, sx: number, sy: number, sz: number, x: number, y: number, z: number) =>
    new THREE.SphereGeometry(r, 12, 9).scale(sx, sy, sz).translate(x, y, z);
  const parts: [THREE.BufferGeometry, THREE.Color][] = [];
  for (const z of [-0.68, 0.66]) {
    parts.push([new THREE.TorusGeometry(0.25, 0.075, 8, 18).rotateY(Math.PI / 2).translate(0, 0.32, z), black]);
    parts.push([new THREE.CylinderGeometry(0.17, 0.17, 0.07, 14).rotateZ(Math.PI / 2).translate(0, 0.32, z), steel]);
  }
  parts.push(
    [ball(0.2, 0.85, 0.8, 1.5, 0, 0.82, -0.12), paint], // tank
    [ball(0.2, 0.8, 0.45, 2.0, 0, 0.78, 0.33), black], // seat
    [ball(0.17, 0.8, 0.6, 1.6, 0, 0.82, 0.66), paint], // tail
    [ball(0.22, 0.95, 1.1, 0.8, 0, 0.82, -0.56), paint], // fairing
    [ball(0.08, 1, 1, 0.6, 0, 0.84, -0.73), lamp], [ball(0.05, 1.4, 0.8, 0.6, 0, 0.82, 0.93), red],
    [new THREE.BoxGeometry(0.26, 0.3, 0.55).translate(0, 0.46, 0.0), black], // engine
    [rod([0.17, 0.33, 0.05], [0.17, 0.42, 0.85], 0.055), steel], // exhaust
    [rod([-0.33, 1.02, -0.45], [0.33, 1.02, -0.45], 0.022), black], // bars
  );
  for (const x of [-0.09, 0.09]) parts.push([rod([x, 0.32, -0.68], [x, 1.0, -0.46], 0.032), steel], [rod([x, 0.32, 0.66], [x, 0.55, 0.05], 0.03), black]);
  // the rider: hips on the seat, leaning a little to the bars, feet on the pegs
  parts.push(
    [rod([0, 0.9, 0.3], [0, 1.4, 0.02], 0.17), shirt], [ball(0.17, 1.05, 0.8, 0.9, 0, 0.92, 0.3), jeans],
    [ball(0.16, 1.15, 0.8, 0.85, 0, 1.38, 0.03), shirt],
    [ball(0.14, 1, 1, 1.08, 0, 1.68, -0.06), paint], [ball(0.1, 0.95, 0.55, 0.5, 0, 1.67, -0.17), black],
  );
  for (const sd of [-1, 1]) {
    parts.push(
      [rod([sd * 0.11, 0.9, 0.28], [sd * 0.2, 0.82, -0.18], 0.085), jeans], // thigh
      [rod([sd * 0.2, 0.82, -0.18], [sd * 0.19, 0.38, -0.02], 0.065), jeans], // shin
      [new THREE.BoxGeometry(0.11, 0.08, 0.24).translate(sd * 0.19, 0.35, -0.08), black],
      [rod([sd * 0.19, 1.36, 0.02], [sd * 0.3, 1.14, -0.2], 0.055), shirt], // upper arm
      [rod([sd * 0.3, 1.14, -0.2], [sd * 0.3, 1.04, -0.44], 0.045), skin], // forearm
      [ball(0.05, 1, 1, 1, sd * 0.3, 1.03, -0.46), black],
    );
  }
  const piece_ = compose(parts);
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(piece_.pos, 3));
  g.setAttribute('normal', new THREE.BufferAttribute(piece_.nor, 3));
  g.setAttribute('color', new THREE.BufferAttribute(piece_.col, 3));
  motoMat ??= patchMaterial(new THREE.MeshLambertMaterial({ vertexColors: true }), { key: 'rio-moto' });
  const mesh = new THREE.Mesh(g, motoMat);
  mesh.castShadow = true;
  return new THREE.Group().add(mesh) as THREE.Group;
}
let motoMat: THREE.Material | null = null;
