// Limestone breaking out of the cut banks (biome.outcrops): bedded ledges set into the slope in two or three tiers,
// grass hanging over their lips and tree roots running down across them.

import * as THREE from 'three';
import { mergeGeometries, mergeVertices } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { Route, RouteIndex } from '../geo/route.ts';
import { patchMaterial } from './atmosphere.ts';
import { limestoneMaterial } from './heroGround.ts';

export interface OutcropSite {
  route: Route;
  index: RouteIndex;
  halfWidth: number;
  groundHeight: (x: number, z: number) => number;
  blocked: (x: number, z: number) => boolean;
  clump: { geometry: THREE.BufferGeometry; material: THREE.Material };
}

const NX = 13, NY = 13, NZ = 7;

/** A ledge (a block of limestone squared off) with its top and front surfaces tabled, so roots and grass lie on it. */
interface Ledge {
  geometry: THREE.BufferGeometry;
  /** height of the top at (x, z), and how far the face at (x, y) stands out towards +z */
  top: (x: number, z: number) => number;
  front: (x: number, y: number) => number;
}

/** A bedded block, 2 wide: three or four beds, each set back differently, parted by dark notches and split by joints. */
function beds(seed: number): THREE.BufferGeometry {
  let k = seed * 7919;
  const r = () => ((k = (k * 16807) % 2147483647) / 2147483647);
  const cuts = [-0.8, -0.38 + r() * 0.2, 0.08 + r() * 0.22, 0.8];
  const layer = cuts.slice(1).map(() => ({ x: 0.66 + r() * 0.38, z: 0.72 + r() * 0.3, dx: (r() - 0.5) * 0.4, joints: [-0.45, 0.1, 0.6].map((j) => j + (r() - 0.5) * 0.4) }));
  const g = mergeVertices(new THREE.BoxGeometry(2, 1.6, 2, 48, 22, 12).deleteAttribute('uv').deleteAttribute('normal'), 1e-4);
  const p = g.attributes.position as THREE.BufferAttribute;
  const wave = (a: number, b: number) => Math.sin(a * 3.1 + seed) * Math.sin(b * 4.3 + seed * 2) * 0.6 + Math.sin(a * 8.7 + b * 6.1 + seed * 3) * 0.4;
  for (let i = 0; i < p.count; i++) {
    let x = p.getX(i), y = p.getY(i), z = p.getZ(i);
    const h = y + 0.07 * wave(x, z);
    let n = 0;
    while (n < layer.length - 1 && h > cuts[n + 1]) n++;
    const l = layer[n];
    const notch = Math.exp(-((Math.min(Math.abs(h - cuts[1]), Math.abs(h - cuts[2])) / 0.055) ** 2));
    // joints cut each bed into blocks, not one long plank
    const joint = Math.max(...l.joints.map((j) => Math.exp(-(((x - j - 0.12 * y - 0.03 * wave(y * 3, z * 3)) / 0.04) ** 2))));
    // each block between two joints sits a little in or out
    const block = l.joints.filter((j) => x > j).length;
    const step = 0.12 * Math.sin(block * 12.9 + n * 4.7 + seed);
    // weathered corners, broken faces
    const corner = 1 - 0.16 * Math.abs(x * z) ** 3 - 0.07 * Math.abs(x) ** 6;
    const rough = 0.09 * wave(x * 3.2 + y, z * 1.3 - y) + 0.05 * wave(x * 10 - y * 3, z * 4 + y * 5);
    z *= (l.z + step - 0.1 * notch - 0.3 * joint) * corner * (1 + rough);
    x = x * l.x * (1 - 0.06 * notch) * (1 + rough * 0.5) + l.dx;
    y += 0.05 * wave(z * 1.4, x * 1.4) + step * 0.35 - 0.09 * joint * Math.max(0, y);
    p.setXYZ(i, x, y, z);
  }
  g.computeVertexNormals();
  return g;
}

function ledge(seed: number): Ledge {
  const geometry = beds(seed);
  const mesh = new THREE.Mesh(geometry, new THREE.MeshBasicMaterial({ side: THREE.DoubleSide }));
  const ray = new THREE.Raycaster();
  const cast = (from: THREE.Vector3, dir: THREE.Vector3, axis: 'y' | 'z') => {
    ray.set(from, dir);
    return ray.intersectObject(mesh)[0]?.point[axis] ?? 0;
  };
  const table = (n: number, f: (x: number, v: number) => number, v0: number, v1: number) => {
    const t = Array.from({ length: NX * n }, (_, i) => f(-0.9 + (1.8 * (i % NX)) / (NX - 1), v0 + ((v1 - v0) * Math.floor(i / NX)) / (n - 1)));
    return (x: number, v: number) => {
      const u = THREE.MathUtils.clamp((x + 0.9) / 1.8, 0, 1) * (NX - 1), w = THREE.MathUtils.clamp((v - v0) / (v1 - v0), 0, 1) * (n - 1);
      const i = Math.min(NX - 2, Math.floor(u)), j = Math.min(n - 2, Math.floor(w)), a = u - i, b = w - j;
      return (t[j * NX + i] * (1 - a) + t[j * NX + i + 1] * a) * (1 - b) + (t[(j + 1) * NX + i] * (1 - a) + t[(j + 1) * NX + i + 1] * a) * b;
    };
  };
  const top = table(NZ, (x, z) => cast(new THREE.Vector3(x, 3, z), new THREE.Vector3(0, -1, 0), 'y'), -0.8, 0.8);
  const front = table(NY, (x, y) => cast(new THREE.Vector3(x, y, 3), new THREE.Vector3(0, 0, -1), 'z'), -0.7, 0.7);
  (mesh.material as THREE.Material).dispose();
  return { geometry, top, front };
}

/** A tapering root along a curve through `pts`. */
function root(pts: THREE.Vector3[], r0: number, r1: number): THREE.BufferGeometry {
  const curve = new THREE.CatmullRomCurve3(pts, false, 'centripetal');
  const seg = pts.length * 4, sides = 6;
  const g = new THREE.TubeGeometry(curve, seg, 1, sides);
  const p = g.attributes.position as THREE.BufferAttribute, c = new THREE.Vector3(), v = new THREE.Vector3();
  for (let i = 0; i <= seg; i++) {
    curve.getPointAt(i / seg, c);
    const r = r0 + (r1 - r0) * (i / seg);
    for (let k = 0; k <= sides; k++) {
      const n = i * (sides + 1) + k;
      v.fromBufferAttribute(p, n).sub(c).multiplyScalar(r).add(c);
      p.setXYZ(n, v.x, v.y, v.z);
    }
  }
  return g;
}

export class Outcrops {
  private ledges = [ledge(5), ledge(12), ledge(23)];
  private rock = limestoneMaterial();
  private bark = patchMaterial(new THREE.MeshLambertMaterial({ color: new THREE.Color(0.17, 0.125, 0.085) }), { key: 'root' });

  build(i0: number, i1: number, site: OutcropSite): THREE.InstancedMesh[] {
    const { route, index, halfWidth, groundHeight, blocked } = site;
    const rocks: THREE.Matrix4[][] = this.ledges.map(() => []);
    const tufts: THREE.Matrix4[] = [], tint: number[] = [], roots: THREE.BufferGeometry[] = [];
    const every = Math.max(1, Math.round(7 / route.step));
    const Y = new THREE.Vector3(0, 1, 0);
    for (let i = Math.ceil(i0 / every) * every; i < i1; i += every) {
      const s = i * route.step, h = route.heading[i];
      let seed = (Math.imul(i + 1, 2654435761) >>> 0) || 1;
      const r = () => ((seed = (Math.imul(seed, 48271) >>> 0) % 2147483647) / 2147483647);
      for (const side of [-1, 1]) {
        if (Math.sin(s * 0.043 + side * 1.9) + Math.sin(s * 0.0171 + side) < -0.75) continue;
        // outward from the road, and along it
        const ox = Math.cos(h) * side, oz = Math.sin(h) * side, fx = Math.sin(h), fz = -Math.cos(h);
        const at = (d: number, a: number) => [route.x[i] + ox * d + fx * a, route.z[i] + oz * d + fz * a] as const;
        // the foot of a cut bank: the first place the ground climbs steeply
        let foot = 0;
        for (let d = halfWidth + 1.3; d < halfWidth + 6 && !foot; d += 0.7) {
          if (groundHeight(...at(d + 1.5, 0)) - groundHeight(...at(d, 0)) > 0.75) foot = d;
        }
        if (!foot) continue;
        const tiers = 2 + (r() < 0.55 ? 1 : 0);
        let dd = foot + 0.35, along = (r() - 0.5) * 2;
        const placed: { m: THREE.Matrix4; l: Ledge }[] = [];
        const dip = (r() - 0.5) * 0.3;
        for (let t = 0; t < tiers; t++) {
          for (let e = 0; e < (t === tiers - 1 ? 2 : 3); e++) {
            // long beds, shoulder to shoulder: one outcrop, not a row of boulders
            const len = (1.6 + r() * 1.3) * (1 - t * 0.14), thick = 0.5 + r() * 0.45, deep = 0.95 + r() * 0.55;
            const a = along + (e ? (e === 1 ? -1 : 1) * (len * 1.55 + r() * 0.5) : 0);
            // the face stands on the ground where it meets the bank, the rest runs back into the slope
            const face = dd + (r() - 0.5) * 0.3;
            const [x, z] = at(face + deep * 0.8, a);
            const near = index.nearest(x, z, halfWidth + 6);
            if ((near.index >= 0 && near.dist < halfWidth + 1.2 + deep * 0.6) || blocked(x, z)) continue;
            // lowest ground under the face, so no end hangs in the air
            const y = Math.min(...[-0.8, 0, 0.8].map((u) => groundHeight(...at(face, a + u * len))));
            if (!Number.isFinite(y)) continue;
            // the face (+z) looks at the road; beds dip a little along it
            const q = new THREE.Quaternion().setFromAxisAngle(Y, Math.atan2(-ox, -oz) + (r() - 0.5) * 0.3)
              .multiply(new THREE.Quaternion().setFromEuler(new THREE.Euler((r() - 0.5) * 0.12, 0, dip + (r() - 0.5) * 0.12)));
            const m = new THREE.Matrix4().compose(new THREE.Vector3(x, y + thick * 0.4, z), q, new THREE.Vector3(len, thick, deep));
            const k = Math.floor(r() * this.ledges.length);
            rocks[k].push(m);
            placed.push({ m, l: this.ledges[k] });
          }
          dd += 0.8 + r() * 0.5;
          along += (r() - 0.5) * 1.4;
        }
        // grass and moss lapping over the lips
        const world = new THREE.Vector3(), tilt = new THREE.Quaternion(), out = new THREE.Vector3();
        for (const { m, l } of placed) {
          const n = 26 + Math.floor(r() * 14);
          for (let k = 0; k < n; k++) {
            const lx = (r() - 0.5) * 1.7, lz = k % 3 ? 0.45 + r() * 0.35 : -0.6 + r();
            world.set(lx, l.top(lx, lz) - 0.04, lz).applyMatrix4(m);
            // leaning out over the face
            out.setFromMatrixColumn(m, 2).normalize();
            tilt.setFromAxisAngle(new THREE.Vector3().crossVectors(Y, out).normalize(), lz > 0.3 ? 0.5 + r() * 0.8 : 0.15)
              .multiply(new THREE.Quaternion().setFromAxisAngle(Y, r() * 6.283));
            const w = 0.6 + r() * 0.8;
            tufts.push(new THREE.Matrix4().compose(world, tilt, new THREE.Vector3(w, 0.18 + r() * 0.28, w)));
            const dry = r(), v = 0.75 + r() * 0.45;
            tint.push((0.12 + 0.16 * dry) * v, (0.2 + 0.05 * dry) * v, 0.05 * v);
          }
        }
        // roots from the bank above, over the top ledge and down the faces
        if (!placed.length) continue;
        const nRoots = 3 + Math.floor(r() * 3);
        
        for (let k = 0; k < nRoots; k++) {
          const { m, l } = placed[Math.floor(r() * placed.length)];
          const lx = (r() - 0.5) * 1.3, thickness = 0.08 + r() * 0.09;
          const local = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z).applyMatrix4(m);
          const lift = thickness * 0.8;
          const zf = l.front(lx, 0.45);
          const up = local(lx + (r() - 0.5) * 0.6, 0, -2);
          up.y = groundHeight(up.x, up.z) - 0.05;
          const pts = [
            up,
            local(lx, l.top(lx, -0.45) + lift, -0.45),
            local(lx + (r() - 0.5) * 0.25, l.top(lx, 0.15) + lift, 0.15),
            local(lx + (r() - 0.5) * 0.2, l.top(lx, zf - 0.15) + lift, zf - 0.1),
          ];
          let px = lx;
          for (const y of [0.3, -0.05, -0.4]) {
            px += (r() - 0.5) * 0.35;
            pts.push(local(px, y, l.front(px, y) + thickness * 0.7));
          }
          const end = local(px + (r() - 0.5) * 0.5, -0.9, l.front(px, -0.4) * 0.8);
          end.y = Math.min(end.y, groundHeight(end.x, end.z) - 0.05);
          pts.push(end);
          roots.push(root(pts, thickness, thickness * 0.25));
          // a side root splitting off across the face
          const fork = pts[3].clone();
          const sx = lx + (r() < 0.5 ? -0.5 : 0.5);
          roots.push(root([fork, local(sx * 0.6 + lx * 0.4, 0.25, l.front(sx, 0.25) + 0.04), local(sx, -0.2, l.front(sx, -0.2) + 0.02), local(sx * 1.2, -0.55, l.front(sx, -0.4) * 0.8)], thickness * 0.55, thickness * 0.12));
        }
      }
    }
    const meshes: THREE.InstancedMesh[] = [];
    const add = (geo: THREE.BufferGeometry, mat: THREE.Material, ms: THREE.Matrix4[], shadow: boolean, colors?: number[]) => {
      if (!ms.length) return null;
      const mesh = new THREE.InstancedMesh(geo, mat, ms.length);
      ms.forEach((m, k) => mesh.setMatrixAt(k, m));
      if (colors) mesh.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(colors), 3);
      mesh.computeBoundingSphere();
      mesh.castShadow = shadow;
      mesh.receiveShadow = true;
      meshes.push(mesh);
      return mesh;
    };
    rocks.forEach((ms, k) => add(this.ledges[k].geometry, this.rock, ms, true));
    add(site.clump.geometry, site.clump.material, tufts, false, tint);
    if (roots.length) {
      const merged = mergeGeometries(roots);
      roots.forEach((g) => g.dispose());
      const mesh = add(merged, this.bark, [new THREE.Matrix4()], true);
      if (mesh) mesh.userData.ownGeometry = true;
    }
    return meshes;
  }

  constructor() {
    // broken faces, not smooth lumps
    (this.rock as THREE.MeshLambertMaterial).flatShading = true;
  }

  dispose() {
    for (const l of this.ledges) l.geometry.dispose();
    this.rock.dispose();
    this.bark.dispose();
  }
}
