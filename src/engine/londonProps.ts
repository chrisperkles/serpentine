// London street furniture: black cast-iron lamp columns, red pillar boxes and K6 telephone boxes, black bollards,
// zebra crossings (striped Belisha poles with amber globes, white bars on the road), Underground roundels and the
// flags along The Mall. Positions are OSM's where mapped (public/osm/london-extra.json); lamps are filled in
// along the route where OSM has few, so a street is never dark.

import * as THREE from 'three';
import type { OsmWorld } from '../geo/osm.ts';
import { pointAt, type Route, type RouteIndex } from '../geo/route.ts';
import { patchMaterial } from './atmosphere.ts';
import { londonOnWater } from './londonTrees.ts';
import { mergeColored } from './Road.ts';

type Ground = (x: number, z: number) => number;
const srgb = (r: number, g: number, b: number) => new THREE.Color().setRGB(r, g, b, THREE.SRGBColorSpace);

const IRON = srgb(0.05, 0.055, 0.06), RED = srgb(0.72, 0.08, 0.07), GLASS = srgb(0.93, 0.9, 0.76);

function hash(n: number) {
  const x = Math.sin(n * 127.1 + 311.7) * 43758.5453;
  return x - Math.floor(x);
}

function instanced(g: THREE.Group, geo: THREE.BufferGeometry, key: string, ms: THREE.Matrix4[], metal = 0.3) {
  if (!ms.length) return;
  const mesh = new THREE.InstancedMesh(geo, patchMaterial(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.5, metalness: metal }), { key }), ms.length);
  ms.forEach((m, i) => mesh.setMatrixAt(i, m));
  mesh.castShadow = true;
  mesh.computeBoundingSphere();
  g.add(mesh);
}

/** Victorian lamp column: fluted black base, slim shaft, a lantern with a pale glass body and a pointed cap, 5 m. */
function lampGeometry() {
  return mergeColored([
    [new THREE.CylinderGeometry(0.16, 0.24, 0.9, 8).translate(0, 0.45, 0), IRON],
    [new THREE.CylinderGeometry(0.22, 0.17, 0.12, 8).translate(0, 0.96, 0), IRON],
    [new THREE.CylinderGeometry(0.055, 0.1, 3.6, 8).translate(0, 2.8, 0), IRON],
    [new THREE.CylinderGeometry(0.12, 0.06, 0.2, 8).translate(0, 4.7, 0), IRON],
    [new THREE.CylinderGeometry(0.2, 0.14, 0.42, 6).translate(0, 5.0, 0), GLASS],
    [new THREE.ConeGeometry(0.27, 0.22, 6).translate(0, 5.32, 0), IRON],
    [new THREE.SphereGeometry(0.04, 6, 5).translate(0, 5.47, 0), IRON],
  ]);
}

/** Pillar box: a red drum with a domed cap and a dark slot, 1.5 m. */
function pillarGeometry() {
  return mergeColored([
    [new THREE.CylinderGeometry(0.34, 0.37, 0.12, 12).translate(0, 0.06, 0), RED],
    [new THREE.CylinderGeometry(0.31, 0.31, 1.15, 12).translate(0, 0.7, 0), RED],
    [new THREE.SphereGeometry(0.33, 12, 6, 0, Math.PI * 2, 0, Math.PI / 2).scale(1, 0.55, 1).translate(0, 1.27, 0), RED],
    [new THREE.BoxGeometry(0.36, 0.06, 0.04).translate(0, 1.0, -0.31), srgb(0.04, 0.04, 0.04)],
  ]);
}

/** K6 telephone kiosk: 0.9 m square, 2.4 m tall, red frame with lit glazing on four sides and a domed crown. */
function phoneGeometry() {
  const parts: [THREE.BufferGeometry, THREE.Color][] = [
    [new THREE.BoxGeometry(1.0, 0.3, 1.0).translate(0, 0.15, 0), RED],
    [new THREE.BoxGeometry(0.96, 0.12, 0.96).translate(0, 2.0, 0), RED],
    [new THREE.BoxGeometry(0.8, 0.14, 0.8).translate(0, 2.34, 0), RED],
    [new THREE.BoxGeometry(0.62, 0.1, 0.62).translate(0, 2.46, 0), RED],
  ];
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) parts.push([new THREE.BoxGeometry(0.08, 1.75, 0.08).translate(sx * 0.46, 1.17, sz * 0.46), RED]);
  const glass = srgb(0.78, 0.72, 0.5);
  parts.push([new THREE.BoxGeometry(0.8, 1.5, 0.04).translate(0, 1.2, -0.45), glass], [new THREE.BoxGeometry(0.8, 1.5, 0.04).translate(0, 1.2, 0.45), glass]);
  parts.push([new THREE.BoxGeometry(0.04, 1.5, 0.8).translate(-0.45, 1.2, 0), glass], [new THREE.BoxGeometry(0.04, 1.5, 0.8).translate(0.45, 1.2, 0), glass]);
  return mergeColored(parts);
}

/** Black bollard with a white reflective band, 0.95 m. */
function bollardGeometry() {
  return mergeColored([
    [new THREE.CylinderGeometry(0.06, 0.075, 0.85, 8).translate(0, 0.43, 0), IRON],
    [new THREE.SphereGeometry(0.06, 8, 4, 0, Math.PI * 2, 0, Math.PI / 2).translate(0, 0.85, 0), IRON],
    [new THREE.CylinderGeometry(0.062, 0.062, 0.07, 8).translate(0, 0.72, 0), srgb(0.9, 0.9, 0.88)],
  ]);
}

/** Belisha beacon: a black and white striped pole 2.4 m with an amber globe. */
function beaconGeometry() {
  const parts: [THREE.BufferGeometry, THREE.Color][] = [];
  for (let i = 0; i < 8; i++) parts.push([new THREE.CylinderGeometry(0.07, 0.07, 0.28, 8).translate(0, 0.14 + i * 0.28, 0), i % 2 ? srgb(0.05, 0.05, 0.05) : srgb(0.93, 0.93, 0.9)]);
  parts.push([new THREE.SphereGeometry(0.2, 10, 8).translate(0, 2.42, 0), srgb(1.0, 0.62, 0.1)]);
  return mergeColored(parts);
}

/** Underground sign: a pole with the red ring and blue bar, 3 m. */
function roundelGeometry() {
  const ring = new THREE.TorusGeometry(0.42, 0.09, 6, 20).translate(0, 3.1, 0);
  return mergeColored([
    [new THREE.CylinderGeometry(0.05, 0.05, 2.7, 6).translate(0, 1.35, 0), srgb(0.15, 0.15, 0.17)],
    [ring, srgb(0.86, 0.1, 0.12)],
    [new THREE.BoxGeometry(1.15, 0.2, 0.06).translate(0, 3.1, 0), srgb(0.0, 0.2, 0.55)],
  ]);
}

/** Union Jack and a few other flags, drawn on a canvas. */
function flagTextures(): THREE.CanvasTexture[] {
  const out: THREE.CanvasTexture[] = [];
  const mk = (draw: (c: CanvasRenderingContext2D, w: number, h: number) => void) => {
    const cv = document.createElement('canvas');
    cv.width = 128;
    cv.height = 64;
    draw(cv.getContext('2d')!, 128, 64);
    const t = new THREE.CanvasTexture(cv);
    t.colorSpace = THREE.SRGBColorSpace;
    out.push(t);
  };
  mk((c, w, h) => {
    c.fillStyle = '#012169';
    c.fillRect(0, 0, w, h);
    c.strokeStyle = '#fff';
    c.lineWidth = 12;
    c.beginPath(); c.moveTo(0, 0); c.lineTo(w, h); c.moveTo(w, 0); c.lineTo(0, h); c.stroke();
    c.strokeStyle = '#c8102e';
    c.lineWidth = 4;
    c.beginPath(); c.moveTo(0, 0); c.lineTo(w, h); c.moveTo(w, 0); c.lineTo(0, h); c.stroke();
    c.fillStyle = '#fff';
    c.fillRect(w / 2 - 11, 0, 22, h);
    c.fillRect(0, h / 2 - 11, w, 22);
    c.fillStyle = '#c8102e';
    c.fillRect(w / 2 - 6, 0, 12, h);
    c.fillRect(0, h / 2 - 6, w, 12);
  });
  const tri = (cols: string[], vertical: boolean) => mk((c, w, h) => cols.forEach((col, i) => {
    c.fillStyle = col;
    if (vertical) c.fillRect((i * w) / cols.length, 0, w / cols.length + 1, h);
    else c.fillRect(0, (i * h) / cols.length, w, h / cols.length + 1);
  }));
  tri(['#007a3d', '#ffffff', '#ce1126'], true);
  tri(['#d52b1e', '#ffffff', '#0039a6'], false);
  tri(['#009739', '#fedd00', '#012169'], false);
  return out;
}

/** The granite river walls: a parapet with a paler coping along every bank of the Thames near the ride. */
function riverWalls(index: RouteIndex, osm: OsmWorld, groundAt: Ground, hw: number): THREE.Object3D | null {
  const onWater = londonOnWater(osm);
  const up = new THREE.Vector3(0, 1, 0);
  const at = (x: number, z: number, y: number, yaw: number) =>
    new THREE.Matrix4().makeRotationAxis(up, yaw).setPosition(x, y, z);
  const wall: THREE.Matrix4[] = [];
  for (const w of osm.water) {
    // the Thames and not the park lakes
    if (Math.max(w.bbox[2] - w.bbox[0], w.bbox[3] - w.bbox[1]) < 900) continue;
    for (const r of [w.outer, ...w.holes]) {
      for (let i = 0; i < r.length; i += 2) {
        const ax = r[i], az = r[i + 1], bx = r[(i + 2) % r.length], bz = r[(i + 3) % r.length];
        const len = Math.hypot(bx - ax, bz - az);
        if (len < 0.3 || len > 400) continue;
        const ex = (bx - ax) / len, ez = (bz - az) / len, n = Math.ceil(len / 4);
        for (let j = 0; j < n; j++) {
          const u = ((j + 0.5) / n) * len, x = ax + ex * u, z = az + ez * u;
          const near = index.nearest(x, z, 90);
          if (near.index < 0 || near.dist < hw + 3) continue;
          // one side water, the other land: seams between water polygons get no wall
          const left = onWater(x - ez * 2, z + ex * 2);
          if (left === onWater(x + ez * 2, z - ex * 2)) continue;
          const side = left ? -1 : 1;
          const y = groundAt(x - ez * 3 * side, z + ex * 3 * side);
          if (!Number.isFinite(y) || Math.abs(y - index.route.ele[near.index]) > 3.5) continue;
          wall.push(at(x, z, y, -Math.atan2(ez, ex)).multiply(new THREE.Matrix4().makeScale(len / n + 0.1, 1, 1)));
        }
      }
    }
  }
  if (!wall.length) return null;
  const geo = mergeColored([
    [new THREE.BoxGeometry(1, 3.4, 0.55).translate(0, -0.75, 0), srgb(0.55, 0.53, 0.49)],
    [new THREE.BoxGeometry(1, 0.18, 0.72).translate(0, 1.04, 0), srgb(0.74, 0.72, 0.67)],
  ]);
  const g = new THREE.Group();
  instanced(g, geo, 'londonriverwall', wall);
  return g;
}

export function londonFurniture(route: Route, index: RouteIndex, osm: OsmWorld, groundAt: Ground, hw: number): THREE.Object3D {
  const g = new THREE.Group();
  const q = new THREE.Quaternion(), up = new THREE.Vector3(0, 1, 0), one = new THREE.Vector3(1, 1, 1);
  const at = (x: number, z: number, y: number, yaw: number, s = 1) => new THREE.Matrix4().compose(new THREE.Vector3(x, y, z), q.setFromAxisAngle(up, yaw), one.clone().setScalar(s));
  const yawToRoute = (x: number, z: number, near: { index: number }) => Math.atan2(-(route.x[near.index] - x), -(route.z[near.index] - z));

  // --- lamps: OSM first, then a column every ~34 m on the pavement where none stands within 28 m
  const lampsAt: THREE.Matrix4[] = [];
  const seen: number[] = [];
  const lampTaken = (x: number, z: number, d: number) => {
    for (let i = 0; i < seen.length; i += 2) if (Math.hypot(seen[i] - x, seen[i + 1] - z) < d) return true;
    return false;
  };
  const osmLamps: [number, number][] = [];
  for (const p of osm.pois) {
    if (p.kind !== 'street_lamp') continue;
    const near = index.nearest(p.x, p.z, 45);
    if (near.index < 0 || near.dist < hw + 0.9) continue;
    osmLamps.push([p.x, p.z]);
  }
  // a coarse grid keeps the fill pass from comparing every pair
  const cell = 30, grid = new Map<number, number[]>();
  const gk = (x: number, z: number) => Math.floor(x / cell) * 100003 + Math.floor(z / cell);
  const gput = (x: number, z: number) => {
    const k = gk(x, z), l = grid.get(k);
    if (l) l.push(x, z);
    else grid.set(k, [x, z]);
  };
  const gnear = (x: number, z: number, d: number) => {
    for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) {
      const l = grid.get(gk(x + a * cell, z + b * cell));
      if (l) for (let i = 0; i < l.length; i += 2) if (Math.hypot(l[i] - x, l[i + 1] - z) < d) return true;
    }
    return false;
  };
  void lampTaken;
  for (const [x, z] of osmLamps) {
    if (gnear(x, z, 3)) continue;
    gput(x, z);
    const y = groundAt(x, z);
    if (Number.isFinite(y)) lampsAt.push(at(x, z, y - 0.05, hash(x * 3 + z) * 6.28));
  }
  const stepI = Math.max(1, Math.round(34 / route.step));
  for (let i = 4, k = 0; i < route.n - 2; i += stepI, k++) {
    const h = route.heading[i], rx = Math.cos(h), rz = Math.sin(h);
    const side = k % 2 ? 1 : -1;
    const x = route.x[i] + rx * side * (hw + 1.1), z = route.z[i] + rz * side * (hw + 1.1);
    if (gnear(x, z, 28)) continue;
    // not on a bridge deck or in the river: the ground must sit near the road
    const y = groundAt(x, z);
    if (!Number.isFinite(y) || Math.abs(y - route.ele[i]) > 0.6) continue;
    gput(x, z);
    lampsAt.push(at(x, z, y - 0.05, 0));
  }
  instanced(g, lampGeometry(), 'londonlamp', lampsAt, 0.5);

  // --- mapped street furniture
  const boxes: THREE.Matrix4[] = [], phones: THREE.Matrix4[] = [], bollards: THREE.Matrix4[] = [], roundels: THREE.Matrix4[] = [], beacons: THREE.Matrix4[] = [];
  const stripes: number[] = [];
  const zebraDone: number[] = [];
  for (const p of osm.pois) {
    const near = index.nearest(p.x, p.z, 40);
    if (near.index < 0) continue;
    const y = groundAt(p.x, p.z);
    if (!Number.isFinite(y) || Math.abs(y - route.ele[near.index]) > 1.2) continue;
    if (p.kind === 'post_box' && near.dist > hw + 0.8) boxes.push(at(p.x, p.z, y, yawToRoute(p.x, p.z, near)));
    else if (p.kind === 'telephone' && near.dist > hw + 0.8) phones.push(at(p.x, p.z, y, Math.round(hash(p.x) * 4) * (Math.PI / 2)));
    else if (p.kind === 'bollard' && near.dist > hw + 0.5 && near.dist < 25) bollards.push(at(p.x, p.z, y, 0));
    else if (p.kind === 'tube' && near.dist > hw + 1) roundels.push(at(p.x, p.z, y, yawToRoute(p.x, p.z, near)));
    else if (p.kind === 'zebra' && near.dist < hw + 2) {
      // a crossing of the ridden road: two beacons on the pavements and white bars over the carriageway
      const s = near.index * route.step;
      if (zebraDone.some((d) => Math.abs(d - s) < 25)) continue;
      zebraDone.push(s);
      const i = near.index, h = route.heading[i], rx = Math.cos(h), rz = Math.sin(h), fx = Math.sin(h), fz = -Math.cos(h);
      for (const side of [-1, 1]) {
        const bx = route.x[i] + rx * side * (hw + 0.7), bz = route.z[i] + rz * side * (hw + 0.7);
        const by = groundAt(bx, bz);
        if (Number.isFinite(by)) beacons.push(at(bx, bz, by, 0));
      }
      for (let o = -hw + 0.5; o < hw; o += 1.0) {
        for (const a of [-1.6, 1.6]) {
          const cx = route.x[i] + rx * o, cz = route.z[i] + rz * o;
          stripes.push(cx + fx * a, cz + fz * a, route.ele[i], h);
        }
      }
    }
  }
  instanced(g, pillarGeometry(), 'londonpillar', boxes);
  instanced(g, phoneGeometry(), 'londonphone', phones);
  instanced(g, bollardGeometry(), 'londonbollard', bollards);
  instanced(g, roundelGeometry(), 'londonroundel', roundels);
  instanced(g, beaconGeometry(), 'londonbeacon', beacons);
  if (stripes.length) {
    const bar = new THREE.PlaneGeometry(0.5, 3.2).rotateX(-Math.PI / 2);
    const mesh = new THREE.InstancedMesh(bar, patchMaterial(new THREE.MeshBasicMaterial({ color: srgb(0.86, 0.86, 0.82) }), { key: 'londonzebra', depthBias: 0.02 }), stripes.length / 4);
    for (let i = 0; i < stripes.length; i += 4) mesh.setMatrixAt(i / 4, at(stripes[i], stripes[i + 1], stripes[i + 2] + 0.03, -stripes[i + 3]));
    mesh.computeBoundingSphere();
    g.add(mesh);
  }

  // --- flags: a white pole every 28 m on both sides of The Mall, a flag hanging over the road from a short arm
  const flagTex = flagTextures();
  const poles: THREE.Matrix4[] = [];
  const flags: THREE.Matrix4[][] = flagTex.map(() => []);
  const poleGeo = mergeColored([
    [new THREE.CylinderGeometry(0.06, 0.1, 8.2, 8).translate(0, 4.1, 0), srgb(0.93, 0.93, 0.92)],
    [new THREE.BoxGeometry(0.04, 0.04, 1.9).translate(0, 7.7, -0.95), srgb(0.93, 0.93, 0.92)],
  ]);
  for (let s = 30, k = 0; s < 650; s += 28, k++) {
    const p = pointAt(route, s);
    const rx = Math.cos(p.heading), rz = Math.sin(p.heading);
    for (const side of [-1, 1]) {
      const x = p.x + rx * side * (hw + 2.3), z = p.z + rz * side * (hw + 2.3);
      const y = groundAt(x, z);
      if (!Number.isFinite(y) || Math.abs(y - p.ele) > 0.8) continue;
      // the arm (local -Z) points at the road
      const yaw = Math.atan2(-(p.x - x), -(p.z - z));
      poles.push(at(x, z, y, yaw));
      const list = flags[(k * 2 + (side > 0 ? 1 : 0)) % 4 === 0 || hash(k * 3 + side) < 0.5 ? 0 : 1 + Math.floor(hash(k + side * 9) * 3)];
      list.push(at(x, z, y + 7.6, yaw));
    }
  }
  instanced(g, poleGeo, 'londonpole', poles, 0.2);
  const walls = riverWalls(index, osm, groundAt, hw);
  if (walls) g.add(walls);
  // Regent Street dressed for an occasion: Union Jacks strung across it from Oxford Circus down the Quadrant
  const bunting: THREE.Matrix4[] = [], wires: THREE.Matrix4[] = [];
  for (let s = 12230; s < 12960; s += 34) {
    const p = pointAt(route, s);
    const rx = Math.cos(p.heading), rz = Math.sin(p.heading), yaw = -p.heading;
    for (let o = -7.2; o <= 7.3; o += 2.4) {
      // the wire sags towards the middle of the street
      bunting.push(at(p.x + rx * o, p.z + rz * o, p.ele + 8.6 + (o * o) / 90, yaw));
    }
    for (let o = -9; o < 9; o += 2) {
      const h0 = (o * o) / 90, h1 = ((o + 2) * (o + 2)) / 90;
      wires.push(at(p.x + rx * (o + 1), p.z + rz * (o + 1), p.ele + 8.6 + (h0 + h1) / 2, yaw)
        .multiply(new THREE.Matrix4().makeRotationZ(Math.atan2(h1 - h0, 2))));
    }
  }
  if (bunting.length) {
    const flag = new THREE.PlaneGeometry(2.0, 1.25).translate(0, -0.66, 0);
    const mesh = new THREE.InstancedMesh(flag, patchMaterial(new THREE.MeshLambertMaterial({ map: flagTex[0], side: THREE.DoubleSide }), { key: 'londonbunting', wind: true }), bunting.length);
    bunting.forEach((m, j) => mesh.setMatrixAt(j, m));
    mesh.computeBoundingSphere();
    g.add(mesh);
    instanced(g, mergeColored([[new THREE.BoxGeometry(2.04, 0.03, 0.03), srgb(0.1, 0.1, 0.11)]]), 'londonwire', wires);
  }
  flagTex.forEach((tex, i) => {
    if (!flags[i].length) return;
    // hangs from the arm in a plane across the road, so a rider looking along it sees the flag face on
    const geo = new THREE.PlaneGeometry(1.7, 0.95).rotateY(Math.PI / 2).translate(0, -0.55, -0.95);
    const mesh = new THREE.InstancedMesh(geo, patchMaterial(new THREE.MeshLambertMaterial({ map: tex, side: THREE.DoubleSide }), { key: `londonflag${i}`, wind: true }), flags[i].length);
    flags[i].forEach((m, j) => mesh.setMatrixAt(j, m));
    mesh.computeBoundingSphere();
    g.add(mesh);
  });
  return g;
}
