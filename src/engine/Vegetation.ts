// Forest polygons from OSM → rasterised per route chunk → instanced spruce/beech trees
// with two LODs, bucketed spatially for culling.

import * as THREE from 'three';
import { lite } from './lite.ts';
import type { OsmWorld, Polygon } from '../geo/osm.ts';
import type { Route, RouteIndex } from '../geo/route.ts';
import { patchMaterial } from './atmosphere.ts';
import { mergeColored } from './Road.ts';
import { broadleafGeometry, figGeometry, gumGeometry, lightFoliage, norfolkPineGeometry, parkTreeGeometry, pineGeometry, preserveCoverage, spruceGeometry, treeAtlas, treeAtlasReady } from './treeModels.ts';
import { ALPINE, type Biome } from './biome.ts';
import { impostorGeometry, renderImpostorAtlas } from './impostors.ts';
import { londonExtraTrees, londonGeometries, londonKind, londonOnWater, londonTint } from './londonTrees.ts';
import { broadleafTint, coniferTint, dayOfYear, evergreenBroadTint, nyPeakTint, parkTint, pineTint, sydneyTint } from './season.ts';
import { almondGeometry, beachPalmSpots, lagoonPalmSpots, coconutPalmGeometry, forestGeometry, imperialPalmGeometry, rioSpecies, rioTint, sandMask } from './rioTrees.ts';
import { banffGeometries, banffGround, placeBanffTree } from './banffTrees.ts';
import { heroBanffFull, heroBanffMid } from './heroBanff.ts';
import { sydneyGround, sydneySpecies, type SydneyGround } from './sydneyTrees.ts';
import { pointAt } from '../geo/route.ts';
import type { BakedTrees } from '../geo/trees.ts';
import { heroPine, pineGlow } from './heroPine.ts';
import { leafShrubGeometry } from './southGround.ts';
import { sydneyHero, type SydneyHeroKind } from './sydneyHero.ts';
import { heroRio, swayFronds } from './heroRio.ts';
import { londonHeroModels, londonLeaves } from './heroLondon.ts';
import { HeroTrees, heroBeech, heroPark, heroSpruce, heroZone, SPRUCE_HABITS, leafDepthMaterial, leafMaterial } from './heroTrees.ts';
import { leafFall } from './leafFall.ts';
import { WorldGroup } from './dispose.ts';
import { freeze } from './batch.ts';

const BUCKET = 250;
const NEAR = 230;
const FAR = 6000;
/** Buckets along a side of a tile: distant trees are drawn a tile at a time. */
const TILE = 4;

interface Edges {
  e: Float32Array; // x0,z0,x1,z1 …
  bbox: [number, number, number, number];
  kind: number; // 1 needle, 2 broad, 3 mixed, 0 = exclusion
}

function edgesOf(p: Polygon, kind: number): Edges {
  const rings = [p.outer, ...p.holes];
  let count = 0;
  for (const r of rings) count += r.length / 2;
  const e = new Float32Array(count * 4);
  let k = 0;
  for (const r of rings) {
    const n = r.length / 2;
    for (let i = 0; i < n; i++) {
      const j = (i + 1) % n;
      e[k++] = r[i * 2];
      e[k++] = r[i * 2 + 1];
      e[k++] = r[j * 2];
      e[k++] = r[j * 2 + 1];
    }
  }
  return { e, bbox: p.bbox, kind };
}

function fillPolygon(
  mask: Uint8Array, W: number, H: number, gx: number, gz: number, cell: number, poly: Edges,
) {
  const [bx0, bz0, bx1, bz1] = poly.bbox;
  const r0 = Math.max(0, Math.floor((bz0 - gz) / cell));
  const r1 = Math.min(H - 1, Math.ceil((bz1 - gz) / cell));
  if (r0 > r1 || bx1 < gx || bx0 > gx + W * cell) return;
  const xs: number[] = [];
  const e = poly.e;
  for (let r = r0; r <= r1; r++) {
    const zc = gz + (r + 0.5) * cell;
    xs.length = 0;
    for (let k = 0; k < e.length; k += 4) {
      const z0 = e[k + 1];
      const z1 = e[k + 3];
      if ((z0 <= zc && z1 > zc) || (z1 <= zc && z0 > zc)) {
        xs.push(e[k] + ((zc - z0) * (e[k + 2] - e[k])) / (z1 - z0));
      }
    }
    if (xs.length < 2) continue;
    xs.sort((a, b) => a - b);
    for (let s = 0; s + 1 < xs.length; s += 2) {
      const c0 = Math.max(0, Math.ceil((xs[s] - gx) / cell - 0.5));
      const c1 = Math.min(W - 1, Math.floor((xs[s + 1] - gx) / cell - 0.5));
      for (let c = c0; c <= c1; c++) mask[r * W + c] = poly.kind;
    }
  }
}

function hash2(x: number, y: number): number {
  let h = Math.imul(x | 0, 374761393) + Math.imul(y | 0, 668265263);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

function coniferGeometry(lod: 0 | 1): THREE.BufferGeometry {
  // neutral: species/season colour comes from the instance tint, matching the near cards
  const green = new THREE.Color(0.3, 0.32, 0.29);
  const dark = new THREE.Color(0.24, 0.26, 0.23);
  const bark = new THREE.Color(0.24, 0.17, 0.12);
  if (lod === 1) {
    return softenNormals(mergeColored([[new THREE.ConeGeometry(0.21, 0.8, 6, 1).translate(0, 0.58, 0), green]]));
  }
  const seg = 8;
  const tiers: [number, number, number][] = [
    [0.17, 0.42, 0.1],
    [0.14, 0.38, 0.32],
    [0.1, 0.34, 0.54],
    [0.06, 0.26, 0.76],
  ];
  const parts: [THREE.BufferGeometry, THREE.Color][] = [
    [new THREE.CylinderGeometry(0.005, 0.01, 0.3, 5, 1, true).translate(0, 0.15, 0), bark],
  ];
  tiers.forEach(([r, h, base], i) =>
    parts.push([new THREE.ConeGeometry(r, h, seg, 1, true).translate(0, base + h / 2, 0), i % 2 ? dark : green]),
  );
  return softenNormals(mergeColored(parts));
}

function broadGeometry(lod: 0 | 1): THREE.BufferGeometry {
  const leaf = new THREE.Color(0.36, 0.37, 0.33);
  const leaf2 = new THREE.Color(0.3, 0.31, 0.28);
  const bark = new THREE.Color(0.3, 0.28, 0.25);
  if (lod === 1) {
    return softenNormals(
      mergeColored([[new THREE.IcosahedronGeometry(0.3, 0).scale(1, 0.85, 1).translate(0, 0.62, 0), leaf]]),
    );
  }
  const blob = (r: number, x: number, y: number, z: number, seed: number) => {
    const g = new THREE.IcosahedronGeometry(r, 2);
    const p = g.getAttribute('position');
    const n = g.getAttribute('normal');
    const v = new THREE.Vector3();
    for (let i = 0; i < p.count; i++) {
      v.set(p.getX(i), p.getY(i), p.getZ(i));
      // low-frequency lumps keyed on direction so shared corners stay welded
      const lump = Math.sin(v.x * 31 + seed) * Math.sin(v.y * 27 + seed * 2) * Math.sin(v.z * 29 - seed);
      const s = 1 + lump * 0.12;
      n.setXYZ(i, v.x / r, v.y / r, v.z / r);
      p.setXYZ(i, v.x * s, v.y * s * 0.9, v.z * s);
    }
    return g.translate(x, y, z);
  };
  return softenNormals(
    mergeColored([
      [new THREE.CylinderGeometry(0.007, 0.013, 0.56, 5, 1, true).translate(0, 0.28, 0), bark],
      [blob(0.26, 0, 0.62, 0, 1), leaf],
      [blob(0.18, 0.12, 0.78, 0.05, 2), leaf2],
      [blob(0.17, -0.1, 0.72, -0.08, 3), leaf],
    ]),
  );
}

/** Tilt normals upward so foliage reads soft instead of faceted. */
function softenNormals(g: THREE.BufferGeometry): THREE.BufferGeometry {
  const n = g.getAttribute('normal');
  const v = new THREE.Vector3();
  for (let i = 0; i < n.count; i++) {
    v.set(n.getX(i), n.getY(i) + 0.7, n.getZ(i)).normalize();
    n.setXYZ(i, v.x, v.y, v.z);
  }
  return g;
}

interface Bucket {
  cx: number;
  cz: number;
  near: THREE.InstancedMesh[];
  far: THREE.InstancedMesh[];
}

/** The distant trees of a block of buckets in one mesh per species, for while all of them are far. */
interface Tile {
  buckets: Bucket[];
  far: THREE.InstancedMesh[];
}

export interface VegetationOptions {
  corridor: number;
  spacing: number;
  roadHalfWidth: number;
  heightAt: (x: number, z: number) => number;
  /** The DEM before road cuts and fills; trees whose ground the road works moved are left out. */
  rawHeightAt?: (x: number, z: number) => number;
  /** Real trees from a canopy height model; replaces OSM forest polygons when present. */
  baked?: BakedTrees | null;
  /** Day of year for foliage colour (defaults to today). */
  day?: number;
  /** Needed to render the distant-tree impostors. */
  renderer?: THREE.WebGLRenderer;
  /** Autumn litter on the route, interleaved left/right at each sample. */
  leafEdges?: Float32Array;
  biome?: Biome;
}

// near-LOD variants: forest-grown (high crown base) and open/edge-grown (foliage to the ground)
// Sydney and Central Park each use two additional silhouettes.
const LARCH_LIFT = new THREE.Color(2.6, 2.0, 0.9);

type Kind = 'spruceF' | 'spruceO' | 'beechF' | 'beechO' | 'extraA' | 'extraB';
const KINDS: Kind[] = ['spruceF', 'spruceO', 'beechF', 'beechO', 'extraA', 'extraB'];
const STRIDE = 9; // x, y, z, width, height, rot, r, g, b

/** heroPines: the pine slots, the two extra ones taking half of each so four crown shapes stand about. */
const PINE_KINDS: Kind[] = ['spruceF', 'spruceO', 'extraA', 'extraB'];
const PINE_SHAPES: [number, boolean][] = [[1, false], [5, true], [12, false], [23, true]];
const PINE_PALE = new THREE.Color(1.3, 1.27, 1.45);
/** biome.sydneyHero: the slots with a full model (Norfolk pine, fig, spotted gum, angophora; see sydneyTint's slots). */
const SYD_KINDS: Kind[] = ['spruceF', 'spruceO', 'beechF', 'extraA'];
const SYD_SHAPES: [SydneyHeroKind, number[], number][] = [['norfolk', [3, 8], 0.45], ['fig', [5], 0.7], ['gum', [2, 7], 0.84], ['angophora', [4], 0.8]];
const coastShrub = () => {
  const g = leafShrubGeometry(9).scale(0.55, 0.95, 0.55);
  const c = g.attributes.color as THREE.BufferAttribute;
  for (let i = 0; i < c.count; i++) c.setXYZ(i, c.getX(i) * 2.1, c.getY(i) * 2.0, c.getZ(i) * 1.85);
  return g;
};
const sydneyModels = (full: boolean) => SYD_SHAPES.map(([kind, seeds]) => seeds.map((s) => sydneyHero(kind, s, full)));
const pineLight = new THREE.Color();

/** Central Park's six crowns in slot order (KINDS): plane, elm, two oaks, a second elm and plane. */
const parkModels = (full: boolean): Record<Kind, THREE.BufferGeometry> => ({
  spruceF: heroPark('plane', 7, full), spruceO: heroPark('elm', 11, full), beechF: heroPark('oak', 3, full), beechO: heroPark('oak', 19, full),
  extraA: heroPark('elm', 29, full), extraB: heroPark('plane', 41, full),
});

export class Vegetation extends WorldGroup {
  private buckets: Bucket[] = [];
  private tiles: Tile[] = [];
  /** Distant trees stay transparent until their texture has been rendered. */
  readonly ready: Promise<void> = Promise.resolve();
  private nearDistance = NEAR;
  private drifting: number[] = [];
  private hero: HeroTrees | null = null;

  private leafEdge(route: Route, opts: VegetationOptions, i: number, x: number, y: number, z: number, height: number) {
    if (!opts.leafEdges || i < 0 || i >= route.n || height < 4) return;
    const dx = x - route.x[i], dz = z - route.z[i];
    const weight = 1 - THREE.MathUtils.smoothstep(Math.hypot(dx, dz), 7, Math.min(20, 10 + height * 0.6));
    if (weight <= 0) return;
    const side = dx * Math.cos(route.heading[i]) + dz * Math.sin(route.heading[i]) > 0 ? 1 : 0;
    for (let j = Math.max(0, i - 3); j <= Math.min(route.n - 1, i + 3); j++) {
      const k = j * 2 + side;
      opts.leafEdges[k] = Math.max(opts.leafEdges[k], weight * (1 - Math.abs(i - j) / 4));
    }
    if (hash2(x * 10, z * 10) < weight * 0.55) this.drifting.push(x, y, z, Math.min(11, height * 0.59));
  }
  count = 0;

  constructor(route: Route, index: RouteIndex, osm: OsmWorld, o: VegetationOptions) {
    super();
    const day = o.day ?? dayOfYear();
    const blockers = [
      ...osm.water.map((p) => edgesOf(p, 0)),
      ...osm.buildings.map((b) => edgesOf({ outer: b.ring, holes: [], bbox: ringBox(b.ring) }, 0)),
    ];
    const lists = new Map<string, Record<Kind, number[]>>();
    const tint = new THREE.Color();
    const variety = !!o.biome?.spruceVariety && !!o.biome.heroTrees;
    const add = (kind: Kind, x: number, y: number, z: number, w: number, h: number, rot: number, c: THREE.Color) => {
      if (variety && (kind === 'spruceF' || kind === 'spruceO')) {
        // the two further habits live in the spare kinds; each tree also stands a little narrower or broader
        if (hash2(x * 3.1, z * 2.7) < 0.45) kind = kind === 'spruceF' ? 'extraA' : 'extraB';
        w *= 0.82 + 0.38 * hash2(x * 1.7, z * 4.3);
      } else if (o.biome?.heroPines && (kind === 'spruceF' || kind === 'spruceO')) {
        // an umbrella pine is rarely as narrow as a spruce
        w = Math.max(w, h * 0.55);
        // Aleppo needles are a light grey-green, paler than the old cards' tint
        c = pineLight.copy(c).multiply(PINE_PALE);
        if ((rot * 7.13) % 1 > 0.5) kind = kind === 'spruceF' ? 'extraA' : 'extraB';
      }
      const key = `${Math.floor(x / BUCKET)},${Math.floor(z / BUCKET)}`;
      let l = lists.get(key);
      if (!l) lists.set(key, (l = { spruceF: [], spruceO: [], beechF: [], beechO: [], extraA: [], extraB: [] }));
      l[kind].push(x, y, z, w, h, rot, c.r, c.g, c.b);
    };

    if (o.baked) this.placeBaked(route, index, osm, o, blockers, add, day, tint);
    else this.placeFromOsm(route, index, osm, o, blockers, add, day, tint);

    if (this.drifting.length) {
      this.add(leafFall(this.drifting));
      this.drifting = [];
    }
    const biome = o.biome ?? ALPINE;
    // Alpine: spruce + beech; Mediterranean: Aleppo pine + holm oak / wild olive
    // Park: the conifer slots carry plane (F) and elm (O), the broadleaf slots two oaks
    // Sydney: Norfolk pine (F) and Moreton Bay fig (O) in the conifer slots, a tall gum (F) and a leafy street tree (O),
    // then an angophora (A) and a coastal banksia (B)
    const park = biome.buildings === 'manhattan';
    const show = !!biome.heroTrees;
    const pines = !!biome.heroPines;
    const syd = !!biome.sydneyHero;
    if (show || pines || syd) this.nearDistance = 120;
    // The full trees now cost more. Switch distant blocks to the six baked silhouettes earlier.
    if (biome.parkTrees && !show) this.nearDistance = 165;
    const rioHero = show && biome.rioTrees ? heroRio() : null;
    // Rio: coconut palm (F) and imperial palm (O), tropical almond (F) and ficus street tree (O), forest dome (A), fig (B)
    const near4: Record<'spruceF' | 'spruceO' | 'beechF' | 'beechO', THREE.BufferGeometry> & Partial<Record<Kind, THREE.BufferGeometry>> = biome.rioTrees
      ? rioHero?.mid ?? {
        spruceF: coconutPalmGeometry(3),
        spruceO: imperialPalmGeometry(5),
        beechF: almondGeometry(2),
        beechO: broadleafGeometry(9, 0.3, 1.1),
        extraA: forestGeometry(6),
        extraB: figGeometry(5),
      }
      : biome.banffTrees
      ? show ? heroBanffMid() : banffGeometries()
      : biome.sydneyTrees
      ? {
        spruceF: norfolkPineGeometry(3),
        spruceO: figGeometry(5),
        beechF: gumGeometry('tall', 2),
        beechO: broadleafGeometry(9, 0.3, 1.1),
        extraA: gumGeometry('spread', 4),
        extraB: gumGeometry('coastal', 6),
      }
      : biome.londonTrees
      ? show ? londonHeroModels(false) : londonGeometries()
      : biome.parkTrees && show
      ? parkModels(false)
      : biome.parkTrees
      ? {
        spruceF: parkTreeGeometry('plane', 7, 1, true),
        spruceO: parkTreeGeometry('elm', 11, 1, true),
        beechF: parkTreeGeometry('oak', 3, 1, true),
        beechO: parkTreeGeometry('oak', 19, 1.1, true),
      }
      : biome.conifer === 'pine'
        ? {
          spruceF: pineGeometry(1, 0.7, 0.85),
          spruceO: pineGeometry(5, 0.52, 1.05),
          beechF: broadleafGeometry(2, 0.34, 1.0),
          beechO: broadleafGeometry(9, 0.24, 1.2),
        }
        : show
        ? {
          spruceF: heroSpruce(1, 0.36, false),
          spruceO: heroSpruce(5, 0.07, false),
          beechF: heroBeech(2, 0.42, 0.95, false),
          beechO: heroBeech(9, 0.2, 1.1, false),
        }
        : {
          spruceF: spruceGeometry(1, 0.36),
          spruceO: spruceGeometry(5, 0.07),
          beechF: broadleafGeometry(2, 0.44, 0.9),
          beechO: broadleafGeometry(9, 0.22, 1.2),
        };
    const near: Record<Kind, THREE.BufferGeometry> = { extraA: near4.beechF, extraB: near4.beechF, ...near4 };
    const H = SPRUCE_HABITS;
    if (variety) {
      near.spruceF = heroSpruce(1, 0.36, false, H.slim);
      near.spruceO = heroSpruce(5, 0.07, false, H.broad);
      near.extraA = heroSpruce(31, 0.48, false, H.forked);
      near.extraB = heroSpruce(43, 0.2, false, H.broken);
    }
    if (pines) PINE_KINDS.forEach((k, i) => (near[k] = heroPine(...PINE_SHAPES[i], false)));
    // distant trees: impostor cards rendered from the near models (fallback: simple solids)
    if (biome.parkTrees && !biome.londonTrees && !show) {
      near.extraA = parkTreeGeometry('elm', 29, 1, true);
      near.extraB = parkTreeGeometry('plane', 41, 1, true);
    }
    if (syd) {
      const mid = sydneyModels(false);
      SYD_KINDS.forEach((k, i) => (near[k] = mid[i][0]));
      // banksia, westringia, tea-tree: a leafy dome to the ground instead of a dark ball on a stem
      near.extraB = coastShrub();
    }
    const six = biome.parkTrees || biome.rioTrees || biome.sydneyTrees || biome.banffTrees || biome.londonTrees || pines || variety;
    const cells = six ? 6 : 4;
    const far: Record<Kind, THREE.BufferGeometry> = o.renderer
      ? {
        spruceF: impostorGeometry(0, cells, pines ? 0.84 : syd ? 0.45 : undefined),
        spruceO: impostorGeometry(1, cells, pines ? 0.84 : syd ? 0.7 : undefined),
        beechF: impostorGeometry(2, cells, syd ? 0.84 : undefined),
        beechO: impostorGeometry(3, cells),
        extraA: impostorGeometry(4, cells, pines ? 0.84 : syd ? 0.8 : undefined),
        extraB: impostorGeometry(5, cells, pines ? 0.84 : undefined),
      }
      : { spruceF: coniferGeometry(1), spruceO: coniferGeometry(1), beechF: broadGeometry(1), beechO: broadGeometry(1), extraA: broadGeometry(1), extraB: broadGeometry(1) };
    const atlas = treeAtlas(biome.atlas);
    const nearMat = show ? leafMaterial(atlas, 'outside', 'mid', true, !!biome.parkTrees) : preserveCoverage(
      patchMaterial(new THREE.MeshLambertMaterial({ map: atlas, alphaTest: 0.5, side: THREE.DoubleSide, vertexColors: true }), {
        key: `treecard2:${biome.id}${park ? ':ny' : biome.parkTrees ? ':park' : ''}`,
        wind: true,
      }),
      2048,
      biome.conifer === 'pine' ? 0.15 : 0.3,
    );
    if (!show) lightFoliage(nearMat, !!biome.parkTrees);
    // the full trees near the camera; the simpler ones make room for them (heroTrees.ts)
    const full = rioHero ? rioHero.full : show
      ? biome.banffTrees ? heroBanffFull() : biome.parkTrees ? Object.values(biome.londonTrees ? londonHeroModels(true) : parkModels(true)).map((g) => [g]) : [
        [heroSpruce(1, 0.36, true), heroSpruce(21, 0.42, true)], [heroSpruce(5, 0.07, true), heroSpruce(25, 0.12, true)],
        [heroBeech(2, 0.42, 0.95, true), heroBeech(22, 0.36, 1, true)], [heroBeech(9, 0.2, 1.1, true), heroBeech(29, 0.26, 1, true)],
      ]
      : pines ? PINE_SHAPES.map((s) => [heroPine(...s, true)]) : syd ? sydneyModels(true) : null;
    if (full && variety) {
      for (const g of [...full[0], ...full[1]]) g.dispose();
      full[0] = [heroSpruce(1, 0.36, true, H.slim), heroSpruce(21, 0.45, true, H.slim)];
      full[1] = [heroSpruce(5, 0.07, true, H.broad), heroSpruce(25, 0.16, true, H.broad)];
      full.push([heroSpruce(31, 0.48, true, H.forked)], [heroSpruce(43, 0.2, true, H.broken)]);
    }
    // the slots whose trees are swapped for a full one near the camera
    const heroKinds = pines ? PINE_KINDS : syd ? SYD_KINDS : full ? KINDS.slice(0, full.length) : [];
    if (full) {
      const all = [...lists.values()];
      this.hero = new HeroTrees(full, heroKinds.map((k) => all.map((l) => l[k])), atlas, !!biome.parkTrees, lite.on ? 34 : biome.banffTrees ? 44 : pines ? 56 : undefined, biome.banffTrees || (lite.on && heroKinds.every((k) => near[k])) ? heroKinds.map((k) => near[k]) : undefined);
      this.add(...this.hero.meshes);
      if (rioHero) {
        swayFronds(this.hero.meshes[0].material as THREE.Material);
        swayFronds(nearMat);
      }
      // one material for all the full trees
      if (biome.londonTrees) londonLeaves(this.hero.meshes[0].material as THREE.Material);
    } else heroZone.value.z = 0;
    // the middle-distance trees of the showpiece slots step aside inside the hero zone
    const midKinds = pines ? PINE_KINDS : syd ? SYD_KINDS : [];
    const pineMat = midKinds.length ? leafMaterial(atlas, 'outside', 'mid') : null;
    const pineDepth = midKinds.length ? leafDepthMaterial(atlas, 'outside') : null;
    if (midKinds.length) {
      pineGlow(pineMat!);
      pineGlow(this.hero!.meshes[0].material as THREE.Material);
    }
    if (show && biome.londonTrees) londonLeaves(nearMat);
    const blank = new THREE.DataTexture(new Uint8Array([0, 0, 0, 0]), 1, 1);
    blank.needsUpdate = true;
    const farMat = o.renderer
      ? preserveCoverage(
        patchMaterial(new THREE.MeshLambertMaterial({ map: blank, alphaTest: 0.5, side: THREE.DoubleSide }), {
          key: 'impostor',
          wind: true,
        }),
        512,
      )
      : patchMaterial(new THREE.MeshLambertMaterial({ vertexColors: true }), { key: 'tree', wind: true });
    if (o.renderer) {
      farMat.alphaToCoverage = true;
      const renderer = o.renderer;
      const far6 = [near.spruceF, near.spruceO, near.beechF, near.beechO, near.extraA, near.extraB];
      // impostors are drawn from the full trees, in KINDS order
      if (full) heroKinds.forEach((k, i) => (far6[KINDS.indexOf(k)] = full[i][0]));
      this.ready = treeAtlasReady(biome.atlas).then((tex) => {
        if (this.disposed) return;
        farMat.map = renderImpostorAtlas(renderer, far6.slice(0, full && !pines && !syd ? full.length : six ? 6 : 4), tex);
        farMat.needsUpdate = true;
        blank.dispose();
      });
    }
    const depthMat = show ? leafDepthMaterial(atlas, 'outside', !!biome.parkTrees) : new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking, map: atlas, alphaTest: 0.5 });
    const m = new THREE.Matrix4();
    const q = new THREE.Quaternion();
    const up = new THREE.Vector3(0, 1, 0);
    const pos = new THREE.Vector3();
    const scl = new THREE.Vector3();
    for (const [key, l] of lists) {
      const [bx, bz] = key.split(',').map(Number);
      const bucket: Bucket = { cx: (bx + 0.5) * BUCKET, cz: (bz + 0.5) * BUCKET, near: [], far: [] };
      for (const kind of KINDS) {
        const arr = l[kind];
        const n = arr.length / STRIDE;
        if (!n) continue;
        const matrices = new THREE.InstancedBufferAttribute(new Float32Array(n * 16), 16);
        const colors = new THREE.InstancedBufferAttribute(new Float32Array(n * 3), 3);
        for (let i = 0; i < n; i++) {
          const k = i * STRIDE;
          q.setFromAxisAngle(up, arr[k + 5]);
          m.compose(pos.set(arr[k], arr[k + 1], arr[k + 2]), q, scl.set(arr[k + 3], arr[k + 4], arr[k + 3]));
          m.toArray(matrices.array, i * 16);
          colors.array[i * 3] = arr[k + 6];
          colors.array[i * 3 + 1] = arr[k + 7];
          colors.array[i * 3 + 2] = arr[k + 8];
        }
        for (const lod of [0, 1] as const) {
          const pine = midKinds.includes(kind);
          const mesh = new THREE.InstancedMesh(lod === 0 ? near[kind] : far[kind], lod === 1 ? farMat : pine ? pineMat! : nearMat, n);
          mesh.instanceMatrix = matrices;
          mesh.instanceColor = colors;
          mesh.computeBoundingSphere();
          mesh.castShadow = lod === 0;
          if (lod === 0) mesh.customDepthMaterial = pine ? pineDepth! : depthMat;
          mesh.receiveShadow = lod === 0;
          mesh.visible = false;
          (lod === 0 ? bucket.near : bucket.far).push(mesh);
          freeze(mesh);
          this.add(mesh);
        }
        this.count += n;
      }
      this.buckets.push(bucket);
    }
    this.makeTiles();
  }

  /**
   * One mesh per bucket and species was some thousand draw calls of a few cards each. A distant tile draws the same
   * cards in one call per species; the buckets' own meshes take over where a tile comes near.
   */
  private makeTiles() {
    const blocks = new Map<string, Bucket[]>();
    for (const b of this.buckets) {
      const key = `${Math.floor(b.cx / BUCKET / TILE)},${Math.floor(b.cz / BUCKET / TILE)}`;
      const l = blocks.get(key);
      if (l) l.push(b);
      else blocks.set(key, [b]);
    }
    for (const buckets of blocks.values()) {
      if (buckets.length < 2) continue;
      const species = new Map<THREE.BufferGeometry, THREE.InstancedMesh[]>();
      for (const b of buckets) {
        for (const m of b.far) {
          const l = species.get(m.geometry);
          if (l) l.push(m);
          else species.set(m.geometry, [m]);
        }
      }
      const tile: Tile = { buckets, far: [] };
      for (const [geo, meshes] of species) {
        const n = meshes.reduce((sum, m) => sum + m.count, 0);
        const mesh = new THREE.InstancedMesh(geo, meshes[0].material as THREE.Material, n);
        let at = 0;
        for (const m of meshes) {
          mesh.instanceMatrix.array.set(m.instanceMatrix.array, at * 16);
          mesh.instanceColor ??= new THREE.InstancedBufferAttribute(new Float32Array(n * 3), 3);
          mesh.instanceColor.array.set(m.instanceColor!.array, at * 3);
          at += m.count;
        }
        mesh.computeBoundingSphere();
        mesh.visible = false;
        freeze(mesh);
        tile.far.push(mesh);
        this.add(mesh);
      }
      this.tiles.push(tile);
    }
  }

  /** Trees at their real positions and heights (canopy height model). */
  private placeBaked(
    route: Route, index: RouteIndex, osm: OsmWorld, o: VegetationOptions, blockers: Edges[],
    add: (k: Kind, x: number, y: number, z: number, w: number, h: number, rot: number, c: THREE.Color) => void,
    day: number, tint: THREE.Color,
  ) {
    const t = o.baked!;
    const hw = o.roadHalfWidth;
    // blocker mask (buildings, water, other roads) over the whole corridor at 2 m
    const [bx0, bz0, bx1, bz1] = route.bounds;
    const cell = 2;
    const x0 = bx0 - o.corridor, z0 = bz0 - o.corridor;
    const W = Math.ceil((bx1 - bx0 + 2 * o.corridor) / cell);
    const H = Math.ceil((bz1 - bz0 + 2 * o.corridor) / cell);
    const mask = new Uint8Array(W * H);
    for (const f of blockers) fillPolygon(mask, W, H, x0, z0, cell, { ...f, kind: 1 });
    for (const road of osm.roads) {
      if (road.kind === 'path' || road.kind === 'footway' || road.kind === 'track') continue;
      markRoad(mask, W, H, x0, z0, cell, road.pts, road.width / 2 + 0.8);
    }
    // Rio: the road and the beach are both ~0 m, so "sea" for the species rules is the OSM beach sand (distance to it)
    const sydney = o.biome?.sydneyTrees ? sydneyGround(route, osm, o.biome.rioTrees ? ((sand) => (x: number, z: number) => (sand(x, z) ? 0 : 5))(sandMask(route, osm, o.corridor + 100)) : o.heightAt, o.corridor + 100) : null;
    const banff = o.biome?.banffTrees ? banffGround(route, osm, o.corridor + 100) : null;
    // Check off-centre plantings at their own ground coordinates, including
    // other passes of the route and the rasterised water, roads and buildings.
    const plantingHeight = (x: number, z: number) => {
      const col = Math.floor((x - x0) / cell), row = Math.floor((z - z0) / cell);
      if (col < 0 || row < 0 || col >= W || row >= H || mask[row * W + col]) return NaN;
      if (index.nearest(x, z, hw + 2.2).index >= 0) return NaN;
      return o.heightAt(x, z);
    };
    // Sydney: tall trees already standing, so the promenade pines added below keep their distance
    const tallAt = new Map<number, number[]>();
    const falling: number[] = [];
    const tkey = (x: number, z: number) => Math.floor(x / 10) * 100003 + Math.floor(z / 10);
    for (let i = 0; i < t.n; i++) {
      let x = t.x[i];
      let z = t.z[i];
      const h = t.h[i];
      if (h < 3) continue;
      const near = index.nearest(x, z, o.corridor);
      if (near.index < 0) continue;
      // London: a trunk stands at least 1.5 m behind the kerb (the street ledge is about 1 m), not on the pavement edge
      const gap = o.biome?.londonTrees ? 4.2 : 1.6;
      if (near.turn && near.dist < hw + gap) continue;
      // tree tops over the road edge: the trunk stands beside the asphalt, the crown overhangs
      if (near.dist < hw + gap) {
        const p = pointAt(route, near.f * route.step);
        const dx = x - p.x, dz = z - p.z;
        const d = Math.hypot(dx, dz) || 1;
        x = p.x + (dx / d) * (hw + gap + (i % 3) * 0.4);
        z = p.z + (dz / d) * (hw + gap + (i % 3) * 0.4);
      }
      const mx = Math.floor((x - x0) / cell), mz = Math.floor((z - z0) / cell);
      if (mx >= 0 && mz >= 0 && mx < W && mz < H && mask[mz * W + mx]) continue;
      const y = o.heightAt(x, z);
      if (!Number.isFinite(y)) continue;
      // a cut took the tree's ground away, or a fill buried it: it hung in the air above the slope
      const raw = o.rawHeightAt?.(x, z) ?? y;
      if (Math.abs(raw - y) > 1.5) continue;
      const r1 = hash2(i, 17), r2 = hash2(i, 29);
      if (sydney && o.biome?.rioTrees) {
        const sd = sydney.seaDist(x, z);
        // the canopy model puts "trees" on ships and buoys: their impostor cards hung over the sea
        if (sd > 0 && sd < 250 && (o.rawHeightAt?.(x, z) ?? y) < 1) continue;
        const sp = rioSpecies(sd, sydney.inPark(x, z), y, h, r1, hash2(i, 53));
        rioTint(sp, r2, hash2(i, 61), tint);
        if (h >= 8) {
          const k = tkey(x, z), l = tallAt.get(k);
          if (l) l.push(x, z);
          else tallAt.set(k, [x, z]);
        }
        const cr = t.crown[i];
        const jitter = 0.88 + hash2(i, 41) * 0.26;
        const rot = r1 * 6.283;
        if (sp === 'coconut') { const ph = Math.min(Math.max(h, 8), 14); add('spruceF', x, y - 0.2, z, ph * jitter, ph, rot, tint); }
        else if (sp === 'imperial') { const ph = Math.min(Math.max(h, 14), 26); add('spruceO', x, y - 0.2, z, ph * jitter, ph, rot, tint); }
        else if (sp === 'almond') add('beechF', x, y - 0.3, z, Math.min(Math.max(cr, h * 0.32), h * 0.55) / 0.4 * jitter, Math.min(h, 15), rot, tint);
        else if (sp === 'street') add('beechO', x, y - 0.3, z, Math.min(Math.max(cr, h * 0.3), h * 0.55) / 0.33 * jitter, Math.min(h, 16), rot, tint);
        else if (sp === 'fig') add('extraB', x, y - 0.3, z, Math.min(Math.max(cr, h * 0.4, 4), 15) / 0.36 * jitter, Math.min(h, 22) * (0.8 + hash2(i, 43) * 0.3), rot, tint);
        else {
          add('extraA', x, y - 0.4, z, Math.min(Math.max(cr * 1.15, h * 0.34), h * 0.62) / 0.36 * jitter, h * (0.92 + hash2(i, 43) * 0.2), rot, tint);
          // the canopy raster is sparse on the steep slopes: two more crowns beside each one close the forest
          for (let m = 1; m <= 2; m++) {
            const a = hash2(i, 70 + m) * 6.283, d = Math.max(cr, h * 0.3) * (0.9 + hash2(i, 80 + m) * 0.6);
            const fx = x + Math.cos(a) * d, fz = z + Math.sin(a) * d;
            const fy = o.heightAt(fx, fz);
            if (!Number.isFinite(fy) || Math.abs(fy - y) > 4 || index.nearest(fx, fz, 60).dist < hw + 3) continue;
            const fmx = Math.floor((fx - x0) / cell), fmz = Math.floor((fz - z0) / cell);
            if (fmx < 0 || fmz < 0 || fmx >= W || fmz >= H || mask[fmz * W + fmx]) continue;
            add('extraA', fx, fy - 0.4, fz, Math.min(Math.max(cr * 1.1, h * 0.3), h * 0.55) / 0.36 * (0.85 + hash2(i, 90 + m) * 0.3), h * (0.75 + hash2(i, 95 + m) * 0.3), hash2(i, 99 + m) * 6.283, tint);
          }
        }
        continue;
      }
      if (sydney) {
        const sp = sydneySpecies(sydney.seaDist(x, z), sydney.inPark(x, z), h, r1, hash2(i, 53));
        sydneyTint(sp, r2, tint, hash2(i, 61));
        if (h >= 8) {
          const k = tkey(x, z), l = tallAt.get(k);
          if (l) l.push(x, z);
          else tallAt.set(k, [x, z]);
        }
        const cr = t.crown[i];
        // crown radius in the model: pine 0.16, fig 0.47, tall gum 0.3, street tree 0.33, angophora 0.46, coastal 0.36
        // (see treeModels.ts); width and height vary on their own so no two verge trees are the same puff
        const jitter = 0.85 + hash2(i, 41) * 0.3;
        const tall = 0.8 + hash2(i, 43) * 0.4;
        if (sp === 'pine') add('spruceF', x, y - 0.3, z, Math.min(Math.max(h * 0.2, 3.2), 7) / 0.16 * jitter, h, r1 * 6.283, tint);
        else if (sp === 'fig') add('spruceO', x, y - 0.3, z, Math.min(Math.max(cr, h * 0.4, 5), 16) / 0.47 * jitter, Math.min(h, 24), r1 * 6.283, tint);
        else if (sp === 'gum') add('beechF', x, y - 0.3, z, Math.min(Math.max(cr, h * 0.22), h * 0.5) / 0.3 * jitter, h * tall, r2 * 6.283, tint);
        else if (sp === 'angophora') add('extraA', x, y - 0.3, z, Math.min(Math.max(cr, h * 0.4), h * 0.75) / 0.46 * jitter, h * (0.75 + hash2(i, 47) * 0.3), r2 * 6.283, tint);
        else if (sp === 'coastal') add('extraB', x, y - 0.3, z, Math.min(Math.max(cr, h * 0.35), h * 0.8) / 0.36 * (0.8 + hash2(i, 49) * 0.6), h * (0.7 + hash2(i, 43) * 0.5), r2 * 6.283, tint);
        else add('beechO', x, y - 0.3, z, Math.min(Math.max(cr, h * 0.3), h * 0.55) / 0.33 * jitter, Math.min(h, 16) * tall, r2 * 6.283, tint);
        continue;
      }
      if (banff) {
        placeBanffTree(banff, add, tint, plantingHeight, {
          i, x, y, z, h, cr: t.crown[i], kind: t.kind[i], edge: t.open[i] === 1 || near.dist < hw + 14, dist: near.dist - hw, s: near.f * route.step,
        });
        continue;
      }
      const park = o.biome?.parkTrees === true;
      // up at the tree line no beech grows: what the bake took for broadleaf there is larch (biome.larch)
      const lc = o.biome?.larch;
      const high = !!lc && t.kind[i] !== 1 && y > lc.above + 100 + r1 * 100;
      const conifer = (t.kind[i] === 1 || high) && !park;
      // forest edges along the road keep their lower branches, like open-grown trees
      // park trees stand apart on lawns: every one grows the wide, low crown of an open-grown tree
      const edge = t.open[i] === 1 || near.dist < hw + 14 || o.biome?.lawn === true;
      const cr = t.crown[i];
      const med = o.biome?.evergreen === true;
      if (conifer) {
        // denser towards the tree line, from a broad band so no contour shows
        const larch = high || !med && (lc ? r2 < 0.1 + (lc.share - 0.1) * THREE.MathUtils.smoothstep(y + (r1 - 0.5) * 120, lc.above - 150, lc.above + 150) : r2 < 0.1) && y > 800;
        if (med) pineTint(r1, tint);
        else coniferTint(day, y, r1, larch, tint);
        // the needle texture is a dark spruce green: a larch turned gold has to be lifted well past it
        if (lc && larch) tint.multiply(LARCH_LIFT);
        // pines: crowns as wide as the canopy model says (open, umbrella-like)
        let w = med ? Math.min(Math.max(cr / 0.3, h * 0.45), h * 1.1) : Math.min(Math.max(cr / 0.24, h * 0.42), h * 0.95);
        // beside the lane a spruce is trimmed up: boughs to the ground hung across the road
        const lane = o.biome?.heroTrees === true && near.dist - hw < Math.max(3.2, w * 0.2);
        if (lane) w = Math.min(w, h * 0.5);
        add(edge && !lane ? 'spruceO' : 'spruceF', x, y - 0.4, z, w, h * (larch ? 0.92 : 1), r1 * 6.283, tint);
      } else {
        // park: ~35 % elm, 30 % plane, 35 % oak/maple; trees by the drive lean to elm and plane
        let sp: 'elm' | 'plane' | 'oak' | null = null;
        if (park) {
          const q = hash2(i, 53);
          const side = near.dist < hw + 14;
          sp = q < (side ? 0.42 : 0.3) ? 'elm' : q < (side ? 0.8 : 0.6) ? 'plane' : 'oak';
          // London: planes first, then limes (the elm model), chestnuts and oaks
          if (o.biome?.londonTrees) sp = q < (side ? 0.6 : 0.4) ? 'plane' : q < (side ? 0.78 : 0.6) ? 'elm' : 'oak';
        }
        if (sp && o.biome?.londonTrees) londonTint(sp === 'elm' ? 'lime' : sp, day, y, r1, tint);
        else if (sp) parkTint(sp, day, y, r1, tint);
        else if (med) evergreenBroadTint(r1, tint);
        else broadleafTint(day, y, r1, tint);
        // irregular crowns: some taller and narrower, some squat
        // park elms, planes and oaks spread nearly as wide as they are tall and meet over the drive
        const lo = o.biome?.lawn ? 0.66 : 0.5;
        // park models are built narrower than their instance width so far impostors keep the whole crown
        let w = Math.min(Math.max(cr / 0.3, h * lo), h * 1.25) * (0.8 + hash2(i, 41) * 0.4) * (park ? (o.biome?.avenueTrees ? 1.0 : 1.3) : 1);
        let ht = h;
        let kind: Kind = sp === 'elm' ? 'spruceO' : sp === 'plane' ? 'spruceF' : sp ? (r1 < 0.5 ? 'beechF' : 'beechO') : edge ? 'beechO' : 'beechF';
        if (sp && o.biome?.londonTrees) {
          // six crowns, and every tree its own height, width and lean; the cap keeps a bole under half a metre thick
          kind = londonKind(sp, hash2(i, 59));
          ht = h * (0.82 + hash2(i, 47) * 0.36);
          w = Math.min(w * (0.76 + hash2(i, 49) * 0.48), 30);
          // open-grown London crowns are about as broad as tall; narrower ones read as balls on stalks
          if (o.biome.heroTrees) w = Math.min(Math.max(w, ht * 0.82), 30);
        }
        const ny = o.biome?.buildings === 'manhattan';
        const alt = park && !o.biome?.londonTrees && hash2(i, 107) < 0.5;
        const model = alt && sp === 'elm' ? 'extraA' : alt && sp === 'plane' ? 'extraB' : kind;
        if (!ny) {
          this.leafEdge(route, o, near.index, x, y, z, h);
          if (park && !o.biome?.londonTrees) tint.multiplyScalar(1.19);
        }
        if (ny && o.biome?.heroTrees) {
          // peak foliage, one tint for the near tree and its impostor
          nyPeakTint(sp!, hash2(i, 133), hash2(i, 41), tint);
          if (near.dist < 17 && h > 6 && hash2(i, 157) < 0.65) falling.push(x, y, z, Math.min(11, h * 0.55));
          // the elms along the drive reach out until their crowns meet
          if (sp === 'elm' && near.dist < hw + 12) w *= 1.14;
        } else if (ny) {
          // A mix of still-green trees and earlier scarlet maples among the amber canopy.
          if (day >= 280 && near.dist < 17 && h > 6 && hash2(i, 157) < 0.65) {
            falling.push(x, y, z, Math.min(11, h * 0.55));
          }
          const phase = hash2(i, 133);
          const autumn = THREE.MathUtils.smoothstep(day, 286, 322);
          if (phase < 0.23) tint.lerp(new THREE.Color(0.37, 0.53, 0.155), autumn * 0.79);
          else if (phase > 0.8) tint.lerp(new THREE.Color(1.49, 0.215, 0.065), autumn * 0.84);
          else tint.multiplyScalar(1.27);
        }
        add(model, x, y - 0.3, z, w * (ny ? 1.17 : 1), ht, r2 * 6.283, tint);
      }
    }

    if (falling.length) this.add(leafFall(falling));
    if (banff) {
      // Keep trunks clear of the pedestrian paths, including long straight
      // segments with only two mapped vertices.
      for (const road of osm.roads) {
        if (road.kind === 'footway' || road.kind === 'pedestrian') {
          markRoad(mask, W, H, x0, z0, cell, road.pts, 1.4);
        }
      }
      // Small, well-spaced aspens frame the avenue, leaving the view towards
      // Cascade open. Trees fit between buildings and the mapped traffic lanes.
      for (let i = 3; i * route.step < 1060 && i < route.n; i += Math.ceil(24 / route.step)) {
        const h = route.heading[i];
        for (const side of [-1, 1]) {
          const seed = i * 7 + side;
          const d = (hw + 3.2 + hash2(seed, 17) * 0.9) * side;
          const x = route.x[i] + Math.cos(h) * d, z = route.z[i] + Math.sin(h) * d;
          const y = plantingHeight(x, z);
          if (!Number.isFinite(y) || Math.abs(y - route.ele[i]) > 0.75) continue;
          const size = 6.2 + 3.2 * hash2(seed, 19);
          tint.setRGB(1.65 + 0.44 * hash2(seed, 21), 1.15 + 0.55 * hash2(seed, 22), 0.17);
          add('beechO', x, y - 0.25, z, size * 0.95, size, hash2(seed, 27) * 6.28, tint);
        }
      }
    }
    if (o.biome?.londonTrees) {
      for (const sp of londonExtraTrees(route, index, osm, t, hw, o.corridor)) {
        const mx = Math.floor((sp.x - x0) / cell), mz = Math.floor((sp.z - z0) / cell);
        if (mx < 0 || mz < 0 || mx >= W || mz >= H || mask[mz * W + mx]) continue;
        const y = o.heightAt(sp.x, sp.z);
        if (!Number.isFinite(y)) continue;
        const raw = o.rawHeightAt?.(sp.x, sp.z) ?? y;
        if (Math.abs(raw - y) > 1.5) continue;
        const r1 = hash2(sp.seed, 17), r2 = hash2(sp.seed, 29), q = hash2(sp.seed, 53);
        // rows are planes; a mapped street tree is a plane, lime or chestnut
        const kind: Kind = sp.row && o.biome?.heroTrees ? 'spruceF' : londonKind(sp.row || q < 0.4 ? 'plane' : q < 0.7 ? 'elm' : 'oak', hash2(sp.seed, 59));
        londonTint(kind === 'spruceF' || kind === 'extraA' ? 'plane' : kind === 'spruceO' || kind === 'extraB' ? 'lime' : 'oak', day, y, r1, tint);
        const ht = sp.h * (0.84 + hash2(sp.seed, 47) * 0.32);
        add(kind, sp.x, y - 0.3, sp.z, Math.min(sp.h * (o.biome?.heroTrees ? (sp.row ? 0.82 : 0.9) : sp.row ? 0.62 : 0.72) * (0.8 + r2 * 0.4), 28), ht, r2 * 6.283, tint);
      }
    }
    if (sydney && o.biome?.rioTrees) {
      // palms along the beach side where the canopy model found few: irregular groups, never on the road
      const row = (spots: [number, number, number][], imperial: boolean) => {
        for (const [x, z, seed] of spots) {
          const near = index.nearest(x, z, o.corridor);
          if (near.index < 0 || near.dist < hw + 2.2) continue;
          const mx = Math.floor((x - x0) / cell), mz = Math.floor((z - z0) / cell);
          if (mx < 0 || mz < 0 || mx >= W || mz >= H || mask[mz * W + mx]) continue;
          let crowded = false;
          for (let a = -1; a <= 1 && !crowded; a++) for (let c = -1; c <= 1 && !crowded; c++) {
            const l = tallAt.get(tkey(x + a * 10, z + c * 10));
            if (l) for (let k = 0; k < l.length; k += 2) if (Math.hypot(l[k] - x, l[k + 1] - z) < 5.5) crowded = true;
          }
          if (crowded) continue;
          const y = o.heightAt(x, z);
          if (!Number.isFinite(y) || y < 0.45) continue;
          const raw = o.rawHeightAt?.(x, z) ?? y;
          if (Math.abs(raw - y) > 1.5) continue;
          const ph = imperial ? 17 + hash2(seed, 3) * 7 : 8 + hash2(seed, 3) * 6;
          rioTint(imperial ? 'imperial' : 'coconut', hash2(seed, 5), hash2(seed, 6), tint);
          add(imperial ? 'spruceO' : 'spruceF', x, y - 0.2, z, ph * (0.9 + hash2(seed, 7) * 0.25), ph, hash2(seed, 11) * 6.283, tint);
          const k = tkey(x, z), l = tallAt.get(k);
          if (l) l.push(x, z);
          else tallAt.set(k, [x, z]);
        }
      };
      row(beachPalmSpots(route, sydney.seaDist, hw), false);
      row(lagoonPalmSpots(route, hw), true);
      // Showpiece: the banks and hillsides beside the streets carry real shrubs and small crowns, not paint alone
      if (o.biome.heroTrees) {
        for (let i = 2; i < route.n - 2; i += Math.ceil(5 / route.step)) {
          const h = route.heading[i], rx = Math.cos(h), rz = Math.sin(h);
          for (const side of [-1, 1]) {
            for (let k = 0; k < 4; k++) {
              const seed = i * 53 + side * 7 + k;
              const d = (hw + 3.6 + k * 5.5 + hash2(seed, 1) * 5) * side, al = (hash2(seed, 2) - 0.5) * 5;
              const x = route.x[i] + rx * d + rz * al, z = route.z[i] + rz * d - rx * al;
              const y = plantingHeight(x, z);
              if (!Number.isFinite(y)) continue;
              // only where the ground really slopes: pavements, sand and parks stay as they are
              if (!(Math.max(Math.abs(o.heightAt(x + 3, z) - y), Math.abs(o.heightAt(x, z + 3) - y)) > 0.9)) continue;
              const size = 2.4 + 4.2 * hash2(seed, 3) * Math.min(1, 0.4 + k * 0.3);
              rioTint('forest', hash2(seed, 5), hash2(seed, 6), tint).multiplyScalar(1.25);
              add('extraA', x, y - size * 0.28, z, size * 1.35, size, hash2(seed, 7) * 6.283, tint);
            }
          }
        }
      }
      // Tropical almonds along the Botafogo and Leblon pavements, and on
      // the inland side of the lagoon. Leave gaps at driveways and crossings.
      const grates: number[] = [];
      for (let i = Math.ceil(7900 / route.step); i < route.n - 8; i += Math.ceil(14 / route.step)) {
        const s = i * route.step;
        if (route.tunnels.some(([a, b]) => s > a - 25 && s < b + 25)) continue;
        const h = route.heading[i];
        for (const side of [-1, 1]) {
          if (s > 12700 && s < 17650 && side > 0) continue;
          const seed = i * 19 + side;
          if (hash2(seed, 1) < 0.18) continue;
          const d = (hw + 2.8 + hash2(seed, 2)) * side;
          const x = route.x[i] + Math.cos(h) * d, z = route.z[i] + Math.sin(h) * d;
          const y = plantingHeight(x, z);
          if (!Number.isFinite(y) || y < 0.6) continue;
          const close = tallAt.get(tkey(x, z));
          if (close && close.some((v, j) => !(j % 2) && Math.hypot(v - x, close[j + 1] - z) < 5)) continue;
          const ph = 8.5 + 4 * hash2(seed, 3);
          rioTint('almond', hash2(seed, 5), hash2(seed, 6), tint);
          add('beechF', x, y - 0.35, z, ph, ph, hash2(seed, 7) * 6.283, tint);
          grates.push(x, y, z, -h);
          // a second, looser row out in the squares and verges behind, so the open ground is not bare
          if (!o.biome.heroTrees) continue;
          const d2 = d + side * (7 + 5 * hash2(seed, 8)), x2 = route.x[i] + Math.cos(h) * d2, z2 = route.z[i] + Math.sin(h) * d2;
          const y2 = plantingHeight(x2, z2);
          const mx = Math.floor((x2 - x0) / cell), mz = Math.floor((z2 - z0) / cell);
          if (!Number.isFinite(y2) || y2 < 0.6 || Math.abs(y2 - y) > 0.8 || mx < 0 || mz < 0 || mx >= W || mz >= H || mask[mz * W + mx]) continue;
          if (index.nearest(x2, z2, hw + 4).index >= 0) continue;
          rioTint(hash2(seed, 9) < 0.6 ? 'almond' : 'forest', hash2(seed, 5), hash2(seed, 6), tint);
          add(hash2(seed, 9) < 0.6 ? 'beechF' : 'beechO', x2, y2 - 0.35, z2, ph * 0.9, ph * 0.9, hash2(seed, 10) * 6.283, tint);
          grates.push(x2, y2, z2, -h);
        }
      }
      if (o.biome.heroTrees) this.treeGrates(grates);
    } else if (sydney) this.promenadePines(route, index, osm, o, sydney, mask, W, H, x0, z0, cell, tallAt, tkey, add, tint);
  }

  /** Rio's street trees stand in square iron grates set into the pavement. */
  private treeGrates(at: number[]) {
    const ring = new THREE.RingGeometry(0.34, 0.95, 4, 1, Math.PI / 4).rotateX(-Math.PI / 2);
    const mat = patchMaterial(new THREE.MeshLambertMaterial({ color: new THREE.Color(0.028, 0.026, 0.024) }), { key: 'rio-grate' });
    const mesh = new THREE.InstancedMesh(ring, mat, at.length / 4);
    const m = new THREE.Matrix4();
    for (let k = 0; k < at.length; k += 4) mesh.setMatrixAt(k / 4, m.makeRotationY(at[k + 3]).setPosition(at[k], at[k + 1] + 0.09, at[k + 2]));
    mesh.receiveShadow = true;
    mesh.computeBoundingSphere();
    this.add(mesh);
  }

  /**
   * Norfolk Island pines along the Bondi, Bronte and Coogee promenades. The canopy model finds few trees there, so
   * rows are added along the boundaries of parks near the sea and beside the road where it runs along the beach.
   */
  private promenadePines(
    route: Route, index: RouteIndex, osm: OsmWorld, o: VegetationOptions, sydney: SydneyGround,
    mask: Uint8Array, W: number, H: number, x0: number, z0: number, cell: number,
    tallAt: Map<number, number[]>, tkey: (x: number, z: number) => number,
    add: (k: Kind, x: number, y: number, z: number, w: number, h: number, rot: number, c: THREE.Color) => void, tint: THREE.Color,
  ) {
    const hw = o.roadHalfWidth;
    let n = 0;
    const tryPine = (x: number, z: number, seed: number) => {
      const near = index.nearest(x, z, o.corridor);
      if (near.index < 0 || near.dist < hw + 2.2) return;
      const mx = Math.floor((x - x0) / cell), mz = Math.floor((z - z0) / cell);
      if (mx < 0 || mz < 0 || mx >= W || mz >= H || mask[mz * W + mx]) return;
      for (let a = -1; a <= 1; a++) {
        for (let b = -1; b <= 1; b++) {
          const l = tallAt.get(tkey(x + a * 10, z + b * 10));
          if (l) for (let k = 0; k < l.length; k += 2) if (Math.hypot(l[k] - x, l[k + 1] - z) < 8) return;
        }
      }
      const y = o.heightAt(x, z);
      if (!Number.isFinite(y) || y < 0.8) return;
      const raw = o.rawHeightAt?.(x, z) ?? y;
      if (Math.abs(raw - y) > 1.5) return;
      const h = 15 + hash2(seed, 3) * 10;
      sydneyTint('pine', hash2(seed, 5), tint);
      add('spruceF', x, y - 0.3, z, Math.min(Math.max(h * 0.2, 3.2), 7) / 0.16 * (0.9 + hash2(seed, 7) * 0.2), h, hash2(seed, 11) * 6.283, tint);
      const l = tallAt.get(tkey(x, z));
      if (l) l.push(x, z);
      else tallAt.set(tkey(x, z), [x, z]);
      n++;
    };
    // park edges within a few hundred metres of the sea, along the route
    for (const poly of osm.shore?.parks ?? []) {
      const ring = poly.outer;
      let carry = 0;
      for (let i = 0; i < ring.length; i += 2) {
        const ax = ring[i], az = ring[i + 1], bx = ring[(i + 2) % ring.length], bz = ring[(i + 3) % ring.length];
        const len = Math.hypot(bx - ax, bz - az);
        for (let d = carry; d < len; d += 17 + hash2(i, 9) * 6) {
          const x = ax + ((bx - ax) * d) / (len || 1), z = az + ((bz - az) * d) / (len || 1);
          carry = d - len;
          if (sydney.seaDist(x, z) > 260 || hash2(Math.floor(x), Math.floor(z)) > 0.5) continue;
          tryPine(x + (hash2(i, 13) - 0.5) * 3, z + (hash2(i, 17) - 0.5) * 3, Math.floor(x * 7 + z));
        }
      }
    }
    // beside the road where it runs along the beach
    for (let i = 3; i < route.n - 3; i += Math.max(1, Math.round(19 / route.step))) {
      const h = route.heading[i], rx = Math.cos(h), rz = Math.sin(h);
      const x = route.x[i], z = route.z[i];
      if (sydney.seaDist(x, z) > 140) continue;
      // the sea side: where the sea is nearer
      const sd = sydney.seaDist(x + rx * 25, z + rz * 25) <= sydney.seaDist(x - rx * 25, z - rz * 25) ? 1 : -1;
      if (hash2(i, 71) > 0.5) continue;
      const lat = hw + 3.2 + hash2(i, 73) * 3;
      tryPine(x + rx * sd * lat, z + rz * sd * lat, i * 31);
    }
    return n;
  }

  /** Fallback: fill OSM forest polygons on a jittered grid. */
  private placeFromOsm(
    route: Route, index: RouteIndex, osm: OsmWorld, o: VegetationOptions, blockers: Edges[],
    add: (k: Kind, x: number, y: number, z: number, w: number, h: number, rot: number, c: THREE.Color) => void,
    day: number, tint: THREE.Color,
  ) {
    const forests = osm.forests.map((p) => edgesOf(p, p.leaf === 'needle' ? 1 : p.leaf === 'broad' ? 2 : 3));
    const cell = o.spacing;
    const chunkLen = Math.round(1500 / route.step);
    for (let a = 0; a < route.n - 1; a += chunkLen) {
      const b = Math.min(route.n, a + chunkLen);
      let x0 = Infinity, z0 = Infinity, x1 = -Infinity, z1 = -Infinity;
      for (let i = a; i < b; i++) {
        x0 = Math.min(x0, route.x[i]);
        x1 = Math.max(x1, route.x[i]);
        z0 = Math.min(z0, route.z[i]);
        z1 = Math.max(z1, route.z[i]);
      }
      x0 -= o.corridor; z0 -= o.corridor; x1 += o.corridor; z1 += o.corridor;
      const W = Math.ceil((x1 - x0) / cell);
      const H = Math.ceil((z1 - z0) / cell);
      const mask = new Uint8Array(W * H);
      const overlaps = (bb: [number, number, number, number]) => bb[2] >= x0 && bb[0] <= x1 && bb[3] >= z0 && bb[1] <= z1;
      for (const f of forests) if (overlaps(f.bbox)) fillPolygon(mask, W, H, x0, z0, cell, f);
      for (const f of blockers) if (overlaps(f.bbox)) fillPolygon(mask, W, H, x0, z0, cell, f);
      for (const road of osm.roads) clearRoad(mask, W, H, x0, z0, cell, road.pts, road.width / 2 + 1.5);

      for (let r = 0; r < H; r++) {
        for (let c = 0; c < W; c++) {
          const kind = mask[r * W + c];
          if (!kind) continue;
          const gx = Math.floor(x0 / cell) + c;
          const gz = Math.floor(z0 / cell) + r;
          const jx = hash2(gx, gz) - 0.5;
          const jz = hash2(gz + 11, gx - 7) - 0.5;
          const x = x0 + (c + 0.5 + jx * 0.8) * cell;
          const z = z0 + (r + 0.5 + jz * 0.8) * cell;
          const near = index.nearest(x, z, o.corridor);
          if (near.index < a || near.index >= b) continue;
          if (near.dist < o.roadHalfWidth + 4.5) continue;
          const keep = hash2(gx * 3 + 1, gz * 5 + 2);
          if (near.dist > 160 && keep > 0.55) continue;
          const y = o.heightAt(x, z);
          if (!Number.isFinite(y)) continue;
          const pick = hash2(gx + 101, gz - 33);
          const lowland = route.category === 'city' || route.category === 'flat' ? 0.4 : 1;
          const coniferShare = kind === 1 ? 1 : kind === 2 || route.category === 'flat' ? 0 : (y > 1100 ? 0.85 : y > 700 ? 0.6 : 0.4) * (y > 700 ? 1 : lowland);
          const conifer = pick < coniferShare;
          const altitudeShrink = Math.min(1, Math.max(0.45, 1 - (y - 1500) / 1400));
          const h = (conifer ? 17 + keep * 15 : 11 + keep * 11) * altitudeShrink;
          const edge = near.dist < o.roadHalfWidth + 14;
          if (conifer) {
            coniferTint(day, y, keep, pick < 0.04 && y > 800, tint);
            add(edge ? 'spruceO' : 'spruceF', x, y - 0.6, z, h * 0.62, h, pick * 6.283, tint);
          } else {
            this.leafEdge(route, o, near.index, x, y, z, h);
            broadleafTint(day, y, keep, tint);
            add(edge ? 'beechO' : 'beechF', x, y - 0.6, z, h * 0.8, h, pick * 6.283, tint);
          }
        }
      }
    }
    if (o.biome?.gardenTrees) this.gardenTrees(route, index, osm, o, blockers, add, day, tint);
    const onWater = o.biome?.londonTrees ? londonOnWater(osm) : null;
    for (let i = 0; i < osm.trees.length; i += 2) {
      const x = osm.trees[i];
      const z = osm.trees[i + 1];
      const near = index.nearest(x, z, o.corridor);
      if (near.index < 0 || near.dist < o.roadHalfWidth + 1.5 || onWater?.(x, z)) continue;
      const y = o.heightAt(x, z);
      if (!Number.isFinite(y)) continue;
      const h = 12 + hash2(i, 3) * 8;
      this.leafEdge(route, o, near.index, x, y, z, h);
      broadleafTint(day, y, hash2(i, 7), tint);
      add('beechO', x, y - 0.3, z, h * 0.9, h, hash2(i, 5) * 6.283, tint);
    }
  }

  /** Apple, pear, walnut and lime beside the houses: none on a road, in the lake or against a wall. */
  private gardenTrees(
    route: Route, index: RouteIndex, osm: OsmWorld, o: VegetationOptions, blockers: Edges[],
    add: (k: Kind, x: number, y: number, z: number, w: number, h: number, rot: number, c: THREE.Color) => void,
    day: number, tint: THREE.Color,
  ) {
    const [bx0, bz0, bx1, bz1] = route.bounds;
    const cell = 2, x0 = bx0 - o.corridor, z0 = bz0 - o.corridor;
    const W = Math.ceil((bx1 - bx0 + 2 * o.corridor) / cell), H = Math.ceil((bz1 - bz0 + 2 * o.corridor) / cell);
    const mask = new Uint8Array(W * H);
    for (const f of blockers) fillPolygon(mask, W, H, x0, z0, cell, { ...f, kind: 1 });
    for (const road of osm.roads) markRoad(mask, W, H, x0, z0, cell, road.pts, road.width / 2 + 1.5);
    const free = (x: number, z: number) => {
      const c = Math.floor((x - x0) / cell), r = Math.floor((z - z0) / cell);
      return c >= 0 && r >= 0 && c < W && r < H && !mask[r * W + c];
    };
    osm.buildings.forEach(({ ring }, i) => {
      const [ax, az, cx, cz] = ringBox(ring);
      const mx = (ax + cx) / 2, mz = (az + cz) / 2, reach = Math.hypot(cx - ax, cz - az) / 2;
      for (let k = 0; k < 3; k++) {
        const a = hash2(i, k * 7 + 1) * 6.283, d = reach + 3.5 + hash2(i, k * 7 + 2) * 9;
        const x = mx + Math.cos(a) * d, z = mz + Math.sin(a) * d;
        if (hash2(i, k * 7 + 3) > 0.6) continue;
        const near = index.nearest(x, z, o.corridor);
        if (near.index < 0 || near.dist < o.roadHalfWidth + 5) continue;
        // room for the crown, not only the trunk
        if (![[0, 0], [3, 0], [-3, 0], [0, 3], [0, -3]].every(([u, v]) => free(x + u, z + v))) continue;
        const y = o.heightAt(x, z);
        if (!Number.isFinite(y)) continue;
        const h = 4.5 + hash2(i, k * 7 + 4) ** 2 * 8;
        this.leafEdge(route, o, near.index, x, y, z, h);
        broadleafTint(day, y, hash2(i, k * 7 + 5), tint);
        add('beechO', x, y - 0.25, z, h * (0.75 + 0.35 * hash2(i, k * 7 + 6)), h, a * 3, tint);
      }
    });
  }

  /** Foot of the trunk nearest to (x, z) within r metres. */
  trunkNear(x: number, z: number, r: number): THREE.Vector3 | null {
    let best: THREE.Vector3 | null = null, d = r;
    for (const b of this.buckets) {
      if (Math.abs(b.cx - x) > BUCKET || Math.abs(b.cz - z) > BUCKET) continue;
      for (const mesh of b.near) {
        const a = mesh.instanceMatrix.array;
        for (let i = 0; i < mesh.count; i++) {
          const here = Math.hypot(a[i * 16 + 12] - x, a[i * 16 + 14] - z);
          if (here < d) {
            d = here;
            // the instance is sunk a little into the ground
            best = new THREE.Vector3(a[i * 16 + 12], a[i * 16 + 13] + 0.7, a[i * 16 + 14]);
          }
        }
      }
    }
    return best;
  }

  /** Trees within r metres, normalised to 0..1 (1 ≈ closed forest). */
  densityAt(x: number, z: number, r = 90): number {
    let n = 0;
    for (const b of this.buckets) {
      if (Math.abs(b.cx - x) > r + BUCKET || Math.abs(b.cz - z) > r + BUCKET) continue;
      for (const m of b.near) n += m.count;
    }
    return Math.min(1, n / ((Math.PI * (r + BUCKET / 2) ** 2) / 45));
  }

  update(cam: THREE.Vector3, range = 1, look?: THREE.Vector3) {
    this.hero?.update(cam, look);
    // lite: the full models only in the blocks right around the rider
    const nearD = lite.on ? 0 : this.nearDistance * range;
    const farD = FAR * range;
    const away = (b: Bucket) => Math.hypot(b.cx - cam.x, b.cz - cam.z) - BUCKET * 0.7;
    for (const b of this.buckets) {
      const d = away(b);
      const near = d < nearD;
      const far = !near && d < farD;
      for (const m of b.near) m.visible = near;
      for (const m of b.far) m.visible = far;
    }
    for (const t of this.tiles) {
      const whole = t.buckets.every((b) => {
        const d = away(b);
        return d >= nearD && d < farD;
      });
      for (const m of t.far) m.visible = whole;
      if (whole) for (const b of t.buckets) for (const m of b.far) m.visible = false;
    }
  }
}

function ringBox(r: Float32Array): [number, number, number, number] {
  let a = Infinity, b = Infinity, c = -Infinity, d = -Infinity;
  for (let i = 0; i < r.length; i += 2) {
    a = Math.min(a, r[i]);
    c = Math.max(c, r[i]);
    b = Math.min(b, r[i + 1]);
    d = Math.max(d, r[i + 1]);
  }
  return [a, b, c, d];
}

function clearRoad(
  mask: Uint8Array, W: number, H: number, gx: number, gz: number, cell: number, pts: Float32Array, hw: number,
) {
  for (let i = 0; i + 3 < pts.length; i += 2) {
    const ax = pts[i], az = pts[i + 1], bx = pts[i + 2], bz = pts[i + 3];
    const c0 = Math.max(0, Math.floor((Math.min(ax, bx) - hw - gx) / cell));
    const c1 = Math.min(W - 1, Math.ceil((Math.max(ax, bx) + hw - gx) / cell));
    const r0 = Math.max(0, Math.floor((Math.min(az, bz) - hw - gz) / cell));
    const r1 = Math.min(H - 1, Math.ceil((Math.max(az, bz) + hw - gz) / cell));
    if (c0 > c1 || r0 > r1) continue;
    const dx = bx - ax, dz = bz - az;
    const len2 = dx * dx + dz * dz || 1;
    for (let r = r0; r <= r1; r++) {
      const pz = gz + (r + 0.5) * cell;
      for (let c = c0; c <= c1; c++) {
        const px = gx + (c + 0.5) * cell;
        const t = Math.max(0, Math.min(1, ((px - ax) * dx + (pz - az) * dz) / len2));
        if (Math.hypot(px - ax - dx * t, pz - az - dz * t) < hw) mask[r * W + c] = 0;
      }
    }
  }
}

/** Mark road corridors as blocked (inverse of clearRoad). */
function markRoad(
  mask: Uint8Array, W: number, H: number, gx: number, gz: number, cell: number, pts: Float32Array, hw: number,
) {
  for (let i = 0; i + 3 < pts.length; i += 2) {
    const ax = pts[i], az = pts[i + 1], bx = pts[i + 2], bz = pts[i + 3];
    const c0 = Math.max(0, Math.floor((Math.min(ax, bx) - hw - gx) / cell));
    const c1 = Math.min(W - 1, Math.ceil((Math.max(ax, bx) + hw - gx) / cell));
    const r0 = Math.max(0, Math.floor((Math.min(az, bz) - hw - gz) / cell));
    const r1 = Math.min(H - 1, Math.ceil((Math.max(az, bz) + hw - gz) / cell));
    if (c0 > c1 || r0 > r1) continue;
    const dx = bx - ax, dz = bz - az;
    const len2 = dx * dx + dz * dz || 1;
    for (let r = r0; r <= r1; r++) {
      const pz = gz + (r + 0.5) * cell;
      for (let c = c0; c <= c1; c++) {
        const px = gx + (c + 0.5) * cell;
        const t = Math.max(0, Math.min(1, ((px - ax) * dx + (pz - az) * dz) / len2));
        if (Math.hypot(px - ax - dx * t, pz - az - dz * t) < hw) mask[r * W + c] = 1;
      }
    }
  }
}
