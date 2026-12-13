// Austrian field strips. Each instance belongs to one road chunk, including on winding stretches.
import * as THREE from 'three';
import { lonLatToWorld } from '../geo/mercator.ts';
import type { OsmWorld } from '../geo/osm.ts';
import type { Route, RouteIndex } from '../geo/route.ts';
import { patchMaterial } from './atmosphere.ts';
import { broadleafTint, dayOfYear } from './season.ts';
import { broadleafGeometry, lightFoliage, preserveCoverage, rowGeometry, treeAtlas } from './treeModels.ts';

export interface Fields {
  rows: [number, number, number, number, number][];
  land: [boolean, number[]][];
}

export async function loadFields(id: string): Promise<Fields | undefined> {
  if (!['wachau', 'neusiedler-see', 'wolfgangsee'].includes(id)) return;
  try {
    const response = await fetch(`/fields/${id}.json`);
    if (response.ok) return await response.json();
  } catch {
    // The local field bake is optional, like the canopy layer.
  }
}

export function fieldCover(route: Route, osm: OsmWorld, fields: Fields) {
  for (const [built, coords] of fields.land) {
    const outer = new Float32Array(coords.length);
    let u = Infinity, v = Infinity, U = -Infinity, V = -Infinity;
    for (let i = 0; i < coords.length; i += 2) {
      const [x, z] = lonLatToWorld(route.frame, coords[i], coords[i + 1]);
      outer[i] = x; outer[i + 1] = z;
      u = Math.min(u, x); v = Math.min(v, z); U = Math.max(U, x); V = Math.max(V, z);
    }
    osm.cover.push({ cls: built ? 'built' : 'meadow', poly: { outer, holes: [], bbox: [u, v, U, V] } });
  }
}

const VINE = 0, ORCHARD = 1, REEDS = 2, HEDGE = 3, AVENUE = 4;
const spacing = [1.65, 5.8, 1.65, 1.25, 7.5];
type Plant = { x: number; z: number; heading: number; width: number; seed: number };

function plantGeometry(kind: number) {
  if (kind === ORCHARD || kind === AVENUE) return broadleafGeometry(27, 0.26, 1.15);
  return rowGeometry(kind === VINE ? 'vine' : kind === REEDS ? 'reeds' : 'hedge', spacing[kind]);
}

export class Plantings {
  private chunks = new Map<number, Map<number, Plant[]>>();
  private models = new Map<number, THREE.BufferGeometry>();
  private leaves = preserveCoverage(patchMaterial(new THREE.MeshLambertMaterial({
    vertexColors: true, map: treeAtlas(), alphaTest: 0.5, side: THREE.DoubleSide,
  }), { key: 'fruit-tree', wind: true }), 2048);
  private day = dayOfYear();

  constructor(fields: Fields, route: Route, index: RouteIndex, chunk: number, halfWidth: number) {
    lightFoliage(this.leaves, false);
    for (const [kind, a, b, c, d] of fields.rows) {
      const [x0, z0] = lonLatToWorld(route.frame, a, b);
      const [x1, z1] = lonLatToWorld(route.frame, c, d);
      const length = Math.hypot(x1 - x0, z1 - z0);
      const n = Math.max(1, Math.round(length / spacing[kind]));
      const heading = Math.atan2(z0 - z1, x1 - x0);
      if (!this.models.has(kind)) this.models.set(kind, plantGeometry(kind));
      for (let i = 0; i < n; i++) {
        const f = (i + 0.5) / n;
        const x = x0 + (x1 - x0) * f, z = z0 + (z1 - z0) * f;
        const near = index.nearest(x, z, 114);
        if (near.index < 0 || near.turn || near.dist < halfWidth + 2.1) continue;
        const ci = Math.floor(near.f * route.step / chunk);
        let group = this.chunks.get(ci);
        if (!group) this.chunks.set(ci, group = new Map());
        let list = group.get(kind);
        if (!list) group.set(kind, list = []);
        const seed = Math.abs(Math.sin(x * 13.7 + z * 3.51) * 7148) % 1;
        list.push({ x, z, heading, width: length / n / spacing[kind], seed });
      }
    }
  }

  build(ci: number, height: (x: number, z: number) => number, clear: (x: number, z: number) => boolean) {
    const meshes: THREE.InstancedMesh[] = [];
    const transform = new THREE.Object3D();
    const tint = new THREE.Color();
    const autumn = THREE.MathUtils.smoothstep(this.day, 269, 310);
    for (const [kind, group] of this.chunks.get(ci) ?? []) {
      const tree = kind === ORCHARD || kind === AVENUE;
      const mesh = new THREE.InstancedMesh(this.models.get(kind)!, this.leaves, group.length);
      let i = 0;
      for (const { x, z, seed, heading, width } of group) {
        if (!clear(x, z)) continue;
        const y = height(x, z);
        if (!Number.isFinite(y)) continue;
        transform.position.set(x, y - 0.06, z);
        transform.rotation.y = tree ? seed * Math.PI * 2 : heading;
        if (tree) {
          const h = (kind === ORCHARD ? 4.3 : 10) * (0.82 + seed * 0.42);
          transform.scale.set(h * 1.1, h, h * 1.1);
          broadleafTint(this.day, y, seed, tint);
        } else {
          transform.scale.set(width, 0.84 + 0.32 * seed, 0.94 + 0.2 * seed);
          if (kind === VINE) tint.setRGB(0.49 + 0.89 * autumn, 1.07 - 0.23 * autumn, 0.17);
          else if (kind === HEDGE) tint.setRGB(0.36, 0.56, 0.18);
          else tint.setRGB(0.58 + 0.28 * autumn, 0.73, 0.48);
          tint.multiplyScalar(0.78 + 0.41 * seed);
        }
        transform.updateMatrix();
        mesh.setMatrixAt(i, transform.matrix);
        mesh.setColorAt(i++, tint);
      }
      mesh.count = i;
      mesh.castShadow = mesh.receiveShadow = true;
      meshes.push(mesh);
    }
    return meshes;
  }

  dispose() {
    for (const g of this.models.values()) g.dispose();
    this.leaves.dispose();
  }
}
