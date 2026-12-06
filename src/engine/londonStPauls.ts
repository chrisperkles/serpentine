// St Paul's Cathedral from primitives (~111 m to the cross). OSM maps it as ~100 stacked building:parts that read as a
// white stepped tower from Ludgate Hill, so scenes/london.json switches those off and places this instead.
// Local frame: origin at the dome's centre on the ground, +Z towards the west front (the Ludgate Hill side), +X lateral.

import * as THREE from 'three';
import { Kit, srgb } from './londonKit.ts';

const STONE = srgb(0.8, 0.77, 0.69); // Portland stone, a little dirtied
const STONE_LT = srgb(0.86, 0.83, 0.75);
const STONE_DK = srgb(0.66, 0.63, 0.57); // recesses, plinths and balustrades
const LEAD = srgb(0.44, 0.48, 0.5);
const GLASS = srgb(0.17, 0.19, 0.23);
const GILT = srgb(0.88, 0.68, 0.22);

/** Triangular pediment, base `w`, rise `h`, depth `d` along +Z, front face at z0 + d. */
function pediment(k: Kit, col: THREE.Color, w: number, h: number, d: number, x: number, y: number, z0: number) {
  const tri = new THREE.Shape();
  tri.moveTo(-w / 2, 0); tri.lineTo(w / 2, 0); tri.lineTo(0, h); tri.closePath();
  k.add(col, new THREE.ExtrudeGeometry(tri, { depth: d, bevelEnabled: false }), x, y, z0);
}

/** A row of columns along X at (x0..x1, z). */
function colonnade(k: Kit, n: number, x0: number, x1: number, y0: number, h: number, z: number, r: number) {
  for (let i = 0; i < n; i++) k.cyl(STONE_LT, r, r * 0.9, h, x0 + ((x1 - x0) * i) / (n - 1), y0, z, 8);
}

/** Rows of tall dark windows along a wall, one box per window, set into the face at (x, z) running along `axis`. */
function windows(k: Kit, axis: 'x' | 'z', n: number, from: number, to: number, y0: number, h: number, w: number, at: number, depth = 0.5) {
  for (let i = 0; i < n; i++) {
    const t = n === 1 ? (from + to) / 2 : from + ((to - from) * i) / (n - 1);
    if (axis === 'x') k.box(GLASS, w, h, depth, t, y0, at);
    else k.box(GLASS, depth, h, w, at, y0, t);
  }
}

function westTower(k: Kit, x: number) {
  const s = Math.sign(x);
  // three stages: the square base, a block with paired pilasters and the open colonnade under the lead cap
  k.box(STONE, 17, 36, 17, x, 0, 68);
  k.box(STONE_DK, 17.8, 1.2, 17.8, x, 0, 68);
  k.box(STONE_LT, 18.4, 1.6, 18.4, x, 34.4, 68);
  k.box(STONE, 13.5, 11, 13.5, x, 36, 68);
  k.box(STONE_LT, 14.6, 1.1, 14.6, x, 46.2, 68);
  for (const c of [-1, 1]) {
    k.box(STONE_LT, 1, 11, 1, x + c * 7, 36, 68 + 7.2);
    k.box(STONE_LT, 1, 11, 1, x + c * 7, 36, 68 - 7.2);
  }
  // the open stage: eight columns round a dark core
  k.cyl(GLASS, 4.4, 4.4, 9.6, x, 47.3, 68, 12);
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2 + Math.PI / 8;
    k.cyl(STONE_LT, 0.55, 0.5, 9.6, x + Math.cos(a) * 5.4, 47.3, 68 + Math.sin(a) * 5.4, 6);
  }
  k.cyl(STONE_LT, 6.6, 6.6, 1.2, x, 56.9, 68, 14);
  const cap = new THREE.SphereGeometry(5.6, 14, 6, 0, Math.PI * 2, 0, Math.PI / 2);
  cap.scale(1, 1.1, 1);
  k.add(LEAD, cap, x, 58.1, 68);
  k.cyl(GILT, 0.9, 0.5, 2.6, x, 64.2, 68, 8);
  k.add(GILT, new THREE.SphereGeometry(0.9, 8, 6), x, 67, 68);
  // base windows, two storeys on the outer face and on the west
  for (const f of [26, 8]) {
    windows(k, 'x', 2, x - 4, x + 4, f, 6, 1.7, 68 + 8.55, 0.4);
    windows(k, 'z', 2, 64, 72, f, 6, 1.7, x + s * 8.55, 0.4);
  }
  // quoins and a rusticated plinth read as depth from a long way off
  for (const c of [-1, 1]) for (const d of [-1, 1]) k.box(STONE_DK, 1.3, 36, 1.3, x + c * 8.4, 0, 68 + d * 8.4);
}

export function makeStPauls(): THREE.Group {
  const k = new Kit();

  // ---- the body: nave and aisles, the transepts and the choir, each with the false upper wall and a lead roof behind
  const bodyBox = (w: number, d: number, x: number, z: number, hWall = 22) => {
    k.box(STONE, w, hWall, d, x, 0, z);
    k.box(STONE_LT, w + 0.8, 1.1, d + 0.8, x, hWall - 1.1, z);
    k.box(STONE, w - 5, 8, d - 1, x, hWall, z); // the screen wall rising over the aisles
    k.box(STONE_LT, w - 4.2, 1, d - 0.2, x, hWall + 7.5, z);
  };
  bodyBox(46, 56, 0, 49); // nave, z 21 to 77
  bodyBox(76, 28, 0, 0); // transepts across the crossing
  bodyBox(42, 38, 0, -33); // choir, z -52 to -14
  // lead roofs: ridges along z for nave and choir, along x for the transepts
  const gable = (w: number, len: number, rise: number) => {
    const t = new THREE.Shape();
    t.moveTo(-w / 2, 0); t.lineTo(w / 2, 0); t.lineTo(0, rise); t.closePath();
    return new THREE.ExtrudeGeometry(t, { depth: len, bevelEnabled: false });
  };
  k.add(LEAD, gable(37, 56, 5), 0, 30.5, 21);
  k.add(LEAD, gable(33, 38, 5), 0, 30.5, -52);
  const tr = gable(24, 76, 5);
  k.add(LEAD, tr, -38, 30.5, 0, 0, Math.PI / 2, 0);
  // the apse
  k.add(STONE, new THREE.CylinderGeometry(19, 19, 22, 18, 1, false, Math.PI * 0.5, Math.PI), 0, 11, -52);
  k.add(STONE_LT, new THREE.CylinderGeometry(19.8, 19.8, 1.1, 18, 1, false, Math.PI * 0.5, Math.PI), 0, 20.9, -52);
  k.add(LEAD, new THREE.CylinderGeometry(15, 15, 6, 18, 1, false, Math.PI * 0.5, Math.PI), 0, 25, -52);

  // windows in two storeys along the long sides and the transept fronts
  windows(k, 'z', 7, 27, 56, 5, 6.5, 1.6, 23.2);
  windows(k, 'z', 7, 27, 56, 5, 6.5, 1.6, -23.2);
  windows(k, 'z', 7, 27, 56, 22.5, 4.5, 1.2, 20.7);
  windows(k, 'z', 7, 27, 56, 22.5, 4.5, 1.2, -20.7);
  windows(k, 'z', 5, -48, -22, 5, 6.5, 1.6, 21.2);
  windows(k, 'z', 5, -48, -22, 5, 6.5, 1.6, -21.2);
  windows(k, 'z', 5, -10, 10, 5, 6.5, 1.6, 38.2);
  windows(k, 'z', 5, -10, 10, 5, 6.5, 1.6, -38.2);

  // transept porticoes: a half ring of columns under a pediment at each end
  for (const s of [-1, 1]) {
    for (let i = 0; i < 7; i++) {
      const a = -Math.PI / 2 + (i / 6) * Math.PI;
      k.cyl(STONE_LT, 0.8, 0.72, 13, s * (38 + Math.cos(a) * 7), 1.2, Math.sin(a) * 7, 8);
    }
    k.add(STONE, new THREE.CylinderGeometry(8, 8, 1.8, 14, 1, false, s > 0 ? 0 : Math.PI, Math.PI), s * 38, 14.2, 0);
    k.add(STONE, new THREE.CylinderGeometry(7.4, 7.4, 1.2, 14, 1, false, s > 0 ? 0 : Math.PI, Math.PI), s * 38, 0, 0);
  }

  // ---- the west front: steps, two orders of coupled columns under a pediment, flanked by the towers
  k.box(STONE_DK, 33, 0.7, 12, 0, 0, 83);
  k.box(STONE_DK, 31, 0.7, 11, 0, 0.7, 82.5);
  k.box(STONE, 30, 28, 2, 0, 0, 77); // the wall behind the portico
  k.box(STONE_DK, 28, 14, 7, 0, 1.4, 79.5); // dark loggia behind the lower order
  colonnade(k, 12, -12.3, 12.3, 1.4, 12.6, 85, 0.85);
  k.box(STONE_LT, 29, 1.9, 9.4, 0, 14, 80.8); // entablature of the lower order
  k.box(STONE_LT, 26, 8, 5, 0, 15.9, 80); // upper loggia back wall
  colonnade(k, 8, -10.5, 10.5, 15.9, 9, 83, 0.7);
  k.box(STONE_LT, 24, 1.7, 7.4, 0, 24.9, 80.5);
  pediment(k, STONE_LT, 24, 5.2, 1.6, 0, 26.6, 82.6);
  pediment(k, STONE_DK, 20.5, 4, 0.5, 0, 26.9, 84.1);
  // the wall continues above as a screen with the rising dome-side parapet
  k.box(STONE, 30, 6, 2, 0, 28, 77);
  westTower(k, -22);
  westTower(k, 22);
  k.box(STONE, 20, 28, 12, 0, 0, 72); // the mass the portico leans on, between the towers

  // ---- the dome complex
  k.box(STONE, 41, 30, 41, 0, 0, 0); // crossing block
  k.box(STONE_LT, 42, 1.4, 42, 0, 30, 0);
  // octagonal base ring under the peristyle, then the peristyle: 32 columns round the drum
  k.cyl(STONE, 22.5, 22.5, 4, 0, 31.4, 0, 24);
  k.cyl(STONE_DK, 17.5, 17.5, 13, 0, 35.4, 0, 28);
  for (let i = 0; i < 32; i++) {
    const a = (i / 32) * Math.PI * 2;
    k.cyl(STONE_LT, 0.75, 0.68, 12, Math.cos(a) * 19.6, 35.4, Math.sin(a) * 19.6, 6);
  }
  k.cyl(STONE_LT, 21.4, 21.4, 2.4, 0, 47.4, 0, 32);
  k.cyl(STONE, 20.5, 20.5, 1.3, 0, 49.8, 0, 32); // balustrade ring
  // the stone attic with its pilasters, the cornice, then the lead dome itself
  k.cyl(STONE, 16, 16, 9, 0, 49.8, 0, 28);
  for (let i = 0; i < 16; i++) {
    const a = (i / 16) * Math.PI * 2;
    k.box(STONE_LT, 1.1, 8.6, 1.4, Math.cos(a) * 16.3, 50, Math.sin(a) * 16.3, -a + Math.PI / 2);
  }
  k.cyl(STONE_LT, 16.9, 16.9, 1.3, 0, 58.8, 0, 28);
  const dome = new THREE.SphereGeometry(15.4, 28, 12, 0, Math.PI * 2, 0, Math.PI / 2);
  dome.scale(1, 1.75, 1);
  k.add(LEAD, dome, 0, 60.1, 0);
  // the ribs: thin lead-dark ribs would need their own colour; a lighter ring at the springing is enough at distance
  k.cyl(STONE_DK, 15.8, 15.6, 0.8, 0, 60.1, 0, 28);
  // golden gallery, lantern, cupola, ball and cross
  k.cyl(STONE_LT, 5.8, 5.8, 1.4, 0, 86.4, 0, 16);
  k.cyl(STONE_DK, 4.6, 4.6, 1.6, 0, 87.8, 0, 12);
  k.box(STONE, 6.4, 11, 6.4, 0, 89.4, 0);
  for (const a of [0, Math.PI / 2]) k.add(GLASS, new THREE.BoxGeometry(2.0, 6, 6.9), 0, 91.4 + 2.5, 0, 0, a, 0);
  for (const c of [-1, 1]) for (const d of [-1, 1]) k.box(STONE_LT, 1.0, 11, 1.0, c * 3.2, 89.4, d * 3.2);
  k.box(STONE_LT, 7.8, 1.2, 7.8, 0, 100.4, 0);
  k.cyl(STONE, 3.2, 1.2, 2.4, 0, 101.6, 0, 12);
  k.cyl(STONE_LT, 1.4, 0.8, 3.6, 0, 104, 0, 8);
  k.add(GILT, new THREE.SphereGeometry(1.5, 10, 8), 0, 108, 0);
  k.box(GILT, 0.55, 4.4, 0.55, 0, 108.8, 0);
  k.box(GILT, 2.4, 0.5, 0.5, 0, 111, 0);

  return k.build();
}
