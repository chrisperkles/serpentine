// Rio's landmarks that OpenStreetMap has no 3D parts for: Christ the Redeemer on Corcovado and the two spans of the
// Sugarloaf cable car. Built from a few primitives in code (no models to license); heights come from the terrain, so
// they follow when the terrain bake is corrected.

import * as THREE from 'three';
import { lonLatToWorld, type WorldFrame } from '../geo/mercator.ts';
import { patchMaterial } from './atmosphere.ts';
import { WorldGroup } from './dispose.ts';

const srgb = (r: number, g: number, b: number) => new THREE.Color().setRGB(r, g, b, THREE.SRGBColorSpace);

/** Corcovado's summit as OSM maps the statue (node 4919986733). */
const CHRIST = { lon: -43.210458, lat: -22.951917 };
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
    const pts: [number, number][] = [[0, 2.4], [12.6, 1.8], [12.6, -1.2], [0, -2.6]];
    // the left arm runs the points the other way round so both extrude with their faces out
    (sd > 0 ? pts : pts.slice().reverse()).forEach(([px, py], i) => (i ? arm.lineTo(sd * (1.4 + px), py) : arm.moveTo(sd * (1.4 + px), py)));
    arm.closePath();
    const g = new THREE.ExtrudeGeometry(arm, { depth: 1.6, bevelEnabled: false }).translate(0, top + 23.3, -0.8);
    parts.push(g); // extrusions come without an index already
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

// The global DEM rounds off the narrow granite summit, putting the plinth
// ~170 m below the ridge. Join the mapped observation terrace to the ridge
// west of it, preserving the steep east face and the statue's actual dimensions.
function summit() {
  const pos: number[] = [];
  const idx: number[] = [];
  const steps = 32;
  const rings = [[700, 0, 0, 12, 9], [687, -14, -3, 35, 29], [660, -47, -8, 84, 55],
    [601, -68, -14, 125, 86], [488, -88, -24, 178, 125], [265, -110, -42, 238, 195]];
  rings.forEach(([y, x, z, a, b], j) => {
    for (let k = 0; k < steps; k++) {
      const t = k * 2 * Math.PI / steps;
      const r = 1 + 0.045 * Math.cos(7 * t) + 0.032 * Math.sin(13 * t + j * 0.4);
      pos.push(x + a * Math.cos(t) * r, y, z + b * Math.sin(t) * r);
      const i = j * steps + k, next = j * steps + (k + 1) % steps;
      if (j) idx.push(i - steps, next - steps, i, i, next - steps, next);
      else if (k > 0 && k < steps - 1) idx.push(0, next, i);
    }
  });
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setIndex(idx);
  geo.computeVertexNormals();
  return geo;
}

export class RioLandmarks extends WorldGroup {
  build(frame: WorldFrame) {
    const [x, z] = lonLatToWorld(frame, CHRIST.lon, CHRIST.lat);
    const peak = new THREE.Mesh(summit(), patchMaterial(
      new THREE.MeshLambertMaterial({ color: srgb(0.39, 0.39, 0.36) }), { key: 'rio-summit' },
    ));
    peak.position.set(x, 0, z);
    this.add(peak);
    const soap = new THREE.MeshLambertMaterial({ color: srgb(0.93, 0.93, 0.9), emissive: srgb(0.45, 0.43, 0.41), flatShading: true });
    // the white figure stays readable through the haze that takes the mountain under it
    soap.onBeforeCompile = (shader) => {
      shader.fragmentShader = shader.fragmentShader.replace('#include <fog_fragment>',
        'gl_FragColor.rgb = mix(gl_FragColor.rgb, atmoApply(gl_FragColor.rgb, vAtmoWorld), 0.15);');
    };
    const stone = patchMaterial(soap, { key: 'rio-christ' });
    const geo = mergeFlat(christGeometry());
    const statue = new THREE.Mesh(geo, stone);
    statue.rotation.y = -THREE.MathUtils.degToRad(CHRIST_HEADING);
    statue.position.set(x, 699, z);
    // a cheat, written down in docs/art/rio.md: 1.8 times life size, the least that still reads as arms from the lagoon
    statue.scale.setScalar(1.8);
    statue.castShadow = false;
    this.add(statue);
  }
}
