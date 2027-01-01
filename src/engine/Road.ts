// Asphalt ribbon along the route with procedural markings, plus Alpine roadside posts.

import * as THREE from 'three';
import type { Route } from '../geo/route.ts';
import { patchMaterial } from './atmosphere.ts';
import { ALPINE, type Biome } from './biome.ts';
import { markShared, WorldGroup } from './dispose.ts';
import { dayOfYear } from './season.ts';
import { parkDriveAtlas, PARK_DRIVE_GLSL } from './parkDrive.ts';
import { PAVING_GLSL } from './groundTextures.ts';
import { MOSAIC_GLSL, promenadeAt } from './rioGround.ts';

/** Height of the asphalt surface above the route sample, shared by every rider. */
export const ASPHALT_LIFT = 0.06;
const SHOULDER = 0.55;

const TILE = 2.6; // metres per asphalt texture repeat

/** Pavement width beside a Vienna carriageway (m): the ledge between the asphalt and the kerb that drops to the street. */
export const STREET_LEDGE = 3.0;

/**
 * City cross-sections beside the asphalt, as (offset from the asphalt edge, height against the asphalt top) pairs.
 * Park drives (Central Park) and suburban streets (Sydney) get a gutter and a raised kerb stone with a face down to the
 * lawn; Vienna gets a flush granite edge row, a slab pavement and a kerb lip. Null: the open-road shoulder.
 */
function cityProfile(biome: Biome): { kind: number; pts: [number, number][] } | null {
  if (biome.streets) {
    return { kind: 2, pts: [[0, 0], [STREET_LEDGE - 0.28, 0], [STREET_LEDGE - 0.27, 0.035], [STREET_LEDGE, 0.035], [STREET_LEDGE + 0.02, -0.2]] };
  }
  if (biome.suburb || biome.lawn) {
    return { kind: biome.suburb ? 3 : 1, pts: [[0, 0], [0.3, -0.005], [0.31, 0.07], [0.5, 0.07], [0.52, -0.2]] };
  }
  return null;
}

let asphalt: { color: THREE.Texture; normal: THREE.Texture; rough: THREE.Texture } | null = null;

/** Loaded once per session (every ride used to load its own six). */
function asphaltTextures() {
  if (asphalt) return asphalt;
  const load = (f: string, srgb: boolean) => {
    const t = new THREE.TextureLoader().load(`/textures/asphalt/${f}`);
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.anisotropy = 8;
    if (srgb) t.colorSpace = THREE.SRGBColorSpace;
    return t;
  };
  asphalt = { color: markShared(load('color.jpg', true)), normal: markShared(load('normal.jpg', false)), rough: markShared(load('rough.jpg', false)) };
  return asphalt;
}

function roadMaterial(halfWidth: number, biome: Biome, contact: THREE.Vector4, turn = false) {
  // CC0 Poly Haven asphalt_02 scan for colour, cracks and micro relief; markings are procedural
  const tex = asphaltTextures();
  const mat = new THREE.MeshStandardMaterial({
    roughness: 1,
    metalness: 0,
    color: 0xffffff,
    normalMap: tex.normal,
    normalScale: new THREE.Vector2(0.9, 0.9),
    roughnessMap: tex.rough,
    // asphalt only picks up a little sky
    envMapIntensity: 0.35,
  });
  const autumn = !biome.evergreen && !biome.carFree && !turn && dayOfYear() >= 270;
  mat.onBeforeCompile = (shader) => {
    if (biome.carFree || autumn) {
      shader.uniforms.uParkDrive = { value: parkDriveAtlas() };
      shader.uniforms.uLeafFall = { value: THREE.MathUtils.smoothstep(dayOfYear(), 270, 313) };
    }
    shader.uniforms.uBikeContact = { value: contact };
    shader.uniforms.uHalf = { value: halfWidth };
    // a zero dash length turns the centre line off (roads without one: scene biomeTweaks "centreLine": false)
    const dash = biome.centreLine === false ? 0 : biome.dash[0];
    shader.uniforms.uDash = { value: new THREE.Vector2(dash, biome.dash[0] + biome.dash[1]) };
    // Mallorca: sun-bleached lighter asphalt, mostly no edge lines, asphalt up to the wall
    shader.uniforms.uMed = { value: biome.id === 'mediterranean' ? 1 : 0 };
    shader.uniforms.uAsphalt = { value: tex.color };
    // red-brown surfaced stretches (The Mall): two [from, to] ranges along the route, empty ones switch it off
    const red = biome.redRoad ?? [];
    shader.uniforms.uRed = { value: new THREE.Vector4(red[0]?.[0] ?? 0, red[0]?.[1] ?? -1, red[1]?.[0] ?? 0, red[1]?.[1] ?? -1) };
    // Central Park's drives: a solid line splits the lane for people on foot (the inside of the loop) from the wheels
    shader.uniforms.uLane = { value: biome.carFree ? halfWidth - 2.5 : 0 };
    // city streets carry no edge lines (they are for country roads)
    shader.uniforms.uStreet = { value: biome.streets ? 1 : 0 };
    // North American paint: yellow centre line (double solid where passing is banned), white edge line inside a paved shoulder
    shader.uniforms.uYellow = { value: biome.yellowCentre ? 1 : 0 };
    shader.uniforms.uKerbYellow = { value: biome.id === 'london' ? 1 : 0 };
    const prof = cityProfile(biome);
    shader.uniforms.uKerb = { value: prof?.kind ?? 0 };
    shader.uniforms.uOuter = { value: prof ? prof.pts[prof.pts.length - 1][0] : 0 };
    // Rio's seafront: the right-hand ledge widens into a mosaic promenade (per-vertex width and pattern in roadZ)
    shader.uniforms.uRio = { value: biome.promenade ? 1 : 0 };
    // kerb stone and pavement tones: warm concrete in Sydney, grey granite in Vienna and Central Park
    shader.uniforms.uKerbCol = { value: new THREE.Vector3(...(biome.suburb ? [0.42, 0.4, 0.36] : biome.streets ? [0.34, 0.33, 0.31] : [0.36, 0.35, 0.33])) };
    shader.uniforms.uPaveCol = { value: new THREE.Vector3(0.32, 0.29, 0.245) };
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nattribute vec2 roadUv;\nattribute float vergeLeaves;\nvarying float vLeaves;\nattribute vec2 roadZ;\nvarying vec2 vRoad;\nvarying vec2 vZ;\nattribute float roadFlag;\nvarying float vNoPass;\nattribute vec3 roadOver;\nvarying vec3 vOver;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvRoad = roadUv; vLeaves = vergeLeaves;\nvZ = roadZ;\nvNoPass = roadFlag;\nvOver = roadOver;');
    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
uniform vec4 uBikeContact;
uniform float uHalf;
uniform vec2 uDash;
uniform float uMed;
uniform float uLane;
varying float vLeaves;
${biome.carFree || autumn ? 'uniform sampler2D uParkDrive; uniform float uLeafFall;' : ''}
uniform float uStreet;
uniform float uYellow;
varying float vNoPass;
varying vec3 vOver;
uniform float uKerbYellow;
uniform float uKerb;
uniform float uOuter;
uniform float uRio;
varying vec2 vZ;
uniform vec3 uKerbCol;
uniform vec3 uPaveCol;
uniform sampler2D uAsphalt;
uniform vec4 uRed;
varying vec2 vRoad;
float gPaint;
${PAVING_GLSL}
${MOSAIC_GLSL}
float rh(vec2 p) { return fract(sin(dot(p, vec2(41.3, 289.1))) * 15731.7); }
float rn(vec2 p) {
  vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(rh(i), rh(i + vec2(1, 0)), f.x), mix(rh(i + vec2(0, 1)), rh(i + vec2(1, 1)), f.x), f.y);
}
// Markings and noise are shaded, not geometry, so MSAA never smooths them: a hard step() on a 12 cm line
// flips pixels on and off as the camera creeps forward. These average each pattern over the pixel's footprint
// w (metres, from fwidth); a line much thinner than a pixel settles to its mean coverage instead of breaking up.
float band(float d, float hw, float w) {
  return clamp((min(d + 0.5 * w, hw) - max(d - 0.5 * w, -hw)) / w, 0.0, 1.0);
}
// integral of a pulse train with on-fraction duty (x in periods)
float pulseInt(float x, float duty) { return floor(x) * duty + min(fract(x), duty); }
float pulses(float x, float duty, float w) {
  return clamp((pulseInt(x + 0.5 * w, duty) - pulseInt(x - 0.5 * w, duty)) / w, 0.0, 1.0);
}
// value noise at frequency f (cycles per metre) faded to its mean once a cycle is under ~2 pixels
float rnAA(vec2 p, vec2 f, vec2 w) {
  float k = smoothstep(0.25, 0.6, max(w.x * f.x, w.y * f.y));
  return mix(rn(p * f), 0.5, k);
}`,
      )
      .replace(
        '#include <map_fragment>',
        `{
  float across = vRoad.x; // metres from centre line, signed
  float along = vRoad.y;  // metres along route
  float a = abs(across);
  vec2 p = vec2(across, along);
  vec2 fw = max(fwidth(p), vec2(1e-4));
  vec3 scan = texture2D(uAsphalt, p / ${TILE.toFixed(2)}).rgb;
  vec3 scan2 = texture2D(uAsphalt, p.yx / 7.3 + 0.37).rgb;
  // Ma-2210: resurfaced, lighter grey, few visible cracks (blurred scan = cracks fade out)
  vec3 scanSoft = texture(uAsphalt, p / ${TILE.toFixed(2)}, 2.5).rgb;
  scan = mix(scan, scanSoft, 0.65 * uMed);
  vec3 asphalt = mix(scan, scan2, 0.3) * mix(1.36, 1.5, uMed);
  asphalt = mix(asphalt, vec3(dot(asphalt, vec3(0.33))) * 0.98 + 0.02, 0.4 * uMed);
  // repair patches and darker fresh tar
  float patches = smoothstep(0.58, 0.72, rn(p * vec2(0.35, 0.06) + 3.1));
  asphalt = mix(asphalt, asphalt * vec3(0.7, 0.7, 0.72), patches);
  asphalt *= 0.9 + 0.2 * rn(p * vec2(0.08, 0.02));
  {
    float rr = max(smoothstep(uRed.x - 4.0, uRed.x + 4.0, along) * (1.0 - smoothstep(uRed.y - 4.0, uRed.y + 4.0, along)) * step(uRed.x, uRed.y),
      smoothstep(uRed.z - 4.0, uRed.z + 4.0, along) * (1.0 - smoothstep(uRed.w - 4.0, uRed.w + 4.0, along)) * step(uRed.z, uRed.w));
    // red-brown asphalt, not paint: the scan keeps its cracks and grain under the tint
    asphalt = mix(asphalt, asphalt * vec3(1.75, 0.82, 0.68) + vec3(0.03, 0.0, 0.0), rr * 0.8);
  }
  // wheel tracks are polished a bit darker
  float tk = (a - uHalf * 0.5) / 0.45;
  float track = exp(-tk * tk);
  asphalt *= 1.0 - 0.12 * track;
  vec3 paint = vec3(0.86, 0.86, 0.82);
  float wear = 0.75 + 0.25 * rnAA(p, vec2(4.0, 0.6), fw);
  float edge = band(a - (uHalf - mix(0.28, 1.1, uYellow)), 0.07, fw.x) * (1.0 - uMed) * (1.0 - uStreet);
  // centre dashes: Austria 6 m / 12 m, Spain (M-1.3) 3.5 m / 9 m
  float dash = pulses(along / uDash.y, uDash.x / uDash.y, fw.y / uDash.y);
  float centre = band(across, 0.06, fw.x) * dash * step(2.6, uHalf) * step(0.01, uDash.x);
  // yellow: a dashed line on straights, two solid lines on bends
  float dbl = band(a - 0.11, 0.045, fw.x);
  centre = mix(centre, mix(centre, dbl, step(0.5, vNoPass)), uYellow);
  float lane = band(across + uLane, 0.06, fw.x) * step(0.01, uLane);
  // where another leg of the route lies over this one (a tight hook) neither carries its lines across the other
  float clear = 1.0 - step(0.001, vOver.x);
  // kerb and pavement of this side lie across another pass: plain asphalt there
  float kerbClear = 1.0 - step(0.001, across < 0.0 ? vOver.y : vOver.z);
  edge *= clear; centre *= clear; lane *= clear;
  gPaint = max(max(edge, centre), lane) * wear;
  vec3 col = mix(asphalt, paint * wear, max(max(edge, centre), lane));
  col = mix(col, vec3(0.92, 0.7, 0.1) * wear, centre * uYellow);
  // London: double yellow lines along the kerbs (waiting restrictions), broken where a side street or bus stop opens
  float yl = max(step(abs(a - (uHalf + uOuter - 0.6)), 0.055), step(abs(a - (uHalf + uOuter - 0.84)), 0.055)) * uKerbYellow * step(0.35, rn(vec2(floor(along / 18.0), 7.0)));
  col = mix(col, vec3(0.78, 0.6, 0.06) * wear, yl);
  gPaint = max(gPaint, yl * wear);
  // gravel shoulder
  float sh = smoothstep(uHalf - 0.02 - fw.x, uHalf + 0.06 + fw.x, a);
  // a thin dark seam of grit and soil where the asphalt meets the verge
  vec3 gravel = mix(vec3(0.15, 0.14, 0.11), vec3(0.22, 0.2, 0.16), rnAA(p, vec2(6.0), fw));
  // Mallorca: the asphalt crumbles into the red-brown dusty verge
  gravel = mix(gravel, vec3(0.42, 0.33, 0.25) * (0.8 + 0.3 * rnAA(p, vec2(9.0), fw)), uMed);
  col = mix(col, gravel, sh);
  float aw = fwidth(along);
  vec2 kp = vec2(a - uHalf, along);
  float kpix = gPix(kp);
  if (uKerb > 0.5) {
    float d = a - uHalf;
    vec3 conc = uKerbCol * (0.9 + 0.2 * rn(p * 3.0)) * (0.93 + 0.14 * rn(p * 14.0));
    // dark seam where the asphalt meets the gutter or the edge row
    float seam = 1.0 - smoothstep(0.0, 0.03, abs(d));
    // kerb stones every 1.2 m: dark joints that fade with the pixel footprint
    float dj = abs(fract(along / 1.2 + 0.5) - 0.5) * 1.2;
    float jk = clamp((0.006 - dj) / max(aw, 1e-4) + 0.5, 0.0, 1.0) * (1.0 - smoothstep(0.01, 0.05, aw));
    vec3 kc;
    if (uKerb < 1.5 || uKerb > 2.5) {
      // gutter pan, kerb top, kerb face (a few cm of height shading: the face is in its own shade)
      float top = smoothstep(0.29, 0.32, d);
      float face = smoothstep(0.49, 0.52, d);
      vec3 gut = mix(conc * 0.82, asphalt * 1.4, 0.3);
      kc = mix(gut, conc * 1.12, top);
      kc *= 1.0 - jk * 0.5 * top;
      kc = mix(kc, conc * 0.38, face);
    } else {
      // granite edge row, slab pavement (running bond, joints), kerb lip and its face
      vec2 sid = vec2(0.0);
      float js = gJoint(kp, vec2(0.6, 0.9), 0.014, kpix, sid);
      float tone = mix(1.0, 0.9 + 0.2 * rh(sid), 1.0 - smoothstep(0.1, 0.45, kpix / 0.6));
      vec3 slab = uPaveCol * tone * (0.93 + 0.14 * rn(p * 9.0)) * (0.95 + 0.1 * rn(p * 1.3));
      slab = mix(slab, slab * 0.45, js);
      float outer = mix(uOuter, vZ.x, uRio);
      if (uRio > 0.5 && across > 0.0 && vZ.y > 0.5) {
        // the calçadão: the mosaic replaces the slabs wherever the seafront ledge is wide enough to carry it
        vec3 mos = rioMosaic(vec2(d - 0.25, along), vZ.y, kpix) * (0.95 + 0.1 * rn(p * 6.0));
        slab = mix(slab, mos, smoothstep(3.3, 4.6, vZ.x));
      }
      float edgeRow = 1.0 - smoothstep(0.17, 0.19, d);
      vec3 er = uKerbCol * 1.08 * (1.0 - jk * 0.5);
      float lip = smoothstep(outer - 0.29, outer - 0.27, d);
      float face = smoothstep(outer - 0.03, outer - 0.01, d);
      kc = mix(slab, er, edgeRow);
      kc = mix(kc, uKerbCol * 1.15 * (1.0 - jk * 0.4), lip);
      kc = mix(kc, uKerbCol * 0.36, face);
    }
    kc *= 1.0 - 0.4 * seam;
    col = mix(col, kc, smoothstep(-0.005, 0.02, d) * kerbClear);
    ${biome.carFree ? PARK_DRIVE_GLSL : ''}
    diffuseColor.rgb = col;
    diffuseColor.a = 1.0 - smoothstep(mix(uOuter, vZ.x, uRio) - 0.005, mix(uOuter, vZ.x, uRio) + 0.005, d);
  } else {
  diffuseColor.rgb = col;
  // a narrow strip of gravel then the verge (wide soft fades read as a grey smear)
  diffuseColor.a = 1.0 - smoothstep(uHalf + 0.04 - fw.x, uHalf + 0.22 + fw.x, a);
  }
  ${autumn ? `
  // Leaf drift only at an edge with a corresponding deciduous crown above it.
  vec2 leafUV = vec2(0.963 + (a - uHalf) * 0.25, along * 0.25 + sign(across) * 0.31);
  vec2 ldx = dFdx(leafUV), ldy = dFdy(leafUV);
  if (vLeaves > 0.01 && leafUV.x > 0.52 && leafUV.x < 0.995) {
    vec4 leaf = textureGrad(uParkDrive, leafUV, ldx, ldy);
    float drift = smoothstep(0.23, 0.66, rn(vec2(along * 0.45, sign(across) * 4.0)));
    diffuseColor.rgb = mix(diffuseColor.rgb, leaf.rgb, leaf.a * vLeaves * drift * uLeafFall);
  }` : ''}
  // Diffuse contact under the rider and two short patches where the tyres meet the road.
  // Project in world space so the falloff follows the bike across the lap seam.
  vec2 rel = vAtmoWorld.xz - uBikeContact.xy;
  if (dot(rel, rel) < 2.25) {
    vec2 dir = uBikeContact.zw;
    vec2 local = vec2(dot(rel, vec2(-dir.y, dir.x)), abs(dot(rel, dir)));
    vec2 body = local * vec2(2.5, 0.85);
    vec2 tyre = (local - vec2(0.0, 0.5)) * vec2(10.0, 4.0);
    diffuseColor.rgb *= 1.0 - 0.28 * (1.0 - smoothstep(0.0, 1.0, dot(body, body)))
                            - 0.53 * (1.0 - smoothstep(0.0, 1.0, dot(tyre, tyre)));
  }
}`,
      )
      .replace(
        '#include <roughnessmap_fragment>',
        `#include <roughnessmap_fragment>
roughnessFactor = mix(clamp(roughnessFactor * 0.95, 0.55, 1.0), 0.5, gPaint);`,
      );
  };
  mat.transparent = true;
  mat.depthWrite = true;
  // turnarounds overlap the route's end: a little more bias so they always draw on top of it
  return patchMaterial(mat, { key: `road${turn ? '-turn' : ''}:${biome.id}${biome.carFree ? ':park' : autumn ? ':fall' : ''}`, depthBias: turn ? 0.018 : 0.012 });
}

interface Strip {
  n: number;
  step: number;
  x: ArrayLike<number>;
  z: ArrayLike<number>;
  ele: ArrayLike<number>;
  heading: ArrayLike<number>;
  grade: ArrayLike<number>;
  /** samples that lie on an earlier pass of the same road: no asphalt (geo/shared.ts) */
  skip?: Uint8Array;
}

export class Road extends WorldGroup {
  readonly bikeContact = new THREE.Vector4();
  private leaves?: THREE.BufferAttribute;
  private columns = 0;
  private first = 0;

  setLeafEdges(edges: Float32Array) {
    if (!this.leaves) return;
    for (let j = 0; j < edges.length / 2; j++) {
      for (let c = 0; c < this.columns; c++) {
        const half = c - (this.columns - 1) / 2;
        this.leaves.setX((j + this.first) * this.columns + c, half === 0 ? 0 : edges[j * 2 + (half > 0 ? 1 : 0)]);
      }
    }
    this.leaves.needsUpdate = true;
  }
  private profile: [number, number][] | null;
  private yellow = false;
  private biome: Biome;

  constructor(route: Route, halfWidth: number, biome: Biome = ALPINE) {
    super();
    this.biome = biome;
    this.profile = cityProfile(biome)?.pts ?? null;
    this.yellow = biome.yellowCentre === true;
    const mat = roadMaterial(halfWidth, biome, this.bikeContact);
    // point-to-point routes run on one sample (4 m) under their turnarounds: a loop leaves the end
    // point at an angle, and the wedge between the square end of the asphalt and the loop showed the ground
    this.strip({ ...route, skip: route.dupe }, halfWidth, mat, 0, !route.loop);
    // turnarounds at both ends of point-to-point routes (the loop part; the rejoin leg is road)
    const turnMat = roadMaterial(halfWidth, biome, this.bikeContact, true);
    for (const t of [route.turnEnd, route.turnStart]) {
      if (!t) continue;
      const step = t.length / (t.n - 1);
      this.strip({ n: t.loopN, step, x: t.x, z: t.z, ele: t.ele, heading: t.heading, grade: t.grade }, halfWidth, turnMat, 100000);
    }
    // rural delineator posts and guard rails need the terrain: Roadside.ts
    // Vienna's lamps stand where OSM maps them (Props), not on a regular row
    if (route.category === 'city' && !biome.viennaLamps && biome.id !== 'london') this.add(biome.parkLamps ? parkLamps(route, halfWidth) : lamps(route, halfWidth, !!biome.rioSea));
  }

  /** Asphalt ribbon along a polyline, in chunks so frustum culling works on long routes. */
  private strip(r0: Strip, halfWidth: number, mat: THREE.Material, along0: number, extend = false) {
    if (r0.n < 2) return;
    const r = extend ? extended(r0) : r0;
    if (extend) along0 -= r0.step;
    const n = r.n;
    // right-hand profile from the asphalt edge outwards, mirrored for the left; the open road's shoulder or a city kerb
    const side: [number, number][] = this.profile ?? [[0, 0], [SHOULDER, -0.12]];
    const cols = [...side.map(([o]) => -(halfWidth + o)).reverse(), 0, ...side.map(([o]) => halfWidth + o)];
    const drop = [...side.map(([, h]) => h).reverse(), 0, ...side.map(([, h]) => h)];
    const prom = this.biome.promenade && this.profile ? this.biome : null;
    const pos = new Float32Array(n * cols.length * 3);
    const zed = new Float32Array(n * cols.length * 2);
    const uv = new Float32Array(n * cols.length * 2);
    const nor = new Float32Array(n * cols.length * 3);
    const origin = new THREE.Vector3(r.x[0], r.ele[0], r.z[0]);
    for (let i = 0; i < n; i++) {
      const h = r.heading[i];
      const rx = Math.cos(h);
      const rz = Math.sin(h);
      const slope = Math.atan(r.grade[i] / 100);
      // the seafront ledge on the right is wider (and its outer face deeper, down to the sand) than the pavement on the left
      const pr = prom ? promenadeAt(prom, along0 + i * r.step) : null;
      const wide = pr && pr.kind > 0 ? pr.width - STREET_LEDGE : 0;
      const nSide = side.length;
      for (let c = 0; c < cols.length; c++) {
        const v = i * cols.length + c;
        const rightC = c > nSide;
        let col = cols[c];
        let dr = drop[c];
        if (wide > 0 && rightC && c >= nSide + 2) {
          // right side points past the asphalt edge: the ledge and the lip move out with the width, the face goes down 0.9 m
          const k = c - nSide - 1;
          col += wide * (k >= 1 ? 1 : 0);
          if (k === nSide - 1) dr = -0.9;
        }
        zed[v * 2] = rightC && prom && pr ? pr.width : STREET_LEDGE;
        zed[v * 2 + 1] = rightC && pr ? pr.kind : 0;
        pos[v * 3] = r.x[i] + rx * col - origin.x;
        pos[v * 3 + 1] = r.ele[i] + ASPHALT_LIFT + dr - origin.y;
        pos[v * 3 + 2] = r.z[i] + rz * col - origin.z;
        uv[v * 2] = col;
        uv[v * 2 + 1] = along0 + i * r.step;
        // Rio's tight corners: the inner pavement folds back over the carriageway (its own, or the other leg's) and lay
        // across the road as a wedge of paving. Any pavement vertex inside the asphalt goes under it.
        if (this.biome.rioSea && Math.abs(cols[c]) > halfWidth + 0.02 && onAsphalt(r, i, r.x[i] + rx * col, r.z[i] + rz * col, halfWidth - 0.1)) {
          pos[v * 3 + 1] -= dr + 0.09;
        }
        nor[v * 3] = -Math.sin(h) * Math.sin(slope);
        nor[v * 3 + 1] = Math.cos(slope);
        nor[v * 3 + 2] = Math.cos(h) * Math.sin(slope);
      }
    }
    // per row: x = the carriageway lies on another pass (no paint), y / z = the left / right pavement does
    const over = new Float32Array(n * cols.length * 3);
    if (this.biome.rioSea) {
      // a whole row at a time, and its neighbours: the samples are 4 m apart and a line survived between flagged points.
      // Stretches less than halfWidth + 3 m further along are this road itself
      const skip = Math.ceil((halfWidth + 3) / r.step);
      for (let i = 0; i < n; i++) {
        for (let c = 0; c < cols.length; c++) {
          const v = i * cols.length + c;
          const part = Math.abs(cols[c]) <= halfWidth + 0.02 ? 0 : cols[c] < 0 ? 1 : 2;
          if (!onAsphalt(r, i, pos[v * 3] + origin.x, pos[v * 3 + 2] + origin.z, halfWidth - 0.2, skip)) continue;
          for (let k = Math.max(0, i - 1) * cols.length; k < Math.min(n, i + 2) * cols.length; k++) over[k * 3 + part] = 1;
        }
      }
    }
    // passing is banned on bends: the heading changes by more than 5 degrees within 30 m either side
    const flag = new Float32Array(n * cols.length);
    if (this.yellow) {
      const k = Math.max(1, Math.round(30 / r.step));
      for (let i = 0; i < n; i++) {
        let d = Math.abs(r.heading[Math.min(n - 1, i + k)] - r.heading[Math.max(0, i - k)]);
        if (d > Math.PI) d = 2 * Math.PI - d;
        if (d > 0.087) for (let c = 0; c < cols.length; c++) flag[i * cols.length + c] = 1;
      }
    }
    const tuv = new Float32Array(uv.length);
    for (let k = 0; k < uv.length; k++) tuv[k] = uv[k] / TILE;
    const uvTex = new THREE.BufferAttribute(tuv, 2);
    const vergeLeaves = new THREE.BufferAttribute(new Float32Array(n * cols.length), 1);
    if (!this.leaves) {
      this.leaves = vergeLeaves;
      this.columns = cols.length;
      this.first = extend ? 1 : 0;
    }
    // one set for all the pieces: an attribute made per piece sent the whole route to the GPU again for each of them
    const attrs = {
      position: new THREE.BufferAttribute(pos, 3), normal: new THREE.BufferAttribute(nor, 3), vergeLeaves,
      roadUv: new THREE.BufferAttribute(uv, 2), roadOver: new THREE.BufferAttribute(over, 3),
      ...(this.yellow ? { roadFlag: new THREE.BufferAttribute(flag, 1) } : {}),
      roadZ: new THREE.BufferAttribute(zed, 2), uv: uvTex,
    };
    const CHUNK = 250;
    for (let start = 0; start < n - 1; start += CHUNK) {
      const end = Math.min(n - 1, start + CHUNK);
      const idx: number[] = [];
      for (let i = start; i < end; i++) {
        // the second pass over a road already drawn: the quad would z-fight the first
        const o = extend ? 1 : 0;
        if (r0.skip && r0.skip[i - o] && r0.skip[Math.min(r0.n - 1, i + 1 - o)] && r0.skip[Math.max(0, i - o)]) continue;
        for (let c = 0; c < cols.length - 1; c++) {
          const a = i * cols.length + c;
          const b = a + 1;
          const d = a + cols.length;
          const e = d + 1;
          idx.push(a, b, d, b, e, d);
        }
      }
      const geo = new THREE.BufferGeometry();
      for (const [name, a] of Object.entries(attrs)) geo.setAttribute(name, a);
      geo.setIndex(idx);
      geo.boundingSphere = chunkSphere(pos, start * cols.length, (end + 1) * cols.length);
      const mesh = new THREE.Mesh(geo, mat);
      mesh.position.copy(origin);
      mesh.receiveShadow = true;
      mesh.renderOrder = 1;
      this.add(mesh);
    }
  }

}

/**
 * Central Park's lamp post (Henry Bacon's 1907 design, still the park's standard): a slim black cast-iron
 * shaft on a flared base, 3.6 m to the lantern, a round frosted luminaire under a small cap.
 */
function parkLamps(route: Route, halfWidth: number): THREE.Group {
  const iron = new THREE.Color().setRGB(0.05, 0.055, 0.06, THREE.SRGBColorSpace);
  const glass = new THREE.Color().setRGB(0.9, 0.88, 0.8, THREE.SRGBColorSpace);
  return lampRow(route, halfWidth + 1.6, 30, mergeColored([
    [new THREE.CylinderGeometry(0.1, 0.17, 0.7, 10).translate(0, 0.35, 0), iron],
    [new THREE.CylinderGeometry(0.05, 0.075, 2.6, 10).translate(0, 2.0, 0), iron],
    [new THREE.CylinderGeometry(0.11, 0.05, 0.22, 10).translate(0, 3.38, 0), iron],
    [new THREE.SphereGeometry(0.2, 10, 8).scale(1, 1.25, 1).translate(0, 3.7, 0), glass],
    [new THREE.ConeGeometry(0.2, 0.2, 10).translate(0, 4.02, 0), iron],
    [new THREE.SphereGeometry(0.04, 6, 5).translate(0, 4.15, 0), iron],
  ]));
}

/** Street lamps every 32 m, alternating sides (city routes). */
function lamps(route: Route, halfWidth: number, slim = false): THREE.Group {
  // Rio: slimmer galvanised masts; the dark metal read as thick black bars against its low sun
  const pole = new THREE.CylinderGeometry(slim ? 0.04 : 0.06, slim ? 0.065 : 0.09, 6, 8).translate(0, 3, 0);
  const arm = new THREE.BoxGeometry(0.08, 0.08, 1.4).translate(0, 5.95, -0.65);
  const head = new THREE.BoxGeometry(0.34, 0.14, 0.6).translate(0, 5.85, -1.3);
  const metal = slim ? new THREE.Color().setRGB(0.5, 0.52, 0.53, THREE.SRGBColorSpace) : new THREE.Color().setRGB(0.18, 0.2, 0.22, THREE.SRGBColorSpace);
  return lampRow(route, halfWidth + 1.2, 32, mergeColored([
    [pole, metal],
    [arm, metal],
    [head, new THREE.Color(0.25, 0.26, 0.27)],
  ]), slim ? 0.2 : 0.6);
}

function lampRow(route: Route, off: number, every: number, geo: THREE.BufferGeometry, metalness = 0.6): THREE.Group {
  const g = new THREE.Group();
  const mat = patchMaterial(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.5, metalness }), { key: 'lamp' });
  const spacing = Math.round(every / route.step);
  const count = Math.ceil(route.n / spacing);
  const mesh = new THREE.InstancedMesh(geo, mat, count);
  const m = new THREE.Matrix4();
  const q = new THREE.Quaternion();
  const up = new THREE.Vector3(0, 1, 0);
  let k = 0;
  for (let i = 0; i < route.n && k < count; i += spacing) {
    const h = route.heading[i];
    const side = k % 2 ? 1 : -1;
    // the arm (local -Z) reaches over the road
    q.setFromAxisAngle(up, -h + (side > 0 ? Math.PI / 2 : -Math.PI / 2));
    m.compose(
      new THREE.Vector3(route.x[i] + Math.cos(h) * off * side, route.ele[i] - 0.1, route.z[i] + Math.sin(h) * off * side),
      q,
      new THREE.Vector3(1, 1, 1),
    );
    mesh.setMatrixAt(k++, m);
  }
  mesh.count = k;
  mesh.castShadow = true;
  mesh.computeBoundingSphere();
  g.add(mesh);
  return g;
}

/** The strip with one more sample beyond each end, straight on along the end heading. */
function extended(r: Strip): Strip {
  const n = r.n + 2;
  const x = new Float32Array(n), z = new Float32Array(n), ele = new Float32Array(n);
  const heading = new Float32Array(n), grade = new Float32Array(n);
  for (let i = 0; i < r.n; i++) {
    x[i + 1] = r.x[i];
    z[i + 1] = r.z[i];
    ele[i + 1] = r.ele[i];
    heading[i + 1] = r.heading[i];
    grade[i + 1] = r.grade[i];
  }
  for (const [o, a, sgn] of [[0, 0, -1], [n - 1, r.n - 1, 1]] as const) {
    const h = r.heading[a];
    x[o] = r.x[a] + Math.sin(h) * r.step * sgn;
    z[o] = r.z[a] - Math.cos(h) * r.step * sgn;
    ele[o] = r.ele[a];
    heading[o] = h;
    grade[o] = r.grade[a];
  }
  return { n, step: r.step, x, z, ele, heading, grade };
}

function chunkSphere(pos: Float32Array, from: number, to: number): THREE.Sphere {
  const box = new THREE.Box3();
  const v = new THREE.Vector3();
  for (let i = from; i < to; i++) box.expandByPoint(v.fromArray(pos, i * 3));
  return box.getBoundingSphere(new THREE.Sphere());
}

export function mergeColored(parts: [THREE.BufferGeometry, THREE.Color][]): THREE.BufferGeometry {
  const geos = parts.map(([g, c]) => {
    const geo = g.index ? g.toNonIndexed() : g;
    const n = geo.getAttribute('position').count;
    const col = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) c.toArray(col, i * 3);
    geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
    geo.deleteAttribute('uv');
    return geo;
  });
  let total = 0;
  for (const g of geos) total += g.getAttribute('position').count;
  const pos = new Float32Array(total * 3);
  const nor = new Float32Array(total * 3);
  const col = new Float32Array(total * 3);
  let o = 0;
  for (const g of geos) {
    pos.set(g.getAttribute('position').array as Float32Array, o * 3);
    nor.set(g.getAttribute('normal').array as Float32Array, o * 3);
    col.set(g.getAttribute('color').array as Float32Array, o * 3);
    o += g.getAttribute('position').count;
  }
  const out = new THREE.BufferGeometry();
  out.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  out.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
  out.setAttribute('color', new THREE.BufferAttribute(col, 3));
  return out;
}

/** Whether a point lies on the carriageway of the samples around i (some 120 m of road either way). */
function onAsphalt(r: Strip, i: number, x: number, z: number, half: number, skip = 0): boolean {
  const reach = Math.ceil(120 / r.step);
  for (let j = Math.max(0, i - reach); j < Math.min(r.n - 1, i + reach); j++) {
    if (skip && (j >= i ? j - i : i - j - 1) < skip) continue;
    const ax = r.x[j], az = r.z[j], dx = r.x[j + 1] - ax, dz = r.z[j + 1] - az;
    const t = Math.min(1, Math.max(0, ((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz || 1)));
    if ((x - ax - dx * t) ** 2 + (z - az - dz * t) ** 2 < half * half) return true;
  }
  return false;
}
