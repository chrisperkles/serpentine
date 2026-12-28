// The Elizabeth Tower (Big Ben), the hero of the ride home over Westminster Bridge. OSM has it as eighty little parts
// that the facade shader turned into a windowed office shaft without dials; they are switched off in
// scenes/london.json and the tower is drawn here: Gothic panelled shaft, four gilt-framed dials, belfry, iron roofs
// and spire, 96 m to the tip. The origin is the foot; the four faces are alike.

import * as THREE from 'three';
import { Kit, srgb } from './londonKit.ts';

const STONE = srgb(0.77, 0.66, 0.47), LIGHT = srgb(0.85, 0.75, 0.55), SHADE = srgb(0.55, 0.45, 0.3);
const DARK = srgb(0.14, 0.13, 0.12), IRON = srgb(0.24, 0.29, 0.31), GILT = srgb(0.88, 0.68, 0.22);
const DIAL = srgb(0.93, 0.92, 0.84), HAND = srgb(0.06, 0.08, 0.16);

export function makeBigBen(): THREE.Group {
  const k = new Kit();
  /** A box on each of the four faces: u along the face, its centre `out` from the tower's axis. */
  const faces = (col: THREE.Color, w: number, h: number, d: number, u: number, y0: number, out: number) => {
    for (let i = 0; i < 4; i++) {
      const a = (i * Math.PI) / 2, c = Math.cos(a), s = Math.sin(a);
      k.box(col, w, h, d, u * c + out * s, y0, -u * s + out * c, a);
    }
  };
  const corners = (col: THREE.Color, r: number, h: number, at: number, y0: number, top = r) => {
    for (const x of [-at, at]) for (const z of [-at, at]) k.cyl(col, r, top, h, x, y0, z, 8);
  };
  // plinth and shaft
  k.box(SHADE, 13.4, 5, 13.4, 0, -1, 0);
  k.box(STONE, 12, 49, 12, 0, 0, 0);
  corners(STONE, 1.15, 49, 6, 0);
  // the Perpendicular panelling: slim ribs, a band at each of six stages, and narrow lancets between
  for (let j = -3; j <= 3; j++) faces(LIGHT, 0.34, 45, 0.45, j * 1.55, 4, 6.1);
  for (const y of [4, 11.5, 19, 26.5, 34, 41.5, 47.8]) {
    faces(LIGHT, 12.4, 0.75, 0.65, 0, y, 6.15);
    if (y < 42) for (const j of [-2.5, -0.5, 0.5, 2.5]) faces(DARK, 0.5, 3.6, 0.1, j * 1.55, y + 2.2, 6.04);
  }
  // the foot, which the road passes close by: a moulded base, stepped buttresses, stone surrounds with a mullion and a
  // pointed head to every low window, and blind tracery over the plain stone between them
  k.box(LIGHT, 14, 0.5, 14, 0, 3.7, 0);
  k.box(LIGHT, 14.1, 0.4, 14.1, 0, 0.2, 0);
  for (let j = -3; j <= 3; j++) {
    faces(LIGHT, 0.55, 5, 0.6, j * 1.55, -1, 6.75);
    faces(SHADE, 0.7, 0.3, 0.75, j * 1.55, 2.6, 6.75);
  }
  for (const j of [-2.5, -1.5, -0.5, 0.5, 1.5, 2.5]) {
    const u = j * 1.55;
    faces(LIGHT, 1, 0.18, 0.2, u, 0.8, 6.75);
    faces(DARK, 0.62, 1.7, 0.06, u, 1, 6.73);
    faces(LIGHT, 0.09, 1.7, 0.1, u, 1, 6.76);
    faces(LIGHT, 0.82, 0.16, 0.14, u, 2.7, 6.76);
    faces(SHADE, 0.62, 0.45, 0.06, u, 3, 6.73);
    for (const y of [5.6, 8.6, 13.4, 16.4]) faces(LIGHT, 1.3, 0.22, 0.2, u, y, 6.1);
    faces(LIGHT, 0.12, 6.6, 0.16, u, 4.4, 6.08);
  }
  for (const y of [5.7, 13.2]) for (const j of [-2.5, -0.5, 0.5, 2.5]) {
    faces(LIGHT, 0.8, 0.16, 0.2, j * 1.55, y + 3.6, 6.1);
    faces(LIGHT, 0.08, 3.6, 0.14, j * 1.55, y, 6.1);
  }
  corners(SHADE, 1.5, 4.5, 6.2, -1, 1.4);
  corners(LIGHT, 1.35, 0.4, 6.2, 11.3);
  // corbelled out under the clock
  k.box(LIGHT, 13, 0.8, 13, 0, 48.6, 0);
  k.box(STONE, 13.8, 11.8, 13.8, 0, 49.4, 0);
  corners(STONE, 1.2, 13, 6.9, 49);
  k.box(LIGHT, 14.6, 0.8, 14.6, 0, 61.2, 0);
  // the dials: seven metres across, a gilt square frame, an iron ring, ticks and hands at ten past ten
  const CY = 55.4;
  faces(GILT, 8.7, 8.7, 0.2, 0, CY - 4.35, 6.95);
  faces(DARK, 8.0, 8.0, 0.2, 0, CY - 4, 7.02);
  for (let i = 0; i < 4; i++) {
    const a = (i * Math.PI) / 2;
    const on = (g: THREE.BufferGeometry, col: THREE.Color, out: number, roll = 0, u = 0, v = 0) => {
      const m = new THREE.Matrix4().makeRotationY(a).multiply(new THREE.Matrix4().makeTranslation(0, CY, out))
        .multiply(new THREE.Matrix4().makeRotationZ(roll)).multiply(new THREE.Matrix4().makeTranslation(u, v, 0));
      k.add(col, g.applyMatrix4(m), 0, 0, 0);
    };
    on(new THREE.CircleGeometry(3.85, 32), GILT, 7.15);
    on(new THREE.CircleGeometry(3.5, 32), DIAL, 7.17);
    on(new THREE.RingGeometry(2.55, 2.7, 32), HAND, 7.19);
    for (let t = 0; t < 12; t++) on(new THREE.PlaneGeometry(0.24, 0.66), HAND, 7.2, (t * Math.PI) / 6, 0, 3.02);
    on(new THREE.PlaneGeometry(0.42, 2.1), HAND, 7.23, (Math.PI / 6) * 1.9, 0, 0.8);
    on(new THREE.PlaneGeometry(0.24, 3.1), HAND, 7.25, -Math.PI / 3, 0, 1.25);
    on(new THREE.CircleGeometry(0.4, 12), GILT, 7.27);
  }
  // belfry: open lancets under gilded gables
  k.box(STONE, 12.4, 5.6, 12.4, 0, 62, 0);
  for (let j = -3; j <= 3; j++) faces(DARK, 0.85, 3.9, 0.1, j * 1.55, 62.6, 6.22);
  k.box(LIGHT, 13.2, 0.8, 13.2, 0, 67.4, 0);
  corners(STONE, 0.8, 8, 6.3, 62);
  corners(IRON, 0.85, 6.5, 6.3, 70, 0.05);
  corners(GILT, 0.14, 2.2, 6.3, 76.2);
  // lower iron roof with its little dormers, the lantern, the spire and the finial
  const pyramid = (col: THREE.Color, w0: number, w1: number, h: number, y0: number) =>
    k.add(col, new THREE.CylinderGeometry(w1 * Math.SQRT1_2, w0 * Math.SQRT1_2, h, 4), 0, y0 + h / 2, 0, 0, Math.PI / 4);
  pyramid(IRON, 11.8, 6.4, 8.6, 68.2);
  for (const j of [-2.2, 0, 2.2]) faces(GILT, 0.7, 1.2, 0.5, j, 69.6, 5.1);
  k.box(GILT, 6.9, 0.45, 6.9, 0, 76.7, 0);
  k.box(DARK, 4.6, 4.4, 4.6, 0, 77.1, 0);
  for (let j = -2; j <= 2; j++) faces(GILT, 0.28, 4.4, 0.28, j * 1.25, 77.1, 2.5);
  k.box(GILT, 6.2, 0.45, 6.2, 0, 81.5, 0);
  pyramid(IRON, 5.8, 0.5, 11.5, 81.9);
  faces(GILT, 0.3, 1.4, 0.3, 0, 83, 2.6);
  k.cyl(GILT, 0.22, 0.12, 2.6, 0, 93.2, 0, 8);
  k.add(GILT, new THREE.SphereGeometry(0.55, 10, 8), 0, 93.6, 0);
  return k.build();
}
