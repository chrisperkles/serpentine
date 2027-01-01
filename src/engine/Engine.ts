import * as THREE from 'three';
import {
  BlendFunction,
  BloomEffect,
  EffectComposer,
  EffectPass,
  FXAAEffect,
  RenderPass,
  ToneMappingEffect,
  ToneMappingMode,
  VignetteEffect,
} from 'postprocessing';
import { host } from '../native/host.ts';
import { lite, NearOnly, splitWide } from './lite.ts';
import { N8AOPostPass } from 'n8ao';
import { preloadDemBest } from '../geo/elevation.ts';
import { lonLatToWorld } from '../geo/mercator.ts';
import { ESRI, sourcesFor } from '../geo/imagery.ts';
import { loadOsmElements, parseOsm, type OsmWorld, type Polygon } from '../geo/osm.ts';
import { lanePoint } from '../geo/lane.ts';
import { pointAt, reverseRoute, RouteIndex, type Route, type RoutePoint } from '../geo/route.ts';
import { rideLight, applyTime, atmo, clearTunnels, TIMES } from './atmosphere.ts';
import { Buildings } from './Buildings.ts';
import { CameraRig, type CameraMode } from './CameraRig.ts';
import { Rider, type RiderStyle } from './Rider.ts';
import { dayOfYear } from './season.ts';
import { fieldCover, loadFields, type Fields } from './Plantings.ts';
import { ASPHALT_LIFT, Road } from './Road.ts';
import { Sky } from './Sky.ts';
import { Terrain } from './Terrain.ts';
import { TerrainShadow } from './TerrainShadow.ts';
import { buildHoodoos, HOODOO_IN } from './banffRock.ts';
import { clearWaterMask, setSurfaceMask, setTerrainBiome, setWaterMask, terrainUniforms } from './terrainMaterial.ts';
import { Vegetation } from './Vegetation.ts';
import { LakeShore } from './lakeShore.ts';
import { Square } from './wolfgangSquare.ts';
import { GroundCover } from './GroundCover.ts';
import { CloudDome } from './CloudDome.ts';
import { SunShaftsPass } from './sunShafts.ts';
import { Landmarks, loadRouteScene, type Placement } from './Landmarks.ts';
import { ALPINE, biomeFor, type Biome } from './biome.ts';
import { NOWHERE, placeOf, type Place } from '../audio/places.ts';
import type { Heard } from '../audio/space.ts';
import { Roadside, type BarrierSpan } from './Roadside.ts';
import { Tunnels } from './Tunnel.ts';
import { Bridges } from './Bridges.ts';
import { Signs } from './Signs.ts';
import { Ocean } from './Ocean.ts';
import { Props } from './Props.ts';
import { Life } from './Life.ts';
import { disposeObject } from './dispose.ts';
import { loadBakedTrees, type BakedTrees } from '../geo/trees.ts';
import type { RemoteRider } from '../sim/session.ts';
import type { Segment } from '../sim/segments.ts';
import { loadMarkFonts, SegmentMarks } from './SegmentMarks.ts';
import { banffTownRanges, paintBanffTown } from './banffTown.ts';
import { banffPaved, paintBanffForecourts } from './banffStreet.ts';

export type Quality = 'low' | 'medium' | 'high';

export interface LoadProgress {
  stage: string;
  detail?: string;
  fraction: number;
}

/** The surroundings, as the sound needs them. */
export interface Ambience {
  forest: number;
  urban: number;
  /** 0..1 open sea within 400 m, and lake or river within 150 m. */
  sea: number;
  lake: number;
  /** Mean direction of that water on the ground (x east, z south), length 0..1. */
  water: { x: number; z: number };
  place: Place;
}

interface World {
  route: Route;
  index: RouteIndex;
  terrain: Terrain;
  road: Road;
  trees: Vegetation | null;
  buildings: Buildings | null;
  cover: GroundCover | null;
  shore?: LakeShore;
  square?: Square;
  rider: Rider;
  ghost: Rider;
  halfWidth: number;
  shadow: TerrainShadow;
  landmarks: Landmarks;
  roadside: Roadside | null;
  props: Props;
  life: Life;
  tunnels: Tunnels;
  bridges: Bridges | null;
  ocean: Ocean | null;
  signs: Signs | null;
  marks: SegmentMarks | null;
  /** The hills of the ride back, drawn on the road as seen from the other direction; only shown on the way back. */
  marksBack: SegmentMarks | null;
}

/**
 * Sharpness on iOS: pixels per point and MSAA samples. An iPad 10 holds the first ones, a phone needs the middle ones to
 * look right, and no list of models could say what lies between: the ride goes where the frame rate allows.
 */
const LITE_LEVELS = [[0.7, 0], [0.85, 0], [1, 0], [1, 2], [1, 4], [1.5, 4], [2, 4]] as const;
const LITE_START = 2;
/** More pixels than this only cost memory. */
const LITE_PIXELS = 3e6;

const QUALITY = {
  /** Fast on iPad and iPhone (lite.ts). */
  lite: { pixelRatio: 1, detail: 1.15, trees: 0.3, shadow: 1024 },
  low: { pixelRatio: 1, detail: 1.8, trees: 0.6, shadow: 1024 },
  medium: { pixelRatio: 1.25, detail: 2.4, trees: 0.85, shadow: 2048 },
  high: { pixelRatio: 1.6, detail: 3.0, trees: 1.15, shadow: 4096 },
};

const CORRIDOR = 420;
/** OSM highway kinds that are carriageways (asphalt), as opposed to paths and footways. */
const ASPHALT_ROADS = new Set(['motorway', 'trunk', 'primary', 'secondary', 'tertiary', 'unclassified', 'residential', 'living_street', 'service']);

/** EXT_clip_control (Chrome 120+) lets three.js run a reversed depth buffer. */
function reversedDepthSupported() {
  // ?depth=log: the old buffer, for comparison shots after a three.js or N8AO upgrade
  if (new URLSearchParams(location.search).get('depth') === 'log') return false;
  const gl = document.createElement('canvas').getContext('webgl2');
  const ok = !!gl?.getExtension('EXT_clip_control');
  gl?.getExtension('WEBGL_lose_context')?.loseContext();
  return ok;
}

const tmp: Partial<RoutePoint> = {};

export class Engine {
  readonly renderer: THREE.WebGLRenderer;
  readonly scene = new THREE.Scene();
  readonly camera = new THREE.PerspectiveCamera(58, 1, 0.25, 220000);
  readonly rig = new CameraRig();
  private composer: EffectComposer;
  private ao: N8AOPostPass;
  /** Showpiece routes: tree shadows out to 170 m (a shadow map, not a light), sunbeams through them, cumulus. */
  private sunFar = new THREE.DirectionalLight(0x000000, 0);
  private beamStrength = 0;
  private farAge = 0;
  private shafts: SunShaftsPass;
  private nearOnly = new NearOnly();
  private fastFxaa = false;
  private fxaa = new FXAAEffect({ blendFunction: BlendFunction.DST });
  private finish: EffectPass;
  private plainFinish: EffectPass;
  private clouds: CloudDome | null = null;
  private sun = new THREE.DirectionalLight(0xffffff, 2.5);
  private hemi = new THREE.HemisphereLight(0xbcd0ff, 0x4a4030, 1.2);
  private sky = new Sky();
  private world: World | null = null;
  private clock = new THREE.Timer();
  private raf = 0;
  private resizeObs: ResizeObserver;
  private quality: Quality;
  /** `live`: drawn by the render loop (ride time comes from the clock); false when a script steps the engine. */
  private onFrame?: (dt: number, live: boolean) => void;
  private looping = false;
  private biome: Biome = ALPINE;
  private fpsAcc = 0;
  private tmpV = new THREE.Vector3();
  private fpsFrames = 0;

  // rider state, written by the ride session each frame
  riderS = 0;
  riderDir: 1 | -1 = 1;
  riderSpeed = 0;
  riderCadence = 0;
  riderEffort = 0.5;
  ghostS: number | null = null;
  ghostDir: 1 | -1 = 1;
  /** The ghost's lane: the rider's, or beside it while they are together. */
  private ghostLateral = 1.7;
  bots: { s: number; dir: 1 | -1; speed: number }[] = [];
  private botRiders: Rider[] = [];
  /** The others in a group ride, from the session each frame. */
  riders: RemoteRider[] = [];
  private groupRiders = new Map<string, { rider: Rider; tag: NameTag; lat: number; text: string; drawnAt: number; lift: number; rideOnUntil: number }>();
  lateral = 1.7;
  /** Where the rider steers to; `lateral` eases towards it. */
  targetLateral = 1.7;
  fps = 0;
  /** Skip rendering while no 3D view is on screen. */
  paused = false;
  /** Frames per second at most. Without a cap a 120 Hz ProMotion display renders (and drains) twice as often. */
  private fpsCap = 60;
  /** Battery saver: at most 30 fps, Beautiful drops to Balanced. */
  private saving = false;
  private lastFrame = -Infinity;
  /** Scripted camera (flyover capture): replaces the rig's camera each frame. */
  cameraOverride: ((cam: THREE.PerspectiveCamera) => void) | null = null;

  private canvas: HTMLCanvasElement;

  constructor(canvas: HTMLCanvasElement, quality: Quality = 'high') {
    this.canvas = canvas;
    this.quality = quality;
    const reversed = reversedDepthSupported();
    this.renderer = new THREE.WebGLRenderer({
      canvas,
      antialias: false,
      powerPreference: 'high-performance',
      // 0.25 m to the horizon needs more than a plain depth buffer. A logarithmic one writes depth in every
      // fragment shader, which switches off the GPU's hidden-surface removal: on Apple GPUs that halved the
      // frame rate in the forest. A reversed float depth buffer keeps the precision without that cost.
      logarithmicDepthBuffer: !reversed,
      reversedDepthBuffer: reversed,
      stencil: false,
    });
    this.renderer.info.autoReset = false;
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFShadowMap;
    this.renderer.toneMapping = THREE.NoToneMapping;
    this.renderer.toneMappingExposure = 1.12;

    this.composer = new EffectComposer(this.renderer, {
      frameBufferType: THREE.HalfFloatType,
      multisampling: 4,
    });
    this.composer.addPass(new RenderPass(this.scene, this.camera));
    // ground contact and crevice darkening: grass in grass, trees on the forest floor, the rider on the road
    this.ao = new N8AOPostPass(this.scene, this.camera, 1, 1);
    Object.assign(this.ao.configuration, {
      aoRadius: 2.5,
      distanceFalloff: 1.2,
      intensity: 2.2,
      gammaCorrection: false,
      halfRes: true,
      depthAwareUpsampling: true,
    });
    this.ao.setQualityMode('Medium');
    // Two fixes for N8AO 2.0.1 with a reversed depth buffer. Its full-screen quads keep depth testing on and
    // fail it (black frame), and the post pass builds its half-res depth shader without REVERSEDEPTH (wrong
    // normals: every slope darkens itself). N8AO swaps materials when it reconfigures, so this runs per frame.
    const aoRender = this.ao.render.bind(this.ao);
    this.ao.render = (...args) => {
      const passes = this.ao as unknown as Record<string, { _mesh?: THREE.Mesh<THREE.BufferGeometry, THREE.ShaderMaterial> } | null>;
      for (const v of Object.values(passes)) {
        const mat = v?._mesh?.material;
        if (mat) mat.depthTest = false;
      }
      const downsample = passes.depthDownsampleQuad?._mesh?.material;
      if (this.renderer.capabilities.reversedDepthBuffer && downsample && !downsample.fragmentShader.startsWith('#define REVERSEDEPTH')) {
        downsample.fragmentShader = `#define REVERSEDEPTH\n${downsample.fragmentShader}`;
        downsample.needsUpdate = true;
      }
      aoRender(...args);
    };
    this.composer.addPass(this.ao);
    this.shafts = new SunShaftsPass(this.camera, this.sunFar, this.renderer.capabilities.reversedDepthBuffer);
    this.shafts.enabled = false;
    this.composer.addPass(this.shafts);
    this.finish = new EffectPass(
      this.camera,
      this.fxaa,
      new BloomEffect({ intensity: 0.55, luminanceThreshold: 0.92, luminanceSmoothing: 0.25, mipmapBlur: true }),
      new VignetteEffect({ offset: 0.32, darkness: 0.42 }),
      new ToneMappingEffect({ mode: ToneMappingMode.ACES_FILMIC }),
    );
    this.plainFinish = new EffectPass(this.camera, new FXAAEffect(), new VignetteEffect({ offset: 0.32, darkness: 0.42 }), new ToneMappingEffect({ mode: ToneMappingMode.ACES_FILMIC }));
    this.composer.addPass(this.finish);

    this.sun.castShadow = true;
    const sc = this.sun.shadow.camera;
    sc.left = sc.bottom = -32;
    sc.right = sc.top = 32;
    sc.near = 1;
    sc.far = 700;
    // three 0.186's PCF shadow lookup adds the bias without flipping it for a reversed depth buffer (its other
    // shadow types do), so the sign flips here or lit walls shadow themselves
    this.sun.shadow.bias = this.renderer.capabilities.reversedDepthBuffer ? 0.0004 : -0.0004;
    this.sun.shadow.normalBias = 0.04;
    this.sunFar.castShadow = true;
    this.sunFar.visible = false;
    this.sunFar.shadow.autoUpdate = false;
    Object.assign(this.sunFar.shadow.camera, { left: -FAR_BOX, right: FAR_BOX, bottom: -FAR_BOX, top: FAR_BOX, near: 1, far: 900 });
    this.sunFar.shadow.bias = this.renderer.capabilities.reversedDepthBuffer ? 0.0009 : -0.0009;
    this.sunFar.shadow.normalBias = 0.3;
    this.sunFar.shadow.mapSize.set(2048, 2048);
    this.scene.add(this.sun, this.sun.target, this.hemi, this.sky, this.sunFar, this.sunFar.target);
    this.setQuality(quality);
    this.setTime('golden');

    this.resizeObs = new ResizeObserver(() => this.resize());
    this.resizeObs.observe(canvas.parentElement ?? canvas);
    this.resize();
    this.loop();
  }

  /** Current render scale; adapts between 1 and the quality cap to hold ~60 fps. */
  private scale = 1;
  private slowFor = 0;
  private fastFor = 0;
  private level = LITE_START;
  /** A level that was too slow, when it may be tried again, and how long to wait after the next failure (s). */
  private tooSlow = { level: LITE_LEVELS.length as number, until: 0, wait: 60 };
  /** The first seconds of a world compile and upload: they say nothing about the ride. */
  private settled = 0;

  setFrameCap(fps: number) {
    this.fpsCap = fps;
  }

  setFastFxaa(on: boolean) {
    this.fastFxaa = on;
    this.applyPasses();
  }

  /**
   * Unplugged. Half the frames is most of the saving; Balanced takes a little more off (GPU busy 42 % → 36 %
   * at 30 fps on the forest climb). Fast without MSAA saved only 2 points more and loses the soft tree edges.
   */
  setBatterySaver(on: boolean) {
    if (on === this.saving) return;
    this.saving = on;
    this.setQuality(this.quality);
  }

  /** iPad and iPhone on Fast. */
  private get isLite() {
    return host.ios && this.quality === 'low';
  }

  private get maxFps() {
    if (this.isLite) return Math.min(30, this.fpsCap);
    return this.saving ? Math.min(30, this.fpsCap) : this.fpsCap;
  }

  /** The quality preset in use: the chosen one, Beautiful dropping to Balanced while saving battery. */
  private get preset() {
    if (this.isLite) return QUALITY.lite;
    return QUALITY[this.saving && this.quality === 'high' ? 'medium' : this.quality];
  }

  private get maxScale() {
    return Math.min(window.devicePixelRatio, this.preset.pixelRatio);
  }

  setQuality(q: Quality) {
    this.quality = q;
    const cfg = this.preset;
    this.applyPasses();
    this.scale = this.isLite ? LITE_LEVELS[this.level][0] : this.maxScale;
    this.renderer.setPixelRatio(this.scale);
    this.sun.shadow.mapSize.set(cfg.shadow, cfg.shadow);
    this.sun.shadow.map?.dispose();
    this.sun.shadow.map = null;
    this.world?.terrain.setDetail(cfg.detail);
    this.resize();
  }

  private timeId = 'golden';
  private pendingFog = false;

  private pmrem: THREE.PMREMGenerator | null = null;
  private envScene: THREE.Scene | null = null;
  private envTarget: THREE.WebGLRenderTarget | null = null;

  /** Image-based light from the current sky for PBR materials (bike, cars, rails, props). */
  private updateEnvironment() {
    if (!this.pmrem) {
      this.pmrem = new THREE.PMREMGenerator(this.renderer);
      this.envScene = new THREE.Scene();
      const sky = new Sky();
      sky.position.set(0, 0, 0);
      this.envScene.add(sky);
      // a dark ground disc so reflections below the horizon aren't sky-coloured
      const ground = new THREE.Mesh(
        new THREE.CircleGeometry(900, 32).rotateX(-Math.PI / 2).translate(0, -40, 0),
        new THREE.MeshBasicMaterial({ color: new THREE.Color(0.11, 0.13, 0.08) }),
      );
      this.envScene.add(ground);
    }
    // the whole render target goes: disposing only its texture left one behind per ride
    const old = this.envTarget;
    this.envTarget = this.pmrem.fromScene(this.envScene!, 0.04, 0.5, 3000);
    this.scene.environment = this.envTarget.texture;
    this.scene.environmentIntensity = 0.55;
    old?.dispose();
  }

  setTime(id: string) {
    this.timeId = id;
    const preset = TIMES.find((x) => x.id === id) ?? TIMES[0];
    let t = rideLight(preset, this.world?.route.id);
    // a route's own sun for a preset (Rio at midday in December: nearly overhead, from the north)
    const own = this.biome?.sunTimes?.[t.id];
    if (own) t = { ...t, sunElevation: own[0], sunAzimuth: own[1] };
    t = { ...t, ...(this.biome?.lightTweaks?.[t.id] as Partial<typeof t> | undefined) };
    applyTime(t);
    this.updateEnvironment();
    // valley-fog inversions sit a fixed height above the valley floor of the route
    atmo.uFogTop.value = t.fogAbove !== undefined && this.world ? this.world.route.minEle + t.fogAbove : -1e4;
    this.farAge = 0;
    this.beamStrength = (t.id === 'noon' ? 0.003 : t.id === 'dusk' ? 0.005 : 0.0052) * (this.biome?.filmMist ?? 1) * (this.biome?.shaftGain ?? 1);
    this.clouds?.start(Math.min(0.56, 0.32 + t.cloudCover * 0.42) * (this.biome?.filmClouds ?? 1) + (this.biome?.cloudShift ?? 0));
    this.sun.color.setRGB(...t.sun);
    this.sun.intensity = t.sunIntensity;
    this.hemi.color.setRGB(...t.ambientSky);
    this.hemi.groundColor.setRGB(...t.ambientGround);
    this.hemi.intensity = t.ambientIntensity;
  }

  setCameraMode(mode: CameraMode) {
    this.rig.mode = mode;
    this.rig.snap();
  }

  setOnFrame(cb?: (dt: number, live: boolean) => void) {
    this.onFrame = cb;
  }

  get stats() {
    return {
      fps: this.fps,
      tiles: this.world?.terrain.visibleTiles ?? 0,
      pending: this.world?.terrain.pendingNear ?? 0,
      trees: this.world?.trees?.count ?? 0,
      buildings: this.world?.buildings?.count ?? 0,
      // the whole frame, every pass and shadow map (renderer.info.autoReset is off)
      calls: this.renderer.info.render.calls,
      triangles: this.renderer.info.render.triangles,
    };
  }

  async loadWorld(route: Route, style: RiderStyle, onProgress: (p: LoadProgress) => void, halfWidth = 3.1) {
    this.unloadWorld();
    lite.on = this.isLite;
    const sceneDef = await loadRouteScene(route.id);
    // scenes/<id>.json "biomeTweaks" adjust the regional look for one route (Sa Calobra's grey rock)
    const biome = biomeFor(route, sceneDef?.biome as string | undefined, {
      ...(sceneDef?.biomeTweaks as Partial<Biome> | undefined),
      // ?showpiece=0: the route without it, for before and after frames
      ...(new URLSearchParams(location.search).get('showpiece') === '0' ? {} : (sceneDef?.showpiece as Partial<Biome> | undefined)),
    });
    this.biome = biome;
    if (biome.film) {
      this.clouds ??= new CloudDome();
      this.clouds.start(0.5 + (biome.cloudShift ?? 0));
    } else {
      this.clouds?.dispose();
      this.clouds = null;
    }
    // the rider starts in the lane of the country's traffic: left of the heading where cars keep left
    this.lateral = this.targetLateral = biome.leftHand ? -1.7 : 1.7;
    setTerrainBiome(biome);
    const index = new RouteIndex(route);
    const { frame } = route;

    const p0 = pointAt(route, 0);
    const terrain = new Terrain({
      frame,
      route,
      routeIndex: index,
      roadHalfWidth: halfWidth,
      // scenes/<id>.json "imagery": "esri" picks Esri where the national photo is the wrong season or cast
      sources: sceneDef?.imagery === 'esri' ? [ESRI] : sourcesFor(p0.lon, p0.lat),
      anisotropy: this.renderer.capabilities.getMaxAnisotropy(),
      detail: this.preset.detail,
      cutWidth: biome.id === 'mediterranean' ? 3.2 : 14,
      roadSink: biome.lawn || biome.streets || biome.suburb ? 1.1 : 0.45,
      rockRelief: !!biome.rockies,
    });
    const road = new Road(route, halfWidth, biome);
    const rider = new Rider({ ...style, player: true });
    const ghost = new Rider({ ...style, ghost: true });
    ghost.visible = false;
    this.scene.add(terrain, road, rider, ghost);
    if (this.timeId) this.pendingFog = true;
    const shadow = new TerrainShadow();
    const landmarks = new Landmarks();
    this.scene.add(landmarks);
    const world: World = {
      route, index, terrain, road, trees: null, buildings: null, cover: null, rider, ghost, halfWidth, shadow, landmarks, roadside: null, props: new Props(), life: new Life(), tunnels: new Tunnels(route, halfWidth, (x, z) => terrain.groundHeight(x, z)), bridges: null,
      // coastal routes: open sea to the horizon beyond the streamed terrain
      ocean: route.minEle < 40 && !biome.noSea ? new Ocean() : null,
      signs: null,
      marks: null,
      marksBack: null,
    };
    this.scene.add(world.tunnels);
    if (world.ocean) this.scene.add(world.ocean);
    this.scene.add(world.props, world.life);
    this.world = world;
    this.settled = Infinity;
    if (this.pendingFog) this.setTime(this.timeId);
    shadow.build(frame, route.bounds).catch((e) => console.warn('terrain shadows unavailable', e));
    this.rig.snap();

    // forests + villages load in the background; the ride can start without them
    let decorStage = 'Loading forests and villages';
    const decor = (async () => {
      const chunk = Math.round(1500 / route.step);
      const jobs: Promise<void>[] = [];
      for (let a = 0; a < route.n - 1; a += chunk) {
        const b = Math.min(route.n - 1, a + chunk);
        let x0 = Infinity, z0 = Infinity, x1 = -Infinity, z1 = -Infinity;
        for (let i = a; i <= b; i++) {
          x0 = Math.min(x0, route.x[i]); x1 = Math.max(x1, route.x[i]);
          z0 = Math.min(z0, route.z[i]); z1 = Math.max(z1, route.z[i]);
        }
        const m = CORRIDOR + 60;
        jobs.push(
          preloadDemBest(
            (x0 - m) / frame.k + frame.mx0, -(z1 + m) / frame.k + frame.my0,
            (x1 + m) / frame.k + frame.mx0, -(z0 - m) / frame.k + frame.my0,
          ),
        );
      }
      // the rendered ground (road cuts and fills included): trees and houses must stand on it
      const heightAt = (x: number, z: number) => terrain.groundHeight(x, z);
      const [elements, baked, fields] = await Promise.all([
        loadOsmElements(route, CORRIDOR, (done, total) => (decorStage = `OpenStreetMap ${done + 1} of ${total}`)),
        loadBakedTrees(route.id, frame),
        loadFields(route.id),
        Promise.all(jobs),
      ]);
      if (this.world !== world) return;
      if (sceneDef && this.world === world) {
        await landmarks.build(sceneDef, frame, (x, z) => terrain.groundHeight(x, z), (x, z) => index.nearest(x, z, halfWidth + 3.8).index >= 0, (x, z) => {
          const n = index.nearest(x, z, 25);
          return n.index < 0 || n.turn ? null : (pointAt(route, n.f * route.step).heading * 180) / Math.PI;
        });
      }
      if (biome.id === 'rio') landmarks.addRio(frame);
      if (biome.rockies) {
        // the hoodoos stand on the bluff beyond the viewpoint (OSM), on the river side of the road
        const [hx, hz] = lonLatToWorld(frame, -115.520055, 51.18854);
        const rn = index.nearest(hx, hz, 400);
        if (rn.index >= 0) {
          const dx = hx - route.x[rn.index], dz = hz - route.z[rn.index];
          const dl = Math.hypot(dx, dz) || 1;
          // drawn nearer than the real ones (120 m and more down the bluff, which the 30 m model lacks): seen from the saddle
          landmarks.add(buildHoodoos(hx - (dx / dl) * HOODOO_IN, hz - (dz / dl) * HOODOO_IN, dx / dl, dz / dl, (x, z) => terrain.groundHeight(x, z)));
        }
      }
      if (this.world !== world) return;
      if (route.bridges.length || route.overpasses.length) {
        // decks, piers and parapets stand on the terrain the heights above were preloaded for
        world.bridges = new Bridges(route, halfWidth, (x, z) => terrain.groundHeight(x, z), (x, z) => terrain.heightAt(x, z), biome);
        if (lite.on) splitWide(world.bridges);
        this.scene.add(world.bridges);
      }
      if (this.world !== world) return;
      // per-route fixes for what OSM lacks or gets wrong (scenes/<id>.json "osmTags": { "<element id>": { tag: value } })
      const fixes = (sceneDef?.osmTags ?? {}) as Record<string, Record<string, string>>;
      for (const e of elements) if (fixes[e.id]) e.tags = { ...e.tags, ...fixes[e.id] };
      const osm: OsmWorld = parseOsm(route, elements);
      if (fields) fieldCover(route, osm, fields);
      this.buildWaterMask(route, osm, baked);
      if (route.category !== 'city') {
        world.roadside = new Roadside(
          route, halfWidth, (x, z) => terrain.groundHeight(x, z), biome,
          (sceneDef?.barriers as BarrierSpan[] | undefined) ?? [], osm.barriers,
          (sceneDef?.cutWalls as [number, number][] | undefined) ?? [],
          (x, z) => this.coverAt(x, z) === 2,
        );
        this.scene.add(world.roadside);
        world.signs = new Signs(route, halfWidth, (x, z) => terrain.groundHeight(x, z), biome);
        this.scene.add(world.signs);
      }
      if (this.world !== world) return;
      this.addCover(world, osm, fields);
      decorStage = 'Growing forests';
      await new Promise((r) => setTimeout(r, 0));
      const leafEdges = !biome.evergreen && !biome.carFree && dayOfYear() >= 270 ? new Float32Array(route.n * 2) : undefined;
      const trees = new Vegetation(route, index, osm, {
        leafEdges, day: biome.day,
        corridor: baked ? 550 : CORRIDOR, spacing: 6.5, roadHalfWidth: halfWidth, heightAt, baked, renderer: this.renderer, biome,
        rawHeightAt: (x, z) => terrain.heightAt(x, z),
      });
      if (this.world !== world) return;
      if (leafEdges) road.setLeafEdges(leafEdges);
      world.trees = trees;
      this.scene.add(trees);
      if (biome.outcrops) world.cover?.replant();
      if (biome.lakeChurches && biome.paved) {
        world.square = new Square({ index, heightAt, drawn: terrain, clear: world.halfWidth + 0.4, water: (x, z) => this.coverAt(x, z) === 3, buildings: osm.buildings, paved: biome.paved });
        this.scene.add(world.square);
      }
      void world.props
        .build(
          route, index, osm, (x, z) => terrain.groundHeight(x, z), halfWidth, biome,
          ((sceneDef?.placements ?? []) as Placement[]).map((p) => lonLatToWorld(frame, p.lon, p.lat)),
          (x, z) => this.coverAt(x, z),
        )
        .catch((e) => console.warn('props failed', e));
      void world.life
        .build(route, index, osm, (x, z) => terrain.groundHeight(x, z), (x, z) => this.coverAt(x, z), biome, halfWidth)
        .catch((e) => console.warn('life failed', e));
      decorStage = 'Building villages';
      await new Promise((r) => setTimeout(r, 0));
      // a landmark structure brings its own walls: OSM buildings inside its clear circles are left out
      const osmB = route.clear.length
        ? { ...osm, buildings: osm.buildings.filter((b) => !route.clear.some((c) => { for (let k = 0; k + 1 < b.ring.length; k += 2) if (Math.hypot(b.ring[k] - c.x, b.ring[k + 1] - c.z) < c.r) return true; return false; })) }
        : osm;
      const buildings = new Buildings(osmB, index, heightAt, lite.on ? 160 : 320, biome, halfWidth + 0.4);
      if (this.world !== world) return;
      world.buildings = buildings;
      this.scene.add(buildings);
      decorStage = 'done';
    })().catch((e) => {
      decorStage = 'done';
      console.warn('OSM unavailable, riding without trees/buildings', e);
      if (this.world === world && !world.cover) this.addCover(world, null);
    });

    // stream terrain around the start before handing over
    const t0 = performance.now();
    await new Promise<void>((resolve) => {
      const check = () => {
        const pending = terrain.pendingNear;
        const waited = (performance.now() - t0) / 1000;
        onProgress({
          stage: 'Streaming terrain',
          detail: decorStage === 'done' ? `${terrain.visibleTiles} tiles` : decorStage,
          fraction: Math.min(0.97, 0.1 + waited / 20),
        });
        const driveReady = !terrain.coarseAtCamera;
        const terrainReady = (driveReady && pending === 0 && terrain.visibleTiles > 8 && waited > 1) || waited > 30;
        if (terrainReady) resolve();
        else setTimeout(check, 200);
      };
      setTimeout(check, 300);
    });
    // presets have baked OSM data and finish quickly; don't hold the start for slow Overpass servers
    void decor.finally(() => {
      if (this.world === world) this.settled = performance.now() / 1000 + 5;
    });
    await Promise.race([decor, new Promise((r) => setTimeout(r, 5000))]);
    onProgress({ stage: 'Ready', fraction: 1 });
  }

  private waterMask: { data: Uint8ClampedArray; x0: number; z0: number; res: number; w: number; h: number } | null = null;

  private addCover(world: World, osm: OsmWorld | null, fields?: Fields) {
    const mask = this.waterMask;
    const cover = new GroundCover({
      fields,
      biome: this.biome,
      route: world.route,
      index: world.index,
      halfWidth: world.halfWidth,
      groundHeight: (x, z) => world.terrain.groundHeight(x, z),
      drawn: world.terrain,
      paved: this.biome.townGround && osm ? banffPaved(world.route, world.index, osm, world.halfWidth) : undefined,
      roads: osm?.roads,
      isWater: mask
        ? (x, z) => {
            const px = Math.floor((x - mask.x0) / mask.res);
            const pz = Math.floor((z - mask.z0) / mask.res);
            if (px < 0 || pz < 0 || px >= mask.w || pz >= mask.h) return false;
            return mask.data[(pz * mask.w + px) * 4] > 110;
          }
        : undefined,
      density: this.preset.trees,
      coverAt: (x, z) => this.coverAt(x, z),
      canopyAt: (x, z) => this.canopyAt(x, z),
      screeAt: (x, z) => this.screeAt(x, z),
      trunkAt: (x, z, r) => world.trees?.trunkNear(x, z, r) ?? null,
      yardAt: (x, z) => this.yardAt(x, z),
    });
    world.cover = cover;
    this.scene.add(cover);
    if (this.biome.lakeShore && !world.shore) {
      world.shore = new LakeShore({ index: world.index, halfWidth: world.halfWidth, groundHeight: (x, z) => world.terrain.groundHeight(x, z), water: (x, z) => this.coverAt(x, z) === 3, moorings: this.biome.lakeShore });
      this.scene.add(world.shore);
    }
  }

  /** Land mask over the corridor: R water, G meadow/grass, B built-up (terrain shading + ground cover). */
  /** Is the OSM segment ending at `pts[i]` a near-parallel neighbour of the ridden road? */
  private alongRoute(route: Route, pts: ArrayLike<number>, i: number): boolean {
    const dx = pts[i] - pts[i - 2], dz = pts[i + 1] - pts[i - 1];
    const n = this.world?.index.nearest((pts[i] + pts[i - 2]) / 2, (pts[i + 1] + pts[i - 1]) / 2, 28);
    if (!n || n.index < 0) return false;
    const h = route.heading[n.index];
    return Math.abs(dx * Math.sin(h) - dz * Math.cos(h)) > 0.8 * Math.hypot(dx, dz);
  }

  private buildWaterMask(route: Route, osm: OsmWorld, baked: BakedTrees | null) {
    this.waterMask = null;
    this.canopyMask = null;
    if (!osm.water.length && !osm.cover.length && !osm.forests.length && !baked && !(this.biome.streets && osm.parks.length)) return;
    const [bx0, bz0, bx1, bz1] = route.bounds;
    const m = CORRIDOR + 600;
    const x0 = bx0 - m, z0 = bz0 - m;
    const w = bx1 - bx0 + 2 * m, h = bz1 - bz0 + 2 * m;
    const res = Math.max(3, Math.max(w, h) / 4096);
    const cw = Math.ceil(w / res), ch = Math.ceil(h / res);
    const canvas = document.createElement('canvas');
    canvas.width = cw;
    canvas.height = ch;
    const ctx = canvas.getContext('2d', { willReadFrequently: true })!;
    ctx.fillStyle = '#000';
    ctx.fillRect(0, 0, cw, ch);
    const pathOf = (polys: Pick<Polygon, 'outer' | 'holes'>[]) => {
      const path = new Path2D();
      const ring = (r: Float32Array) => {
        for (let i = 0; i < r.length; i += 2) {
          const px = (r[i] - x0) / res, pz = (r[i + 1] - z0) / res;
          if (i === 0) path.moveTo(px, pz);
          else path.lineTo(px, pz);
        }
        path.closePath();
      };
      for (const poly of polys) {
        ring(poly.outer);
        poly.holes.forEach(ring);
      }
      return path;
    };
    // additive channels so classes can overlap without erasing each other
    ctx.globalCompositeOperation = 'lighter';
    ctx.fillStyle = '#00ff00';
    ctx.fill(pathOf(osm.cover.filter((c) => c.cls === 'meadow').map((c) => c.poly)), 'evenodd');
    // suburbs: parks, gardens and pitches are mown lawn
    if (this.biome.suburb && osm.shore) ctx.fill(pathOf(osm.shore.parks), 'evenodd');
    // city streets: lawn only inside the parks (Stadtpark, Burggarten, Volksgarten …); the shader and the tufts read it
    if (this.biome.streets || this.biome.townGround) ctx.fill(pathOf(osm.parks), 'evenodd');
    ctx.fillStyle = '#0000ff';
    // Banff's townsite is paved along its streets only (paintBanffTown): the built-up polygons are whole blocks of
    // yards and lawns, and paving them made grey plazas of them
    // there the yards read as lawn, not as the photo's grey
    if (this.biome.townGround) ctx.fillStyle = '#00ff00';
    ctx.fill(pathOf(osm.cover.filter((c) => c.cls === 'built').map((c) => c.poly)), 'evenodd');
    if (this.biome.buildings === 'danube' || this.biome.buildings === 'seewinkel') {
      // Small village yards often fall outside the mapped residential area.
      const yards = pathOf(osm.buildings.map(({ ring }) => ({ outer: ring, holes: [] })));
      ctx.lineWidth = 14 / res;
      ctx.lineJoin = 'round';
      ctx.strokeStyle = '#0000ff';
      ctx.stroke(yards);
      ctx.fill(yards, 'evenodd');
    }
    if (this.biome.townGround) {
      paintBanffTown(ctx, route, banffTownRanges(route, osm), x0, z0, res);
      paintBanffForecourts(ctx, route, osm, this.world?.halfWidth ?? 3.1, x0, z0, res);
    }
    ctx.globalCompositeOperation = 'source-over';
    // water wins over everything
    ctx.fillStyle = '#ff0000';
    ctx.fill(pathOf(osm.water), 'evenodd');
    this.waterMask = { data: ctx.getImageData(0, 0, cw, ch).data, x0, z0, res, w: cw, h: ch };
    const tex = new THREE.CanvasTexture(canvas);
    tex.flipY = false;
    tex.wrapS = tex.wrapT = THREE.ClampToEdgeWrapping;
    tex.minFilter = THREE.LinearFilter;
    tex.generateMipmaps = false;

    // canopy: real tree crowns where baked, else OSM forest polygons (forest floor shading, ground cover)
    const cc = document.createElement('canvas');
    cc.width = cw;
    cc.height = ch;
    const cx = cc.getContext('2d', { willReadFrequently: true })!;
    cx.fillStyle = '#000';
    cx.fillRect(0, 0, cw, ch);
    if (baked) {
      cx.fillStyle = '#f00';
      for (let i = 0; i < baked.n; i++) {
        const r = Math.max(baked.crown[i] * 1.05, 1.5) / res;
        cx.beginPath();
        cx.arc((baked.x[i] - x0) / res, (baked.z[i] - z0) / res, r, 0, Math.PI * 2);
        cx.fill();
      }
    } else {
      cx.fillStyle = '#d00000';
      cx.fill(pathOf(osm.forests), 'evenodd');
    }
    // G: the road corridor (verge ground; the orthophoto's grey asphalt must not read as rock there)
    cx.globalCompositeOperation = 'lighter';
    cx.strokeStyle = '#00ff00';
    cx.lineJoin = cx.lineCap = 'round';
    cx.lineWidth = (2 * (this.world?.halfWidth ?? 3.1) + 9) / res;
    cx.beginPath();
    for (let i = 0; i < route.n; i += 2) {
      const px = (route.x[i] - x0) / res, pz = (route.z[i] - z0) / res;
      if (i === 0) cx.moveTo(px, pz);
      else cx.lineTo(px, pz);
    }
    cx.stroke();
    // B: OSM scree and bare rock (Ventoux's white top, the Stelvio and Glockner screes): bare ground
    cx.fillStyle = '#0000ff';
    cx.fill(pathOf(osm.cover.filter((c) => c.cls === 'rock').map((c) => c.poly)), 'evenodd');
    cx.globalCompositeOperation = 'source-over';
    this.canopyMask = { data: cx.getImageData(0, 0, cw, ch).data, x0, z0, res, w: cw, h: ch };
    const ctex = new THREE.CanvasTexture(cc);
    ctex.flipY = false;
    ctex.wrapS = ctex.wrapT = THREE.ClampToEdgeWrapping;
    ctex.minFilter = THREE.LinearFilter;
    ctex.generateMipmaps = false;
    setWaterMask(tex, x0, z0, cw * res, ch * res, ctex);
    // beach sand and sandstone where the biome has them (R, G); city biomes add the OSM carriageways (B) so the
    // shader can tell asphalt from pavement and lawn at a few metres' accuracy
    const city = !!(this.biome.lawn || this.biome.streets || this.biome.suburb || this.biome.townGround);
    // a village start (biome.villageStreets): forecourts around the houses down there, in the same blue channel
    const village = city ? undefined : this.biome.villageStreets;
    this.yardMask = null;
    if ((this.biome.sand && osm.shore) || city || village) {
      const sc = document.createElement('canvas');
      sc.width = cw;
      sc.height = ch;
      const sx = sc.getContext('2d', { willReadFrequently: true })!;
      sx.fillStyle = '#000';
      sx.fillRect(0, 0, cw, ch);
      sx.globalCompositeOperation = 'lighter';
      if (this.biome.sand && osm.shore) {
        sx.fillStyle = '#ff0000';
        // Rio: the beach relation's inner rings are lifeguard posts and pitches on the sand, not holes in it
        sx.fill(pathOf(this.biome.rioSea ? osm.shore.sand.map((p) => ({ ...p, holes: [] })) : osm.shore.sand), 'evenodd');
        sx.fillStyle = '#00ff00';
        sx.fill(pathOf(osm.shore.rock), 'evenodd');
        // cliff faces are lines: a strip a few metres wide along the top edge reads as rock
        sx.strokeStyle = '#00ff00';
        sx.lineJoin = sx.lineCap = 'round';
        sx.lineWidth = 10 / res;
        for (const l of osm.shore.cliffs) {
          sx.beginPath();
          for (let i = 0; i < l.length; i += 2) {
            const px = (l[i] - x0) / res, pz = (l[i + 1] - z0) / res;
            if (i === 0) sx.moveTo(px, pz);
            else sx.lineTo(px, pz);
          }
          sx.stroke();
        }
      }
      if (city) {
        sx.strokeStyle = '#0000ff';
        sx.lineJoin = 'round';
        sx.lineCap = 'butt';
        for (const road of osm.roads) {
          if (!ASPHALT_ROADS.has(road.kind)) continue;
          sx.lineWidth = Math.max(road.width, 3) / res;
          sx.beginPath();
          for (let i = 0; i < road.pts.length; i += 2) {
            const px = (road.pts[i] - x0) / res, pz = (road.pts[i + 1] - z0) / res;
            // coastLawn: OSM's own lines of the street we ride, a few metres off our ribbon, smear asphalt over the
            // verge and the hill behind it; cross streets and everything further off stay
            if (i === 0 || (this.biome.coastLawn && this.alongRoute(route, road.pts, i))) sx.moveTo(px, pz);
            else sx.lineTo(px, pz);
          }
          sx.stroke();
        }
      }
      const index = this.world?.index;
      if (village && index) {
        sx.fillStyle = sx.strokeStyle = '#0000ff';
        for (const b of osm.buildings) {
          const n = b.ring.length / 2;
          let x = 0, z = 0;
          for (let i = 0; i < n; i++) { x += b.ring[i * 2] / n; z += b.ring[i * 2 + 1] / n; }
          const near = index.nearest(x, z, 250);
          if (near.index < 0 || near.ele > village) continue;
          // an apron of about 3 m around the walls
          const p = pathOf([{ outer: b.ring, holes: [] }]);
          sx.lineJoin = 'round';
          sx.lineWidth = 6 / res;
          sx.stroke(p);
          sx.fill(p);
          // a house by the road opens its forecourt to it
          if (near.dist < 24) {
            let r = 0;
            for (let i = 0; i < n; i++) r = Math.max(r, Math.hypot(b.ring[i * 2] - x, b.ring[i * 2 + 1] - z));
            const k = near.index;
            sx.lineCap = 'butt';
            sx.lineWidth = Math.min(16, r * 1.3) / res;
            sx.beginPath();
            sx.moveTo((x - x0) / res, (z - z0) / res);
            sx.lineTo((route.x[k] - x0) / res, (route.z[k] - z0) / res);
            sx.stroke();
          }
        }
        this.yardMask = { data: sx.getImageData(0, 0, cw, ch).data, x0, z0, res, w: cw, h: ch };
      }
      const stex = new THREE.CanvasTexture(sc);
      stex.flipY = false;
      stex.wrapS = stex.wrapT = THREE.ClampToEdgeWrapping;
      stex.minFilter = THREE.LinearFilter;
      stex.generateMipmaps = false;
      setSurfaceMask(stex);
    }
  }

  private yardMask: { data: Uint8ClampedArray; x0: number; z0: number; res: number; w: number; h: number } | null = null;

  /** Forecourt around a village house (0..1): no grass blades there. */
  yardAt(x: number, z: number): number {
    const m = this.yardMask;
    if (!m) return 0;
    // filtered like the shader's texture, so the blades end exactly where the paving begins
    const fx = (x - m.x0) / m.res - 0.5, fz = (z - m.z0) / m.res - 0.5;
    const px = Math.floor(fx), pz = Math.floor(fz);
    if (px < 0 || pz < 0 || px >= m.w - 1 || pz >= m.h - 1) return 0;
    const at = (i: number, j: number) => m.data[(j * m.w + i) * 4 + 2] / 255;
    const u = fx - px, v = fz - pz;
    return (at(px, pz) * (1 - u) + at(px + 1, pz) * u) * (1 - v) + (at(px, pz + 1) * (1 - u) + at(px + 1, pz + 1) * u) * v;
  }

  private canopyMask: { data: Uint8ClampedArray; x0: number; z0: number; res: number; w: number; h: number } | null = null;

  /** Tree canopy cover 0..1 at a world point. */
  /** OSM scree or bare rock at a world point (0..1). */
  screeAt(x: number, z: number): number {
    const m = this.canopyMask;
    if (!m) return 0;
    const px = Math.floor((x - m.x0) / m.res);
    const pz = Math.floor((z - m.z0) / m.res);
    if (px < 0 || pz < 0 || px >= m.w || pz >= m.h) return 0;
    return m.data[(pz * m.w + px) * 4 + 2] / 255;
  }

  canopyAt(x: number, z: number): number {
    const m = this.canopyMask;
    if (!m) return 0;
    const px = Math.floor((x - m.x0) / m.res);
    const pz = Math.floor((z - m.z0) / m.res);
    if (px < 0 || pz < 0 || px >= m.w || pz >= m.h) return 0;
    return m.data[(pz * m.w + px) * 4] / 255;
  }

  /** Land-cover class at a world point from the mask: 0 none, 1 meadow, 2 built, 3 water. */
  coverAt(x: number, z: number): number {
    const mask = this.waterMask;
    if (!mask) return 0;
    const px = Math.floor((x - mask.x0) / mask.res);
    const pz = Math.floor((z - mask.z0) / mask.res);
    if (px < 0 || pz < 0 || px >= mask.w || pz >= mask.h) return 0;
    const i = (pz * mask.w + px) * 4;
    if (mask.data[i] > 110) return 3;
    if (mask.data[i + 2] > 110) return 2;
    if (mask.data[i + 1] > 110) return 1;
    return 0;
  }

  unloadWorld() {
    clearWaterMask();
    this.setBots([]);
    this.bots = [];
    this.clearGroupRiders();
    this.riders = [];
    const w = this.world;
    if (!w) return;
    // first, so the forest and village builds still running see that their world is gone
    this.world = null;
    if (w.cover) {
      this.scene.remove(w.cover);
      w.cover.dispose();
    }
    this.scene.remove(w.terrain);
    w.terrain.dispose();
    w.shadow.dispose();
    if (w.ocean) {
      this.scene.remove(w.ocean);
      w.ocean.geometry.dispose();
      w.ocean.material.dispose();
    }
    clearTunnels();
    // everything else the ride built; models, atlases and textures cached for the session stay (dispose.ts)
    for (const g of [w.road, w.trees, w.buildings, w.roadside, w.signs, w.props, w.life, w.tunnels, w.bridges, w.landmarks]) g?.dispose();
    if (w.shore) {
      this.scene.remove(w.shore);
      w.shore.dispose();
    }
    if (w.square) {
      this.scene.remove(w.square);
      w.square.dispose();
    }
    for (const m of [w.marks, w.marksBack]) {
      if (!m) continue;
      this.scene.remove(m);
      m.dispose();
    }
    for (const r of [w.rider, w.ghost]) {
      this.scene.remove(r);
      disposeObject(r);
    }
  }

  /** The way out's arches and paint, or the way back's, by the direction the rider is going. */
  private showMarks() {
    const w = this.world;
    if (!w) return;
    const back = this.riderDir === -1;
    if (w.marks) w.marks.visible = !back || !w.marksBack;
    if (w.marksBack) w.marksBack.visible = back;
  }

  /** Arches, road paint and countdown boards for the ride's segments; `featured` is the Strava segment the pacers race. */
  async setSegments(segments: Segment[], featured: string | null = null) {
    const w = this.world;
    if (!w) return;
    await loadMarkFonts();
    if (this.world !== w) return;
    for (const m of [w.marks, w.marksBack]) {
      if (!m) continue;
      this.scene.remove(m);
      m.dispose();
    }
    const ground = (x: number, z: number) => w.terrain.groundHeight(x, z);
    const out = segments.filter((g) => (g.dir ?? 1) === 1);
    w.marks = new SegmentMarks(w.route, out, featured, w.halfWidth, ground);
    this.scene.add(w.marks);
    // the ride back: the same code on the road read from the far end (arches face the rider coming that way)
    const back = segments.filter((g) => g.dir === -1);
    w.marksBack = null;
    if (back.length) {
      const L = w.route.length;
      const flipped = back.map((g): Segment => ({ ...g, start: L - g.end, end: L - g.start, dir: 1 }));
      w.marksBack = new SegmentMarks(reverseRoute(w.route), flipped, null, w.halfWidth, ground);
      this.scene.add(w.marksBack);
    }
    this.showMarks();
  }

  /**
   * The others in a group ride: their own kit, a name tag with their W/kg, each in a lane of their own (and out
   * of ours when they are next to us). Riders who join get a model, riders who leave or go quiet lose it.
   */
  private updateGroupRiders(dt: number, route: Route) {
    const seen = new Set<string>();
    const now = performance.now();
    let slot = 0;
    for (const r of this.riders) {
      if (r.stale) continue;
      seen.add(r.id);
      let g = this.groupRiders.get(r.id);
      if (!g) {
        const rider = new Rider({ kit: r.kit, accent: r.accent, bike: r.bike });
        // larger than the pacers' tags: a friend's name should read from the saddle, 2 m from the screen
        const tag = new NameTag(r.kit, 1.5);
        rider.add(tag.sprite);
        this.scene.add(rider);
        g = { rider, tag, lat: GROUP_LANES[slot % GROUP_LANES.length], text: '', drawnAt: 0, lift: 0, rideOnUntil: 0 };
        this.groupRiders.set(r.id, g);
      }
      const i = slot++;
      // a fourth rider and more ride a row back, so nobody stands inside anybody at the start
      const back = Math.floor(i / 3) * 2.2;
      let lane = GROUP_LANES[i % GROUP_LANES.length];
      if (r.dir === this.riderDir && Math.abs(r.gap - back) < 2.6 && Math.abs(lane - this.lateral) < 0.8) {
        lane = this.lateral > 1.2 ? this.lateral - 0.9 : this.lateral + 0.9;
      }
      g.lat += (lane - g.lat) * (1 - Math.exp(-dt * 1.5));
      const s = r.s - back * r.dir;
      this.placeRider(g.rider, s, r.dir, route, g.lat);
      // a rider just behind us is right in front of the chase camera: a body filling the screen hides the road
      g.rider.visible = g.rider.position.distanceTo(this.camera.position) > 3.5;
      const grade = pointAt(route, s, tmp).grade * r.dir;
      g.rider.update(dt, r.speed, r.speed > 0.3 ? r.cadence : 0, Math.min(1.2, r.wkg / 4), grade);
      const thumbs = now < g.rideOnUntil;
      const text = thumbs ? `\u{1F44D} ${r.name}` : r.wkg > 0.05 ? `${r.name}  ${r.wkg.toFixed(1)}` : r.name;
      // a ride-on shows (and goes) at once; W/kg changes at most once a second
      if (text !== g.text && (now - g.drawnAt > 1000 || thumbs !== g.text.startsWith('\u{1F44D}'))) {
        g.tag.draw(text);
        g.text = text;
        g.drawnAt = now;
      }
    }
    for (const [id, g] of this.groupRiders) {
      if (seen.has(id)) continue;
      this.scene.remove(g.rider);
      disposeObject(g.rider);
      this.groupRiders.delete(id);
    }
    this.stackTags(dt);
  }

  /**
   * Name tags keep their size on screen, so riders a few metres apart in depth put theirs on top of each other.
   * Nearest first, a tag that would cover one already placed moves up until it is clear.
   */
  private stackTags(dt: number) {
    const cam = this.camera;
    const sx = cam.projectionMatrix.elements[0];
    const sy = cam.projectionMatrix.elements[5];
    const placed: { x: number; y: number; w: number; h: number }[] = [];
    const items = [...this.groupRiders.values()]
      .map((g) => {
        // riders hang straight off the scene: their own matrix is their world matrix, and placed this frame
        g.rider.updateMatrix();
        const at = new THREE.Vector3(0, TAG_Y, 0).applyMatrix4(g.rider.matrix);
        return { g, at, d: at.distanceToSquared(cam.position) };
      })
      .sort((a, b) => a.d - b.d);
    for (const { g, at } of items) {
      if (!g.rider.visible) continue;
      const tag = g.tag.sprite;
      const depth = -tagBase.copy(at).applyMatrix4(cam.matrixWorldInverse).z;
      const ndc = at.project(cam);
      let lift = 0;
      if (depth > 0 && ndc.z < 1) {
        // a sprite without size attenuation is scale × projection in NDC
        const w = tag.scale.x * sx;
        const h = tag.scale.y * sy;
        let y = ndc.y;
        for (let tries = 0; tries < 8; tries++) {
          const hit = placed.some((r) => Math.abs(r.x - ndc.x) < (r.w + w) / 2 && Math.abs(r.y - y) < (r.h + h) / 2);
          if (!hit) break;
          y += h * 1.08;
        }
        placed.push({ x: ndc.x, y, w, h });
        // back to metres at the tag's depth
        lift = ((y - ndc.y) * Math.max(depth, 0.1)) / sy;
      }
      g.lift += (lift - g.lift) * (1 - Math.exp(-dt * 8));
      tag.position.y = TAG_Y + g.lift;
    }
  }

  /** A rider of the group sent a ride-on: a thumbs-up on their tag for a few seconds. */
  rideOn(id: string) {
    const g = this.groupRiders.get(id);
    if (g) g.rideOnUntil = performance.now() + 4000;
  }

  private clearGroupRiders() {
    for (const g of this.groupRiders.values()) {
      this.scene.remove(g.rider);
      disposeObject(g.rider);
    }
    this.groupRiders.clear();
  }

  /** Pacer riders with name tags, one per W/kg value; `labels` overrides a tag's text (e.g. "KOM 17:52"). */
  setBots(wkgs: number[], labels?: (string | undefined)[]) {
    for (const r of this.botRiders) {
      this.scene.remove(r);
      // its materials and the name tag's canvas texture too
      disposeObject(r);
    }
    this.botRiders = [];
    const kits = ['#2f7de1', '#f2c230', '#2fb36d', '#9b5de5', '#f15bb5'];
    wkgs.forEach((w, i) => {
      const rider = new Rider({ kit: kits[i % kits.length], accent: '#111214', bike: '#e9e9e4' });
      const tag = new NameTag(kits[i % kits.length]);
      tag.draw(labels?.[i] ?? `Pacer ${w.toFixed(1)} W/kg`);
      rider.add(tag.sprite);
      this.botRiders.push(rider);
      this.scene.add(rider);
    });
  }

  /** Move across the lane (Ride levers / arrow keys). */
  steer(delta: number) {
    const half = this.world?.halfWidth ?? 3;
    this.targetLateral = Math.min(half - 0.6, Math.max(-(half - 0.6), this.targetLateral + delta));
  }

  /** How wooded / built-up the surroundings are and where the water lies, for ambience. */
  environment(): Ambience {
    const w = this.world;
    if (!w) return { forest: 0, urban: 0, sea: 0, lake: 0, water: { x: 0, z: 0 }, place: NOWHERE };
    const { route } = w;
    const p = w.rider.position;
    // Rio's lagoon lies at sea level too: the surf breaks along the beach promenades only
    const beach = this.biome.promenade?.spans;
    const surf = !beach || beach.some(([a, b]) => this.riderS > a - 200 && this.riderS < b + 200);
    // three rings of 16 points: the sea is heard from 400 m (ground < 0.6 m), a lake or river from 150 m (water cover)
    let sea = 0, lake = 0, x = 0, z = 0;
    for (const r of [50, 150, 400]) {
      for (let i = 0; i < 16; i++) {
        const a = (i / 16) * Math.PI * 2;
        const px = p.x + Math.cos(a) * r;
        const pz = p.z + Math.sin(a) * r;
        const salt = !this.biome.noSea && w.terrain.groundHeight(px, pz) < 0.6;
        const open = salt || this.coverAt(px, pz) === 3;
        if (!open) continue;
        if (surf && salt) {
          if (r > 50) sea++;
        } else if (r < 400) lake++;
        else continue;
        x += Math.cos(a);
        z += Math.sin(a);
      }
    }
    // Copacabana's sand is up to 500 m deep here; the promenades run along the beach, on the right of the road
    if (sea < 12 && beach?.some(([a, b]) => this.riderS > a && this.riderS < b)) {
      const h = pointAt(route, this.riderS, tmp).heading;
      sea = 12;
      x = Math.cos(h) * 12;
      z = Math.sin(h) * 12;
    }
    const wet = Math.max(1, sea + lake);
    return {
      forest: w.trees?.densityAt(p.x, p.z) ?? 0, urban: w.buildings?.densityAt(p.x, p.z) ?? 0,
      sea: sea / 32, lake: lake / 32, water: { x: x / wet, z: z / wet },
      place: placeOf(this.biome, route.lat[0], route.lon[0]),
    };
  }

  private heardFrame: Heard = { listener: { x: 0, y: 0, z: 0, fx: 0, fz: -1 }, sources: [], grazers: [], tunnel: false };

  /** What moves and what grazes around the rider, for the sound. The same object every time. */
  heard(): Heard | null {
    const w = this.world;
    if (!w) return null;
    const h = this.heardFrame, l = h.listener;
    const p = w.rider.position;
    const look = this.camera.getWorldDirection(this.tmpV);
    const len = Math.hypot(look.x, look.z);
    // looking straight down there is no left or right: keep the last
    if (len > 0.05) {
      l.fx = look.x / len;
      l.fz = look.z / len;
    }
    l.x = p.x;
    l.y = p.y;
    l.z = p.z;
    h.sources.length = 0;
    h.grazers.length = 0;
    w.life.sounds(h, p.x, p.z);
    this.botRiders.forEach((r, i) => {
      if (r.visible && this.bots[i]) h.sources.push({ key: r, kind: 'bike', x: r.position.x, y: r.position.y, z: r.position.z, speed: this.bots[i].speed });
    });
    for (const r of this.riders) {
      const g = this.groupRiders.get(r.id);
      if (g?.rider.visible) h.sources.push({ key: g.rider, kind: 'bike', x: g.rider.position.x, y: g.rider.position.y, z: g.rider.position.z, speed: r.speed });
    }
    h.tunnel = w.tunnels.contains(this.riderS);
    return h;
  }

  private placeRider(r: Rider, s: number, dir: 1 | -1, route: Route, lateral = this.lateral) {
    const p = lanePoint(route, s, dir, lateral, tmp);
    r.position.set(p.x, p.ele + ASPHALT_LIFT, p.z);
    r.rotation.set(-Math.atan((p.grade * dir) / 100), Math.PI - p.heading, 0, 'YXZ');
  }

  private loop = (now = performance.now()) => {
    this.raf = requestAnimationFrame(this.loop);
    // 2 ms of slack so a 60 fps cap on a 120 Hz display renders every second frame, not every third
    if (now - this.lastFrame < 1000 / this.maxFps - 2) return;
    this.lastFrame = now;
    this.clock.update();
    if (this.paused) return;
    const took = this.clock.getDelta();
    const dt = Math.min(took, 0.1);
    // something was being built or compiled: no reason to draw less sharply
    if (took > 0.4) this.settled = Math.max(this.settled, now / 1000 + 3);
    this.fpsAcc += dt;
    this.fpsFrames++;
    if (this.fpsAcc > 0.5) {
      this.fps = Math.round(this.fpsFrames / this.fpsAcc);
      this.fpsAcc = 0;
      this.fpsFrames = 0;
      this.adaptScale();
    }
    this.looping = true;
    try {
      this.frame(dt);
    } finally {
      this.looping = false;
    }
  };

  /** Advance the world by dt seconds and render once (the RAF loop, or a capture script while paused). */
  frame(dt: number) {
    atmo.uTime.value += dt;
    this.onFrame?.(dt, this.looping);
    this.lateral += (this.targetLateral - this.lateral) * (1 - Math.exp(-dt * 2.5));
    const w = this.world;
    if (w) {
      const { route } = w;
      this.showMarks();
      this.placeRider(w.rider, this.riderS, this.riderDir, route);
      const yaw = w.rider.rotation.y;
      w.road.bikeContact.set(w.rider.position.x, w.rider.position.z, Math.sin(yaw), Math.cos(yaw));
      w.rider.update(dt, this.riderSpeed, this.riderCadence, this.riderEffort, pointAt(route, this.riderS, tmp).grade * this.riderDir);
      if (this.ghostS !== null) {
        w.ghost.visible = true;
        // going the same way and within a few bike lengths of the rider, it rides a lane further out, on the rider's
        // centre-line side: through the rider it was drawn half hidden by the rider's own body
        const near = this.ghostDir === this.riderDir && Math.abs(this.ghostS - this.riderS) < 16;
        const out = near ? this.lateral - Math.sign(this.lateral || 1) * 1.05 : this.lateral;
        this.ghostLateral += (out - this.ghostLateral) * (1 - Math.exp(-dt * 3));
        this.placeRider(w.ghost, this.ghostS, this.ghostDir, route, this.ghostLateral);
        w.ghost.update(dt, this.riderSpeed, 85);
      } else w.ghost.visible = false;
      this.botRiders.forEach((rider, i) => {
        const b = this.bots[i];
        rider.visible = !!b;
        if (!b) return;
        this.placeRider(rider, b.s, b.dir, route, this.lateral - 1.1 - (i % 2) * 0.9);
        // pacers stand up on the steep ramps too
        const g = pointAt(route, b.s, tmp).grade * b.dir;
        rider.update(dt, b.speed, b.speed > 0.5 ? (g > 9 ? 66 : 88) : 0, g > 9 ? 1.0 : 0.6, g);
      });
      this.updateGroupRiders(dt, route);
      const inTunnel = w.tunnels.contains(this.riderS);
      this.rig.update(this.camera, dt, route, this.riderS, this.riderDir, this.lateral, (x, z) => (inTunnel ? NaN : w.terrain.groundHeight(x, z)), inTunnel);
      this.cameraOverride?.(this.camera);
      w.terrain.update(this.camera);
      w.trees?.update(this.camera.position, this.preset.trees, this.camera.getWorldDirection(this.tmpV));
      w.cover?.update(this.riderS, this.camera.position);
      w.buildings?.update(this.camera.position);
      w.square?.update();
      w.life.update(dt, this.riderS, this.riderDir, this.riderSpeed, atmo.uTime.value);
      if (lite.on) lite.eye.copy(this.camera.position);
      if (lite.on) this.nearOnly.update([w.props, w.life], this.camera.position, 130);
      w.shadow.update(this.renderer);
      // sun shadows follow the rider, or what a scripted camera looks at
      const focus = this.cameraOverride
        ? this.camera.getWorldDirection(this.tmpV).multiplyScalar(70).add(this.camera.position)
        : w.rider.position;
      this.sun.target.position.copy(focus);
      this.sun.position.copy(focus).addScaledVector(atmo.uSunDir.value, 300);
      // shadow area grows with the camera's distance so its edge stays out of view
      const want = Math.min(140, Math.max(32, this.camera.position.distanceTo(focus) * 1.3));
      const sc = this.sun.shadow.camera;
      if (Math.abs(sc.right - want) > want * 0.15) {
        sc.left = sc.bottom = -want;
        sc.right = sc.top = want;
        sc.updateProjectionMatrix();
      }
    }
    if (w) this.updateFarSun();
    this.clouds?.step(this.renderer);
    if (this.biome?.rockies) this.updateRidge();
    this.sky.follow(this.camera);
    this.world?.ocean?.follow(this.camera);
    this.renderer.info.reset();
    this.composer.render(dt);
  }

  private ridgeAt = new THREE.Vector2(1e9, 1e9);
  private ridgeAge = 0;

  /** The skyline around the camera for the lakes' mirror (terrainMaterial uRidge), measured again every 150 m. */
  private updateRidge() {
    const c = this.camera.position, t = this.world?.terrain;
    // (also every few seconds: at the start the far elevation tiles are still on their way)
    if (!t || (this.ridgeAge-- > 0 && Math.hypot(c.x - this.ridgeAt.x, c.z - this.ridgeAt.y) < 150)) return;
    this.ridgeAt.set(c.x, c.z);
    this.ridgeAge = 90;
    const out = terrainUniforms.uRidge.value;
    for (let k = 0; k < out.length; k++) {
      const a = (k / out.length) * Math.PI * 2;
      let best = 0;
      for (let d = 120; d < 9000; d *= 1.12) {
        const h = t.heightAt(c.x + Math.cos(a) * d, c.z + Math.sin(a) * d);
        if (Number.isFinite(h)) best = Math.max(best, (h - c.y) / d);
      }
      out[k] = best;
    }
  }

  /** The wide shadow map moves in steps ahead of the camera, so most frames reuse it. */
  private updateFarSun() {
    const on = !!this.biome?.film && this.preset !== QUALITY.low && !this.isLite;
    this.sunFar.visible = this.shafts.enabled = on;
    this.shafts.strength.value = this.beamStrength * (this.biome?.beams ?? 1);
    if (!on) return;
    const ahead = this.camera.getWorldDirection(this.tmpV).setY(0).normalize().multiplyScalar(FAR_BOX * 0.62).add(this.camera.position);
    if (this.farAge-- > 0 && ahead.distanceTo(this.sunFar.target.position) < 9) return;
    this.farAge = 90;
    this.sunFar.target.position.copy(ahead);
    this.sunFar.position.copy(ahead).addScaledVector(atmo.uSunDir.value, 420);
    this.sunFar.updateMatrixWorld();
    this.sunFar.target.updateMatrixWorld();
    this.sunFar.shadow.needsUpdate = true;
  }

  /** Lite skips contact shading and bloom. Desktop Fast keeps both with either smoothing method. */
  private applyPasses() {
    const on = this.isLite;
    const useFxaa = !on && this.quality === 'low' && this.fastFxaa;
    this.ao.enabled = !on;
    if (on) this.composer.multisampling = LITE_LEVELS[this.level][1];
    else this.composer.multisampling = useFxaa ? 0 : 4;

    // DST leaves FXAA out of the shader. Changing the blend function rebuilds it.
    const { blendMode } = this.fxaa;
    const blend = useFxaa ? BlendFunction.SRC : BlendFunction.DST;
    if (blendMode.blendFunction !== blend) blendMode.blendFunction = blend;

    const want = on ? this.plainFinish : this.finish;
    if (this.composer.passes.includes(want)) return;
    // the composer sends its last pass to the screen, so the other one has to leave
    this.composer.removePass(on ? this.finish : this.plainFinish);
    this.composer.addPass(want);
  }

  private adaptScale() {
    if (!this.world) return;
    const cap = this.maxScale;
    const target = Math.min(this.maxFps, 60);
    if (this.fps < target * 0.87) {
      this.slowFor++;
      this.fastFor = 0;
    } else if (this.fps > target * (this.isLite ? 0.93 : 0.97)) {
      this.fastFor++;
      this.slowFor = 0;
    }
    if (this.isLite) return this.adaptLevel();
    let next = this.scale;
    if (this.slowFor >= 3) next = Math.max(1, this.scale - 0.15);
    if (this.fastFor >= 10) next = Math.min(cap, this.scale + 0.1);
    if (Math.abs(next - this.scale) > 0.01) {
      this.scale = next;
      this.slowFor = this.fastFor = 0;
      this.renderer.setPixelRatio(next);
      this.resize();
    }
  }

  /** A phone shows few points on many pixels: below one pixel a point, or without MSAA, its picture falls apart. */
  private get lowestLevel() {
    return this.isPhone ? 3 : 0;
  }

  private get isPhone() {
    return Math.min(this.canvas.clientWidth, this.canvas.clientHeight) < 500;
  }

  private adaptLevel() {
    const now = performance.now() / 1000;
    if (this.level < this.lowestLevel) this.setLevel(this.lowestLevel);
    if (now < this.settled) {
      this.slowFor = this.fastFor = 0;
      return;
    }
    if (this.slowFor >= 4 && this.level > this.lowestLevel) {
      this.tooSlow = { level: this.level, until: now + this.tooSlow.wait, wait: Math.min(600, this.tooSlow.wait * 2) };
      this.setLevel(this.level - 1);
    } else if (this.fastFor >= 8) {
      this.fastFor = 0;
      const next = this.level + 1;
      const scale = LITE_LEVELS[next]?.[0] ?? Infinity;
      const pixels = this.canvas.clientWidth * this.canvas.clientHeight * scale * scale;
      if (scale > window.devicePixelRatio || pixels > LITE_PIXELS) return;
      if (next < this.tooSlow.level || now > this.tooSlow.until) this.setLevel(next);
    }
  }

  private setLevel(level: number) {
    this.level = level;
    this.slowFor = this.fastFor = 0;
    // the frames in which the buffers change don't count
    this.settled = performance.now() / 1000 + 1.5;
    const [scale, samples] = LITE_LEVELS[level];
    this.scale = scale;
    this.composer.multisampling = samples;
    this.renderer.setPixelRatio(scale);
    this.resize();
  }

  private resize() {
    const el = this.canvas.parentElement ?? this.canvas;
    const w = el.clientWidth || window.innerWidth;
    const h = el.clientHeight || window.innerHeight;
    this.renderer.setSize(w, h, false);
    this.composer.setSize(w, h, false);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
  }

  dispose() {
    cancelAnimationFrame(this.raf);
    this.resizeObs.disconnect();
    this.unloadWorld();
    this.clouds?.dispose();
    this.composer.dispose();
    this.renderer.dispose();
  }
}

/** Half width of the wide shadow map, m. */
const FAR_BOX = 130;

/** Height of a name tag above the road, m. */
const TAG_Y = 2.15;
const tagBase = new THREE.Vector3();

/** Lateral places (m right of the centre line) for the riders of a group; ours starts at 1.7. */
const GROUP_LANES = [0.8, 2.5, 0.05];

/** A name over a rider's head: a canvas sprite that keeps its size on screen. */
class NameTag {
  readonly sprite: THREE.Sprite;
  private ctx: CanvasRenderingContext2D;
  private tex: THREE.CanvasTexture;
  private colour: string;

  constructor(colour: string, size = 1) {
    this.colour = colour;
    const c = document.createElement('canvas');
    c.width = 256;
    c.height = 64;
    // GPU 2D-canvas work whitewashes WebGL on ANGLE/Metal: keep it on the CPU
    this.ctx = c.getContext('2d', { willReadFrequently: true })!;
    this.tex = new THREE.CanvasTexture(c);
    this.tex.colorSpace = THREE.SRGBColorSpace;
    this.sprite = new THREE.Sprite(new THREE.SpriteMaterial({ map: this.tex, depthTest: true, transparent: true, sizeAttenuation: false }));
    this.sprite.scale.set(0.11 * size, 0.0275 * size, 1);
    this.sprite.position.set(0, TAG_Y, 0);
  }

  draw(text: string) {
    const ctx = this.ctx;
    ctx.clearRect(0, 0, 256, 64);
    ctx.fillStyle = 'rgba(13,27,36,0.78)';
    ctx.beginPath();
    ctx.roundRect(8, 8, 240, 48, 10);
    ctx.fill();
    ctx.fillStyle = this.colour;
    ctx.fillRect(20, 22, 20, 20);
    ctx.fillStyle = '#eef3f4';
    ctx.font = '600 30px "Barlow Condensed", sans-serif';
    ctx.fillText(text, 50, 42, 190);
    this.tex.needsUpdate = true;
  }
}
