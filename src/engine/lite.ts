// "Fast" on an iPad or iPhone. iOS closes a web view that grows past roughly 2 GB, and a tablet's GPU draws a
// tenth of what a Mac does. So there the preset also builds a smaller world: coarser ground away from the
// rider, small photos, no ornament on buildings behind the first row, and nothing kept twice in memory.
// Read while a world is built; the Mac and Chrome never turn it on.

import * as THREE from 'three';

/** `eye`: where the camera is, for what is left out far from it. */
export const lite = { on: false, eye: new THREE.Vector3() };

function drop(this: THREE.BufferAttribute) {
  (this as { array: unknown }).array = null;
}

/** The GPU has its own copy: let go of ours once it is sent. Only for geometry nobody reads or changes later. */
export function freeAfterUpload(g: THREE.BufferGeometry) {
  // both are worked out from the positions, and would be asked for when those are gone
  g.computeBoundingSphere();
  g.computeBoundingBox();
  for (const a of Object.values(g.attributes)) (a as THREE.BufferAttribute).onUpload(drop);
}

/** Colours and normals need no 32 bit floats. */
export function pack(g: THREE.BufferGeometry) {
  const small = (name: string, to: Uint8Array | Int8Array, max: number) => {
    const a = g.attributes[name] as THREE.BufferAttribute;
    // four bytes a vertex: Metal reads three-byte ones through a copy
    for (let i = 0; i < a.count; i++) {
      to[i * 4] = Math.round(Math.min(1, a.getX(i)) * max);
      to[i * 4 + 1] = Math.round(Math.min(1, a.getY(i)) * max);
      to[i * 4 + 2] = Math.round(Math.min(1, a.getZ(i)) * max);
      to[i * 4 + 3] = max;
    }
    g.setAttribute(name, new THREE.BufferAttribute(to, 4, true));
  };
  small('normal', new Int8Array(g.attributes.normal.count * 4), 127);
}

/**
 * Leaves out what stands further than `reach` metres from the camera: cars, people, benches. Their own code switches
 * `visible` as it likes, so this uses the layers instead, which count for the shadow map as well.
 */
export class NearOnly {
  private meshes = new WeakMap<THREE.Object3D, { list: THREE.Object3D[]; masks: number[]; shown: boolean }>();
  private age = 0;
  private at = new THREE.Vector3();

  update(groups: (THREE.Object3D | null | undefined)[], cam: THREE.Vector3, reach: number) {
    if (this.age-- > 0) return;
    this.age = 8;
    for (const g of groups) if (g) for (const c of g.children) this.test(c, cam, reach);
  }

  private test(o: THREE.Object3D, cam: THREE.Vector3, reach: number) {
    const m = o as THREE.InstancedMesh;
    // a plain group at the origin only holds things that stand somewhere themselves
    if (!m.isMesh && o.position.lengthSq() === 0 && o.children.length) {
      for (const c of o.children) this.test(c, cam, reach);
      return;
    }
    let radius = 0;
    if (m.isMesh) {
      // instances move and geometry may span the route: measure from the edge of what it covers
      const s = m.isInstancedMesh ? m.boundingSphere : m.geometry.boundingSphere;
      if (!s) return;
      this.at.copy(s.center).applyMatrix4(m.matrixWorld);
      radius = s.radius * m.matrixWorld.getMaxScaleOnAxis();
    } else o.getWorldPosition(this.at);
    const shown = this.at.distanceTo(cam) - radius < reach;
    let e = this.meshes.get(o);
    if (!e) {
      const list: THREE.Object3D[] = [];
      o.traverse((c) => list.push(c));
      this.meshes.set(o, (e = { list, masks: [], shown: true }));
    }
    if (e.shown === shown) return;
    e.shown = shown;
    // some parts are on a layer of their own (batch.ts): each gets back what it had
    if (!shown) e.masks = e.list.map((c) => c.layers.mask);
    e.list.forEach((c, i) => (c.layers.mask = shown ? e.masks[i] : 0));
  }
}

const CELL = 250;

/** Cuts what is one mesh along the whole route (fence posts, bridge decks) into squares that can be left out. */
export function splitWide(root: THREE.Object3D) {
  root.updateMatrixWorld(true);
  const wide: THREE.Mesh[] = [];
  root.traverse((o) => {
    const m = o as THREE.Mesh;
    // what batch.ts draws in one go is left on a layer nobody sees
    if (!m.isMesh || o.layers.mask !== 1 || (m as unknown as THREE.BatchedMesh).isBatchedMesh || Array.isArray(m.material) || m.children.length || !m.geometry.attributes.position) return;
    if (Object.values(m.geometry.attributes).some((a) => (a as THREE.InstancedBufferAttribute).isInstancedBufferAttribute || !(a as THREE.BufferAttribute).isBufferAttribute)) return;
    const inst = m as THREE.InstancedMesh;
    if (inst.isInstancedMesh && !inst.boundingSphere) inst.computeBoundingSphere();
    if (!inst.isInstancedMesh && !m.geometry.boundingSphere) m.geometry.computeBoundingSphere();
    if ((inst.isInstancedMesh ? inst.boundingSphere! : m.geometry.boundingSphere!).radius > CELL * 1.5) wide.push(m);
  });
  for (const m of wide) {
    const inst = m as THREE.InstancedMesh;
    const cells = new Map<string, number[]>();
    const put = (x: number, z: number, i: number) => {
      const key = `${Math.floor(x / CELL)},${Math.floor(z / CELL)}`;
      const l = cells.get(key);
      if (l) l.push(i);
      else cells.set(key, [i]);
    };
    const parts: THREE.Mesh[] = [];
    if (inst.isInstancedMesh) {
      const a = inst.instanceMatrix.array;
      for (let i = 0; i < inst.count; i++) put(a[i * 16 + 12], a[i * 16 + 14], i);
      const mat = new THREE.Matrix4(), col = new THREE.Color();
      for (const ids of cells.values()) {
        const p = new THREE.InstancedMesh(m.geometry, m.material, ids.length);
        ids.forEach((id, i) => {
          inst.getMatrixAt(id, mat);
          p.setMatrixAt(i, mat);
          if (inst.instanceColor) {
            inst.getColorAt(id, col);
            p.setColorAt(i, col);
          }
        });
        p.computeBoundingSphere();
        parts.push(p);
      }
    } else {
      const g = m.geometry, pos = g.attributes.position as THREE.BufferAttribute;
      const at = (k: number) => (g.index ? g.index.getX(k) : k);
      for (let t = 0; t + 2 < (g.index?.count ?? pos.count); t += 3) put(pos.getX(at(t)), pos.getZ(at(t)), t);
      for (const tris of cells.values()) {
        // vertices shared inside a square stay shared
        const own = new Map<number, number>(), from: number[] = [], idx: number[] = [];
        for (const t of tris) {
          for (let k = t; k < t + 3; k++) {
            const v = at(k);
            let n = own.get(v);
            if (n === undefined) {
              own.set(v, (n = from.length));
              from.push(v);
            }
            idx.push(n);
          }
        }
        const pg = new THREE.BufferGeometry();
        for (const [name, attr] of Object.entries(g.attributes)) {
          const a = attr as THREE.BufferAttribute, s = a.itemSize;
          const arr = new (a.array.constructor as Float32ArrayConstructor)(from.length * s);
          from.forEach((v, i) => {
            for (let c = 0; c < s; c++) arr[i * s + c] = a.array[v * s + c];
          });
          pg.setAttribute(name, new THREE.BufferAttribute(arr, s, a.normalized));
        }
        pg.setIndex(idx);
        pg.computeBoundingSphere();
        parts.push(new THREE.Mesh(pg, m.material));
      }
    }
    const parent = m.parent!;
    for (const p of parts) {
      p.castShadow = m.castShadow;
      p.receiveShadow = m.receiveShadow;
      p.renderOrder = m.renderOrder;
      p.customDepthMaterial = m.customDepthMaterial;
      p.matrixAutoUpdate = false;
      p.matrix.copy(m.matrix);
      p.position.copy(m.position);
      p.quaternion.copy(m.quaternion);
      p.scale.copy(m.scale);
      p.matrixWorld.copy(m.matrixWorld);
    }
    parent.remove(m);
    parent.add(...parts);
    if (inst.isInstancedMesh) inst.dispose();
    else m.geometry.dispose();
  }
}
