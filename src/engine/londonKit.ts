// Shared pieces of the London landmark builders: a colour-merging kit of boxes, cylinders and arbitrary geometry.

import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { patchMaterial } from './atmosphere.ts';

export const srgb = (r: number, g: number, b: number) => new THREE.Color().setRGB(r, g, b, THREE.SRGBColorSpace);
export const lam = (c: THREE.Color, key: string) => patchMaterial(new THREE.MeshLambertMaterial({ color: c }), { key });

/** Collects boxes and cylinders per colour and merges each colour into one mesh. */
export class Kit {
  private parts = new Map<string, { col: THREE.Color; geos: THREE.BufferGeometry[] }>();
  add(col: THREE.Color, g: THREE.BufferGeometry, x: number, y: number, z: number, rx = 0, ry = 0, rz = 0) {
    const k = col.getHexString();
    let p = this.parts.get(k);
    if (!p) this.parts.set(k, (p = { col, geos: [] }));
    const m = new THREE.Matrix4().compose(new THREE.Vector3(x, y, z), new THREE.Quaternion().setFromEuler(new THREE.Euler(rx, ry, rz)), new THREE.Vector3(1, 1, 1));
    p.geos.push((g.index ? g.toNonIndexed() : g.clone()).applyMatrix4(m));
  }
  box(col: THREE.Color, w: number, h: number, d: number, x: number, y0: number, z: number, ry = 0) {
    this.add(col, new THREE.BoxGeometry(w, h, d), x, y0 + h / 2, z, 0, ry, 0);
  }
  cyl(col: THREE.Color, r0: number, r1: number, h: number, x: number, y0: number, z: number, seg = 12) {
    this.add(col, new THREE.CylinderGeometry(r1, r0, h, seg), x, y0 + h / 2, z);
  }
  build(): THREE.Group {
    const g = new THREE.Group();
    for (const [k, p] of this.parts) {
      const mesh = new THREE.Mesh(mergeGeometries(p.geos)!, lam(p.col, `lm:${k}`));
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      g.add(mesh);
    }
    return g;
  }
}
