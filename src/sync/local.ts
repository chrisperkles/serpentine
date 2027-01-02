// This device's data as the sync sees it: riders in localStorage, everything else through sim/storage.ts.

import {
  allRides, dropRide, dropRoute, dropWorkout, getRide, readPlan, readRoutes, readWorkouts, storePlan, storeRide, storeRoute, storeWorkout,
  type AppSettings,
} from '../sim/storage.ts';
import { activeProfile, addProfile, listProfiles, MAIN, needsWelcome, profileKey, removeProfile, touchProfile } from '../sim/profiles.ts';
import type { Fields, LocalData, LocalRider } from './engine.ts';
import { arrived } from './signal.ts';

/** What belongs to the rider. Name and jersey go with the rider itself. */
const RIDER = [
  'ftp', 'weight', 'bikeWeight', 'accent', 'bike', 'difficulty', 'drivetrain', 'customDrivetrain', 'time', 'erg', 'ghost', 'gears',
  'holdWatts', 'bots', 'leadIn', 'showStrava', 'showGarmin', 'showTrainingPeaks', 'showIntervals',
] as const satisfies readonly (keyof AppSettings)[];
/** What belongs to the device: graphics, sound, and Strava, whose key never leaves the computer. */
type DeviceOnly =
  | 'quality' | 'fastFxaa' | 'frameRate' | 'batterySaver' | 'volume' | 'soundBike' | 'soundWorld' | 'soundSignals'
  | 'stravaKom' | 'stravaPr' | 'stravaPacerSegment';

// a new setting has to be put in one of the two, or this line stops compiling
type Unsorted = Exclude<keyof AppSettings, (typeof RIDER)[number] | DeviceOnly | 'name' | 'kit'>;
const settingNames: readonly ([Unsorted] extends [never] ? string : never)[] = RIDER;

const settingsKey = (id: string) => profileKey('serpentine.settings', '.', id);

function readSettings(id: string): Fields {
  const raw = localStorage.getItem(settingsKey(id));
  return raw ? (JSON.parse(raw) as Fields) : {};
}

function saveRider(r: LocalRider) {
  const s = readSettings(r.id);
  for (const k of settingNames) {
    if (r.settings[k] === undefined) delete s[k];
    else s[k] = r.settings[k];
  }
  localStorage.setItem(settingsKey(r.id), JSON.stringify({ ...s, name: r.name, kit: r.kit }));
  touchProfile(r.name, r.kit, r.id);
  // at once: the app holds the settings in memory and would write the old ones back
  arrived();
}

export const local: LocalData = {
  settingNames,
  riders: () =>
    listProfiles().map((p) => {
      const s = readSettings(p.id);
      return {
        id: p.id,
        name: typeof s.name === 'string' ? s.name : p.name,
        kit: typeof s.kit === 'string' ? s.kit : p.kit,
        // the account is made before the welcome asks who is riding
        unnamed: p.id === MAIN && needsWelcome(),
        settings: Object.fromEntries(settingNames.filter((k) => s[k] !== undefined).map((k) => [k, s[k]])),
      };
    }),
  saveRider,
  addRider(r) {
    const id = addProfile(r.name);
    saveRider({ ...r, id });
    return id;
  },
  canRemoveRider: (id) => id !== MAIN,
  removeRider(id) {
    const active = activeProfile() === id;
    removeProfile(id);
    // from here on everything would be saved to the main rider
    if (active) location.reload();
  },
  plan: readPlan,
  async savePlan(id, p) {
    await storePlan(id, p);
    // before the plan screen moves sessions of the old one and saves it over this
    arrived();
  },
  rides: allRides,
  ride: getRide,
  saveRide: storeRide,
  deleteRide: dropRide,
  routes: readRoutes,
  saveRoute: storeRoute,
  deleteRoute: dropRoute,
  workouts: readWorkouts,
  saveWorkout: storeWorkout,
  deleteWorkout: dropWorkout,
};
