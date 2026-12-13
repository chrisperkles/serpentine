// Street and lakeside furniture of the Banff route (biome.banffLife): the townsite's black lamp posts at the OSM lamp
// positions, picnic tables at the day-use areas, a Parks Canada sign and a boat dock with a tour boat at Lake
// Minnewanka. Procedural geometry only, merged into one mesh per kind.

import * as THREE from 'three';
import type { OsmWorld } from '../geo/osm.ts';
import type { Route, RouteIndex } from '../geo/route.ts';
import { patchMaterial } from './atmosphere.ts';
import { mergeColored } from './Road.ts';

const srgb = (r: number, g: number, b: number) => new THREE.Color().setRGB(r, g, b, THREE.SRGBColorSpace);
const lit = () => patchMaterial(new THREE.MeshLambertMaterial({ vertexColors: true }), { key: 'banff-prop' });

/** Black cast-iron lamp posts with a lantern and a short arm, where OSM maps street lamps close to the road. */
function lamps(route: Route, index: RouteIndex, osm: OsmWorld, groundAt: (x: number, z: number) => number, halfWidth: number): THREE.Object3D | null {
  const iron = srgb(0.07, 0.075, 0.08), glass = srgb(0.85, 0.82, 0.7);
  const unit = mergeColored([
    [new THREE.CylinderGeometry(0.1, 0.16, 0.5, 8).translate(0, 0.25, 0), iron],
    [new THREE.CylinderGeometry(0.05, 0.075, 4.2, 8).translate(0, 2.4, 0), iron],
    [new THREE.BoxGeometry(0.06, 0.06, 1.0).translate(0, 4.4, 0.45), iron],
    [new THREE.CylinderGeometry(0.17, 0.12, 0.42, 6).translate(0, 4.5, 0.95), glass],
    [new THREE.ConeGeometry(0.22, 0.2, 6).translate(0, 4.82, 0.95), iron],
  ]);
  const spots: THREE.Matrix4[] = [];
  const m = new THREE.Matrix4(), q = new THREE.Quaternion(), up = new THREE.Vector3(0, 1, 0);
  for (const p of osm.pois) {
    if (p.kind !== 'street_lamp') continue;
    const near = index.nearest(p.x, p.z, 40);
    if (near.index < 0) continue;
    let x = p.x, z = p.z;
    const h = route.heading[near.index];
    const rx = Math.cos(h), rz = Math.sin(h);
    const side = (x - route.x[near.index]) * rx + (z - route.z[near.index]) * rz >= 0 ? 1 : -1;
    // a lamp mapped on the carriageway stands at its edge
    if (near.dist < halfWidth + 1.2) {
      x = route.x[near.index] + rx * side * (halfWidth + 1.5);
      z = route.z[near.index] + rz * side * (halfWidth + 1.5);
    }
    const y = groundAt(x, z);
    if (!Number.isFinite(y)) continue;
    // the arm points at the road
    const toRoad = Math.atan2(route.x[near.index] - x, route.z[near.index] - z);
    q.setFromAxisAngle(up, toRoad);
    spots.push(m.clone().compose(new THREE.Vector3(x, y, z), q, new THREE.Vector3(1, 1, 1)));
  }
  if (!spots.length) return null;
  const mesh = new THREE.InstancedMesh(unit, lit(), spots.length);
  spots.forEach((s, i) => mesh.setMatrixAt(i, s));
  mesh.castShadow = true;
  mesh.computeBoundingSphere();
  return mesh;
}

/** Picnic tables: a plank top, two benches and trestle ends. */
function picnicTable(): THREE.BufferGeometry {
  const wood = srgb(0.36, 0.24, 0.14), dark = srgb(0.26, 0.17, 0.1);
  const parts: [THREE.BufferGeometry, THREE.Color][] = [
    [new THREE.BoxGeometry(1.9, 0.06, 0.75).translate(0, 0.76, 0), wood],
    [new THREE.BoxGeometry(1.9, 0.05, 0.28).translate(0, 0.45, 0.62), wood],
    [new THREE.BoxGeometry(1.9, 0.05, 0.28).translate(0, 0.45, -0.62), wood],
  ];
  for (const sx of [-0.7, 0.7]) {
    parts.push([new THREE.BoxGeometry(0.07, 0.75, 1.5).translate(sx, 0.38, 0), dark]);
  }
  return mergeColored(parts);
}

/** A brown Parks Canada roadside sign: white lettering on brown with a white border. */
function parkSign(text: string): THREE.Object3D {
  const c = document.createElement('canvas');
  c.width = 512;
  c.height = 256;
  const g = c.getContext('2d')!;
  g.fillStyle = '#5a3b22';
  g.fillRect(0, 0, 512, 256);
  g.strokeStyle = '#f2efe6';
  g.lineWidth = 10;
  g.strokeRect(14, 14, 484, 228);
  g.fillStyle = '#f2efe6';
  g.font = 'bold 64px sans-serif';
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  const words = text.split(' ');
  words.forEach((w, i) => g.fillText(w, 256, 128 + (i - (words.length - 1) / 2) * 76, 456));
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  const grp = new THREE.Group();
  const board = new THREE.Mesh(new THREE.PlaneGeometry(1.8, 0.9), patchMaterial(new THREE.MeshLambertMaterial({ map: tex, side: THREE.DoubleSide }), { key: 'banff-sign' }));
  board.position.y = 2.3;
  const post = new THREE.Mesh(
    mergeColored([[new THREE.CylinderGeometry(0.05, 0.05, 2.8, 6).translate(-0.8, 1.4, -0.03), srgb(0.5, 0.5, 0.5)], [new THREE.CylinderGeometry(0.05, 0.05, 2.8, 6).translate(0.8, 1.4, -0.03), srgb(0.5, 0.5, 0.5)]]),
    lit(),
  );
  grp.add(board, post);
  return grp;
}

/** A wooden dock reaching into the lake with a white two-deck tour boat alongside. */
function dock(x: number, z: number, y: number, yaw: number): THREE.Object3D {
  const wood = srgb(0.4, 0.3, 0.2), dark = srgb(0.22, 0.16, 0.11);
  const hull = srgb(0.93, 0.93, 0.9), blue = srgb(0.1, 0.25, 0.45), glass = srgb(0.1, 0.13, 0.16);
  const parts: [THREE.BufferGeometry, THREE.Color][] = [
    [new THREE.BoxGeometry(2.6, 0.16, 26).translate(0, 0.3, 13), wood],
    [new THREE.BoxGeometry(9, 0.16, 2.6).translate(0, 0.3, 26), wood],
  ];
  for (let k = 0; k < 9; k++) {
    for (const sx of [-1.2, 1.2]) parts.push([new THREE.CylinderGeometry(0.1, 0.1, 1.6, 6).translate(sx, -0.3, 1 + k * 3), dark]);
  }
  // the boat: hull, blue sheer stripe, upper cabin with a window band and an open top deck
  const bx = 4.2, bz = 14;
  parts.push([new THREE.BoxGeometry(4.2, 1.1, 17).translate(bx, 0.35, bz), hull]);
  parts.push([new THREE.BoxGeometry(4.24, 0.22, 17.04).translate(bx, 0.65, bz), blue]);
  parts.push([new THREE.BoxGeometry(3.6, 1.9, 12).translate(bx, 1.85, bz + 0.5), hull]);
  parts.push([new THREE.BoxGeometry(3.64, 0.7, 11.2).translate(bx, 1.95, bz + 0.5), glass]);
  parts.push([new THREE.BoxGeometry(3.8, 0.12, 12.4).translate(bx, 2.85, bz + 0.5), hull]);
  parts.push([new THREE.BoxGeometry(2.4, 1.2, 4).translate(bx, 3.5, bz - 1.5), hull]);
  parts.push([new THREE.BoxGeometry(2.44, 0.5, 3.4).translate(bx, 3.55, bz - 1.5), glass]);
  const mesh = new THREE.Mesh(mergeColored(parts), lit());
  mesh.castShadow = true;
  const g = new THREE.Group();
  g.add(mesh);
  g.position.set(x, y, z);
  g.rotation.y = yaw;
  return g;
}

/** Everything above, placed along the route. */
export function banffProps(
  route: Route, index: RouteIndex, osm: OsmWorld, groundAt: (x: number, z: number) => number,
  coverAt: (x: number, z: number) => number, halfWidth: number,
): THREE.Group {
  const out = new THREE.Group();
  const lampMesh = lamps(route, index, osm, groundAt, halfWidth);
  if (lampMesh) out.add(lampMesh);
  const at = (km: number) => Math.min(route.n - 2, Math.round((km * 1000) / route.step));
  /** Lateral offset (m, signed) from the route at sample i to the first water cell, scanning both sides; null when none within `max`. */
  const toWater = (i: number, max: number): number | null => {
    const h = route.heading[i];
    const rx = Math.cos(h), rz = Math.sin(h);
    for (let d = 4; d <= max; d += 2) {
      for (const s of [1, -1]) if (coverAt(route.x[i] + rx * d * s, route.z[i] + rz * d * s) === 3) return d * s;
    }
    return null;
  };
  // picnic tables at the day-use areas, on the lake side of the road
  const table = new THREE.Mesh(picnicTable(), lit());
  const tables: THREE.Matrix4[] = [];
  for (const km of [10.5, 10.65, 10.8, 13.0, 13.12]) {
    const i = at(km);
    const w = toWater(i, 90);
    if (w === null) continue;
    const h = route.heading[i];
    const side = Math.sign(w);
    const rx = Math.cos(h), rz = Math.sin(h);
    for (let k = 0; k < 3; k++) {
      const d = Math.min(Math.abs(w) - 5, 9 + k * 4) * side;
      const x = route.x[i] + rx * d + Math.sin(h) * (k - 1) * 5, z = route.z[i] + rz * d - Math.cos(h) * (k - 1) * 5;
      const y = groundAt(x, z);
      if (!Number.isFinite(y) || coverAt(x, z) === 3 || index.nearest(x, z, halfWidth + 4).index >= 0) continue;
      tables.push(new THREE.Matrix4().compose(new THREE.Vector3(x, y, z), new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), -h + k), new THREE.Vector3(1, 1, 1)));
    }
  }
  if (tables.length) {
    const im = new THREE.InstancedMesh(table.geometry, table.material, tables.length);
    tables.forEach((m, i) => im.setMatrixAt(i, m));
    im.castShadow = true;
    im.computeBoundingSphere();
    out.add(im);
  }
  // the lake sign beside the road and the dock at the day-use area
  const iSign = at(10.35);
  {
    const h = route.heading[iSign];
    const rx = Math.cos(h), rz = Math.sin(h);
    // right-hand side of the direction of travel, facing back along the road
    const x = route.x[iSign] + rx * (halfWidth + 3.2), z = route.z[iSign] + rz * (halfWidth + 3.2);
    const y = groundAt(x, z);
    if (Number.isFinite(y)) {
      const s = parkSign('LAKE MINNEWANKA');
      s.position.set(x, y, z);
      s.rotation.y = -h;
      out.add(s);
    }
  }
  const iDock = at(10.73);
  const w = toWater(iDock, 120);
  if (w !== null) {
    const h = route.heading[iDock];
    const rx = Math.cos(h), rz = Math.sin(h);
    const side = Math.sign(w);
    // walk down to the first water cell from the road, then start the pier a metre on dry land
    const dd = (Math.abs(w) - 1) * side;
    const x = route.x[iDock] + rx * dd, z = route.z[iDock] + rz * dd;
    const y = groundAt(x + rx * side * 12, z + rz * side * 12);
    if (Number.isFinite(y)) out.add(dock(x, z, y + 0.1, Math.atan2(rx * side, rz * side)));
  }
  return out;
}
