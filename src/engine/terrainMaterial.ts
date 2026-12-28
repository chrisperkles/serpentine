// Terrain shading: orthophoto as base colour, plus close-range material synthesis.
// The photo is classified per pixel (grass / rock / snow) to add high-frequency
// detail and surface relief near the camera; water (OSM mask or sea level) gets
// sky reflections, waves and sun glints.

import * as THREE from 'three';
import { patchMaterial } from './atmosphere.ts';
import { groundTextures, PAVING_GLSL } from './groundTextures.ts';
import type { Biome } from './biome.ts';
import { markShared } from './dispose.ts';

const blank = new THREE.DataTexture(new Uint8Array([0, 0, 0, 255]), 1, 1);
blank.needsUpdate = true;
markShared(blank);

export const terrainUniforms = {
  uWaterMask: { value: blank as THREE.Texture },
  uCanopy: { value: blank as THREE.Texture },
  uGrassTex: { value: blank as THREE.Texture },
  uRockTex: { value: blank as THREE.Texture },
  uGravelTex: { value: blank as THREE.Texture },
  uMaskOrigin: { value: new THREE.Vector2(0, 0) },
  /** Biome: push OSM meadows to mown green (Alps), read grey ground as limestone (karst), photo sea. */
  uMeadowPush: { value: 1 },
  uBareAbove: { value: 1e5 },
  uKarst: { value: 0 },
  uPhotoSea: { value: 0 },
  /** London: the river is opaque brown-green (never the sky-blue of a lake) and the sea-level rule is off (the route lies 2 to 36 m up). */
  uMurk: { value: 0 },
  uNoSea: { value: 0 },
  /** Mediterranean rock faces (Poly Haven marble_cliff_02, CC0), tri-planar near the camera. */
  uCliffTex: { value: blank as THREE.Texture },
  uCliffNor: { value: blank as THREE.Texture },
  /** Slope range where the cliff scan takes over, and the share of warm ochre in it (biome.cliffSlope, rockOchre). */
  uCliffSlope: { value: new THREE.Vector2(0.42, 0.62) },
  uRockOchre: { value: 1 },
  uMaskSize: { value: new THREE.Vector2(1, 1) },
  /** R beach sand, G sandstone (OSM bare rock and cliffs); blank (all zero) on routes without them. */
  uSurface: { value: blank as THREE.Texture },
  uStoneTint: { value: new THREE.Vector3(1.0, 0.98, 0.94) },
  uStoneLum: { value: 0.36 },
  uSandTint: { value: new THREE.Vector3(1, 1, 1) },
  uSandOn: { value: 0 },
  uMeadowTint: { value: new THREE.Vector3(1, 1, 1) },
  /** City street (biome.streets): pavement beside the road, lawn only inside OSM parks (mask G). */
  uStreet: { value: 0 },
  /** 1: the street ground applies only where the built-up mask (B) is set (biome.townGround, Banff). */
  uTown: { value: 0 },
  /**
   * City ground (biome.lawn, streets, suburb): a procedural turf, pavement, litter, sand and sandstone within ~100 m
   * of the camera, the photo only for colour and layout beyond. uCityKind: 0 park (Central Park), 1 street (Vienna),
   * 2 suburb (Sydney). Colours are linear albedo.
   */
  uCity: { value: 0 },
  uCityKind: { value: 0 },
  uLawnTex: { value: blank as THREE.Texture },
  /** Vegetated cut banks (biome.banks, Alpine lowland): earth, moss and root detail for steep ground near the road. */
  uBankTex: { value: blank as THREE.Texture },
  uBanks: { value: 0 },
  uVillage: { value: 0 },
  /** The showpiece (biome.heroGround): blades of grass carry the relief, so the ground's own grain is calmer. */
  uCalm: { value: 0 },
  /** biome.garrigue: reddish earth, needle litter, rubble and bedded limestone banks. */
  uGarrigue: { value: 0 },
  /** biome.coastLawn: OSM roads are not painted onto banks. */
  uCoast: { value: 0 },
  /** biome.cleanTurf: the showpiece ground up close is turf of one tone, without the photo's smears. */
  uTurf: { value: 0 },
  /** biome.villageStreets: forecourts of asphalt, gravel and paving where the surface mask's blue channel is set. */
  uYards: { value: 0 },
  uSward: { value: 0 },
  uTufted: { value: 0 },
  uVergeA: { value: new THREE.Vector3(0.13, 0.18, 0.08) },
  uVergeB: { value: new THREE.Vector3(0.13, 0.18, 0.08) },
  /** Height bands: lowland (vegetated banks) fades out over x..y, snow fades in over z..w (Alpine 1450,1900,1500,1950). */
  uBands: { value: new THREE.Vector4(1450, 1900, 1500, 1950) },
  /** Rockies (biome.rockies): layered limestone walls, scree, conifer slopes, glacial lakes. */
  uRockies: { value: 0 },
  /** Rise over run of the skyline around the camera, 48 bearings from east through south: what the lakes mirror. */
  uRidge: { value: new Array<number>(48).fill(0) },
  /** Bare buff glacial till (x, z, radius, on): the hoodoo bluff on Banff's Tunnel Mountain Road. */
  uTill: { value: new THREE.Vector4(0, 0, 1, 0) },
  uGrLawn: { value: new THREE.Vector3(0.16, 0.25, 0.07) },
  uGrLeaf: { value: new THREE.Vector3(0.36, 0.17, 0.04) },
  uGrPave: { value: new THREE.Vector3(0.26, 0.255, 0.24) },
  /** Rio: Atlantic sea with surf over the baked sloping sea floor, flat dark lagoon, granite instead of sandstone. */
  uRioSea: { value: 0 },
  uGranite: { value: 0 },
};

/** Beach and sandstone mask over the same area as the water mask (Sydney). */
export function setSurfaceMask(tex: THREE.Texture | null) {
  const old = terrainUniforms.uSurface.value;
  terrainUniforms.uSurface.value = tex ?? blank;
  if (old !== blank && old !== tex) old.dispose();
}

export function setWaterMask(tex: THREE.Texture, x0: number, z0: number, w: number, h: number, canopy?: THREE.Texture) {
  const old = terrainUniforms.uWaterMask.value;
  const oldC = terrainUniforms.uCanopy.value;
  terrainUniforms.uWaterMask.value = tex;
  terrainUniforms.uCanopy.value = canopy ?? blank;
  terrainUniforms.uMaskOrigin.value.set(x0, z0);
  terrainUniforms.uMaskSize.value.set(w, h);
  if (old !== blank && old !== tex) old.dispose();
  if (oldC !== blank && oldC !== canopy) oldC.dispose();
}

let cliffTex: { c: THREE.Texture; n: THREE.Texture } | null = null;

export function setTerrainBiome(b: Biome) {
  terrainUniforms.uMeadowPush.value = b.meadowPush;
  terrainUniforms.uKarst.value = b.karst;
  terrainUniforms.uPhotoSea.value = b.id === 'mediterranean' ? 1 : 0;
  terrainUniforms.uMurk.value = b.murkyWater ? 1 : 0;
  terrainUniforms.uNoSea.value = b.noSea ? 1 : 0;
  terrainUniforms.uCliffSlope.value.set(...(b.cliffSlope ?? [0.42, 0.62]));
  terrainUniforms.uRockOchre.value = b.rockOchre ?? 1;
  terrainUniforms.uBareAbove.value = b.bareAbove ?? 1e5;
  terrainUniforms.uStoneTint.value.set(...(b.stone?.tint ?? [1.0, 0.98, 0.94]));
  terrainUniforms.uStoneLum.value = b.stone?.lum ?? 0.36;
  terrainUniforms.uSandTint.value.set(...(b.sand ?? [1, 1, 1]));
  terrainUniforms.uSandOn.value = b.sand ? 1 : 0;
  terrainUniforms.uRioSea.value = b.rioSea ? 1 : 0;
  terrainUniforms.uGranite.value = b.granite ? 1 : 0;
  terrainUniforms.uMeadowTint.value.set(...(b.lawnTint ?? [1, 1, 1]));
  terrainUniforms.uStreet.value = b.streets || b.townGround ? 1 : 0;
  terrainUniforms.uTown.value = b.townGround ? 1 : 0;
  const city = !!(b.lawn || b.streets || b.suburb);
  terrainUniforms.uCity.value = city || b.townGround ? 1 : 0;
  terrainUniforms.uBands.value.set(...(b.lowlandBand ?? [1450, 1900]), ...(b.snowBand ?? [1500, 1950]));
  terrainUniforms.uRockies.value = b.rockies ? 1 : 0;
  terrainUniforms.uTill.value.w = 0;
  terrainUniforms.uVillage.value = b.buildings === 'danube' || b.buildings === 'seewinkel' ? 1 : 0;
  terrainUniforms.uCalm.value = b.heroGround ? 1 : 0;
  terrainUniforms.uGarrigue.value = b.garrigue ? 1 : 0;
  terrainUniforms.uCoast.value = b.coastLawn ? 1 : 0;
  terrainUniforms.uTurf.value = b.cleanTurf ? 1 : 0;
  terrainUniforms.uYards.value = b.villageStreets && !city ? 1 : 0;
  terrainUniforms.uTufted.value = b.heroGround ? 1 : 0;
  const tones = b.heroGround ? b.heroGrass : undefined;
  terrainUniforms.uVergeA.value.set(...(tones?.green ?? [0.13, 0.18, 0.08])).multiplyScalar(tones ? 0.85 : 1);
  terrainUniforms.uVergeB.value.set(...(tones?.straw ?? [0.13, 0.18, 0.08])).multiplyScalar(tones ? 0.85 : 1);
  // the showpiece's blades outside towns: their ground is one opaque sward (see sward below)
  terrainUniforms.uSward.value = b.heroGround && !city && !b.lawn && !b.streets && !b.londonTrees ? 1 : 0;
  terrainUniforms.uBanks.value = b.banks && !city && b.karst === 0 ? 1 : 0;
  terrainUniforms.uCityKind.value = b.suburb ? 2 : b.streets || b.townGround ? 1 : 0;
  // mown October turf in Central Park, pale cool granite in Vienna, light yellow-green kikuyu and concrete in Sydney
  const gr = b.rioSea
    ? { lawn: [0.1, 0.2, 0.055], leaf: [0.3, 0.2, 0.07], pave: [0.31, 0.3, 0.28] }
    : b.suburb
    ? { lawn: [0.2, 0.235, 0.07], leaf: [0.3, 0.21, 0.08], pave: [0.4, 0.385, 0.35] }
    : b.streets
      ? { lawn: [0.12, 0.18, 0.06], leaf: [0.38, 0.19, 0.05], pave: [0.33, 0.29, 0.23] }
      : b.townGround
        ? { lawn: [0.15, 0.19, 0.07], leaf: [0.38, 0.19, 0.05], pave: [0.3, 0.285, 0.26] }
        : { lawn: [0.094, 0.152, 0.052], leaf: [0.38, 0.17, 0.04], pave: [0.2, 0.2, 0.19] };
  terrainUniforms.uGrLawn.value.set(...(gr.lawn as [number, number, number]));
  terrainUniforms.uGrLeaf.value.set(...(gr.leaf as [number, number, number]));
  terrainUniforms.uGrPave.value.set(...(gr.pave as [number, number, number]));
  if ((b.karst > 0 || !city) && !cliffTex) {
    const load = (f: string, srgb: boolean) => {
      const t = new THREE.TextureLoader().load(f);
      t.wrapS = t.wrapT = THREE.RepeatWrapping;
      t.anisotropy = 8;
      if (srgb) t.colorSpace = THREE.SRGBColorSpace;
      return t;
    };
    cliffTex = { c: markShared(load('/textures/med/cliff.jpg', true)), n: markShared(load('/textures/med/cliff_nor.jpg', false)) };
  }
  terrainUniforms.uCliffTex.value = !city && cliffTex ? cliffTex.c : blank;
  terrainUniforms.uCliffNor.value = b.karst > 0 && cliffTex ? cliffTex.n : blank;
}

export function clearWaterMask() {
  setSurfaceMask(null);
  setWaterMask(blank, 0, 0, 1, 1);
}

const NOISE = /* glsl */ `
float tHash(vec2 p) { p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
float tNoise(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);
  return mix(mix(tHash(i), tHash(i + vec2(1, 0)), u.x), mix(tHash(i + vec2(0, 1)), tHash(i + vec2(1, 1)), u.x), u.y);
}
float tRidge(vec2 p) { return 1.0 - abs(tNoise(p) * 2.0 - 1.0); }
`;

export function terrainMaterial(map: THREE.Texture) {
  if (terrainUniforms.uGrassTex.value === blank) {
    const g = groundTextures();
    terrainUniforms.uGrassTex.value = g.grass;
    terrainUniforms.uRockTex.value = g.rock;
    terrainUniforms.uGravelTex.value = g.gravel;
    terrainUniforms.uLawnTex.value = g.lawn;
    terrainUniforms.uBankTex.value = g.bank;
  }
  const mat = new THREE.MeshLambertMaterial({ map });
  mat.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, terrainUniforms);
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vTWNormal;')
      .replace('#include <beginnormal_vertex>', '#include <beginnormal_vertex>\nvTWNormal = normalize(mat3(modelMatrix) * objectNormal);');
    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <map_pars_fragment>',
        `#include <map_pars_fragment>
uniform sampler2D uWaterMask;
uniform sampler2D uCanopy;
uniform sampler2D uGrassTex;
uniform sampler2D uRockTex;
uniform sampler2D uGravelTex;
uniform vec2 uMaskOrigin;
uniform float uMeadowPush;
uniform float uBareAbove;
uniform float uKarst;
uniform float uStreet;
uniform float uTown;
uniform vec2 uCliffSlope;
uniform float uRockOchre;
uniform float uPhotoSea;
uniform float uMurk;
uniform float uNoSea;
uniform sampler2D uCliffTex;
uniform sampler2D uCliffNor;
uniform vec2 uMaskSize;
uniform sampler2D uSurface;
uniform vec3 uStoneTint;
uniform float uStoneLum;
uniform vec3 uSandTint;
uniform float uSandOn;
uniform float uRioSea;
uniform float uGranite;
uniform float uGarrigue;
uniform float uCoast;
uniform vec3 uMeadowTint;
uniform float uCity;
uniform float uCityKind;
uniform sampler2D uLawnTex;
uniform sampler2D uBankTex;
uniform float uBanks;
uniform float uVillage;
uniform float uCalm;
uniform float uTurf;
uniform float uYards;
uniform float uSward;
uniform float uTufted;
uniform vec3 uVergeA;
uniform vec3 uVergeB;
uniform vec4 uBands;
uniform float uRockies;
uniform float uRidge[48];
uniform vec4 uTill;
uniform vec3 uGrLawn;
uniform vec3 uGrLeaf;
uniform vec3 uGrPave;
varying vec3 vTWNormal;
${NOISE}
${PAVING_GLSL}`,
      )
      .replace(
        '#include <map_fragment>',
        `// tunnel portals: no terrain inside the bore
if (atmoTunnel(vAtmoWorld).x > 0.5) discard;
// coastal routes: the open-sea plane takes over far out (no tile edges or skirts on the horizon)
if (uPhotoSea > 0.5 && vAtmoWorld.y < 0.6 && length(vAtmoWorld.xz - cameraPosition.xz) > 8000.0) discard;
vec3 tPert = vec3(0.0);
float tWater = 0.0;
float tShallow = 0.0;
float tLagoon = 0.0;
float tDetail = 1.0;
float tBump = 0.0;
#ifdef USE_MAP
{
  // PNOA orthophotos are cool and bluish compared with the ground seen from the road
  vec3 photoFix = mix(vec3(1.0), vec3(1.0, 0.97, 0.9), uKarst);
  vec3 img = texture2D(map, vMapUv).rgb * photoFix;
  vec3 imgB = texture(map, vMapUv, 2.5).rgb * photoFix;
  vec3 s = sqrt(max(imgB, vec3(0.0)));
  float mx = max(s.r, max(s.g, s.b));
  float mn = min(s.r, min(s.g, s.b));
  float sat = (mx - mn) / max(mx, 1e-3);
  float L = (s.r + s.g + s.b) / 3.0;
  vec3 wn = normalize(vTWNormal);
  float slope = 1.0 - clamp(wn.y, 0.0, 1.0);
  vec2 p = vAtmoWorld.xz;
  vec3 q = vAtmoWorld;
  float camD = length(vAtmoWorld - cameraPosition);
  float near = 1.0 - smoothstep(40.0, 320.0, camD);
  // Alpine lowland (biome.banks): steep ground beside the road is a vegetated earth bank, not rock; the treeline
  // (about 1450 to 1900 m) hands the old steep-slope rock treatment back, where real cliffs and screes are
  float lowland = uBanks * (1.0 - smoothstep(uBands.x, uBands.y, vAtmoWorld.y));

  // OSM land cover (G meadow, B built-up) keeps mown meadows from reading as gravel
  vec2 lmuv = (vAtmoWorld.xz - uMaskOrigin) / uMaskSize;
  bool inMask = lmuv.x > 0.0 && lmuv.y > 0.0 && lmuv.x < 1.0 && lmuv.y < 1.0;
  vec3 land = inMask ? texture2D(uWaterMask, lmuv).rgb : vec3(0.0);
  vec3 canTex = inMask ? texture2D(uCanopy, lmuv).rgb : vec3(0.0);
  float canopy = smoothstep(0.15, 0.85, canTex.r);
  // town ground (Banff): the street look only where the built-up mask is set
  float uStreetL = uStreet * mix(1.0, smoothstep(0.3, 0.8, land.b), uTown);
  // (cut faces and banks are rock, not verge)
  float verge = smoothstep(0.2, 0.7, canTex.g) * (1.0 - smoothstep(0.18, 0.36, 1.0 - clamp(normalize(vTWNormal).y, 0.0, 1.0)));
  // OSM scree and bare rock: pale stones, never pushed to meadow green
  float scree = smoothstep(0.3, 0.8, canTex.b) * (1.0 - verge);
  // beach sand (R) and sandstone outcrops (G) from OSM, where a route has them (Sydney)
  vec3 sfc = inMask ? texture2D(uSurface, lmuv).rgb : vec3(0.0);
  scree = max(scree, smoothstep(0.3, 0.8, sfc.g) * (1.0 - verge));
  // a route's bare top (scene biomeTweaks.bareAbove): pale ground up there is stone, not meadow
  scree = max(scree, smoothstep(uBareAbove - 60.0, uBareAbove + 80.0, vAtmoWorld.y) * smoothstep(0.34, 0.5, L) * (1.0 - canopy) * (1.0 - verge));
  float meadow = smoothstep(0.3, 0.8, land.g) * (1.0 - smoothstep(0.3, 0.8, land.b)) * (1.0 - canopy) * uMeadowPush * (1.0 - scree);
  float wGrass = max(smoothstep(0.0, 0.07, s.g - max(s.r, s.b) * 0.93), meadow * 0.9) * (1.0 - canopy * 0.85);
  // bright, unsaturated photo pixels are snow only up high: on the Prealps they are mown or dry grass.
  // Pale scree and dry grass on the high passes (Stelvio, Esri) reach L 0.75; snow sits above 0.85
  float wSnow = smoothstep(0.8, 0.9, L) * (1.0 - smoothstep(0.1, 0.22, sat)) * smoothstep(uBands.z, uBands.w, vAtmoWorld.y);
  // (slope is 1 - cos: 0.26 is 42 degrees, 0.42 is 55, 0.6 is 66; lowland banks turn to rock only on the steepest faces)
  float steep = smoothstep(mix(0.26, 0.42, lowland), mix(0.52, 0.6, lowland), slope);
  float wRock = clamp((1.0 - wGrass) * (1.0 - wSnow) * smoothstep(0.24, 0.1, sat) * smoothstep(mix(0.08, 0.2, lowland), mix(0.3, 0.5, lowland), slope), 0.0, 1.0);
  wRock = max(wRock, steep * (1.0 - wSnow));
  wGrass *= 1.0 - wRock;
  // open ground with any colour is grass (mown meadows photograph pale); only grey, bright,
  // unsaturated ground stays gravel
  // gravel needs a truly grey photo pixel, or a built-up area (car parks, yards)
  // (very bright photo pixels below the snow line are old snow patches in the orthophoto: grass)
  float greyish = max(
    smoothstep(0.07, 0.025, sat) * smoothstep(0.42, 0.6, L) * (1.0 - smoothstep(0.62, 0.74, L)),
    smoothstep(0.3, 0.8, land.b) * smoothstep(0.12, 0.05, sat));
  // karst: pale grey, unsaturated ground is bare limestone pavement, not gravel
  float limestone = uKarst * smoothstep(0.16, 0.07, sat) * smoothstep(0.3, 0.5, L) * (1.0 - canopy) * (1.0 - verge);
  wRock = max(wRock, max(limestone, scree * 0.85));
  wGrass *= 1.0 - max(limestone, scree);
  wGrass = max(wGrass, (1.0 - wRock) * (1.0 - wSnow) * (1.0 - greyish) * 0.92 * (1.0 - canopy * 0.85) * mix(1.0, 0.55, uKarst) * (1.0 - uStreetL));
  // city streets: ground is pavement, cobbles and tram bed unless it is a park lawn (mask G) or photographed green
  float lawn = uStreetL * smoothstep(0.3, 0.8, land.g) * (1.0 - wRock);
  wGrass = mix(wGrass, max(lawn * 0.95, smoothstep(0.04, 0.13, s.g - max(s.r, s.b) * 0.93) * (1.0 - wRock) * (1.0 - canopy)), uStreetL);
  float wGravel = (1.0 - wGrass) * (1.0 - wRock) * (1.0 - wSnow);

  // photo grading
  float tl = dot(img, vec3(0.2126, 0.7152, 0.0722));
  // PNOA is exposed brighter than basemap.at: grade the Mediterranean photo gently
  float gGain = mix(1.32, 0.9, uKarst);
  float gSat = mix(1.28, 1.18, uKarst);
  vec3 tc = pow(max(mix(vec3(tl), img, gSat), vec3(0.0)), vec3(mix(1.06, 1.12, uKarst))) * gGain;
  vec3 area = texture(map, vMapUv, 5.0).rgb * photoFix;
  float la = dot(area, vec3(0.2126, 0.7152, 0.0722));
  area = pow(max(mix(vec3(la), area, gSat), vec3(0.0)), vec3(mix(1.06, 1.12, uKarst))) * gGain;
  vec3 wide = texture(map, vMapUv, 7.5).rgb * photoFix;
  float lw = dot(wide, vec3(0.2126, 0.7152, 0.0722));
  wide = pow(max(mix(vec3(lw), wide, 1.2), vec3(0.0)), vec3(1.06)) * 1.32;

  // detail textures (mean ~1): two scales against tiling
  float gd = texture2D(uGrassTex, p * 0.6).r * 2.0 * (0.55 + 0.9 * texture2D(uGrassTex, p * 0.063 + 0.31).r);
  gd = 1.0 + (gd - 1.0) * mix(0.5, 0.3, smoothstep(30.0, 160.0, camD));
  // the grain is projected from above and drags into pale streaks down a steep bank
  gd = mix(gd, 1.0, uTurf * smoothstep(0.14, 0.34, slope));
  vec3 bw = pow(abs(wn), vec3(4.0));
  bw /= (bw.x + bw.y + bw.z);
  float rd = (texture2D(uRockTex, q.zy * vec2(0.13, 0.21)).r * bw.x + texture2D(uRockTex, q.xz * 0.13).r * bw.y + texture2D(uRockTex, q.xy * vec2(0.13, 0.21)).r * bw.z) * 2.0;
  float rd2 = (texture2D(uRockTex, q.zy * 0.037 + 0.5).r * bw.x + texture2D(uRockTex, q.xz * 0.037 + 0.5).r * bw.y + texture2D(uRockTex, q.xy * 0.037 + 0.5).r * bw.z) * 2.0;
  rd = mix(rd, rd * rd2, 0.6);
  rd *= 0.7 + 0.6 * (texture2D(uRockTex, q.xz * 0.021 + q.y * 0.01).r);
  // karst pavement is smooth, rounded limestone: much less crackle than Alpine rock
  rd = 1.0 + (rd - 1.0) * mix(1.0, 0.35, uKarst) * mix(1.0, 0.5, lowland);
  float gv = texture2D(uGravelTex, p * 0.9).r * 2.0;
  float d = 1.0;
  d = mix(d, gd, wGrass);
  d = mix(d, rd, wRock);
  d = mix(d, 1.0 + (gv - 1.0) * 0.55, wGravel * 0.7 * (1.0 - 0.85 * uStreetL));
  d = mix(d, 0.97 + 0.06 * gv, wSnow);
  tDetail = mix(1.0, d, near);
  tBump = (d - 1.0) * near * mix(0.6, mix(2.2, 1.2, lowland), wRock) * mix(1.0, 0.45, uKarst) * mix(1.0, 0.35, uStreetL);

  // close to the camera the photo blurs and smears at grazing angles: keep its colour, not its texels
  float soft = (1.0 - smoothstep(30.0, 180.0, camD));
  vec3 base = mix(tc, area, soft * 0.9);
  // meadows: pull bleached summer-photo grass back to a living green-gold
  float bl = dot(base, vec3(0.3, 0.55, 0.15));
  float grassy = max(max(meadow, wGrass * 0.6 * uMeadowPush), wGrass * 0.9 * uStreetL) * (1.0 - steep) * (1.0 - canopy * (1.0 - uStreetL));
  // two tones: living green and dry straw patches, like mown autumn meadows
  float straw = smoothstep(0.55, 0.8, tNoise(p * 0.035) * 0.7 + tNoise(p * 0.21) * 0.3);
  // mown grass has a fairly constant albedo: clamp bright (snowy or bleached) photo texels
  float blc = min(bl, 0.3 + 0.06 * straw);
  vec3 meadowCol = mix(blc * vec3(0.8, 1.06, 0.5), blc * vec3(1.05, 1.0, 0.62), straw * 0.6) * 1.05 * uMeadowTint;
  float bright = smoothstep(0.5, 0.75, L) * (1.0 - smoothstep(uBands.z, uBands.w, vAtmoWorld.y)) * uMeadowPush * (1.0 - scree);
  base = mix(base, meadowCol, clamp(grassy * 0.6 + bright * 0.9 * (1.0 - canopy), 0.0, 1.0));
  // biome.cleanTurf: the photo's pale smears (the real road a few metres off ours, tracks, dry patches
  // stretched over a bank) become grass of one tone, outside built-up ground
  float turf = uTurf * (1.0 - smoothstep(0.3, 0.8, land.b) * (1.0 - uYards)) * (1.0 - scree) * (1.0 - steep) * (1.0 - canopy) * (1.0 - wSnow) * (1.0 - smoothstep(90.0, 260.0, camD));
  turf *= 1.0 - smoothstep(uBands.z - 100.0, uBands.w, vAtmoWorld.y) * wRock;
  float tb = clamp(bl, 0.1, 0.17 + 0.07 * straw);
  // showpiece ground: never part grass tone, part photo (grey verge and road pixels showed through as soft, milky
  // blotches). A pixel is sward or it is not, with an edge one pixel wide, and the blades stand over that edge
  float swardX = max(max(verge, meadow), max(wGrass, uYards * land.b));
  float swardAA = fwidth(swardX) * 0.7 + 0.02;
  float sward = uSward * smoothstep(0.35 - swardAA, 0.35 + swardAA, swardX) * (1.0 - step(0.5, scree)) * (1.0 - steep) * (1.0 - wSnow)
    * (1.0 - smoothstep(uBands.z - 100.0, uBands.w, vAtmoWorld.y) * wRock) * (1.0 - smoothstep(90.0, 260.0, camD));
  base = mix(base, mix(tb * vec3(0.8, 1.06, 0.5), tb * vec3(1.05, 1.0, 0.62), straw * 0.6) * 1.05 * uMeadowTint,
    turf * max(max(wGrass, verge), uYards * land.b) * 0.92);
  // under the blades the sward takes their warmer tone: a cool ground between them read as milky patches
  base = mix(base, mix(tb * vec3(0.92, 1.05, 0.38), tb * vec3(1.2, 1.02, 0.48), straw * 0.6) * 1.05, sward);
  tDetail = mix(tDetail, mix(1.0, gd, near), sward);
  // in the village the blades thin out with distance: a grain keeps the lawn between them from reading as a smooth sheet
  base *= 1.0 + (tNoise(p * 9.0) - 0.5) * 0.55 * turf * uYards * (1.0 - smoothstep(15.0, 45.0, camD));
  // city streets: pavement is warm grey stone, not the photo's teal or the bleached white of its sunlit squares
  {
    float pl = dot(base, vec3(0.3, 0.55, 0.15));
    vec3 paving = vec3(mix(0.2, min(pl * 0.9, 0.3), 0.55)) * vec3(1.03, 1.0, 0.94);
    base = mix(base, paving, uStreetL * (1.0 - clamp(wGrass * 1.2, 0.0, 1.0)));
  }
  // under the canopy: shaded forest floor, leaf litter close up
  vec3 litter = vec3(0.3, 0.22, 0.14) * (0.7 + 0.6 * tNoise(p * 0.7));
  base = mix(base, base * vec3(0.66, 0.64, 0.6), canopy * 0.75 * (1.0 - uKarst) * (1.0 - 0.6 * uStreetL));
  base = mix(base, litter * (0.6 + 0.4 * dot(base, vec3(0.33))), canopy * near * 0.55 * (1.0 - uKarst) * (1.0 - uStreetL));
  // steep faces: the photo smears vertically, tint rock from the wide average instead
  vec3 rockTint = mix(wide, vec3(dot(wide, vec3(0.33))) * vec3(1.03, 1.0, 0.95), 0.5);
  // karst coasts: the blurred photo mixes in the sea; cliffs and cuts are grey limestone
  rockTint = mix(rockTint, vec3(0.5, 0.48, 0.44) * (0.85 + 0.3 * tNoise(q.xz * 0.08 + q.y * 0.05)), uKarst);
  // lowland faces too steep for plants: layered grey-brown Flysch and marl in beds, mossy stains lower down
  {
    float bedY = q.y * 2.3 + tNoise(q.xz * 0.14) * 2.8 + tNoise(q.xz * 0.7) * 0.5;
    float bedA = smoothstep(0.25, 0.75, 0.5 + 0.5 * sin(bedY * 6.2832));
    float thinB = 0.5 + 0.5 * sin(bedY * 19.0 + tNoise(q.xz * 0.35) * 3.0);
    vec3 flysch = mix(vec3(0.2, 0.19, 0.165), vec3(0.34, 0.315, 0.265), bedA) * (0.88 + 0.2 * thinB) * (0.8 + 0.4 * tNoise(q.xz * 0.5 + q.y * 0.8));
    flysch = mix(flysch, vec3(0.1, 0.13, 0.06), 0.25 * smoothstep(0.55, 0.8, tNoise(q.xz * 0.9 + q.y * 0.12)));
    // the showpiece's faces are pale, fractured limestone in thick uneven beds
    float crack = texture2D(uRockTex, q.zy * vec2(0.31, 0.55)).r * bw.x + texture2D(uRockTex, q.xz * 0.31).r * bw.y + texture2D(uRockTex, q.xy * vec2(0.31, 0.55)).r * bw.z;
    vec3 lime = mix(vec3(0.2, 0.2, 0.185), vec3(0.42, 0.41, 0.37), smoothstep(0.25, 0.75, crack)) * (0.75 + 0.5 * tNoise(q.xz * 0.3 + q.y * 0.9));
    lime = mix(lime, vec3(0.13, 0.155, 0.07), 0.65 * smoothstep(0.45, 0.72, tNoise(q.xz * 0.6 + q.y * 0.35)));
    flysch = mix(flysch, lime, uCalm);
    rockTint = mix(rockTint, flysch * clamp(dot(wide, vec3(0.33)) / 0.2, 0.8, 1.2), lowland * 0.85);
  }
  base = mix(base, rockTint, steep);
  // limestone weathers warm grey with ochre stains (fresh cuts are orange-ochre)
  float ochre = smoothstep(0.45, 0.8, tNoise(q.xz * 0.05 + q.y * 0.03)) * uRockOchre;
  vec3 limeTint = mix(vec3(1.0, 0.95, 0.86), vec3(1.08, 0.88, 0.66), ochre * steep);
  base *= mix(vec3(1.0), limeTint, uKarst * max(limestone, steep));
  // bare limestone reads beige-grey, never snow-white
  float bL = dot(base, vec3(0.3, 0.55, 0.15));
  base = mix(base, base * min(1.0, 0.62 / max(bL, 1e-3)) * vec3(1.0, 0.97, 0.88), uKarst * limestone);
  // the photo was lit by the flight's sun (summer, around midday, from the south-south-east): slopes
  // facing away from it photographed dark and we shade them again, so north-facing valley sides
  // went near-black. Divide that light back out (flat ground unchanged, at most ~2x)
  {
    vec3 Lp = vec3(0.166, 0.766, 0.621); // azimuth ~165°, elevation ~50°
    float flatLit = 0.35 + 0.65 * Lp.y;
    float photoLit = 0.35 + 0.65 * max(dot(wn, Lp), 0.0);
    base *= min(flatLit / photoLit, 1.9);
  }
  // de-light: aerial photos carry the cast shadows of the flight's sun, and we light the ground
  // again; lift near-black photo shadows towards a floor, keeping their hue
  {
    float dl = dot(base, vec3(0.3, 0.55, 0.15));
    float lifted = sqrt(dl * dl + mix(0.085, 0.105, lowland) * mix(0.085, 0.105, lowland));
    // photo shadows are blue (skylight only): lift them towards a vegetation hue, not their own
    vec3 vegHue = mix(mix(vec3(0.82, 1.0, 0.68), vec3(1.0, 0.98, 0.8), uKarst), vec3(0.98, 0.97, 0.94), uStreetL * (1.0 - wGrass));
    float darkW = smoothstep(0.12, 0.02, dl);
    base = mix(base * (lifted / max(dl, 1e-3)), vegHue * lifted, darkW * 0.8);
  }
  float paved = 0.0;
  if (uYards > 0.5) {
    // one hard border: the same 0.5 contour of the mask that stops the blades (Engine.yardAt), with a kerb inside it
    float aa = fwidth(sfc.b) * 0.7 + 0.01;
    // only near-level ground is paved; same limit as the blades' (GroundCover yardFlat)
    float aaS = fwidth(slope) * 0.7 + 0.0005;
    float flatW = 1.0 - smoothstep(0.05 - aaS, 0.05 + aaS, slope);
    float yard = smoothstep(0.5 - aa, 0.5 + aa, sfc.b) * flatW;
    paved = yard;
    if (yard > 0.0) {
      // small granite setts in uneven courses, joints worn wider here and packed with sand or dirt there
      vec2 pw = p + (vec2(tNoise(p * 3.1), tNoise(p * 3.1 + 9.0)) - 0.5) * 0.05;
      float row = floor(pw.y / 0.1);
      float u = pw.x / 0.13 + tHash(vec2(row, 5.0));
      vec2 cell = vec2(floor(u), row);
      vec2 jf = vec2(fract(u), fract(pw.y / 0.1));
      float fine = 1.0 - smoothstep(7.0, 24.0, camD);
      float gap = min(min(jf.x, 1.0 - jf.x) * 0.13, min(jf.y, 1.0 - jf.y) * 0.1);
      float joint = 1.0 - smoothstep(0.004, 0.008 + 0.012 * tNoise(p * 1.3), gap);
      float tone = tHash(cell);
      vec3 sett = mix(vec3(0.27, 0.262, 0.255), vec3(0.34, 0.29, 0.23), tHash(cell + 17.0));
      sett *= 1.0 + (tone - 0.5) * 0.5 * fine;
      vec3 grout = mix(vec3(0.115, 0.1, 0.075), vec3(0.25, 0.215, 0.16), smoothstep(0.3, 0.7, tNoise(p * 0.9)));
      sett = mix(mix(sett, grout, 0.25), mix(sett, grout, joint), fine) * (0.86 + 0.28 * tNoise(p * 0.55));
      // setts on every forecourt (smooth asphalt and gravel read as bald slabs up close), grey or buff by neighbourhood
      base = mix(base, sett * mix(vec3(0.9, 0.92, 0.95), vec3(1.14, 1.06, 0.92), smoothstep(0.35, 0.65, tNoise(p * 0.045 + 17.0))), yard);
      float kerb = (yard - smoothstep(0.57 - aa, 0.57 + aa, sfc.b) * flatW) * (1.0 - smoothstep(50.0, 130.0, camD));
      base = mix(base, vec3(0.44, 0.42, 0.38) * (0.85 + 0.3 * tHash(floor(p / 0.5))), clamp(kerb, 0.0, 1.0));
      wGrass *= 1.0 - yard;
      tDetail = mix(tDetail, 1.0, yard);
      tBump *= 1.0 - yard;
    }
  }
  // vegetated cut banks: grass, moss, crumbling soil and roots that follow the face (tri-planar, no streaks);
  // under the crowns the bank is forest floor, litter and roots
  float bankW = (1.0 - paved) * lowland * smoothstep(0.1, 0.18, slope) * (1.0 - steep) * (1.0 - wSnow) * (1.0 - scree) * (1.0 - smoothstep(90.0, 320.0, camD));
  if (bankW > 0.001) {
    vec3 bq = pow(abs(wn), vec3(3.0));
    bq /= (bq.x + bq.y + bq.z);
    vec3 bt = texture2D(uBankTex, q.zy * 0.34).rgb * bq.x + texture2D(uBankTex, q.xz * 0.34).rgb * bq.y + texture2D(uBankTex, q.xy * 0.34).rgb * bq.z;
    // the same tile at 0.55 m per repeat: the grain you see from the saddle
    vec3 bf = texture2D(uBankTex, q.zy * 1.9 + 0.37).rgb * bq.x + texture2D(uBankTex, q.xz * 1.9 + 0.37).rgb * bq.y + texture2D(uBankTex, q.xy * 1.9 + 0.37).rgb * bq.z;
    float lowN = tNoise(q.xz * 0.09 + q.y * 0.06);
    float midN = tNoise(q.xz * 0.45 + q.y * 0.3 + 3.0);
    float bsteep = smoothstep(0.16, 0.46, slope);
    // bare soil where it is steep, and in patches where the cover broke
    float bare = smoothstep(0.52, 0.8, lowN * 0.55 + midN * 0.25 + (bt.r - 0.5) * 0.5 + bsteep * 0.25 - 0.17);
    float mossW = smoothstep(0.42, 0.7, bt.g);
    float bLum = clamp(dot(base, vec3(0.3, 0.55, 0.15)) / 0.16, 0.65, 1.35);
    vec3 veg = mix(mix(vec3(0.13, 0.185, 0.06), vec3(0.21, 0.235, 0.09), midN), vec3(0.065, 0.125, 0.045), mossW * 0.8) * bLum * (0.82 + 0.36 * bt.r);
    veg *= 0.88 + 0.3 * smoothstep(0.55, 0.85, bt.b);
    // fine tufts and clumps, broad tone patches, and dry straw where the grass has cured
    veg *= (0.76 + 0.48 * bf.r) * (0.9 + 0.2 * smoothstep(0.5, 0.85, bf.b)) * (0.82 + 0.36 * tNoise(q.xz * 0.23 + q.y * 0.15));
    veg = mix(veg, vec3(0.2, 0.18, 0.09) * bLum, smoothstep(0.58, 0.8, tNoise(q.xz * 0.17 + q.y * 0.1 + 9.0)) * 0.55);
    vec3 soil = mix(vec3(0.1, 0.072, 0.047), vec3(0.19, 0.14, 0.09), bt.r) * (0.85 + 0.3 * midN);
    soil = mix(soil, vec3(0.2, 0.185, 0.155) * (0.8 + 0.4 * bt.r), smoothstep(0.3, 0.5, slope) * smoothstep(0.5, 0.8, lowN) * 0.6);
    vec3 bcol = mix(veg, soil, bare);
    vec3 litter = mix(vec3(0.2, 0.135, 0.075), vec3(0.28, 0.2, 0.11), bt.r) * (0.7 + 0.5 * midN);
    bcol = mix(bcol, litter, canopy * 0.6 * (1.0 - mossW * 0.4));
    bcol = mix(bcol, vec3(0.085, 0.062, 0.04), (1.0 - smoothstep(0.2, 0.4, bt.b)) * mix(0.0, 0.5, canopy));
    base = mix(base, bcol, bankW * 0.92);
    tDetail = mix(tDetail, 1.0, bankW);
    tBump = mix(tBump, ((bt.r - 0.5) * 0.4 + (bf.r - 0.5) * 0.35) * (1.0 - smoothstep(30.0, 120.0, camD)), bankW);
  }
  // shaded lowland ground never goes black-green: dark photo shadow under the crowns is lifted to a warm forest floor
  {
    float fl = dot(base, vec3(0.3, 0.55, 0.15));
    base = mix(base, vec3(0.105, 0.1, 0.055) * (0.8 + 0.4 * tNoise(p * 0.6)), lowland * smoothstep(0.085, 0.04, fl) * 0.8);
  }
  // rock faces and cuts near the road: photographed fractured limestone, ochre to grey
  float cliffNear = 1.0 - smoothstep(35.0, 110.0, camD);
  // rock only on steep faces; ~50° banks above road cuts stay garrigue
  // Reserve the inland scan for exposed stone and steep high cuts. Snow and turf keep their colour.
  float high = uBanks * smoothstep(1430.0, 1960.0, q.y);
  float exposed = max(scree, high * smoothstep(0.13, 0.39, slope)) * uBanks * (1.0 - wSnow);
  float cliffW = max(exposed * 0.67, uKarst * smoothstep(uCliffSlope.x * 0.65, uCliffSlope.y * 0.87, slope)) * (1.0 - smoothstep(900.0, 1600.0, camD)) * mix(0.75, 1.0, cliffNear);
  if (cliffW > 0.001) {
    vec3 cw = pow(abs(wn), vec3(5.0));
    cw /= cw.x + cw.y + cw.z;
    // near: rock detail at 5.5 m per repeat; far: the same scan as cliff banding at 40 m
    float sc = 1.0 / 6.5;
    vec3 cc = texture2D(uCliffTex, q.zy * sc).rgb * cw.x + texture2D(uCliffTex, q.xz * sc).rgb * cw.y + texture2D(uCliffTex, q.xy * sc).rgb * cw.z;
    // Crossfade two fixed scales. Varying UV scale with camera distance made rock swim during a ride.
    vec3 outcrop = texture2D(uCliffTex, q.zy / 38.0).rgb * cw.x + texture2D(uCliffTex, q.xz / 38.0).rgb * cw.y + texture2D(uCliffTex, q.xy / 38.0).rgb * cw.z;
    cc = mix(outcrop, cc, cliffNear * 0.81);
    float cl = dot(cc, vec3(0.3, 0.55, 0.15));
    // mostly grey limestone; ochre where the noise says the face is freshly broken. Grey Tramuntana
    // rock (low uRockOchre) is paler and calmer than the scan: lift it and flatten its streaks
    float clg = mix(cl, 0.55, 0.35 * (1.0 - uRockOchre));
    vec3 greyRock = vec3(clg) * vec3(1.04, 1.0, 0.94) * 1.15 * mix(1.45, 1.0, uRockOchre);
    // fresh road cuts: warm ochre limestone in horizontal beds
    float bed = 0.86 + 0.14 * sin(q.y * 4.2 + tNoise(q.xz * 0.3) * 3.0) + 0.06 * sin(q.y * 11.0);
    vec3 rockC = mix(greyRock, cc * 1.12, 0.15 + (0.4 + 0.4 * ochre) * uRockOchre) * bed;
    vec3 slate = mix(vec3(0.19, 0.195, 0.205), vec3(0.42, 0.39, 0.35), tNoise(p * 0.08 + q.y * 0.09));
    rockC = mix(rockC, slate * (0.53 + 1.22 * cl) * bed, uBanks);
    base = mix(base, rockC, cliffW);
    tBump = mix(tBump, (cl - 0.45) * 4.0 * cliffNear, cliffW);
    tDetail = mix(tDetail, 1.0, cliffW); // the scan carries its own detail
  }
  // under pines the Mediterranean floor is dry needle litter, not dark mould
  base = mix(base, mix(base * 0.7, vec3(0.36, 0.29, 0.22) * (0.8 + 0.4 * tNoise(p * 0.5)), 0.65), canopy * uKarst);
  // Mediterranean soil is mid grey-brown (terra rossa, needle litter); the orthophoto's
  // sun-bleached open ground photographs far brighter than it looks from the road
  float soilL = dot(base, vec3(0.3, 0.55, 0.15));
  float soilCap = mix(0.2, 0.38, max(limestone, steep));
  base = mix(base, base * min(1.0, soilCap / max(soilL, 1e-3)) * vec3(1.0, 0.95, 0.88), uKarst);
  // the orthophoto's real road is often wider than or offset from our asphalt ribbon: grey,
  // unsaturated photo pixels in the road corridor become verge (grass in the Alps)
  // (never over paving or the showpiece sward, which are grey or toned on purpose: part-repainted they showed as soft
  // grey-green patches beside the road)
  float photoRoad = verge * smoothstep(0.14, 0.06, sat) * (1.0 - uKarst) * (1.0 - steep) * (1.0 - uStreetL) * (1.0 - max(paved, sward));
  // in the blades' own tones (biome.heroGrass) and with a grain, so it does not lie there as a smooth sheet
  vec3 vergeGrass = mix(uVergeA, uVergeB, smoothstep(0.35, 0.7, tNoise(p * 0.45 + 11.0))) * (0.85 + 0.3 * tNoise(p * 0.8)) * (0.9 + 0.2 * gd);
  vergeGrass *= 1.0 + (tNoise(p * 9.0) - 0.5) * 0.55 * uTufted * (1.0 - smoothstep(15.0, 45.0, camD));
  // Alpine lowland: the verge carries the bank's own clumps and straw so it does not read as a flat painted strip
  if (lowland > 0.001) {
    float vb = texture2D(uBankTex, p * 0.34).r;
    float vf = texture2D(uBankTex, p * 1.9 + 0.37).r;
    vergeGrass *= mix(1.0, (0.78 + 0.44 * vb) * (0.84 + 0.32 * vf), lowland);
    vergeGrass = mix(vergeGrass, vec3(0.2, 0.18, 0.09), lowland * smoothstep(0.6, 0.8, tNoise(p * 0.3 + 4.0)) * 0.4);
  }
  base = mix(base, vergeGrass, photoRoad * 0.9);
  // a patchy gravel seam where the asphalt meets the ground (verge corridor, any slope): grit washed out of the road, not a ditch line
  {
    float gv2 = texture2D(uGravelTex, p * 1.1).r * 2.0;
    float seam = (1.0 - paved) * lowland * smoothstep(0.55, 0.9, canTex.g) * smoothstep(0.58, 0.78, tNoise(p * 0.8) * 0.6 + tNoise(p * 3.1) * 0.4) * (1.0 - canopy * 0.5);
    base = mix(base, vec3(0.25, 0.23, 0.19) * (0.7 + 0.3 * gv2), seam * 0.4);
  }
  // road verges: grey-brown dirt with pale rubble (not the orthophoto's grey asphalt)
  float rubble = smoothstep(0.72, 0.8, tNoise(p * 2.3)) * 0.5 + smoothstep(0.78, 0.86, tNoise(p * 6.1 + 3.0)) * 0.5;
  // laid on from above, a stone on a bank is dragged into a long pale pane
  float lay = 1.0 - smoothstep(0.06, 0.16, slope);
  rubble *= lay;
  vec3 dirt = mix(vec3(0.34, 0.29, 0.24), vec3(0.46, 0.44, 0.39), rubble * 0.6) * (0.82 + 0.3 * tNoise(p * 0.9));
  base = mix(base, dirt, uKarst * verge * (1.0 - steep * 0.6) * 0.85);
  // Mallorca's forest floor and banks (biome.garrigue): the orthophoto gives one pale sand, the real ground is
  // reddish earth, rust needle litter under the pines, pale rubble, dry grass; cuts are limestone in beds
  if (uGarrigue > 0.5 && q.y > 1.5) {
    float close = 1.0 - smoothstep(60.0, 260.0, camD);
    float fine = 1.0 - smoothstep(25.0, 90.0, camD);
    float n1 = tNoise(p * 0.21), n2 = tNoise(p * 0.83 + 3.0), n3 = tNoise(p * 3.3 + 9.0);
    float gv = texture2D(uGravelTex, p * 0.9).r * 2.0;
    vec3 earth = mix(vec3(0.17, 0.082, 0.04), vec3(0.27, 0.155, 0.078), n1) * (0.82 + 0.36 * n2) * mix(1.0, gv, 0.6 * fine * mix(0.35, 1.0, lay));
    vec3 needle = mix(vec3(0.15, 0.062, 0.022), vec3(0.3, 0.14, 0.045), n3 * fine + 0.5 * (1.0 - fine)) * (0.8 + 0.4 * n2);
    float under = smoothstep(0.32, 0.62, canopy + (n2 - 0.5) * 0.5);
    vec3 floorC = mix(earth, needle, under * 0.85);
    float straw = smoothstep(0.56, 0.72, tNoise(p * 0.13 + 21.0) * 0.7 + n2 * 0.3) * (1.0 - under);
    floorC = mix(floorC, vec3(0.3, 0.235, 0.1) * (0.75 + 0.5 * n3), straw * 0.75);
    // half-buried limestone: plates with a dark rim
    float plate = tNoise(p * 0.9 + 31.0) * 0.6 + tNoise(p * 2.7) * 0.3 + n3 * 0.1;
    float level = 1.0 - smoothstep(0.05, 0.11, slope);
    float stone = smoothstep(0.69, 0.71, plate) * level;
    floorC *= 1.0 - 0.45 * smoothstep(0.65, 0.69, plate) * (1.0 - stone) * level * close;
    floorC = mix(floorC, vec3(0.4, 0.36, 0.27) * (0.6 + 0.5 * n3) * mix(1.0, gv, 0.8), stone);
    float pebble = smoothstep(0.74, 0.8, tNoise(p * 7.0)) * fine * lay;
    floorC = mix(floorC, vec3(0.45, 0.42, 0.34), pebble * 0.7);
    // up to where the rock beds take over: between the two the bare photo showed, smeared down the cut
    float flat_ = (1.0 - smoothstep(0.34, 0.5, slope)) * (1.0 - smoothstep(350.0, 800.0, camD));
    base = mix(base, floorC, flat_ * mix(0.6, 0.93, close));
    // the banks: beds of 30 to 60 cm, joints across them, shade under every lip, earth and scrub on the ledges
    float bank = smoothstep(0.34, 0.5, slope) * (1.0 - smoothstep(250.0, 700.0, camD));
    if (bank > 0.001) {
      vec2 rq = vec2(q.x + q.z, q.y);
      float grain = texture2D(uRockTex, rq * 0.37).r * 2.0, grain2 = texture2D(uRockTex, rq * 0.09 + 0.3).r * 2.0;
      // every block a metre or two long sits a little higher or lower than its neighbour
      float bedY = q.y * 2.1 + 0.6 * tNoise(q.xz * 0.11) + 0.3 * fract(sin(floor(rq.x * 0.6 + 0.4 * grain2) * 37.1) * 4375.5) + 0.35 * (grain - 1.0);
      float f = fract(bedY);
      float tone = fract(sin(floor(bedY) * 91.7) * 4375.5);
      float thinW = 1.0 - smoothstep(0.05, 0.3, fwidth(bedY));
      float lip = mix(0.86, smoothstep(0.0, 0.3, f) * (0.9 + 0.12 * f), thinW);
      float joint = smoothstep(0.04, 0.0, abs(tNoise(vec2((q.x + q.z) * 0.9, floor(bedY) * 3.7)) - 0.5)) * thinW;
      vec3 rk = mix(vec3(0.27, 0.215, 0.14), vec3(0.5, 0.46, 0.36), tone * 0.25 + 0.75 * tNoise(q.xz * 0.4 + q.y * 0.6));
      rk = mix(rk, vec3(0.19, 0.18, 0.16), smoothstep(0.55, 0.8, tNoise(vec2((q.x + q.z) * 0.33, q.y * 0.09))) * 0.6);
      rk *= (0.6 + 0.45 * lip) * (1.0 - 0.45 * joint) * clamp(grain * grain2, 0.45, 1.5);
      float soil = smoothstep(0.62, 0.75, tNoise(q.xz * 0.19 + q.y * 0.13 + 7.0)) * (1.0 - smoothstep(0.3, 0.5, slope));
      base = mix(base, mix(rk, floorC * 0.9, soil), bank);
      tDetail = mix(tDetail, 1.0, bank);
      tBump = mix(tBump, (lip - 0.6) * 1.6 * (1.0 - smoothstep(60.0, 200.0, camD)), bank);
    }
  }
  // scree is pale grey stone, never snow-white or smooth: cap its value, mottle it with stones and
  // the odd plant (Mont Ventoux's top)
  {
    float sL = dot(base, vec3(0.3, 0.55, 0.15));
    vec3 stone = base * min(1.0, uStoneLum / max(sL, 1e-3)) * uStoneTint;
    stone *= 0.78 + 0.3 * tNoise(p * 0.09) + 0.14 * (tNoise(p * 0.7) - 0.5);
    base = mix(base, stone, scree * (1.0 - uKarst));
  }
  // Exposed passes: fine fans of scree breaking up the bleached summer aerial imagery.
  if (high > 0.0 || exposed > 0.0) {
    float ledges = tNoise(q.xz * 0.084 + vec2(q.y * 0.17, -q.y * 0.03));
    float highW = high * (1.0 - wSnow) * (1.0 - canopy);
    float ochre = smoothstep(0.31, 0.72, ledges) * wGrass;
    vec3 turf = mix(vec3(0.26, 0.231, 0.171), vec3(0.34, 0.31, 0.167), ochre);
    float lum = dot(base, vec3(0.3, 0.55, 0.15));
    vec3 talus = mix(turf, vec3(0.28, 0.267, 0.246), max(scree, wRock));
    base = mix(base, talus * clamp(lum * 3.2, 0.24, 1.28), highW * 0.63);
    float gravelW = max(exposed, highW * 0.45) * near;
    base *= 1.0 + gravelW * (0.31 * (gv - 1.0) + 0.32 * (ledges - 0.5));
    tBump += (gv - 1.0) * 0.26 * gravelW;
  }
  // suburbs: the photo of built-up land is a patchwork of roofs, shadows and tarmac in odd pastels; calm it to
  // a warm olive-grey that reads as nature strip and garden from the road
  {
    float bltS = smoothstep(0.3, 0.8, land.b) * uSandOn * (1.0 - scree);
    float bl2 = dot(base, vec3(0.3, 0.55, 0.15));
    base = mix(base, vec3(bl2) * vec3(0.98, 1.02, 0.78), 0.65 * bltS);
  }
  // beach sand: pale warm, nearly flat, wind-rippled a little
  {
    float sandW = smoothstep(0.3, 0.8, sfc.r) * uSandOn * (1.0 - scree);
    vec3 sandC = vec3(0.78, 0.67, 0.47) * uSandTint * (0.92 + 0.16 * tNoise(p * 0.5) + 0.06 * (tNoise(p * 3.1) - 0.5));
    base = mix(base, sandC, sandW * 0.9);
    tDetail = mix(tDetail, 1.0, sandW);
  }

  // ---- city ground: parks, streets and suburbs get a real surface up close (turf, litter, slabs, sand, sandstone);
  // the photo only carries colour and layout. Everything below is gated on uCity: the other routes skip it
  if (uCity > 0.5) {
    float bl0 = dot(base, vec3(0.3, 0.55, 0.15));
    float gpix = gPix(p);
    float ypix = fwidth(q.y);
    float cwgt = 1.0 - smoothstep(200.0, 900.0, camD);
    float greenPh = smoothstep(0.05, 0.12, s.g - max(s.r, s.b) * 0.93);
    bool vienna = uCityKind > 0.5 && uCityKind < 1.5;
    bool suburbK = uCityKind > 1.5;
    // lawn or paved: Vienna lawns only inside OSM parks (crisp border) or where the photo is clearly green
    // OSM carriageways (surface mask B) are asphalt; Vienna's wider real lanes also show as dark photo
    // (edges crisp at any distance: the mask is 3 m per texel, its 0.5 contour is the carriageway edge)
    float fwb = fwidth(sfc.b) * 0.7 + 0.02;
    float roadM = smoothstep(0.5 - fwb, 0.5 + fwb, sfc.b);
    float fwg = fwidth(land.g) * 0.7 + 0.02;
    float wlaw = vienna ? max(smoothstep(0.5 - fwg, 0.5 + fwg, land.g), greenPh * 0.8 * (1.0 - smoothstep(0.1, 0.3, land.b))) : (suburbK ? 1.0 : 1.0 - greyish * (1.0 - greenPh * 0.5));
    // the photo's road wider than our ribbon: grass beside the kerb in parks and suburbs
    if (!vienna) wlaw = max(wlaw, verge * (1.0 - steep));
    // an OSM road beside ours lands on our cut bank: no real road lies on a slope like that
    roadM *= 1.0 - uCoast * smoothstep(0.012, 0.035, slope);
    wlaw *= 1.0 - roadM;
    // sandstone (Sydney): OSM outcrops and cliffs, and slopes steeper than ~40 degrees
    float fwsg = fwidth(sfc.g) * 0.7 + 0.02;
    float fwsr = fwidth(sfc.r) * 0.7 + 0.02;
    float sstW = uSandOn * max(smoothstep(0.5 - fwsg, 0.5 + fwsg, sfc.g), smoothstep(0.38, 0.6, slope));
    float rk = mix(wRock, sstW, uSandOn);
    float cw2 = cwgt * (1.0 - rk) * mix(1.0, smoothstep(0.3, 0.8, land.b), uTown);
    if (cw2 > 0.001 || sstW > 0.001) {
      vec2 pr = vec2(p.x * 0.8 - p.y * 0.6, p.x * 0.6 + p.y * 0.8);
      float m1 = tNoise(pr * 0.16);
      float m2 = tNoise(pr * 0.8 + 7.3);
      float m3 = tNoise(pr * 0.045 + 11.0);
      float gv = texture2D(uGravelTex, p * 1.3).r * 2.0;
      // turf: fine grain over soft mottling, a few dry yellow patches; the colour follows the photo's brightness
      float gt1 = texture2D(uLawnTex, p * 0.42).r * 2.0;
      float gt2 = texture2D(uLawnTex, vec2(p.y, -p.x) * 0.29 + 0.37).r * 2.0;
      float gt3 = texture2D(uLawnTex, p * 1.9 + 0.17).r * 2.0;
      float grain = mix(1.0, gt1 * (0.8 + 0.2 * gt2) * (0.7 + 0.3 * gt3), 0.95);
      float dry = smoothstep(0.5, 0.8, m3 * 0.6 + m1 * 0.4);
      dry = max(dry, smoothstep(0.2, 0.4, slope) * 0.7);
      vec3 lc = uGrLawn * (0.8 + 0.4 * m1) * (0.93 + 0.14 * m2);
      lc = mix(lc, lc * vec3(1.25, 1.08, 0.6), dry * 0.65);
      lc *= clamp(bl0 / max(dot(uGrLawn, vec3(0.3, 0.55, 0.15)), 1e-3), 0.9, 1.12) * grain;
      // under the crowns the turf thins to bare earth and leaf litter
      // (the noise is turned off the grid axes: value-noise cells read as square tiles under a crown)
      float soilW = smoothstep(0.4, 0.85, canopy * 1.0 + (m2 - 0.5) * 0.7 + (tNoise(pr * 0.31) - 0.5) * 0.6) * wlaw * 0.9;
      vec3 lit = mix(vec3(0.15, 0.105, 0.06), vec3(0.23, 0.15, 0.07), tNoise(pr * 1.3)) * (0.75 + 0.5 * tNoise(pr * 4.1));
      float lf = smoothstep(0.62, 0.72, tNoise(pr * 11.0 + 2.0)) * (1.0 - smoothstep(8.0, 40.0, camD));
      lit = mix(lit, uGrLeaf * (0.8 + 0.4 * tNoise(pr * 23.0)), lf * 0.5);
      if (uCityKind < 0.5) {
        // Thin, uneven turf beneath open-grown trees, without a solid disc of dirt at each trunk.
        float breaks = smoothstep(0.26, 0.8, 0.48 * m2 + 0.32 * m1 + 0.2 * gt2);
        soilW *= 0.12 + 0.57 * breaks;
        lc *= (0.79 + 0.42 * m3) * (1.0 - 0.22 * canopy);
        lc = mix(lc, vec3(0.56, 0.21, 0.023), lf * canopy * breaks * 0.7);
      }
      lc = mix(lc, lit, soilW);
      // paved: dark asphalt where the photo is dark; slabs (Vienna) or pale concrete and pavers elsewhere
      vec2 sid = vec2(0.0);
      float jt = vienna ? gJoint(p, vec2(0.62, 0.92), 0.014, gpix, sid) : 0.0;
      float slabTone = vienna ? mix(1.0, 0.9 + 0.2 * gHash(sid), 1.0 - smoothstep(0.1, 0.45, gpix / 0.62)) : 1.0;
      vec3 pc = uGrPave * slabTone * (0.92 + 0.16 * gv) * (0.95 + 0.1 * m2);
      pc = mix(pc, pc * 0.45, jt);
      float asph = max(roadM, vienna ? smoothstep(0.17, 0.09, la) : 0.0);
      vec3 asphC = vec3(0.098, 0.1, 0.105) * (0.82 + 0.3 * gv) * (0.85 + 0.3 * m1) * mix(1.0, 0.8, smoothstep(0.62, 0.72, tNoise(p * 0.3 + 5.0)));
      pc = mix(pc, asphC, asph);
      vec3 cityCol = mix(pc, lc, wlaw);
      // Rio: the open ground inland is pedra portuguesa (pale limestone cubes, black basalt waves in places) broken up by
      // kerbed planting beds, not one grey slab
      if (uRioSea > 0.5) {
        // (not on the shore ramp down to the water)
        vec2 mq = (p - uMaskOrigin) / uMaskSize, mr = 14.0 / uMaskSize;
        float byWater = max(max(texture2D(uWaterMask, mq + vec2(mr.x, mr.y)).r, texture2D(uWaterMask, mq - mr).r),
          max(texture2D(uWaterMask, mq + vec2(mr.x, -mr.y)).r, texture2D(uWaterMask, mq + vec2(-mr.x, mr.y)).r));
        float open = (1.0 - roadM) * (1.0 - wlaw) * (1.0 - smoothstep(0.012, 0.05, slope)) * smoothstep(1.3, 1.9, vAtmoWorld.y) * (1.0 - smoothstep(0.1, 0.5, byWater));
        float fine = 1.0 - smoothstep(0.03, 0.1, gpix);
        float cube = mix(1.0, 0.72 + 0.56 * gHash(floor(p * 9.0)), fine);
        float wf = 1.0 - smoothstep(0.25, 0.8, gpix);
        float ph = (p.x * 0.8 + p.y * 0.6) * 0.42 + 0.55 * sin((p.x * 0.6 - p.y * 0.8) * 0.9);
        float wave = mix(0.3, smoothstep(0.62, 0.68, fract(ph)) * (1.0 - smoothstep(0.94, 1.0, fract(ph))), wf) * smoothstep(0.55, 0.62, tNoise(p * 0.028 + 2.0));
        vec3 stone = mix(vec3(0.44, 0.39, 0.31), vec3(0.11, 0.1, 0.088), wave) * cube * (0.9 + 0.2 * m1);
        float bn = tNoise(p * 0.085 + 4.0);
        float bed = smoothstep(0.6, 0.615, bn);
        float kerbB = smoothstep(0.575, 0.59, bn) * (1.0 - bed);
        float tuft = tNoise(p * 1.7) * 0.6 + tNoise(p * 6.0) * 0.4;
        vec3 plant = mix(vec3(0.03, 0.075, 0.018), vec3(0.12, 0.2, 0.05), tuft) * (0.85 + 0.3 * m2);
        stone = mix(mix(stone, vec3(0.5, 0.48, 0.43), kerbB), plant, bed);
        cityCol = mix(cityCol, stone, open);
      }
      // a pale edge stone where a park's lawn meets the pavement (Vienna)
      if (vienna) {
        float sd = (land.g - 0.5) * 3.0;
        float es = (1.0 - smoothstep(0.05, 0.1, abs(sd))) * (1.0 - smoothstep(30.0, 70.0, camD)) * (1.0 - asph);
        cityCol = mix(cityCol, vec3(0.33, 0.32, 0.3) * (0.9 + 0.2 * gv), es * 0.9);
      }
      // beach sand: pale, wind-rippled, darker and smoother in the wet band at the water line
      if (uSandOn > 0.5) {
        // (crisp edge; sand does not lie on a 30 degree slope or on a headland ten metres up)
        float sandW = smoothstep(0.5 - fwsr, 0.5 + fwsr, sfc.r) * (1.0 - scree) * (1.0 - smoothstep(0.3, 0.5, slope)) * (1.0 - smoothstep(5.0, 10.0, vAtmoWorld.y));
        if (uRioSea > 0.5) {
          // Rio: the baked beach is a 4.5 % ramp from the water line up to the 3 m of the promenade and the streets, and the OSM
          // sand polygons are patchy (Copacabana is a relation of loose segments), so low flat ground that is not the lagoon's bank is sand
          vec2 mo = (p - uMaskOrigin) / uMaskSize;
          float nearLag = 0.0;
          for (int k = 0; k < 4; k++) {
            vec2 off = vec2(k < 2 ? 14.0 : -14.0, (k == 0 || k == 3) ? 14.0 : -14.0) / uMaskSize;
            nearLag = max(nearLag, texture2D(uWaterMask, mo + off).r);
          }
          float hs = smoothstep(0.2, 0.5, vAtmoWorld.y) * (1.0 - smoothstep(2.55, 2.95, vAtmoWorld.y)) * (1.0 - smoothstep(0.02, 0.06, slope));
          sandW = max(sandW, hs * (1.0 - smoothstep(0.1, 0.5, nearLag)) * (1.0 - verge) * (1.0 - roadM) * (1.0 - scree));
        }
        float wet = 1.0 - smoothstep(0.25, 1.0, vAtmoWorld.y + (tNoise(p * 0.6) - 0.5) * 0.4);
        vec3 sandC = vec3(0.74, 0.65, 0.47) * mix(vec3(1.0), uSandTint, 0.5) * (0.93 + 0.14 * tNoise(p * vec2(0.5, 2.4)) + 0.1 * (gv - 1.0));
        if (uRioSea > 0.5) {
          sandC *= vec3(0.82, 0.76, 0.66) * (0.93 + 0.12 * tNoise(p * 0.12));
        }
        sandC *= mix(1.0, 0.62, wet * sandW);
        cityCol = mix(cityCol, sandC, sandW);
      }
      float tb = (m2 - 0.5) * 0.02 * wlaw;
      base = mix(base, cityCol, cw2);
      tDetail = mix(tDetail, 1.0, cw2);
      tBump = mix(tBump, tb, cw2);
      // sandstone: golden-brown beds, thin bedding lines, dark weathering streaks, over a larger range
      if (sstW > 0.001) {
        float cws = 1.0 - smoothstep(150.0, 600.0, camD);
        float bedY = q.y * 1.1 + 2.0 * tNoise(q.xz * 0.09) + 0.6 * tNoise(q.xz * 0.5);
        float thick = smoothstep(0.35, 0.65, 0.5 + 0.5 * sin(bedY * 6.2832));
        float thinW = 1.0 - smoothstep(0.08, 0.35, ypix * 4.5);
        float thin = (0.5 + 0.5 * sin((bedY * 4.3 + tNoise(q.xz * 0.3) * 2.0) * 6.2832)) * thinW;
        float streak = tNoise(vec2(q.x * 0.7 + q.z * 0.7, q.y * 0.07));
        vec3 sst = mix(vec3(0.34, 0.215, 0.105), vec3(0.55, 0.385, 0.2), thick) * (1.0 - 0.28 * thin) * (0.78 + 0.34 * streak);
        if (uGranite > 0.5) {
          // Rio's gneiss and granite: smooth grey-brown faces, no bedding, dark water streaks running down the slope
          float gv1 = tNoise(vec2(q.x * 0.35 + q.z * 0.35, q.y * 0.045));
          float gv2 = tNoise(vec2(q.x * 1.3 + q.z * 1.3, q.y * 0.11) + 5.0);
          float runs = smoothstep(0.52, 0.8, gv1 * 0.65 + gv2 * 0.5);
          vec3 gr = mix(vec3(0.25, 0.225, 0.2), vec3(0.4, 0.365, 0.32), tNoise(q.xz * 0.05 + q.y * 0.03));
          gr = mix(gr, vec3(0.1, 0.095, 0.09), runs * 0.7);
          gr *= 0.9 + 0.2 * tNoise(q.xz * 0.6 + q.y * 0.4);
          sst = gr * mix(1.0, clamp(rd, 0.5, 1.5), 0.4);
        }
        sst *= mix(1.0, clamp(rd, 0.45, 1.7), 0.5);
        base = mix(base, sst, sstW * cws);
        tDetail = mix(tDetail, 1.0, sstW * cws);
      }
    }
  }
  // The Atlantic forest wraps the lower slopes. Granite ribs emerge
  // through the canopy where the domes become too steep for trees.
  if (uGranite > 0.5 && q.y > 28.0) {
    float canopyN = 0.65 * tNoise(p * 0.068) + 0.35 * tNoise(p * 0.24);
    float dome = smoothstep(0.22, 0.52, slope + 0.16 * (canopyN - 0.5));
    float flow = tNoise(vec2(dot(p, vec2(0.13,0.07)), q.y * 0.015));
    vec3 rain = mix(vec3(0.022,0.051,0.027), vec3(0.088,0.155,0.044), canopyN);
    vec3 faceC = mix(vec3(0.087,0.077,0.067), vec3(0.30,0.27,0.235), flow);
    float forestW = smoothstep(28.0,90.0,q.y) * (1.0 - max(land.b, verge)) * (1.0 - sfc.b);
    base = mix(base, mix(rain, faceC, dome), 0.8 * forestW);
  }
  // Rio: nothing sloping is paved. The banks and hillsides beside the streets are thick with growth, granite
  // showing through where they are steepest (they read as grey heaps of paving slabs).
  if (uRioSea > 0.5) {
    float bankG = smoothstep(0.012, 0.055, slope + 0.03 * (tNoise(p * 0.3) - 0.5)) * (1.0 - sfc.b * (1.0 - smoothstep(0.07, 0.12, slope)));
    if (bankG > 0.001) {
      // the ground under the plants (rioBank.ts): the photo grass, projected on three planes by the normal so it keeps its
      // grain on a face of any heading. No value noise stretched down the slope: that read as smeared bands
      vec3 tw3 = pow(abs(wn), vec3(4.0));
      tw3 /= tw3.x + tw3.y + tw3.z;
      vec2 ax = vec2(p.y, q.y), az = vec2(p.x, q.y);
      float grain = dot(tw3, vec3(texture2D(uGrassTex, ax * 0.55).r, texture2D(uGrassTex, p * 0.55).r, texture2D(uGrassTex, az * 0.55).r)) * 2.0;
      float c3 = tNoise(p * 0.11 + 8.0);
      vec3 growth = mix(vec3(0.045, 0.085, 0.022), vec3(0.085, 0.125, 0.032), c3) * (0.25 + 0.75 * grain);
      growth = mix(growth, vec3(0.11, 0.075, 0.045) * grain, smoothstep(0.62, 0.8, tNoise(p * 0.45 + 3.0)) * 0.7);
      vec3 rockG = mix(vec3(0.09, 0.08, 0.07), vec3(0.27, 0.24, 0.2), tNoise(vec2((q.x + q.z) * 0.4, q.y * 0.06)));
      growth = mix(growth, rockG, 0.6 * smoothstep(0.35, 0.55, slope) * smoothstep(0.5, 0.75, c3));
      base = mix(base, growth, bankG);
      tDetail = mix(tDetail, 1.0, bankG);
      tBump = mix(tBump, (grain - 1.0) * 0.12, bankG * (1.0 - smoothstep(30.0, 100.0, camD)));
    }
  }
  if (uVillage > 0.5) {
    // Pale stone aprons along the village street, fading back into the garden.
    float yard = smoothstep(0.35, 0.85, land.b) * verge * (1.0 - smoothstep(70.0, 170.0, camD));
    vec2 block;
    float seam = gJoint(p, vec2(0.48, 0.32), 0.013, gPix(p), block);
    float grain = texture2D(uGravelTex, p * 1.3).r * 2.0;
    vec3 stone = vec3(0.33, 0.30, 0.25) * (0.73 + 0.2 * grain + 0.14 * gHash(block)) * (1.0 - 0.38 * seam);
    base = mix(base, stone, yard);
    tDetail = mix(tDetail, 1.0, yard);
  }
  // ---- Rockies (biome.rockies): above the valley floor the Esri photo is a green smear, so the slopes are
  // painted from the geology instead: dark conifer forest below the tree line, pale scree fans at the foot of the
  // walls, and bare limestone and shale in layers that dip to the south-west; snow only on the summits.
  // The photo keeps the large shadows and gullies (through the blurred luminance), nothing else.
  if (uRockies > 0.5) {
    float hh = vAtmoWorld.y;
    float mtn = max(smoothstep(1540.0, 1720.0, hh), smoothstep(0.09, 0.2, slope) * smoothstep(1470.0, 1560.0, hh));
    // Dry grasses and darker ground beneath the spruce canopy. Keep
    // pavement, mapped roads and the scree mask intact.
    if (mtn < 1.0 && camD < 1200.0) {
      float patchiness = 0.66 * tNoise(p * 0.061) + 0.34 * tNoise(p * 0.38);
      vec3 strawC = mix(vec3(0.145,0.154,0.066), vec3(0.38,0.29,0.134), smoothstep(0.22,0.78,patchiness));
      strawC = mix(strawC, vec3(0.057,0.066,0.034), canopy * 0.93);
      float meadowW = (1.0 - smoothstep(0.15,0.65,land.b + sfc.b + scree)) * (1.0 - verge);
      base = mix(base, strawC, meadowW * 0.51 * (1.0 - mtn) * (1.0 - smoothstep(620.0,1200.0,camD)));
    }
    if (mtn > 0.001) {
      float wl = mix(1.0, clamp(dot(wide, vec3(0.3, 0.55, 0.15)) / 0.32, 0.7, 1.35), 0.5);
      // beds: a plane dipping ~38 degrees towards the south-west (+x is east, +z south)
      vec3 nb = normalize(vec3(-0.707 * 0.78, 1.0, 0.707 * 0.78));
      // beds stay near their plane: a strong warp swirled them like marble
      float warp = (tNoise(q.xz * 0.004) - 0.5) * 42.0 + (tNoise(q.xz * 0.03 + q.y * 0.015) - 0.5) * 16.0;
      float bc = dot(q, nb) + warp;
      // grey limestone with buff dolomite and dark shale; soft boundaries, no repeating period
      vec3 rc = mix(vec3(0.215, 0.214, 0.208), vec3(0.248, 0.233, 0.203), smoothstep(0.5, 0.75, tNoise(vec2(bc / 52.0, 3.7))) * 0.7);
      rc = mix(rc, vec3(0.15, 0.148, 0.145), smoothstep(0.64, 0.8, tNoise(vec2(bc / 31.0, 9.3))) * 0.55);
      rc *= 0.9 + 0.2 * tNoise(vec2(bc / 7.0, q.x * 0.006 + 8.1));
      // ledges: a shadow line under each, broken off after a few dozen metres
      float ledge = smoothstep(0.7, 0.96, fract(bc / 27.0 + tNoise(q.xz * 0.011) * 1.7)) * smoothstep(0.38, 0.66, tNoise(q.xz * 0.028 + q.y * 0.01));
      rc *= 1.0 - 0.24 * ledge * (1.0 - smoothstep(1800.0, 6000.0, camD));
      // couloirs and water stains run down the fall line and cut across the beds
      // across the face, whichever way it looks: one fixed diagonal gave horizontal zebra bands on half of them
      vec3 fn = normalize(vTWNormal);
      float side = smoothstep(0.35, 0.65, abs(fn.x) / max(abs(fn.x) + abs(fn.z), 1e-3));
      float fall = mix(tNoise(vec2(q.x * 0.022, q.y * 0.003)), tNoise(vec2(q.z * 0.022 + 7.0, q.y * 0.003)), side);
      float fall2 = mix(tNoise(vec2(q.x * 0.085, q.y * 0.01)), tNoise(vec2(q.z * 0.085 + 3.0, q.y * 0.01)), side);
      rc *= (1.0 - 0.45 * smoothstep(0.58, 0.8, fall)) * (0.82 + 0.36 * fall2);
      // broken buttresses and darker recesses; sub-pixel joints fade into the rock at long range
      vec2 faceUV = vec2((q.x - q.z * 0.62) * 0.018, hh * 0.0045);
      float rib = smoothstep(0.23, 0.84, tRidge(faceUV + 0.58 * tNoise(p * 0.008)));
      rc *= (0.68 + 0.6 * rib) * wl;
      // forest: dark spruce and pine with gold aspen patches in the lower valley sides
      float fN = tNoise(q.xz * 0.012) * 0.6 + tNoise(q.xz * 0.06) * 0.4;
      vec3 forest = mix(vec3(0.024, 0.042, 0.026), vec3(0.042, 0.06, 0.032), fN) * (0.7 + 0.3 * tNoise(q.xz * 0.5) + 0.3 * tNoise(q.xz * 0.13) + 0.2 * tNoise(q.xz * 0.04)) * wl;
      float aspen = smoothstep(0.66, 0.78, tNoise(q.xz * 0.011 + 5.0)) * smoothstep(0.55, 0.75, tNoise(q.xz * 0.09)) * (1.0 - smoothstep(1700.0, 1950.0, hh));
      forest = mix(forest, vec3(0.2, 0.14, 0.035) * wl, aspen * 0.8);
      // crowns of 7 m and stands of 30 m: far forest is grain, not a lawn
      forest *= mix(1.0, (0.45 + 1.1 * smoothstep(0.3, 0.72, tNoise(q.xz * 0.14))) * (0.75 + 0.5 * tNoise(q.xz * 0.033 + 4.0)), 1.0 - smoothstep(2500.0, 6500.0, camD));
      // the tree line wanders with aspect and soil (uBands.y is the tree line); above it a band of meadow and
      // krummholz, then scree and bare rock
      float tl = uBands.y + (tNoise(q.xz * 0.004) - 0.5) * 260.0;
      float aboveTL = smoothstep(tl - 60.0, tl + 80.0, hh);
      vec3 alp = mix(vec3(0.15, 0.145, 0.11), vec3(0.1, 0.105, 0.08), fN) * wl;
      vec3 vegC = mix(forest, alp, aboveTL);
      // bare rock: the steep faces (the 30 m model flattens them, so the threshold is low) and everything well above the tree line
      float rockW = max(smoothstep(0.095, 0.23, slope + (fN - 0.5) * 0.085), smoothstep(tl - 80.0, tl + 240.0, hh) * smoothstep(0.05, 0.14, slope));
      // scree: pale fans on the 22 to 38 degree ground at the foot of the walls and above the tree line
      float scW = smoothstep(0.07, 0.13, slope) * (1.0 - smoothstep(0.25, 0.36, slope)) * smoothstep(tl - 150.0, tl + 150.0, hh) * smoothstep(0.3, 0.6, tNoise(q.xz * 0.01) + (tNoise(q.xz * 0.05) - 0.5) * 0.3);
      vec3 scree2 = vec3(0.3, 0.285, 0.25) * (0.78 + 0.34 * tNoise(q.xz * 0.35)) * clamp(wl, 0.8, 1.2);
      vec3 mc = mix(vegC, scree2, scW * (1.0 - rockW * 0.6));
      mc = mix(mc, rc, rockW);
      // fingers of forest climb the gullies and ledges of the walls, ragged and dotted
      float finger = smoothstep(0.56, 0.7, tNoise(q.xz * 0.014) * 0.4 + fall * 0.35 + tNoise(q.xz * 0.075) * 0.25) * (1.0 - smoothstep(tl - 450.0, tl - 40.0, hh));
      mc = mix(mc, forest * 1.15, finger * rockW * 0.9);
      // couloirs cut deep enough to read from kilometres off, pale scree cones spilling from their mouths
      float gully = smoothstep(0.6, 0.74, fall + (tNoise(q.xz * 0.02) - 0.5) * 0.25);
      mc *= 1.0 - 0.5 * gully * rockW * smoothstep(tl - 500.0, tl, hh);
      float cone = smoothstep(0.55, 0.8, fall) * smoothstep(1580.0, 1680.0, hh) * (1.0 - smoothstep(1780.0, 2000.0, hh + (tNoise(q.xz * 0.03) - 0.5) * 160.0));
      mc = mix(mc, scree2 * 0.95, cone * smoothstep(0.05, 0.12, slope) * 0.85);
      // the first autumn snow lies on the ledges and in the gullies well below the summits
      float dust = smoothstep(uBands.z - 500.0, uBands.z - 100.0, hh + (tNoise(q.xz * 0.012) - 0.5) * 300.0) * smoothstep(0.5, 0.78, ledge * 0.5 + gully * 0.5 + tNoise(q.xz * 0.06 + q.y * 0.05) * 0.55);
      mc = mix(mc, vec3(0.6, 0.64, 0.7), dust * 0.8);
      // snow: only above the summit band, in patches on ledges and in the gullies of the north faces
      float sn = (tNoise(q.xz * 0.006) - 0.5) * 420.0 + (tNoise(q.xz * 0.03) - 0.5) * 60.0;
      float snowW = smoothstep(uBands.z, uBands.w, hh + sn) * (1.0 - smoothstep(0.4, 0.62, slope) * 0.55);
      vec3 snowC = vec3(0.62, 0.65, 0.7) * (0.9 + 0.2 * tNoise(q.xz * 0.2));
      mc = mix(mc, snowC, snowW);
      // a low sun turns the pale walls that face it warm (the Cascade evening over Banff Avenue)
      mc *= mix(vec3(1.0), vec3(1.42, 1.04, 0.7), (1.0 - smoothstep(0.12, 0.32, uSunDir.y)) * smoothstep(0.0, 0.4, dot(normalize(vTWNormal), uSunDir)) * max(rockW, snowW));
      base = mix(base, mc, mtn);
      tDetail = mix(tDetail, 1.0, mtn * max(rockW, scW));
      // facets of the 30 m model break up into rock: ridged relief at three scales across the faces, fading with distance
      float rr = tRidge(q.xz * 0.045 + q.y * 0.03) * 0.5 + tRidge(q.xz * 0.15 + q.y * 0.1) * 0.3 + tRidge(q.xz * 0.5 + q.y * 0.3) * 0.2;
      float rfade = 1.0 - smoothstep(1500.0, 9000.0, camD);
      // the couloirs are cut in, so the low sun models them
      tBump = mix(tBump, (rr - 0.5) * 4.0 * rfade * (0.3 + 0.7 * rockW) - gully * rockW * 3.5, mtn);
    }
  }
  // bare buff till and sandstone under the hoodoos: pale, streaked down the slope, with a ragged edge
  if (uTill.w > 0.5) {
    float dT = length(p - uTill.xy);
    float tw = 1.0 - smoothstep(uTill.z * 0.55, uTill.z, dT + (tNoise(p * 0.09) - 0.5) * 36.0);
    if (tw > 0.001) {
      float st = tNoise(vec2((p.x + p.y) * 0.5, (p.x - p.y) * 0.05) * 0.8);
      vec3 till = mix(vec3(0.3, 0.235, 0.15), vec3(0.45, 0.375, 0.26), tNoise(p * 0.3)) * (0.78 + 0.4 * st) * (0.9 + 0.2 * tNoise(p * 2.1));
      base = mix(base, till, tw * 0.85);
      tDetail = mix(tDetail, 1.0, tw);
    }
  }
  // biome.cleanTurf: the photo is stretched down every cut near the road and draws slanted pale streaks. There the
  // colour comes from the face itself, as closed turf
  float cutW = (1.0 - paved) * uTurf * smoothstep(0.07, 0.15, slope) * (1.0 - canopy) * (1.0 - wSnow) * (1.0 - smoothstep(60.0, 180.0, camD));
  if (cutW > 0.0) {
    float tone = tNoise(q.xz * 0.21 + q.y * 0.17), fine = tNoise(q.xz * 1.9 + q.y * 1.4);
    vec3 turfC = mix(vec3(0.075, 0.13, 0.035), vec3(0.19, 0.19, 0.07), smoothstep(0.3, 0.75, tone)) * (0.75 + 0.5 * fine);
    // closed turf, not rock: a slope threshold on these coarse facets would paint them as zigzags
    base = mix(base, turfC, cutW);
    tDetail = mix(tDetail, 1.0, cutW);
  }
  tc = base * tDetail;

  // water: OSM mask, or sea level
  vec2 muv = (p - uMaskOrigin) / uMaskSize;
  float mask = (muv.x > 0.0 && muv.y > 0.0 && muv.x < 1.0 && muv.y < 1.0) ? texture2D(uWaterMask, muv).r : 0.0;
  // DEM sea level (national DEMs store the sea as 0); coastal flats a metre up are land
  // Rio: the baked shore climbs from 0.3 m at the water line and the sea floor falls to -1.5 m, so the water line is a tight band
  float seaLo = mix(mix(0.4, 0.08, uPhotoSea), 0.0, uRioSea), seaHi = mix(mix(1.6, 0.35, uPhotoSea), 0.34, uRioSea);
  float sea = (1.0 - smoothstep(seaLo, seaHi, vAtmoWorld.y)) * (1.0 - smoothstep(0.01, 0.04 + 0.06 * uRioSea, slope)) * (1.0 - canopy) * (1.0 - verge) * (1.0 - uNoSea);
  tWater = clamp(max(smoothstep(0.35, 0.75, mask), sea), 0.0, 1.0);
  tLagoon = smoothstep(0.35, 0.75, mask) * (1.0 - sea);
  tShallow = 1.0 - smoothstep(0.55, 0.97, mask);
  if (uRockies > 0.5) {
    float beach = smoothstep(0.02, 0.2, mask) * (1.0 - tWater);
    float peb = tNoise(p * 2.6) * 0.55 + tNoise(p * 8.0) * 0.45;
    tc = mix(tc, mix(vec3(0.09, 0.085, 0.075), vec3(0.42, 0.4, 0.35), smoothstep(0.3, 0.72, peb)), beach);
  }
  diffuseColor.rgb *= tc;
}
#endif`,
      )
      .replace(
        '#include <aomap_fragment>',
        `#include <aomap_fragment>
{
  // light bounced off the sunlit slopes around: in the mountains a face turned away from the sun
  // still sees the lit valley side opposite, so shade is never skylight alone (it was near-black)
  vec3 bn = normalize(vTWNormal);
  // skylight on grass in shade: the photo's own shadows are already blue, and the blue sky fill on
  // top turned shaded meadow teal (blue above green); shade should be a darker ground colour
  reflectedLight.indirectDiffuse *= mix(vec3(1.04, 1.0, 0.8), vec3(1.1, 1.0, 0.7), uBanks);
  // city grass in shade stays a darker version of its own green, never black-green
  reflectedLight.indirectDiffuse += diffuseColor.rgb * (uCity * 0.1 + uBanks * 0.17) * vec3(0.95, 1.0, 0.85);
  float away = (1.0 - smoothstep(-0.15, 0.25, dot(bn, uSunDir))) * smoothstep(0.0, 0.2, uSunDir.y);
  reflectedLight.indirectDiffuse += diffuseColor.rgb * uSunColor * vec3(0.92, 1.0, 0.84) * (0.16 * away);
}`,
      )
      .replace(
        '#include <normal_fragment_maps>',
        `#include <normal_fragment_maps>
{
  vec3 wn = normalize(vTWNormal);
  vec3 dpx = dFdx(vAtmoWorld);
  vec3 dpy = dFdy(vAtmoWorld);
  tBump *= 1.0 - 0.75 * uCalm;
  float dhx = dFdx(tBump);
  float dhy = dFdy(tBump);
  vec3 r1 = cross(dpy, wn);
  vec3 r2 = cross(wn, dpx);
  float det = dot(dpx, r1);
  if (abs(det) > 1e-10) {
    vec3 grad = sign(det) * (dhx * r1 + dhy * r2);
    vec3 b = abs(det) * wn - grad * 0.35;
    if (dot(b, b) > 1e-20) wn = normalize(b);
  }
  normal = normalize((viewMatrix * vec4(wn, 0.0)).xyz);
}`,
      )
      .replace(
        '#include <fog_fragment>',
        `if (tWater > 0.001) {
  vec2 wp = vAtmoWorld.xz;
  float t = uTime;
  float n1 = tNoise(wp * 0.35 + vec2(t * 0.11, t * 0.07));
  float n2 = tNoise(wp * 1.3 - vec2(t * 0.23, -t * 0.17));
  float n3 = tNoise(wp * 4.1 + vec2(t * 0.5, t * 0.31));
  float chop = mix(1.0, 2.2, uPhotoSea); // open sea: bigger waves, reflections sample higher sky
  float wd = length(vAtmoWorld - cameraPosition);
  float a1 = 1.0 - smoothstep(1500.0, 5000.0, wd);
  float a2 = 1.0 - smoothstep(250.0, 1000.0, wd);
  float a3 = 1.0 - smoothstep(60.0, 260.0, wd);
  vec3 wnrm = normalize(vec3(((n1 - 0.5) * 0.12 * a1 + (n2 - 0.5) * 0.08 * a2 + (n3 - 0.5) * 0.05 * a3) * chop, 1.0,
    ((n2 - 0.5) * 0.12 * a2 + (n3 - 0.5) * 0.06 * a3) * chop));
  vec3 v = normalize(vAtmoWorld - cameraPosition);
  vec3 r = reflect(v, wnrm);
  r.y = abs(r.y);
  float fres = 0.02 + 0.98 * pow(1.0 - max(dot(-v, wnrm), 0.0), 5.0);
  vec3 deep = vec3(0.012, 0.035, 0.045) + gl_FragColor.rgb * 0.18;
  float rDepth = max(-vAtmoWorld.y, 0.0);
  if (uRioSea > 0.5) {
    // the Atlantic: sand-green shallows turning blue-green over the first 50 m, dark flat green lagoon (daylight body colour)
    float lit = 0.3 + 0.9 * clamp(uSunDir.y * 1.6, 0.0, 1.0);
    vec3 sea = mix(vec3(0.16, 0.5, 0.4), vec3(0.015, 0.27, 0.34), pow(smoothstep(0.0, 1.5, rDepth), 0.75));
    deep = mix(sea, vec3(0.014, 0.075, 0.06), tLagoon) * lit;
    fres *= mix(0.55, 1.0, tLagoon);
  }
  // Mediterranean: the orthophoto already shows the water body (turquoise over sand, dark over
  // seagrass and depth); use it as the refracted colour under the reflections
  deep = mix(deep, gl_FragColor.rgb * vec3(0.62, 0.78, 0.88), uPhotoSea);
  vec3 refl = atmoSky(r) * mix(1.0, 0.82, uPhotoSea);
  // lakes lie between mountains: low reflected rays hit the far shore's forest and rock (hazed with
  // distance), only steeper ones the sky; a pale horizon sky alone read as a white sheet
  vec3 shore = mix(vec3(0.045, 0.075, 0.07), atmoSky(normalize(vec3(r.x, 0.03, r.z))), 0.3);
  refl = mix(mix(shore, refl, smoothstep(0.1, 0.5, r.y)), refl, uPhotoSea);
  float glint = pow(max(dot(r, uSunDir), 0.0), 380.0) * mix(18.0, 9.0, uPhotoSea) + pow(max(dot(r, uSunDir), 0.0), 40.0) * mix(0.4, 0.15, uPhotoSea);
  // A soft broken sun path on sheltered water. Long low ripples run across the wind.
  float ripple = tNoise(wp * vec2(0.36, 2.4) + vec2(t * 0.08, t * 0.29));
  float sheltered = 1.0 - uPhotoSea;
  deep += vec3(0.007, 0.05, 0.056) * sheltered * (0.7 + 0.5 * ripple);
  glint += sheltered * a2 * smoothstep(0.57, 0.83, ripple) * pow(max(dot(r, uSunDir), 0.0), 72.) * 1.2;
  vec3 water = mix(deep, refl, fres) + uSunColor * glint;
  if (uRockies > 0.5) {
    // glacial lake: opaque rock flour, deep teal fading to pale turquoise over the gravel, ripples in three sizes,
    // wind slicks that hold a mirror of the far shore (the ridge line as measured from here, uRidge)
    vec2 q1 = wp * vec2(0.09, 0.15) + vec2(t * 0.09, t * 0.06), q2 = wp * 0.55 - vec2(t * 0.3, -t * 0.12), q3 = wp * 2.0 + vec2(t * 0.65, t * 0.4);
    float slick = smoothstep(0.42, 0.66, tNoise(wp * vec2(0.006, 0.022) + vec2(t * 0.006, 0.0)));
    float rough = mix(1.0, 0.3, slick);
    vec2 sl = ((vec2(tNoise(q1), tNoise(q1 + 17.0)) - 0.5) * 0.085 * a1
      + (vec2(tNoise(q2), tNoise(q2 + 31.0)) - 0.5) * 0.13 * a2
      + (vec2(tNoise(q3), tNoise(q3 + 47.0)) - 0.5) * 0.1 * a3) * rough;
    vec3 fl = normalize(vec3(sl.x, 1.0, sl.y));
    vec3 rf = reflect(v, fl);
    rf.y = abs(rf.y);
    float fr = 0.03 + 0.97 * pow(1.0 - max(dot(-v, fl), 0.0), 4.0);
    float lit = 0.42 + 0.58 * clamp(uSunDir.y * 2.2, 0.0, 1.0);
    float deepW = smoothstep(0.3, 0.75, tNoise(wp * 0.011) * 0.65 + tNoise(wp * 0.045) * 0.35) * (1.0 - tShallow);
    vec3 body = mix(vec3(0.028, 0.27, 0.28), vec3(0.004, 0.085, 0.125), deepW);
    // the last metres: stones seen through pale water
    float stones = tNoise(wp * 2.3) * 0.6 + tNoise(wp * 7.0) * 0.4;
    body = mix(body, mix(vec3(0.09, 0.17, 0.13), vec3(0.3, 0.42, 0.34), stones), smoothstep(0.35, 1.0, tShallow)) * lit;
    // mirror: below the ridge line a mountain (forest at its foot, grey beds above), above it the sky
    float az = fract(atan(rf.z, rf.x) / 6.2831853) * 48.0;
    int i0 = int(az);
    int i1 = i0 >= 47 ? 0 : i0 + 1;
    float ridge = mix(uRidge[min(i0, 47)], uRidge[i1], fract(az)) + (tNoise(vec2(az * 3.0, 0.5)) - 0.5) * 0.03;
    float te = rf.y / max(length(rf.xz), 1e-3);
    float rel = te / max(ridge, 0.012);
    float grain = tNoise(vec2(az * 9.0, rel * 5.0));
    vec3 rock = vec3(0.13, 0.135, 0.14) * (0.65 + 0.7 * tNoise(vec2(az * 14.0 + rel * 3.0, rel * 9.0))) * (0.5 + 0.8 * lit);
    rock = mix(rock, vec3(0.5, 0.53, 0.58) * lit, smoothstep(0.74, 0.92, rel + (grain - 0.5) * 0.4) * smoothstep(0.1, 0.22, ridge));
    vec3 mtn = mix(vec3(0.012, 0.03, 0.022), rock, smoothstep(0.34, 0.58, rel + (grain - 0.5) * 0.45));
    mtn = mix(mtn, atmoSky(normalize(vec3(rf.x, 0.05, rf.z))), 0.22);
    vec3 mirror = mix(mtn, atmoSky(normalize(vec3(rf.x, rf.y + 0.03, rf.z))), smoothstep(-0.008, 0.008, te - ridge));
    water = mix(body * (0.9 + 0.2 * ripple), mirror, clamp(fr * (0.62 + 0.45 * slick) + 0.08 * slick, 0.0, 0.66));
    // glitter: sparks on the ripple faces under the sun, a soft road below them
    float sg = max(dot(rf, uSunDir), 0.0);
    float spark = smoothstep(0.55, 0.82, tNoise(wp * vec2(1.6, 2.7) + vec2(t * 0.7, -t * 0.5)) * 0.6 + ripple * 0.4);
    water += uSunColor * (pow(sg, 400.0) * 7.0 * a2 + pow(sg, 45.0) * (0.03 + 0.7 * spark * a2));
  } else if (uMurk > 0.5) {
    // tidal Thames: opaque brown-green silt. What little sky it mirrors comes back stained by it, never blue
    float sw = 0.5 + 0.5 * tNoise(wp * 0.7 + vec2(t * 0.05, 0.0));
    vec3 mud = mix(vec3(0.052, 0.039, 0.021), vec3(0.036, 0.041, 0.023), sw) * (0.5 + 0.9 * max(uSunDir.y, 0.12));
    // ripples in three sizes, each gone before it would shimmer; long wind slicks break up the far reach
    float a0 = 1.0 - smoothstep(700.0, 2600.0, wd);
    vec2 q1 = wp * vec2(0.13, 0.19) + vec2(t * 0.11, t * 0.07), q2 = wp * 0.62 - vec2(t * 0.34, -t * 0.12), q3 = wp * 2.1 + vec2(t * 0.7, t * 0.45);
    vec2 sl = (vec2(tNoise(q1), tNoise(q1 + 17.0)) - 0.5) * 0.13 * a0
      + (vec2(tNoise(q2), tNoise(q2 + 31.0)) - 0.5) * 0.17 * a2
      + (vec2(tNoise(q3), tNoise(q3 + 47.0)) - 0.5) * 0.13 * a3;
    vec3 tn = normalize(vec3(sl.x, 1.0, sl.y));
    vec3 tr = reflect(v, tn);
    tr.y = abs(tr.y);
    float tf = 0.03 + 0.97 * pow(1.0 - max(dot(-v, tn), 0.0), 4.0);
    float slick = smoothstep(0.42, 0.68, tNoise(wp * vec2(0.008, 0.035) + vec2(t * 0.006, 0.0)));
    // tipped wave faces see higher, bluer sky; the near-horizon rays see the far bank
    vec3 sky2 = atmoSky(normalize(vec3(tr.x, tr.y * 1.6 + 0.05, tr.z)));
    vec3 stained = mix(dot(sky2, vec3(0.3, 0.55, 0.15)) * vec3(0.48, 0.48, 0.38), sky2 * vec3(0.6, 0.62, 0.55), 0.4);
    // the slicks' contrast is what keeps it from reading as a mown field
    water = mix(mud, stained, clamp(tf * (0.45 + 0.8 * slick), 0.0, 0.5));
    float sg = max(dot(tr, uSunDir), 0.0);
    water += uSunColor * vec3(1.0, 0.9, 0.66) * (pow(sg, 500.0) * 7.0 * a2 + pow(sg, 60.0) * 0.14);
  } else if (uRioSea > 0.5) {
    // surf: breaker lines parallel to the shore (the sea floor is a 3 % ramp, so depth is distance), a trailing wash, a lace of swash
    float sd = rDepth / 0.03;
    float u = fract(sd / 17.0 + uTime * 0.04);
    float brk = smoothstep(0.0, 0.04, u) * (1.0 - smoothstep(0.1, 0.38, u));
    float fn = tNoise(wp * vec2(0.07, 0.07) + 3.0) * 0.6 + tNoise(wp * 0.45) * 0.4;
    float lines = brk * smoothstep(0.3, 0.55, fn) * smoothstep(52.0, 36.0, sd) * smoothstep(3.0, 9.0, sd);
    float swashW = 4.0 + 2.5 * sin(uTime * 0.5 + wp.x * 0.05) + 3.0 * tNoise(wp * 0.3);
    float swash = (1.0 - smoothstep(0.3, swashW, sd)) * (0.55 + 0.45 * tNoise(wp * 1.7));
    float foam = clamp(lines * 0.9 + swash * 0.8, 0.0, 1.0) * (1.0 - tLagoon) * (1.0 - smoothstep(250.0, 700.0, wd));
    water = mix(water, vec3(0.8, 0.86, 0.86) * (0.35 + 0.7 * clamp(uSunDir.y * 1.6, 0.0, 1.0)), foam);
    // low sun: a broad broken road of glitter under it, sparks on the ripple faces
    float low = 1.0 - smoothstep(0.18, 0.4, uSunDir.y);
    float spark = smoothstep(0.55, 0.8, tNoise(wp * vec2(1.7, 3.1) + vec2(t * 0.6, -t * 0.45)) * 0.6 + ripple * 0.4);
    float path = pow(max(dot(normalize(r.xz), normalize(uSunDir.xz)), 0.0), 40.0);
    water += uSunColor * low * path * (0.1 + 1.6 * spark * (1.0 - smoothstep(300.0, 2500.0, wd)) + 0.18 * smoothstep(300.0, 2500.0, wd));
  }
  if (uPhotoSea > 0.5) {
    // far out: converge to the open-sea plane's shading (Ocean.ts) so the hand-over is invisible
    float o1 = tNoise(wp * 0.05 + vec2(t * 0.03, t * 0.02));
    float o2 = tNoise(wp * 0.21 - vec2(t * 0.07, -t * 0.05));
    float f2 = 1.0 - smoothstep(900.0, 3500.0, wd);
    float f1 = 1.0 - smoothstep(2000.0, 6000.0, wd);
    vec3 on = normalize(vec3((o1 - 0.5) * 0.22 * f1 + (o2 - 0.5) * 0.16 * f2, 1.0, (o2 - 0.5) * 0.22 * f2));
    vec3 orf = reflect(v, on);
    orf.y = abs(orf.y);
    float ofr = 0.02 + 0.98 * pow(1.0 - max(dot(-v, on), 0.0), 5.0);
    vec3 odeep = vec3(0.012, 0.05, 0.11) * (0.6 + 0.6 * max(uSunDir.y, 0.1));
    float og = pow(max(dot(orf, uSunDir), 0.0), 420.0) * 16.0 + pow(max(dot(orf, uSunDir), 0.0), 45.0) * 0.35;
    vec3 ocean = mix(odeep, atmoSky(orf) * 0.82, ofr) + uSunColor * og;
    water = mix(water, ocean, smoothstep(700.0, 2600.0, wd));
  }
  gl_FragColor.rgb = mix(gl_FragColor.rgb, water, tWater);
}
#include <fog_fragment>`,
      );
  };
  return patchMaterial(mat, { key: 'terrain6' });
}
