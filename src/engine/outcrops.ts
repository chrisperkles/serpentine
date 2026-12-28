// Limestone breaking out of the cut banks (biome.outcrops): bedded ledges set into the slope in two or three tiers,
// grass hanging over their lips and tree roots running down across them.

import * as THREE from 'three';
import { mergeGeometries, mergeVertices } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { Route, RouteIndex } from '../geo/route.ts';
import { patchMaterial } from './atmosphere.ts';
import { limestoneMaterial, clumpGeometry } from './heroGround.ts';

export interface OutcropSite {
  route: Route;
  index: RouteIndex;
  halfWidth: number;
  groundHeight: (x: number, z: number) => number;
  blocked: (x: number, z: number) => boolean;
  clump: { geometry: THREE.BufferGeometry; material: THREE.Material };
  /** Foot of a tree trunk within `r` metres, if one stands there. */
  trunk?: (x: number, z: number, r: number) => THREE.Vector3 | null;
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
  const layer = cuts.slice(1).map(() => ({ x: 0.66 + r() * 0.38, z: 0.72 + r() * 0.3, dx: (r() - 0.5) * 0.4, joints: r() < 0.6 ? [(r() - 0.5) * 1.2] : [] }));
  const g = mergeVertices(new THREE.BoxGeometry(2, 1.6, 2, 48, 22, 12).deleteAttribute('uv').deleteAttribute('normal'), 1e-4);
  const p = g.attributes.position as THREE.BufferAttribute;
  const shade = new Float32Array(p.count * 3);
  const wave = (a: number, b: number) => Math.sin(a * 3.1 + seed) * Math.sin(b * 4.3 + seed * 2) * 0.6 + Math.sin(a * 8.7 + b * 6.1 + seed * 3) * 0.4;
  for (let i = 0; i < p.count; i++) {
    let x = p.getX(i), y = p.getY(i), z = p.getZ(i);
    const h = y + 0.07 * wave(x, z);
    let n = 0;
    while (n < layer.length - 1 && h > cuts[n + 1]) n++;
    const l = layer[n];
    const notch = Math.exp(-((Math.min(Math.abs(h - cuts[1]), Math.abs(h - cuts[2])) / 0.045) ** 2));
    // joints cut each bed into blocks, not one long plank
    const joint = Math.max(0, ...l.joints.map((j) => Math.exp(-(((x - j - 0.12 * y - 0.03 * wave(y * 3, z * 3)) / 0.04) ** 2))));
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
    // damp and dirt in the bedding planes and joints, lighter and darker patches on the faces
    // (lifted: the ledges stand in forest shade, where the photo's stone tone read as slate, not pale limestone)
    const tone = 1.6 * (1 - 0.6 * Math.max(notch, joint)) * (0.85 + 0.15 * wave(x * 2 + y * 3, z * 2 - y)) * (0.75 + 0.25 * Math.min(1, (y + 0.8) / 0.8));
    shade.set([tone, tone, tone * 0.97], i * 3);
  }
  g.setAttribute('color', new THREE.BufferAttribute(shade, 3));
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
  private rock = limestoneMaterial(true);
  /** stiff blades at half the triangles of a soft clump (the grass shader widens them with distance) */
  private turf = clumpGeometry(26, false, 1.3);
  private bark = patchMaterial(new THREE.MeshLambertMaterial({ color: new THREE.Color(0.17, 0.125, 0.085) }), { key: 'root' });

  build(i0: number, i1: number, site: OutcropSite): THREE.InstancedMesh[] {
    const { route, index, halfWidth, groundHeight, blocked } = site;
    const rocks: THREE.Matrix4[][] = this.ledges.map(() => []);
    const tufts: THREE.Matrix4[] = [], tint: number[] = [], roots: THREE.BufferGeometry[] = [];
    const every = Math.max(1, Math.round(7 / route.step));
    const Y = new THREE.Vector3(0, 1, 0);
    const world = new THREE.Vector3(), tilt = new THREE.Quaternion(), out = new THREE.Vector3();
    const turf: THREE.Matrix4[] = [], turfTint: number[] = [];
    const tuft = (at: THREE.Vector3, q: THREE.Quaternion, w: number, h: number, r: () => number, into = tufts, colors = tint) => {
      into.push(new THREE.Matrix4().compose(at, q, new THREE.Vector3(w, h, w)));
      const dry = r(), v = 0.75 + r() * 0.4;
      colors.push((0.11 + 0.14 * dry) * v, (0.19 + 0.05 * dry) * v, 0.045 * v);
    };
    const random = (n: number) => {
      let seed = (Math.imul(n + 1, 2654435761) >>> 0) || 1;
      return () => ((seed = (Math.imul(seed, 48271) >>> 0) % 2147483647) / 2147483647);
    };
    // turf on the steepest faces, where the ground cover gives up and the soil showed pale
    for (let i = i0; i < i1; i++) {
      const r = random(i * 7 + 3), h = route.heading[i];
      for (const side of [-1, 1]) {
        // stepping up the bank by its surface, not by the plan: a 65 degree face is over twice as long as it looks
        for (let d = halfWidth + 1.8, slope = 0; d < halfWidth + 10; d += 0.7 / Math.hypot(1, slope)) {
          for (let k = 0; k < route.step / 0.5; k++) {
            const a = (r() - 0.5) * route.step, l = d + (r() - 0.5) * 1.4 / Math.hypot(1, slope);
            const x = route.x[i] + Math.cos(h) * side * l + Math.sin(h) * a, z = route.z[i] + Math.sin(h) * side * l - Math.cos(h) * a;
            const y = groundHeight(x, z);
            const dx = groundHeight(x + 0.5, z) - groundHeight(x - 0.5, z), dz = groundHeight(x, z + 0.5) - groundHeight(x, z - 0.5);
            const here = Math.hypot(dx, dz);
            if (k === 0) slope = Number.isFinite(here) ? Math.min(3, here) : 0;
            // a mapped path across a face this steep is no path on the ground: turf it too
            if (!(here > 0.9) || index.nearest(x, z, halfWidth + 1.5).index >= 0 || (here < 1.6 && blocked(x, z))) continue;
            // leaning out only a little: blades that stand up hide the face below them
            tilt.setFromUnitVectors(Y, out.set(-dx * 0.45, 1, -dz * 0.45).normalize()).multiply(new THREE.Quaternion().setFromAxisAngle(Y, r() * 6.283));
            tuft(world.set(x, y - 0.03, z), tilt, 1.3 + r() * 0.7, 0.3 + r() * 0.3, r, turf, turfTint);
          }
        }
      }
    }
    for (let i = Math.ceil(i0 / every) * every; i < i1; i += every) {
      const s = i * route.step, h = route.heading[i];
      for (const side of [-1, 1]) {
        // a few strong outcrops with plain bank between them: two neighbouring places in some 35 m stretches
        const stretch = Math.floor(s / 35), r = random(i * 2 + side);
        if (s - stretch * 35 > 14 || random(stretch * 2 + side + 911)() < 0.45) continue;
        // outward from the road, and along it
        const ox = Math.cos(h) * side, oz = Math.sin(h) * side, fx = Math.sin(h), fz = -Math.cos(h);
        const at = (d: number, a: number) => [route.x[i] + ox * d + fx * a, route.z[i] + oz * d + fz * a] as const;
        // the foot of a cut bank: the first place the ground climbs steeply
        let foot = 0;
        for (let d = halfWidth + 1.3; d < halfWidth + 6 && !foot; d += 0.7) {
          if (groundHeight(...at(d + 1.5, 0)) - groundHeight(...at(d, 0)) > 0.75) foot = d;
        }
        if (!foot) continue;
        const placed: { m: THREE.Matrix4; l: Ledge }[] = [];
        const dip = (r() - 0.5) * 0.22, tiers = 2 + (r() < 0.3 ? 1 : 0);
        let dd = foot + 0.35, along = (r() - 0.5) * 2;
        for (let t = 0; t < tiers; t++) {
          // one big slab per bed, sometimes a shorter neighbour
          for (let e = 0; e < (t === 0 && r() < 0.6 ? 2 : 1); e++) {
            const len = (t === 0 ? 3.0 + r() * 1.4 : 1.9 + r() * 1.3) * (e ? 0.5 : 1);
            const thick = 0.8 + r() * 0.6, deep = 1.2 + r() * 0.7;
            const a = along + (e ? (r() < 0.5 ? -1 : 1) * (len + 3) : 0);
            const face = dd + (r() - 0.5) * 0.3;
            const [x, z] = at(face + deep * 0.6, a);
            const near = index.nearest(x, z, halfWidth + 6);
            if ((near.index >= 0 && near.dist < halfWidth + 1.2 + deep * 0.6) || blocked(x, z)) continue;
            // lowest ground under the face, so no end hangs in the air
            const y = Math.min(...[-0.8, 0, 0.8].map((u) => groundHeight(...at(face, a + u * len))));
            if (!Number.isFinite(y)) continue;
            // the face (+z) looks at the road; beds dip a little along it
            const q = new THREE.Quaternion().setFromAxisAngle(Y, Math.atan2(-ox, -oz) + (r() - 0.5) * 0.25)
              .multiply(new THREE.Quaternion().setFromEuler(new THREE.Euler((r() - 0.5) * 0.1, 0, dip + (r() - 0.5) * 0.07)));
            const m = new THREE.Matrix4().compose(new THREE.Vector3(x, y + thick * (t ? 0.45 : 0.25), z), q, new THREE.Vector3(len, thick, deep));
            const k = Math.floor(r() * this.ledges.length);
            rocks[k].push(m);
            const l = this.ledges[k];
            placed.push({ m, l });
            // turf over the foot, and grass and moss lapping over the lip
            for (let n = 0; n < len * 9; n++) {
              const foot = n % 2 === 0, lx = (r() - 0.5) * 1.8;
              if (foot) {
                world.set(lx, 0, l.front(lx, -0.5) + (r() - 0.3) * 0.3).applyMatrix4(m);
                world.y = groundHeight(world.x, world.z) - 0.04;
                tuft(world, tilt.setFromAxisAngle(Y, r() * 6.283), 0.9 + r(), 0.2 + r() * 0.3, r);
              } else {
                const lz = 0.4 + r() * 0.4;
                world.set(lx, l.top(lx, lz) - 0.05, lz).applyMatrix4(m);
                out.setFromMatrixColumn(m, 2).normalize();
                tilt.setFromAxisAngle(new THREE.Vector3().crossVectors(Y, out).normalize(), 0.5 + r() * 0.9).multiply(new THREE.Quaternion().setFromAxisAngle(Y, r() * 6.283));
                tuft(world, tilt, 0.6 + r() * 0.8, 0.16 + r() * 0.26, r);
              }
            }
          }
          dd += 0.9 + r() * 0.5;
          along += (r() - 0.5) * 2.4;
        }
        // roots only from a tree that really stands just above
        const top = placed[placed.length - 1];
        if (!top || !site.trunk) continue;
        const c = new THREE.Vector3().setFromMatrixPosition(top.m);
        const tree = site.trunk(c.x, c.z, 3);
        if (!tree || tree.y < c.y) continue;
        const inv = top.m.clone().invert();
        for (let k = 0; k < 4; k++) {
          const { m, l } = top;
          const thickness = 0.07 + r() * 0.08;
          const local = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z).applyMatrix4(m);
          const from = tree.clone().add(new THREE.Vector3((r() - 0.5) * 0.3, 0.12, (r() - 0.5) * 0.3));
          const lx = THREE.MathUtils.clamp(from.clone().applyMatrix4(inv).x + (r() - 0.5) * 0.9, -0.8, 0.8);
          const zf = l.front(lx, 0.45);
          const pts = [from, local(lx, l.top(lx, -0.3) + thickness, -0.3), local(lx + (r() - 0.5) * 0.2, l.top(lx, zf - 0.15) + thickness, zf - 0.1)];
          let px = lx;
          for (const y of [0.3, -0.1, -0.45]) {
            px += (r() - 0.5) * 0.3;
            pts.push(local(px, y, l.front(px, y) + thickness * 0.7));
          }
          const end = local(px + (r() - 0.5) * 0.4, -0.9, l.front(px, -0.4) * 0.8);
          end.y = Math.min(end.y, groundHeight(end.x, end.z) - 0.05);
          pts.push(end);
          roots.push(root(pts, thickness, thickness * 0.2));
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
    add(this.turf, site.clump.material, turf, false, turfTint);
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
    Object.assign(this.rock as THREE.MeshLambertMaterial, { flatShading: true, vertexColors: true });
  }

  dispose() {
    for (const l of this.ledges) l.geometry.dispose();
    this.rock.dispose();
    this.turf.dispose();
    this.bark.dispose();
  }
}
