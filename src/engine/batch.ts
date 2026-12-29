// A city is thousands of small meshes (a walker is five to seven, a bus stop four), and each one is a draw call
// in the picture and again in the shadow map. Meshes that look alike are drawn here as one BatchedMesh. The
// originals stay in the scene, moving and hiding as before, on a layer the camera does not see; the batch copies
// their world matrices and visibility, and still culls every instance on its own.

import * as THREE from 'three';
import { lite } from './lite.ts';

/** A layer no camera enables: the mesh is updated but never drawn. */
const UNSEEN = 31;
/** Mirrored meshes (a rider's left limbs) go into a mirrored batch: only there is their winding flipped back. */
const MIRROR = new THREE.Matrix4().makeScale(-1, 1, 1);
const scratch = new THREE.Matrix4();

function place(batch: THREE.BatchedMesh, id: number, world: THREE.Matrix4) {
  batch.setMatrixAt(id, batch.scale.x < 0 ? scratch.multiplyMatrices(MIRROR, world) : world);
}

interface Entry {
  src: THREE.Mesh;
  batch: THREE.BatchedMesh;
  id: number;
  shown: boolean;
  /** Matrix last copied, so that only what moved is uploaded again. */
  last: Float64Array;
  /** Lite: drawn up to this far from the camera (m), and whether it is further away now. */
  reach: number;
  far: boolean;
}

/** Lite: people and what they carry, and the big parts of cars and buses, which show down a whole avenue. */
const REACH_SMALL = 90, REACH_BIG = 260;

class Batches extends THREE.Group {
  private entries: Entry[] = [];
  private top: THREE.Object3D;
  private turn = 0;

  constructor(top: THREE.Object3D, entries: Entry[]) {
    super();
    this.top = top;
    this.entries = entries;
  }

  // the last child of its root: everything it copies has its new world matrix by now
  updateMatrixWorld(force?: boolean) {
    super.updateMatrixWorld(force);
    if (lite.on) {
      // an eighth of them each frame: nobody walks far in between
      this.turn = (this.turn + 1) % 8;
      for (let i = this.turn; i < this.entries.length; i += 8) {
        const e = this.entries[i], m = e.src.matrixWorld.elements;
        e.far = Math.hypot(m[12] - lite.eye.x, m[14] - lite.eye.z) > e.reach;
      }
    }
    for (const e of this.entries) {
      if (e.far) {
        if (e.shown) e.batch.setVisibleAt(e.id, (e.shown = false));
        continue;
      }
      let shown = true;
      for (let o: THREE.Object3D | null = e.src; o && o !== this.top; o = o.parent) {
        if (!o.visible) {
          shown = false;
          break;
        }
      }
      if (shown !== e.shown) e.batch.setVisibleAt(e.id, (e.shown = shown));
      if (!shown) continue;
      const m = e.src.matrixWorld.elements;
      for (let i = 0; i < 16; i++) {
        if (m[i] === e.last[i]) continue;
        e.last.set(m);
        place(e.batch, e.id, e.src.matrixWorld);
        break;
      }
    }
  }
}

function inLod(o: THREE.Object3D, top: THREE.Object3D) {
  for (let p = o.parent; p && p !== top; p = p.parent) if ((p as THREE.LOD).isLOD) return true;
  return false;
}

/** For what never moves: a scene of thousands of objects otherwise multiplies every matrix every frame. */
export function freeze(o: THREE.Object3D) {
  o.matrixAutoUpdate = o.matrixWorldAutoUpdate = false;
}

/** What two materials must share to be drawn as one. */
function looks(m: THREE.Material): string {
  const s = m as THREE.MeshStandardMaterial;
  return [
    m.type, m.customProgramCacheKey(), s.color?.toArray().join(), s.emissive?.toArray().join(), s.emissiveIntensity, s.roughness,
    s.metalness, s.envMapIntensity, s.map?.uuid, s.alphaMap?.uuid, s.normalMap?.uuid, s.roughnessMap?.uuid, s.metalnessMap?.uuid,
    s.emissiveMap?.uuid, s.flatShading, m.side, m.vertexColors, m.transparent, m.opacity, m.alphaTest, m.alphaToCoverage,
    m.blending, m.depthWrite, m.polygonOffset, m.polygonOffsetFactor, m.polygonOffsetUnits,
  ].join('|');
}

/** A mesh a batch can stand in for without changing the picture. */
function plain(m: THREE.Mesh) {
  const o = m as THREE.Mesh & { isInstancedMesh?: boolean; isSkinnedMesh?: boolean; isBatchedMesh?: boolean };
  return m.isMesh && !o.isInstancedMesh && !o.isSkinnedMesh && !o.isBatchedMesh && !Array.isArray(m.material) &&
    !m.customDepthMaterial && m.frustumCulled && !!m.geometry.attributes.position?.count && !Object.keys(m.geometry.morphAttributes).length &&
    m.geometry.drawRange.count === Infinity && m.onBeforeRender === THREE.Object3D.prototype.onBeforeRender;
}

/**
 * Draw the meshes under `root` in as few calls as their materials allow. Call once, when everything is built;
 * meshes added later are drawn on their own, and so is one whose geometry is swapped afterwards. `still`: nothing
 * under `root` ever moves or is hidden again, levels of detail apart, so its matrices are worked out this once.
 */
export function batchMeshes(root: THREE.Object3D, still = false) {
  root.updateMatrixWorld(true);
  const groups = new Map<string, THREE.Mesh[]>();
  const walk = (o: THREE.Object3D) => {
    const m = o as THREE.Mesh;
    if (plain(m)) {
      const g = m.geometry;
      const attrs = Object.keys(g.attributes).sort().map((n) => {
        const a = g.attributes[n] as THREE.BufferAttribute;
        return `${n}:${a.itemSize}:${a.array.constructor.name}:${a.normalized}`;
      });
      const key = `${looks(m.material as THREE.Material)}|${m.castShadow}|${m.receiveShadow}|${m.renderOrder}|${m.matrixWorld.determinant() < 0}|${!!g.index}|${attrs}`;
      const list = groups.get(key);
      if (list) list.push(m);
      else groups.set(key, [m]);
    }
    for (const c of o.children) walk(c);
  };
  walk(root);

  const entries: Entry[] = [], batches: THREE.BatchedMesh[] = [];
  for (const meshes of groups.values()) {
    if (meshes.length < 3) continue;
    const geos = new Set(meshes.map((m) => m.geometry));
    let verts = 0, indices = 0;
    for (const g of geos) {
      verts += g.attributes.position.count;
      indices += g.index?.count ?? 0;
    }
    const first = meshes[0], src = first.material as THREE.Material;
    // a copy of its own: a material drawn both batched and plain is rebuilt at every switch
    const mat = new (src.constructor as new () => THREE.Material)().copy(src);
    mat.onBeforeCompile = src.onBeforeCompile;
    mat.customProgramCacheKey = src.customProgramCacheKey;
    const batch = new THREE.BatchedMesh(meshes.length, verts, Math.max(indices, 1), mat);
    batch.castShadow = first.castShadow;
    batch.receiveShadow = first.receiveShadow;
    batch.renderOrder = first.renderOrder;
    // the instances move; each is culled by itself
    batch.frustumCulled = false;
    if (first.matrixWorld.determinant() < 0) batch.scale.x = -1;
    const ids = new Map<THREE.BufferGeometry, number>();
    for (const g of geos) ids.set(g, batch.addGeometry(g));
    for (const m of meshes) {
      const id = batch.addInstance(ids.get(m.geometry)!);
      place(batch, id, m.matrixWorld);
      if (!still || inLod(m, root)) {
        if (!m.geometry.boundingSphere) m.geometry.computeBoundingSphere();
        const big = m.geometry.boundingSphere!.radius * m.matrixWorld.getMaxScaleOnAxis() > 1.2;
        // (what never moves may have its place in the geometry instead of the matrix)
        const reach = still ? Infinity : big ? REACH_BIG : REACH_SMALL;
        entries.push({ src: m, batch, id, shown: true, last: Float64Array.from(m.matrixWorld.elements), reach, far: false });
      }
      m.layers.set(UNSEEN);
    }
    batches.push(batch);
  }
  if (batches.length) {
    const out = new Batches(root, entries);
    out.add(...batches);
    root.add(out);
  }
  if (still) {
    root.updateMatrixWorld(true);
    root.traverse(freeze);
  }
}
