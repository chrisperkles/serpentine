// Regional look of a route: which plants grow, how roadsides and houses are built, how the
// ground photo is read. Chosen from the route position, overridable per route scene file.

import * as THREE from 'three';
import type { Route } from '../geo/route.ts';

export type BiomeId = 'alpine' | 'mediterranean' | 'sydney' | 'banff' | 'london' | 'rio';

export interface Biome {
  id: BiomeId;
  /** Foliage atlas (same regions in both, see treeModels.ts REGIONS). */
  atlas: string;
  /** Needle trees: Norway spruce or Aleppo pine. */
  conifer: 'spruce' | 'pine';
  /** Leaf trees keep their leaves all year (holm oak, wild olive). */
  evergreen: boolean;
  /** Grass card colours: lush, dry, pale (high up). */
  grass: [THREE.Color, THREE.Color, THREE.Color];
  /** Tall tussock grass (carritx) instead of meadow tufts. */
  tussocks: boolean;
  /** Share of low shrub cushions (rosemary, mastic) and dwarf fan palms among ground cover. */
  shrubs: number;
  /** Tint of the shrub cushions. */
  shrubTint?: THREE.Color;
  palms: number;
  /** Ferns under the canopy. */
  ferns: boolean;
  /** Rock tint for scanned boulders and how many there are. */
  rock: THREE.Color;
  rockDensity: number;
  /** Boulders on steep slopes (scree below cliffs). */
  steepRocks?: number;
  /** Lowland cut banks and embankments are vegetated earth (moss, roots, grass, saplings); only the steepest faces show layered rock. */
  banks?: boolean;
  /** OSM meadows are pushed towards mown green (Alps) or left as photographed. */
  meadowPush: number;
  /** Grey photo pixels are bare limestone (karst) rather than gravel. */
  karst: number;
  /** Karst: slope (1 − normal.y) where the cliff scan takes over; lower makes the banks above cuts rock too. */
  cliffSlope?: [number, number];
  /** Karst: how much of the rock is warm ochre (Formentor's fresh cuts) rather than grey (Tramuntana). */
  rockOchre?: number;
  /** Above this height (m) the ground is bare stone with sparse plants (Mont Ventoux's white top). */
  bareAbove?: number;
  /** Delineator posts and the barrier on drop-offs. */
  posts: 'at' | 'es';
  barrier: 'wbeam' | 'stonewall';
  /** Centre line dash and gap (m). */
  dash: [number, number];
  /** false: no centre line at all (narrow mountain roads painted only at the edges). */
  centreLine?: boolean;
  /** House style (Buildings.ts): Salzburg Flachgau, Mallorca, French ski resort, Provence, Manhattan. */
  buildings: 'flachgau' | 'danube' | 'seewinkel' | 'mallorca' | 'savoie' | 'provence' | 'manhattan' | 'sydney' | 'vienna' | 'banff' | 'london' | 'rio';
  /** A park drive closed to cars (Central Park): no traffic; people on foot and more cyclists instead. */
  carFree?: boolean;
  /** City routes: low cast-iron park lamp posts instead of street lights. */
  parkLamps?: boolean;
  /** Open ground is mown lawn: turf with hardly any tufts. */
  lawn?: boolean;
  /** Park trees: elm, plane and oak shapes with New York autumn colour (Central Park) instead of beech and spruce. */
  parkTrees?: boolean;
  /** Sydney's east coast: eucalypts, Moreton Bay figs and Norfolk Island pines in the four tree slots; evergreen, summer light. */
  sydneyTrees?: boolean;
  /** Suburban street edge: no meadow tufts or cattle, nature strips and ordinary street lamps, left-hand traffic, people on the paths. */
  suburb?: boolean;
  /** Drive on the left (Australia, UK): other traffic and cyclists keep to the left of their own direction. */
  leftHand?: boolean;
  /** Bare rock (OSM bare_rock, cliffs) and beach sand tints (sRGB-ish linear multipliers), and how pale rock may get. */
  stone?: { tint: [number, number, number]; lum: number };
  sand?: [number, number, number];
  /** Multiplier on the mown-meadow colour of the ground (kikuyu lawn is lighter and yellower than Alpine turf). */
  lawnTint?: [number, number, number];
  // --- Vienna Ring: a city street between historicist blocks (scenes/vienna-ring.json) ---
  /** Paved city street: ground beside the road is pavement and cobbles, lawn only inside OSM parks; no tufts elsewhere, no cattle. */
  streets?: boolean;
  /** Wrought-iron Viennese street lamps at the OSM lamp positions instead of highway lamps. */
  viennaLamps?: boolean;
  /** Avenue trees (lime, plane): narrower crowns than park trees, so rows read as rows. */
  avenueTrees?: boolean;
  /** People on the pavements and in the parks; traffic stays. */
  streetLife?: boolean;

  // The showpiece look, in three parts; a route switches them on in its scene file's "showpiece" block.
  /** Tree shadows out to 170 m, sunbeams through them, volumetric clouds (Engine.sunFar, sunShafts.ts, CloudDome.ts). */
  film?: boolean;
  /** Fruit and shade trees in the gardens around mapped houses, where OSM forests leave the villages bare. */
  gardenTrees?: boolean;
  /** Churches and chapels built in detail, awnings and setts on the square (wolfgangChurch.ts). */
  lakeChurches?: boolean;
  /** Shingle, reeds, jetties and moored boats on the waterline near the road (lakeShore.ts); route metres with more boats. */
  lakeShore?: number[];
  /** Four spruce habits (slender, broad, double-topped, broken) instead of one cone. */
  spruceVariety?: boolean;
  /** Bedded limestone ledges with roots over them in steep cut banks, instead of scattered blocks. */
  outcrops?: boolean;
  /** Bent, blunt, finer blades right beside the camera. */
  softGrass?: boolean;
  /** Stretches of the route (metres) through paved squares: no blades of grass beside the road. */
  paved?: [number, number][];
  /** Share of the sunbeams' mist strength (open sea and bright stone wash out at 1). */
  filmMist?: number;
  /** Share of the volumetric clouds' cover (CloudDome.ts): few fair-weather clouds over southern coasts. */
  filmClouds?: number;
  /** Strength of the film look's sunbeam mist (default 1): open city streets and rivers whited out towards the sun. */
  beams?: number;
  /** Trees built twig by twig near the camera (heroTrees.ts): spruce and beech, or with parkTrees elm, plane and oak. */
  heroTrees?: boolean;
  /** Aleppo pines built pad by pad with single needles, umbrella crowns on crooked trunks (heroPine.ts). */
  heroPines?: boolean;
  /** Mallorca's forest floor and bedded limestone banks (southGround.ts, terrainMaterial uGarrigue). */
  garrigue?: boolean;
  /** Sydney's couch lawn with clover, sandstone ledges, leafy coast shrubs (southGround.ts). */
  coastLawn?: boolean;
  /** Norfolk pines, gums and figs built twig by twig near the camera (sydneyHero.ts). */
  sydneyHero?: boolean;
  /** A route's own light per time of day, over rideLight (atmosphere.ts). */
  lightTweaks?: Record<string, Record<string, number | number[]>>;
  /** Blades of grass up to the asphalt, fallen leaves, limestone in the banks (heroGround.ts). */
  heroGround?: boolean;
  /** Day of the year the foliage shows, instead of today's. */
  day?: number;

  // Fields that only one of the three 2026-12 loops uses live in that route's block below, so that branches
  // working on the routes in parallel merge without conflicts. Keep each addition inside its own block.
  // ----- Banff & Lake Minnewanka: fields -----
  /** Height bands (m) of the valley-floor look and of summit snow; Alpine default 1450–1900 and 1500–1950. */
  lowlandBand?: [number, number];
  snowBand?: [number, number];
  /** Layered tilted limestone walls, scree, conifer slopes and glacial lakes (Rockies; terrainMaterial banff block). */
  rockies?: boolean;
  /** Flachgau village houses in detail: plinths, balconies with flower boxes, varied plaster and timber, shaded eaves. */
  villageHouses?: boolean;
  /** Showpiece ground: even turf without the photo's smears, grass on the inside of hairpins, none on footpaths. */
  cleanTurf?: boolean;
  /** Draw the mapped side streets, driveways and footways in asphalt where the route lies below this height (m): a village start. */
  villageStreets?: number;
  /** Share of larches among the conifers above `above` metres, instead of one in ten above 800 m. */
  larch?: { share: number; above: number };
  /** The Bow Valley's trees: lodgepole pine, spruce, Douglas-fir and yellow aspen in the six tree slots (banffTrees.ts). */
  banffTrees?: boolean;
  /** North American Rockies roadside: wildlife instead of cattle, pickups and motorhomes, no Alpine wayside props (banffLife.ts). */
  banffLife?: boolean;
  /** Yellow centre line (double solid on bends, dashed on straights) instead of the white Alpine one. */
  yellowCentre?: boolean;
  /** Pavement instead of meadow inside the townsite only (banffTown.ts): the `streets` ground, gated by the built-up mask. */
  townGround?: boolean;
  /** Colours of the showpiece's grass blades (linear): green and straw, how far it leans to straw, and whether
   * beech saplings stand under the trees. Default: the Alpine October meadow. */
  heroGrass?: { green: [number, number, number]; straw: [number, number, number]; dry: number; tall: number; saplings: boolean; density: number };
  /** Sunbeam haze against the default: thin in dry mountain air, where it washed out every view towards the sun. */
  shaftGain?: number;
  // (Banff fields go above this line)
  // ----- London Parks & Thames: fields -----
  /** The route lies well above the sea: no sea-level water in the terrain shader and no ocean plane. */
  noSea?: boolean;
  /** Opaque brown-green river water instead of a sky-reflecting lake (Thames). */
  murkyWater?: boolean;
  /** Stretches of the route (m from the start, [from, to]) whose asphalt is tinted red-brown (The Mall, Constitution Hill). */
  redRoad?: [number, number][];
  /** London planes, limes and oaks in city tints, avenue rows on The Mall and the Embankment, mapped street trees. */
  londonTrees?: boolean;
  // (London fields go above this line)
  // ----- Rio Beaches & Lagoa: fields -----
  /** Rio: coconut and imperial palms, tropical almonds, dark Atlantic-forest crowns in the Vegetation slots (rioTrees.ts). */
  rioTrees?: boolean;
  /** The Atlantic shore: terrain water reads as green-blue sea with surf lines over a sloping sea floor (the baked DEM), lagoon as dark flat water. */
  rioSea?: boolean;
  /** Bare rock is smooth grey-brown granite with dark vertical water streaks instead of Sydney's bedded sandstone. */
  granite?: boolean;
  /** Seafront promenade right of the road: [from m, to m, pattern] with 1 = Ipanema/Leblon pills, 2 = Copacabana waves; mosaic width in m. */
  promenade?: { spans: [number, number, 1 | 2][]; width: number };
  /** Sun [elevation°, azimuth°] for a time preset on this route (the presets are Salzburg's October sun). */
  sunTimes?: Record<string, [number, number]>;
  /** Added to the cumulus coverage (negative: scattered fair-weather clouds). */
  cloudShift?: number;
  // (Rio fields go above this line)
}

export const ALPINE: Biome = {
  id: 'alpine',
  atlas: '/textures/foliage.png',
  conifer: 'spruce',
  evergreen: false,
  grass: [new THREE.Color(0.98, 1.22, 0.58), new THREE.Color(1.3, 1.2, 0.72), new THREE.Color(1.1, 1.12, 0.86)],
  tussocks: false,
  shrubs: 0,
  palms: 0,
  ferns: true,
  rock: new THREE.Color(0.86, 0.9, 0.95),
  rockDensity: 1,
  banks: true,
  meadowPush: 1,
  karst: 0,
  posts: 'at',
  barrier: 'wbeam',
  dash: [6, 12],
  buildings: 'flachgau',
};

export const MEDITERRANEAN: Biome = {
  id: 'mediterranean',
  atlas: '/textures/foliage-med.png',
  conifer: 'pine',
  evergreen: true,
  // carritx: olive green bases, straw tips in autumn
  // carritx in October: tan-gold blades over an olive base
  grass: [new THREE.Color(0.98, 0.92, 0.62), new THREE.Color(1.12, 0.98, 0.64), new THREE.Color(1.0, 0.95, 0.75)],
  tussocks: true,
  shrubs: 0.045,
  shrubTint: new THREE.Color(0.42, 0.55, 0.34),
  palms: 0.035,
  ferns: false,
  rock: new THREE.Color(0.8, 0.77, 0.7),
  rockDensity: 1.6,
  steepRocks: 0.25,
  meadowPush: 0,
  karst: 1,
  posts: 'es',
  barrier: 'stonewall',
  dash: [5, 9],
  buildings: 'mallorca',
};

// Sydney's eastern suburbs. Starts from Alpine (no karst, no Mallorcan sign, road and ground code) but takes the
// Mediterranean foliage atlas: its narrow leaves read as eucalypt and its needle puffs as Norfolk pine tiers.
export const SYDNEY: Biome = {
  ...ALPINE,
  id: 'sydney',
  atlas: '/textures/foliage-med.png',
  conifer: 'pine',
  evergreen: true,
  // kikuyu and couch turf in early summer: green-yellow, little straw
  grass: [new THREE.Color(0.92, 1.0, 0.56), new THREE.Color(1.05, 1.0, 0.62), new THREE.Color(1.0, 0.98, 0.7)],
  tussocks: true,
  shrubs: 0.05,
  shrubTint: new THREE.Color(0.44, 0.56, 0.38),
  palms: 0.02,
  ferns: false,
  rock: new THREE.Color(0.86, 0.7, 0.5),
  rockDensity: 0.7,
  steepRocks: 0.4,
  meadowPush: 0.35,
  posts: 'es',
  barrier: 'stonewall',
  dash: [4, 8],
  buildings: 'sydney',
  lawn: true,
  sydneyTrees: true,
  suburb: true,
  leftHand: true,
  // Hawkesbury sandstone: golden brown; beach sand: pale warm yellow
  stone: { tint: [1.12, 0.9, 0.62], lum: 0.5 },
  sand: [1.1, 0.98, 0.78],
  lawnTint: [1.55, 1.3, 1.0],
};

// The Bow Valley in the Canadian Rockies at 1,400 m: starts from Alpine (conifer forest, meadows, limestone).
export const BANFF: Biome = {
  ...ALPINE,
  id: 'banff',
  buildings: 'banff',
  // ----- Banff values go below this line -----
  // tree line about 2,300 m; late September snow only on the summits above ~2,700 m
  lowlandBand: [1500, 2300],
  snowBand: [2650, 3000],
  rockies: true,
  // late-September Bow valley: cured blond grass, little green left; pale glacial gravel
  grass: [new THREE.Color(0.95, 1.05, 0.52), new THREE.Color(1.4, 1.18, 0.62), new THREE.Color(1.25, 1.12, 0.8)],
  lawnTint: [1.6, 1.1, 0.62],
  posts: 'es',
  centreLine: true,
  banffTrees: true,
  banffLife: true,
  yellowCentre: true,
  townGround: true,
  heroGrass: { green: [0.2, 0.22, 0.065], straw: [0.56, 0.4, 0.14], dry: 0.45, tall: 1.6, saplings: false, density: 0.6 },
  shaftGain: 0.4,
  dash: [3, 9],
};

// Central London: starts from Alpine's road and ground code like the other city routes; left-hand traffic.
export const LONDON: Biome = {
  ...ALPINE,
  id: 'london',
  buildings: 'london',
  leftHand: true,
  // ----- London values go below this line -----
  streets: true,
  streetLife: true,
  avenueTrees: true,
  parkTrees: true,
  parkLamps: true,
  lawn: true,
  meadowPush: 0,
  centreLine: true,
  dash: [3, 6],
  ferns: false,
  londonTrees: true,
  noSea: true,
  murkyWater: true,
  redRoad: [[0, 1480], [23760, 24400]],
};

// Rio de Janeiro's Zona Sul: starts from Sydney (beach, sea, evergreen, summer light) but drives on the right.
export const RIO: Biome = {
  ...SYDNEY,
  id: 'rio',
  buildings: 'rio',
  leftHand: false,
  // Pavement and kerbs from the Vienna street code (ground beside the road is pavement, lawn only inside OSM parks); no suburb or lawn
  streets: true,
  suburb: false,
  lawn: false,
  // ----- Rio values go below this line -----
  rioTrees: true,
  rioSea: true,
  granite: true,
  // km 0 to 3.1 Leblon and Ipanema (pills), 3.6 to 6.6 Copacabana (waves); 11 m of mosaic: OSM leaves 10 to 20 m of pavement before its beach polygon
  promenade: { spans: [[0, 3050, 1], [3650, 6650, 2]], width: 11.5 },
  stone: { tint: [1.0, 0.95, 0.88], lum: 0.42 },
  sand: [0.95, 0.86, 0.66],
  rock: new THREE.Color(0.62, 0.58, 0.53),
  // December at 23 S: the midday sun stands 85 degrees up, a little north of the zenith
  sunTimes: { noon: [85, 0] },
};

const BIOMES: Record<BiomeId, Biome> = {
  alpine: ALPINE, mediterranean: MEDITERRANEAN, sydney: SYDNEY, banff: BANFF, london: LONDON, rio: RIO,
};

/** Mediterranean climate south of ~43.5° N in Europe and around the basin; Alpine otherwise. */
export function biomeFor(route: Route, override?: string, tweaks?: Partial<Biome>): Biome {
  const base = pickBiome(route, override);
  return tweaks ? { ...base, ...tweaks } : base;
}

function pickBiome(route: Route, override?: string): Biome {
  if (override && override in BIOMES) return BIOMES[override as BiomeId];
  const lat = route.lat[0];
  const lon = route.lon[0];
  const med = lat > 30 && lat < 43.5 && lon > -10 && lon < 37;
  return med ? MEDITERRANEAN : ALPINE;
}
