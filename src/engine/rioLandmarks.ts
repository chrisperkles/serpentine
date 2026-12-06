// Rio's landmarks that OpenStreetMap has no 3D parts for: Christ the Redeemer on Corcovado and the two spans of the
// Sugarloaf cable car. Built from a few primitives in code (no models to license); heights come from the terrain, so
// they follow when the terrain bake is corrected.

import * as THREE from 'three';
import { lonLatToWorld, type WorldFrame } from '../geo/mercator.ts';
import { patchMaterial } from './atmosphere.ts';
import { WorldGroup } from './dispose.ts';

const srgb = (r: number, g: number, b: number) => new THREE.Color().setRGB(r, g, b, THREE.SRGBColorSpace);

/** Corcovado's summit as OSM maps the statue (node 4919986733). */
const CHRIST = { lon: -43.2105, lat: -22.9519 };
/** The statue looks east-south-east over the city and the bay. */
const CHRIST_HEADING = 112;

/**
 * Cristo Redentor: 8 m chapel plinth, a 30 m figure in a long robe with arms spread 28 m wide (soapstone mosaic, pale
 * grey-white). The local frame has the plinth's foot at y = 0 and the figure facing -Z.
 */
export function christGeometry(): THREE.BufferGeometry[] {
  const parts: THREE.BufferGeometry[] = [];
  const add = (g: THREE.BufferGeometry, y = 0) => {
    parts.push((g.index ? g.toNonIndexed() : g).translate(0, y, 0));
  };
  // plinth: a broad stepped base and the chapel block under the figure
  add(new THREE.BoxGeometry(11, 2.6, 11), 1.3 - 0.4);
  add(new THREE.BoxGeometry(8.4, 3.2, 8.4), 2.6 + 1.6 - 0.4);
  add(new THREE.BoxGeometry(6.4, 2.6, 6.4), 5.8 + 1.3 - 0.4);
  const top = 7.6; // 8 m with the 0.4 m the base is sunk into the hill
  // robe: a column flaring to the hem
  const prof: THREE.Vector2[] = [];
  for (const [r, y] of [[2.0, 0], [1.75, 4], [1.5, 12], [1.35, 20], [1.45, 23.2], [1.0, 24.4]] as const) prof.push(new THREE.Vector2(r, y));
  add(new THREE.LatheGeometry(prof, 10).scale(1, 1, 0.82), top);
  // shoulders and chest
  add(new THREE.BoxGeometry(3.4, 2.6, 2.3), top + 22.6);
  // arms: sleeves taper from the shoulder to the hand, hanging lower on the underside than the top edge
  for (const sd of [-1, 1]) {
    const arm = new THREE.Shape();
    const pts: [number, number][] = [[0, 2.0], [12.6, 1.0], [12.6, -0.4], [0, -1.4]];
    // the left arm runs the points the other way round so both extrude with their faces out
    (sd > 0 ? pts : pts.slice().reverse()).forEach(([px, py], i) => (i ? arm.lineTo(sd * (1.4 + px), py) : arm.moveTo(sd * (1.4 + px), py)));
    arm.closePath();
    const g = new THREE.ExtrudeGeometry(arm, { depth: 1.6, bevelEnabled: false }).translate(0, top + 23.3, -0.8);
    parts.push(g.toNonIndexed());
  }
  // hands and the draped cuffs
  for (const sd of [-1, 1]) add(new THREE.BoxGeometry(1.6, 1.0, 1.0).translate(sd * 14.0, 0, 0), top + 23.6);
  // neck and head: long face, hair falling to the shoulders
  add(new THREE.CylinderGeometry(0.55, 0.7, 1.4, 8), top + 24.9);
  add(new THREE.SphereGeometry(1, 10, 8).scale(1.0, 1.85, 1.05), top + 27.3);
  add(new THREE.BoxGeometry(1.9, 2.2, 0.5).translate(0, 0, 0.55), top + 26.6);
  return parts;
}

function mergeFlat(parts: THREE.BufferGeometry[]): THREE.BufferGeometry {
  let n = 0;
  for (const g of parts) n += g.getAttribute('position').count;
  const pos = new Float32Array(n * 3), nor = new Float32Array(n * 3);
  let o = 0;
  for (const g of parts) {
    g.computeVertexNormals();
    pos.set(g.getAttribute('position').array as Float32Array, o * 3);
    nor.set(g.getAttribute('normal').array as Float32Array, o * 3);
    o += g.getAttribute('position').count;
  }
  const out = new THREE.BufferGeometry();
  out.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  out.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
  return out;
}

export class RioLandmarks extends WorldGroup {
  /** Called again by the render loop: the statue follows the terrain's summit while finer tiles come in. */
  private christY = NaN;

  build(frame: WorldFrame, groundAt: (x: number, z: number) => number) {
    const [x, z] = lonLatToWorld(frame, CHRIST.lon, CHRIST.lat);
    const stone = patchMaterial(
      new THREE.MeshLambertMaterial({ color: srgb(0.88, 0.89, 0.86), emissive: srgb(0.34, 0.35, 0.34), flatShading: true }),
      { key: 'rio-christ' },
    );
    const geo = mergeFlat(christGeometry());
    const statue = new THREE.Mesh(geo, stone);
    statue.rotation.y = -THREE.MathUtils.degToRad(CHRIST_HEADING);
    statue.position.set(x, 0, z);
    statue.castShadow = false;
    // underground until the terrain knows the summit; frustum culling is off so this hook still runs
    statue.position.y = -4000;
    statue.frustumCulled = false;
    // the summit height is read again every couple of seconds: until the tiles around Corcovado are in the DEM says
    // NaN, and a corrected terrain moves the summit
    let next = 0;
    statue.onBeforeRender = () => {
      const now = performance.now();
      if (now < next) return;
      next = now + 2000;
      const y = groundAt(x, z);
      if (!Number.isFinite(y) || y === this.christY) return;
      this.christY = y;
      statue.position.y = y;
      statue.updateMatrixWorld();
    };
    this.add(statue);
  }
}
