// London landmarks OSM cannot give, built from primitives (a few hundred to a few thousand triangles each):
// Nelson's Column, the Monument, Eros, the Piccadilly Circus screens and
// the gilt Winged Victory over the Victoria Memorial. Landmarks.ts calls `makeLondonLandmark(kind)` for the
// scene's `procedural` entries (public/scenes/london.json); each returns a group whose origin is the foot.

import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { patchMaterial } from './atmosphere.ts';

const srgb = (r: number, g: number, b: number) => new THREE.Color().setRGB(r, g, b, THREE.SRGBColorSpace);
const lam = (c: THREE.Color, key: string) => patchMaterial(new THREE.MeshLambertMaterial({ color: c }), { key });

/** Collects boxes and cylinders per colour and merges each colour into one mesh. */
class Kit {
  private parts = new Map<string, { col: THREE.Color; geos: THREE.BufferGeometry[] }>();
  add(col: THREE.Color, g: THREE.BufferGeometry, x: number, y: number, z: number, rx = 0, ry = 0, rz = 0) {
    const k = col.getHexString();
    let p = this.parts.get(k);
    if (!p) this.parts.set(k, (p = { col, geos: [] }));
    const m = new THREE.Matrix4().compose(new THREE.Vector3(x, y, z), new THREE.Quaternion().setFromEuler(new THREE.Euler(rx, ry, rz)), new THREE.Vector3(1, 1, 1));
    p.geos.push(g.toNonIndexed().applyMatrix4(m));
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

const GRANITE = srgb(0.62, 0.6, 0.55);
const STONE = srgb(0.74, 0.71, 0.64);
const BRONZE = srgb(0.16, 0.2, 0.17);
const GILT = srgb(0.86, 0.66, 0.2);

function lion(k: Kit, x: number, z: number, ry: number) {
  const c = new THREE.Vector2(Math.cos(ry), Math.sin(ry));
  const at = (u: number, v: number) => [x + c.x * u - c.y * v, z + c.y * u + c.x * v] as const;
  const [bx, bz] = at(0, 0), [hx, hz] = at(1.9, 0);
  k.box(BRONZE, 3.4, 1.5, 1.4, bx, 0, bz, -ry);
  k.box(BRONZE, 1.1, 1.3, 1.2, hx, 0.5, hz, -ry);
}

function nelson(): THREE.Group {
  const k = new Kit();
  // two steps, the pedestal with its bronze reliefs, four lions, the fluted shaft, the capital, the admiral
  k.box(STONE, 15, 0.7, 15, 0, 0, 0);
  k.box(STONE, 12.5, 0.7, 12.5, 0, 0.7, 0);
  k.box(GRANITE, 8.5, 9.5, 8.5, 0, 1.4, 0);
  k.box(STONE, 9.3, 0.7, 9.3, 0, 10.9, 0);
  for (const [i, a] of [0, 1, 2, 3].entries()) {
    const ry = (a * Math.PI) / 2 + Math.PI / 4;
    lion(k, Math.cos(ry) * 8.3, Math.sin(ry) * 8.3, ry + Math.PI / 4 * 0 + i * 0);
  }
  k.cyl(GRANITE, 1.75, 1.45, 30, 0, 11.6, 0, 16);
  k.cyl(BRONZE, 1.45, 1.85, 3.2, 0, 41.6, 0, 16);
  k.box(BRONZE, 4.4, 0.5, 4.4, 0, 44.8, 0);
  // Nelson: a body, a head, a cocked hat, in stone
  k.cyl(GRANITE, 0.75, 0.55, 3.2, 0, 45.3, 0, 8);
  k.cyl(GRANITE, 0.4, 0.4, 0.9, 0, 48.5, 0, 8);
  k.box(BRONZE, 1.2, 0.35, 0.7, 0, 49.35, 0);
  return k.build();
}

function monument(): THREE.Group {
  const k = new Kit();
  // Wren's Doric column: a tall plinth, a fluted shaft, the balcony, and the drum and gilt urn of flames
  k.box(STONE, 12, 6, 12, 0, 0, 0);
  k.box(STONE, 8.2, 14, 8.2, 0, 6, 0);
  k.cyl(STONE, 2.9, 2.55, 31, 0, 20, 0, 14);
  k.cyl(STONE, 3.5, 3.5, 0.9, 0, 51, 0, 14);
  k.cyl(STONE, 2.3, 2.3, 4, 0, 51.9, 0, 12);
  k.cyl(STONE, 3.2, 3.2, 0.6, 0, 55.9, 0, 12);
  k.cyl(GILT, 1.7, 1.7, 2.2, 0, 56.5, 0, 12);
  k.cyl(GILT, 0.2, 1.7, 3.0, 0, 58.7, 0, 12);
  return k.build();
}

function victory(): THREE.Group {
  // the gilt Winged Victory over the white pedestal of the Victoria Memorial
  const k = new Kit();
  k.cyl(GILT, 0.9, 0.5, 4.2, 0, 0, 0, 8);
  k.add(GILT, new THREE.BoxGeometry(5.6, 4.2, 0.35), 0, 3.6, 0, 0, 0, 0.18);
  k.box(GILT, 0.7, 1.1, 0.7, 0, 4.2, 0);
  k.box(GILT, 0.35, 3.2, 0.35, 1.3, 4.0, 0);
  return k.build();
}

function eros(): THREE.Group {
  // the Shaftesbury Memorial: steps, a bronze basin and a column with the winged archer
  const k = new Kit();
  k.cyl(GRANITE, 7.5, 7.0, 0.5, 0, 0, 0, 24);
  k.cyl(GRANITE, 6.2, 5.8, 0.5, 0, 0.5, 0, 24);
  k.cyl(BRONZE, 3.2, 2.6, 1.1, 0, 1.0, 0, 16);
  k.cyl(BRONZE, 0.5, 0.35, 5.2, 0, 2.1, 0, 8);
  k.cyl(BRONZE, 1.4, 0.6, 1.0, 0, 3.0, 0, 8);
  k.cyl(BRONZE, 0.25, 0.25, 1.4, 0, 7.3, 0, 6);
  k.add(BRONZE, new THREE.BoxGeometry(1.6, 0.9, 0.12), 0, 8.4, 0, 0, 0, 0);
  return k.build();
}

/** The advertising screens of Piccadilly Circus: a dark frame with a grid of small lit panels, +Z faces out. */
function screens(): THREE.Group {
  const g = new THREE.Group();
  const frame = new THREE.Mesh(new THREE.BoxGeometry(30, 14, 0.6), lam(srgb(0.06, 0.06, 0.07), 'lm:scr-frame'));
  frame.position.set(0, 7, 0);
  g.add(frame);
  // a few brand colours over a dark base, so it reads as a lit hoarding and not a chessboard
  const cols = [srgb(0.85, 0.12, 0.15), srgb(0.15, 0.4, 0.85), srgb(0.95, 0.8, 0.2), srgb(0.9, 0.9, 0.92), srgb(0.1, 0.1, 0.14), srgb(0.1, 0.1, 0.14), srgb(0.1, 0.1, 0.14)];
  const geos: THREE.BufferGeometry[] = [];
  const colr: number[] = [];
  const NX = 20, NY = 8, W = 30 / NX, H = 14 / NY;
  for (let i = 0; i < NX; i++) {
    for (let j = 0; j < NY; j++) {
      const geo = new THREE.PlaneGeometry(W * 0.94, H * 0.94).toNonIndexed();
      geo.translate(-15 + W * (i + 0.5), H * (j + 0.5), 0.34);
      geos.push(geo);
      // blocks of colour: neighbouring cells share a hash so panels form bands
      const h = Math.abs(Math.sin(Math.floor(i / 4) * 12.9 + Math.floor(j / 2) * 78.2)) * 7;
      const c = cols[Math.floor(h) % cols.length];
      for (let v = 0; v < geo.attributes.position.count; v++) colr.push(c.r, c.g, c.b);
    }
  }
  const merged = mergeGeometries(geos)!;
  merged.setAttribute('color', new THREE.Float32BufferAttribute(colr, 3));
  g.add(new THREE.Mesh(merged, patchMaterial(new THREE.MeshBasicMaterial({ vertexColors: true, toneMapped: false }), { key: 'lm:screens' })));
  return g;
}

/** The National Gallery (OSM has it only as a tourism point): the long Portland front, the portico and the dome. +Z faces out. */
function gallery(): THREE.Group {
  const k = new Kit();
  const PORT = srgb(0.84, 0.8, 0.7), LEAD = srgb(0.42, 0.46, 0.46);
  k.box(PORT, 150, 15, 26, 0, 0, -13);
  k.box(PORT, 150, 1.4, 27.5, 0, 15, -13.2);
  for (const x of [-62, 62]) k.box(PORT, 22, 19, 26, x, 0, -13);
  for (const x of [-62, 62]) k.box(PORT, 23.5, 1.2, 27.5, x, 19, -13.2);
  // the portico: steps, eight columns, entablature and pediment
  k.box(PORT, 48, 2.2, 12, 0, 0, 5);
  for (let i = 0; i < 8; i++) k.cyl(PORT, 0.95, 0.85, 12.5, -17.5 + i * 5, 2.2, 7, 10);
  k.box(PORT, 42, 2.6, 11, 0, 14.7, 4.2);
  const tri = new THREE.Shape();
  tri.moveTo(-21, 0); tri.lineTo(21, 0); tri.lineTo(0, 4.6); tri.closePath();
  const ped = new THREE.ExtrudeGeometry(tri, { depth: 10, bevelEnabled: false });
  k.add(PORT, ped, 0, 17.3, -0.8);
  // drum and dome over the middle of the building
  k.cyl(PORT, 7.5, 7.5, 7, 0, 16.4, -16, 20);
  k.cyl(PORT, 8.2, 8.2, 0.8, 0, 23.4, -16, 20);
  k.add(LEAD, new THREE.SphereGeometry(6.8, 20, 8, 0, Math.PI * 2, 0, Math.PI / 2), 0, 24.2, -16);
  k.cyl(PORT, 0.9, 0.9, 3, 0, 31, -16, 8);
  return k.build();
}

/** 20 Fenchurch Street: a glass block that swells towards the top. */
function walkie(): THREE.Group {
  const k = new Kit();
  const GL = srgb(0.5, 0.6, 0.66), DK = srgb(0.3, 0.36, 0.42);
  const H = 160, N = 20;
  for (let i = 0; i < N; i++) {
    const t = i / (N - 1), h = H / N;
    const w = 30 + 24 * Math.pow(t, 1.4), d = 40 + 6 * t;
    k.box(i % 5 === 4 ? DK : GL, w, h * 0.98, d, 0, i * h, 0);
  }
  k.box(DK, 60, 3, 50, 0, H, 0);
  return k.build();
}

/** The Victoria Memorial: white marble steps and podium, a tall pedestal with the seated queen, the gilt Victory over all. */
function memorial(): THREE.Group {
  const k = new Kit();
  const MARBLE = srgb(0.9, 0.89, 0.85);
  k.cyl(MARBLE, 17, 16.5, 1.2, 0, 0, 0, 28);
  k.cyl(MARBLE, 14, 13.5, 1.2, 0, 1.2, 0, 28);
  k.cyl(MARBLE, 10, 9.6, 3.4, 0, 2.4, 0, 24);
  k.box(MARBLE, 7.5, 12, 7.5, 0, 5.8, 0);
  k.box(MARBLE, 8.6, 1.0, 8.6, 0, 17.8, 0);
  k.box(MARBLE, 4.6, 3.2, 4.6, 0, 18.8, 0);
  const v = victory();
  v.position.y = 22;
  const g = k.build();
  g.add(v);
  return g;
}

export function makeLondonLandmark(kind: string): THREE.Group | null {
  switch (kind) {
    case 'nelson': return nelson();
    case 'monument': return monument();
    case 'victory': return victory();
    case 'memorial': return memorial();
    case 'eros': return eros();
    case 'screens': return screens();
    case 'gallery': return gallery();
    case 'walkie': return walkie();
    default: return null;
  }
}
