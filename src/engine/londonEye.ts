// The London Eye from primitives. OSM maps it as ~450 stepped boxes (a chunky staircase ring), so scenes/london.json
// switches those off and places this thin white wheel on its A-frame instead.
// Local frame: origin on the ground under the hub, wheel in the XY plane, +Z towards the land side where the A-frame stands.

import * as THREE from 'three';
import { Kit, srgb } from './londonKit.ts';

const WHITE = srgb(0.94, 0.95, 0.96);
const GREY = srgb(0.72, 0.74, 0.77);
const CAPSULE = srgb(0.74, 0.84, 0.92);

const HUB = 68; // hub height; the rim's top reaches 128 m and the capsules just short of the 135 m of the real wheel
const R = 60; // rim radius, 120 m across

/** A cylinder from a to b, merged through the kit. */
function strut(k: Kit, col: THREE.Color, a: THREE.Vector3, b: THREE.Vector3, r0: number, r1: number) {
  const dir = b.clone().sub(a), len = dir.length();
  const g = new THREE.CylinderGeometry(r1, r0, len, 8);
  g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir.normalize()));
  const m = a.clone().add(b).multiplyScalar(0.5);
  k.add(col, g, m.x, m.y, m.z);
}

export function makeLondonEye(): THREE.Group {
  const k = new Kit();
  // two trussed rims a little apart, an inner ring and the spokes between hub and rim
  for (const z of [-1.4, 1.4]) k.add(WHITE, new THREE.TorusGeometry(R, 0.75, 5, 72), 0, HUB, z);
  k.add(GREY, new THREE.TorusGeometry(R - 2.2, 0.3, 4, 72), 0, HUB, 0);
  for (let i = 0; i < 36; i++) {
    const a = (i / 36) * Math.PI * 2;
    k.add(GREY, new THREE.BoxGeometry(R - 2, 0.16, 0.16), Math.cos(a) * (R / 2), HUB + Math.sin(a) * (R / 2), (i % 2 ? 1 : -1) * 0.8, 0, 0, a);
  }
  // 32 capsules on the river side of the rim
  for (let i = 0; i < 32; i++) {
    const a = (i / 32) * Math.PI * 2;
    const c = new THREE.SphereGeometry(2.1, 10, 8);
    c.scale(1, 1, 1.35);
    k.add(CAPSULE, c, Math.cos(a) * (R + 2.2), HUB + Math.sin(a) * (R + 2.2), -3.4);
  }
  // hub and axle
  k.add(WHITE, new THREE.CylinderGeometry(2.6, 2.6, 7, 12).rotateX(Math.PI / 2), 0, HUB, 0);
  // the A-frame: two legs from the hub housing down to the landing on the land side, braced by a cross strut
  const hub = new THREE.Vector3(0, HUB, 2.5);
  const feet = [new THREE.Vector3(-13, -0.5, 36), new THREE.Vector3(7, -0.5, 36)];
  for (const f of feet) strut(k, WHITE, hub, f, 1.0, 1.8);
  const mid = (t: number) => hub.clone().lerp(feet[0], t), mid2 = (t: number) => hub.clone().lerp(feet[1], t);
  strut(k, GREY, mid(0.55), mid2(0.55), 0.35, 0.35);
  // backstay cables from the hub to the ground behind the legs, as thin struts
  strut(k, GREY, new THREE.Vector3(0, HUB, 3), new THREE.Vector3(-3, 0, 62), 0.18, 0.18);
  // the boarding platform and ticket hall at the legs' feet
  k.box(GREY, 26, 3.2, 14, -3, 0, 34);
  return k.build();
}
