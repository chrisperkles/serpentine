// One ride: reads the device hub, integrates physics along the route, drives the trainer
// (SIM grade or ERG target), runs the workout clock, records 1 Hz samples, races a ghost.

import type { DeviceHub } from '../devices/types.ts';
import { advance, pointAt, positionAt, type Route, type RoutePoint } from '../geo/route.ts';
import { stateAt } from '../workouts/player.ts';
import type { Workout, WorkoutState } from '../workouts/types.ts';
import { cornerSpeed, DEFAULT_PHYSICS, stepSpeed, type PhysicsParams } from './physics.ts';
import { gearList, resolveDrivetrain, startGearIndex, trainerRatio, ZWIFT_RATIOS, type CustomDrivetrain, type Drivetrain, type Gear } from './drivetrain.ts';
import { constantPowerForTime, PACER_START_SPEED } from './strava.ts';
import { normalizedPower } from './stats.ts';
import type { RideRecord, RideSample } from './types.ts';
import type { Segment } from './segments.ts';
import { RAMP_TEST_ID, ftpFromRamp, rampFailure } from '../training/rampTest.ts';
import type { PeerView } from '../net/group.ts';

export interface RiderSettings {
  ftp: number;
  weight: number;
  bikeWeight: number;
  /** Trainer difficulty: share of the real gradient sent to the trainer (0..1). */
  difficulty: number;
  /** Drivetrain preset id (see sim/drivetrain.ts), 'zwift' = Zwift's 24 virtual gears. */
  drivetrain: string;
  customDrivetrain: CustomDrivetrain;
}

export interface SessionConfig {
  route: Route;
  workout: Workout | null;
  settings: RiderSettings;
  ghost: RideRecord | null;
  erg: boolean;
  /** Fixed ERG target for the whole ride (no workout), null = ride the gradient. */
  holdWatts: number | null;
  /** Virtual gears on the trainer. */
  gears: boolean;
  segments?: Segment[];
  /** Best previous time per segment id. */
  segmentBests?: Record<string, number>;
  /** Pacer bots, in W/kg. */
  bots?: number[];
  /** Ghost riders that race a Strava segment at KOM pace and / or at your PR pace. */
  pacers?: { segmentId: string; kom: boolean; pr: boolean };
  /** Seconds into the workout to start at: a queued route carries on the workout of the route before. */
  workoutFrom?: number;
}

export interface BotState {
  wkg: number;
  s: number;
  dir: 1 | -1;
  speed: number;
  distance: number;
  /** Metres ahead of the rider (negative = behind). */
  gap: number;
  /** Name tag override; set on segment pacers ("KOM 17:52"). */
  label?: string;
  /** Segment pacers only: constant power, the segment they race and whether they are running. */
  power?: number;
  segmentId?: string;
  segStart?: number;
  segEnd?: number;
  active?: boolean;
}

/** Someone else in a group ride, placed on our copy of the route (net/group.ts). */
export interface RemoteRider {
  id: string;
  name: string;
  kit: string;
  accent: string;
  bike: string;
  s: number;
  dir: 1 | -1;
  speed: number;
  power: number;
  cadence: number;
  wkg: number;
  /** Metres ahead along the route (negative = behind), laps and turnarounds included. */
  gap: number;
  /** No position for a while: hidden, and nobody drafts them. */
  stale: boolean;
  host: boolean;
}

export interface LiveSegment {
  id: string;
  name: string;
  elapsed: number;
  remaining: number;
  pr: number | null;
  /** Seconds vs the PR pace at this point (negative = ahead). */
  delta: number | null;
  /** Strava segments: the KOM time and the live delta to it. */
  kom: number | null;
  komDelta: number | null;
  strava: boolean;
}

/** Zwift's default 24 virtual gears (chainring/cog ratio); gear 12 = 2.40 is neutral. */
export const GEAR_RATIOS = ZWIFT_RATIOS;
export const NEUTRAL_GEAR = 12;

/** 'route-end': the rider reached the end of the route (the top, or the line of a loop), each time. */
export type SessionEvent = 'summit' | 'lap' | 'route-end' | 'segment-start' | 'segment-pr' | 'segment-end' | 'ramp-done';

export interface Banner {
  text: string;
  sub?: string;
  until: number;
}

export interface LiveState {
  status: 'ready' | 'riding' | 'paused' | 'finished';
  elapsed: number;
  movingTime: number;
  s: number;
  dir: 1 | -1;
  lap: number;
  distance: number;
  speed: number;
  power: number;
  power3s: number;
  cadence: number;
  heartRate: number | null;
  grade: number;
  ele: number;
  gain: number;
  /** Climbing rate over the last 30 s, m/h (VAM); null for the first few seconds. */
  vam: number | null;
  avgPower: number;
  np: number;
  kj: number;
  workout: WorkoutState | null;
  workoutElapsed: number;
  erg: boolean;
  targetPower: number | null;
  trainerMode: 'erg' | 'sim' | 'idle';
  ghostS: number | null;
  ghostDir: 1 | -1;
  ghostGap: number | null;
  summitTime: number | null;
  banner: Banner | null;
  difficulty: number;
  /** 1-based virtual gear, null when gears are off. */
  gear: number | null;
  holdWatts: number | null;
  /** Workout intensity multiplier, adjusted with the shifters during ERG workouts. */
  bias: number;
  segment: LiveSegment | null;
  bots: BotState[];
  /** The others in a group ride. */
  riders: RemoteRider[];
  /**
   * Keep-together group ride: m/s added to (or, ahead of the group, taken from) the speed the watts give. The
   * trainer still feels the road; only where you are on it follows the group.
   */
  groupPull: number;
  /**
   * The power source went quiet mid-ride (trainer or power meter lost, reconnecting): seconds so far. Past
   * DROPOUT_PAUSE_S the ride pauses by itself and carries on when power is back, so the gap is not in the ride.
   */
  dropout: number | null;
  drafting: boolean;
  /** Estimated FTP once a ramp test ends. */
  rampFtp: number | null;
}

/** What a ride needs to carry on after the page went away: battery, crash, reload (src/sim/unfinished.ts). */
export interface SessionSnapshot {
  start: number;
  samples: RideSample[];
  laps: number[];
  efforts: { id: string; name: string; time: number; power: number }[];
  segmentBests: Record<string, number>;
  /** Segments being ridden, by id. */
  segRuns: { id: string; t0: number; power: number; n: number }[];
  gainRef: number;
  st: Pick<
    LiveState,
    'elapsed' | 'movingTime' | 's' | 'dir' | 'lap' | 'distance' | 'gain' | 'avgPower' | 'np' | 'kj' | 'workoutElapsed' | 'erg'
    | 'summitTime' | 'difficulty' | 'gear' | 'holdWatts' | 'bias' | 'rampFtp' | 'bots'
  >;
}

const tmp: Partial<RoutePoint> = {};
/** Where the rider is, kept to the end of the tick for the recorder: `tmp` is reused for the look-ahead and pacers. */
const riderAt: Partial<RoutePoint> = {};

/** Seconds of altitude change behind the VAM readout: long enough to be steady, short enough to follow a ramp. */
const VAM_WINDOW = 30;
/** Lead-in: at most this gradient (%) on the way up, a third of the real one below it. */
const LEAD_IN_MAX_GRADE = 2;
/** Metres before the climb over which the lead-in gradient blends into the real one. */
const LEAD_IN_BLEND = 200;
/**
 * Seconds without power data before the ride pauses itself. Until then the last watts carry on: a Bluetooth hiccup
 * shouldn't brake the rider or put zeros into the ride (the hub already calls data older than 3 s gone).
 */
export const DROPOUT_PAUSE_S = 3;

export class RideSession {
  readonly route: Route;
  readonly workout: Workout | null;
  private readonly workoutFrom: number;
  readonly settings: RiderSettings;
  private hub: DeviceHub;
  private ghost: RideRecord | null;
  private physics: PhysicsParams;
  private samples: RideSample[] = [];
  private laps: number[] = [];
  private start = 0;
  private sampleAcc = 0;
  private emitAcc = 0;
  private gainRef: number;
  private npAcc = 0;
  private listeners = new Set<() => void>();
  private segments: Segment[] = [];
  private segmentBests: Record<string, number> = {};
  private segRuns: { seg: Segment; t0: number; power: number; n: number }[] = [];
  private efforts: { id: string; name: string; time: number; power: number }[] = [];
  private rampWindow: { power: number; cadence: number; target: number | null }[] = [];
  /** Gradient last handed to the trainer, eased for momentum. */
  private simGrade: number | null = null;
  private st: LiveState;
  /** Group ride: where the others are. */
  private peers: (() => PeerView[]) | null = null;
  /** Group ride joined late: we started next to the group, this far along the route. */
  private progressOffset = 0;
  /** Group ride with keep-together on. */
  private together = false;
  /** Power came in at least once: from then on its absence is a drop-out, not a ride without a power source. */
  private hadPower = false;
  private lastPower = 0;
  private lostFor = 0;
  private dropoutEmit = 0;
  readonly drivetrain: Drivetrain;
  /** Virtual gears of the selected drivetrain, easiest first. */
  readonly gears: Gear[];

  constructor(cfg: SessionConfig, hub: DeviceHub) {
    this.route = cfg.route;
    this.workout = cfg.workout;
    this.workoutFrom = cfg.workoutFrom ?? 0;
    this.settings = cfg.settings;
    this.ghost = cfg.ghost;
    this.hub = hub;
    this.physics = { ...DEFAULT_PHYSICS, mass: cfg.settings.weight + cfg.settings.bikeWeight };
    this.drivetrain = resolveDrivetrain(cfg.settings.drivetrain, cfg.settings.customDrivetrain);
    this.gears = gearList(this.drivetrain);
    const openStep = Math.max(1, Math.round(300 / this.route.step));
    const openGrade = ((this.route.ele[Math.min(this.route.n - 1, openStep)] - this.route.ele[0]) / (openStep * this.route.step)) * 100;
    const startGear = startGearIndex(this.drivetrain, this.gears, openGrade) + 1;
    const p0 = pointAt(this.route, 0);
    this.gainRef = p0.ele;
    this.st = {
      status: 'ready', elapsed: 0, movingTime: 0, s: 0, dir: 1, lap: 1, distance: 0, speed: 0,
      power: 0, power3s: 0, cadence: 0, heartRate: null, grade: p0.grade, ele: p0.ele, gain: 0, vam: null,
      avgPower: 0, np: 0, kj: 0, workout: cfg.workout ? stateAt(cfg.workout, cfg.workoutFrom ?? 0, cfg.settings.ftp) : null,
      workoutElapsed: cfg.workoutFrom ?? 0, erg: (cfg.erg && !!cfg.workout) || cfg.holdWatts !== null, targetPower: null, trainerMode: 'idle',
      ghostS: cfg.ghost ? 0 : null, ghostDir: 1, ghostGap: null, summitTime: null, banner: null,
      difficulty: cfg.settings.difficulty,
      gear: cfg.gears ? startGear : null,
      holdWatts: cfg.holdWatts,
      bias: 1,
      segment: null,
      bots: (cfg.bots ?? []).map((wkg) => ({ wkg, s: 0, dir: 1, speed: 0, distance: 0, gap: 0 })),
      riders: [],
      groupPull: 0,
      dropout: null,
      drafting: false,
      rampFtp: null,
    };
    this.segments = cfg.segments ?? [];
    this.segmentBests = { ...(cfg.segmentBests ?? {}) };
    this.st.bots.push(...this.buildPacers(cfg.pacers));
    hub.setRiderWeights(cfg.settings.weight, cfg.settings.bikeWeight);
    hub.setGearRatio(cfg.gears ? trainerRatio(this.drivetrain, this.gears[startGear - 1]) : null);
  }

  /** The reference time to beat on a segment: the Strava PR or your own best, whichever is faster. */
  private prTime(seg: Segment): number | null {
    const mine = this.segmentBests[seg.id] ?? null;
    const theirs = seg.strava?.pr ?? null;
    return mine !== null && theirs !== null ? Math.min(mine, theirs) : (mine ?? theirs);
  }

  /** Ghost riders for the KOM / PR of a Strava segment: constant power that finishes it in that time. */
  private buildPacers(cfg: SessionConfig['pacers']): BotState[] {
    const seg = cfg && this.segments.find((g) => g.id === cfg.segmentId && g.strava);
    if (!cfg || !seg) return [];
    const out: BotState[] = [];
    const add = (label: string, time: number | null) => {
      if (time === null) return;
      const power = constantPowerForTime(this.route, seg.start, seg.end, time, this.physics);
      if (power === null) return;
      out.push({ wkg: power / this.settings.weight, s: seg.start, dir: 1, speed: 0, distance: 0, gap: 0, label: `${label} ${fmtTime(time)}`, power, segmentId: seg.id, segStart: seg.start, segEnd: seg.end, active: false });
    };
    if (cfg.kom) add('KOM', seg.strava!.kom);
    if (cfg.pr) add('Your PR', this.prTime(seg));
    return out;
  }

  /** The rider crossed a segment start line: pacers for that segment set off. */
  private startPacers(seg: Segment) {
    this.st.bots = this.st.bots.map((b) => (b.segmentId === seg.id ? { ...b, s: seg.start, speed: PACER_START_SPEED, active: true, distance: 0, gap: 0 } : b));
  }

  /**
   * One shifter click. Riding the gradient: change gear. Holding watts: ±10 W.
   * ERG workout: ±5 % intensity. Returns what changed for feedback.
   */
  shift(dir: 1 | -1): 'gear' | 'watts' | 'bias' | 'limit' {
    const st = this.st;
    if (st.erg && st.holdWatts !== null) {
      st.holdWatts = Math.min(1500, Math.max(40, st.holdWatts + dir * 10));
      this.emit();
      return 'watts';
    }
    if (st.erg && this.workout && st.workout && !st.workout.done) {
      st.bias = Math.round(Math.min(1.5, Math.max(0.5, st.bias + dir * 0.05)) * 100) / 100;
      this.banner(`Intensity ${Math.round(st.bias * 100)} %`, undefined, 1.5);
      this.emit();
      return 'bias';
    }
    if (st.gear === null) return 'limit';
    const next = Math.min(this.gears.length, Math.max(1, st.gear + dir));
    if (next === st.gear) return 'limit';
    st.gear = next;
    this.hub.setGearRatio(trainerRatio(this.drivetrain, this.gears[next - 1]));
    this.emit();
    return 'gear';
  }

  get state(): LiveState {
    return this.st;
  }

  /**
   * Metres along the route from its start, turnarounds and laps included: what a group ride compares. The same
   * as `distance` unless the ride started next to the group (placeAt).
   */
  get progress(): number {
    return this.st.distance + this.progressOffset;
  }

  /** A group ride: the others, read every tick; `together` holds everyone to the group's pace. */
  setPeers(fn: (() => PeerView[]) | null, together = false) {
    this.peers = fn;
    this.together = !!fn && together;
    if (!fn) {
      this.st.riders = [];
      this.st.groupPull = 0;
    }
  }

  /** The speed we move at: the watts' speed, plus the group's pull. */
  get moveSpeed(): number {
    return this.st.speed + this.st.groupPull;
  }

  /** A banner from outside the ride (a race result). */
  announce(text: string, sub: string | undefined, seconds: number) {
    this.banner(text, sub, seconds);
    this.emit();
  }

  /**
   * Keep together: the group's middle is the median of everyone pedalling within 500 m, us included. Within 1.5 m
   * of it nothing happens; further away the pull grows with the distance (0.6 m/s per metre, about 1.7 s to close a
   * gap, slow enough for positions half a second old), up to a third of our speed. 300 W and 180 W on 4 % end up
   * about 6 m apart: inside the draft. Not pedalling, nobody tows us.
   */
  private groupPull(v: number, power: number): number {
    if (!this.together || v < 1 || power < 30) return 0;
    const gaps = this.st.riders.filter((r) => !r.stale && r.speed > 1 && Math.abs(r.gap) < 500).map((r) => r.gap);
    if (!gaps.length) return 0;
    gaps.push(0);
    gaps.sort((a, b) => a - b);
    const n = gaps.length;
    const middle = n % 2 ? gaps[(n - 1) / 2] : (gaps[n / 2 - 1] + gaps[n / 2]) / 2;
    // how far we are ahead of the middle
    const ahead = -middle;
    const over = Math.abs(ahead) - 1.5;
    if (over <= 0) return 0;
    const cap = 0.35 * v + 0.5;
    return Math.max(-cap, Math.min(cap, -Math.sign(ahead) * over * 0.6));
  }

  /**
   * Before the start: begin `p` metres along the route instead of at its start (a late rider joins the group).
   * The ride itself still counts from zero; only the place is different, so the ghost of the best ride goes.
   */
  placeAt(p: number) {
    if (this.st.status !== 'ready' || this.start) return;
    const pos = positionAt(this.route, Math.max(0, p));
    const st = this.st;
    this.progressOffset = Math.max(0, p) - st.distance;
    st.s = pos.s;
    st.dir = pos.dir;
    const here = pointAt(this.route, st.s, tmp);
    st.grade = here.grade * st.dir;
    st.ele = here.ele;
    this.gainRef = here.ele;
    this.ghost = null;
    st.ghostS = null;
    st.ghostGap = null;
    st.bots = st.bots.map((b) => (b.segmentId ? b : { ...b, s: st.s, dir: st.dir }));
    this.updateRiders();
    this.emit();
  }

  private updateRiders() {
    if (!this.peers) return;
    const me = this.progress;
    this.st.riders = this.peers().map((v) => {
      const { s, dir } = positionAt(this.route, v.p);
      return {
        id: v.id, name: v.name, kit: v.kit, accent: v.accent, bike: v.bike, s, dir, speed: v.speed, power: v.power,
        cadence: v.cadence, wkg: v.power / v.weight, gap: v.p - me, stale: v.stale, host: v.host,
      };
    });
  }

  private eventListeners = new Set<(e: SessionEvent) => void>();

  /** Discrete moments for sound and haptics: summit, lap, segment start/finish. */
  onEvent(fn: (e: SessionEvent) => void): () => void {
    this.eventListeners.add(fn);
    return () => this.eventListeners.delete(fn);
  }

  private fire(e: SessionEvent) {
    for (const fn of this.eventListeners) fn(e);
  }

  subscribe(fn: () => void): () => void {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  private emit() {
    this.st = { ...this.st };
    for (const fn of this.listeners) fn();
  }

  begin() {
    if (this.st.status !== 'ready') return;
    this.st.status = 'riding';
    const r = this.route;
    const km = (m: number) => (m / 1000).toFixed(1);
    if (this.start) {
      // resumed: samples keep counting from where they stopped, so the ride has no gap in it
      this.banner('Welcome back', `${fmtTime(this.st.elapsed)} ridden, ${km(this.st.distance)} km so far`, 5);
      this.emit();
      return;
    }
    this.start = Date.now();
    const sub = r.leadIn > 0
      ? `${km(r.leadIn)} km easy lead-in from ${r.leadInFrom}, then ${km(r.length - r.leadIn)} km and ${Math.round(r.maxEle - pointAt(r, r.leadIn).ele)} m up`
      : `${km(r.length)} km with ${Math.round(r.gain)} m of climbing`;
    this.banner(r.name, this.workout ? this.workout.name : sub, 5);
    this.emit();
  }

  /**
   * The gradient the rider feels at s (already signed for the direction of travel). On the way
   * up a lead-in it stays easy so the legs can warm up: a third of the real gradient, at most
   * LEAD_IN_MAX_GRADE, blending into the real one just before the climb starts.
   */
  private feltGrade(s: number, grade: number): number {
    const li = this.route.leadIn;
    if (li <= 0 || grade <= 0 || s >= li) return grade;
    const easy = Math.min(grade / 3, LEAD_IN_MAX_GRADE);
    const t = Math.min(1, Math.max(0, (s - (li - LEAD_IN_BLEND)) / LEAD_IN_BLEND));
    return easy + (grade - easy) * t;
  }

  togglePause() {
    // Space during a drop-out: carry on by hand (it pauses again while the data stays away)
    if (this.st.dropout !== null) {
      this.st.dropout = null;
      this.lostFor = 0;
    }
    if (this.st.status === 'riding') {
      this.st.status = 'paused';
      this.hub.setMode({ kind: 'idle' });
      this.st.trainerMode = 'idle';
    } else if (this.st.status === 'paused') this.st.status = 'riding';
    this.emit();
  }

  toggleErg() {
    if (!this.workout && this.st.holdWatts === null) return;
    this.st.erg = !this.st.erg;
    this.banner(this.st.erg ? 'ERG on' : 'ERG off', this.st.erg ? 'Trainer holds the target' : 'Ride the gradient', 2);
    this.emit();
  }

  setDifficulty(d: number) {
    this.settings.difficulty = Math.min(1, Math.max(0, d));
    this.st.difficulty = this.settings.difficulty;
    this.banner(`Difficulty ${Math.round(this.settings.difficulty * 100)} %`, undefined, 1.5);
    this.emit();
  }

  skipInterval() {
    const w = this.workout;
    const ws = this.st.workout;
    if (!w || !ws || ws.done) return;
    this.st.workoutElapsed += ws.stepRemaining;
    this.st.workout = stateAt(w, this.st.workoutElapsed, this.settings.ftp);
    this.emit();
  }

  private banner(text: string, sub: string | undefined, seconds: number) {
    this.st.banner = { text, sub, until: this.st.elapsed + seconds };
  }

  tick(dt: number) {
    const st = this.st;
    // the others ride on while we wait at the start or pause
    this.updateRiders();
    const m = this.hub.metrics;
    this.watchDropout(m.power, dt);
    if (st.status !== 'riding') return;
    // a short gap in the data keeps the last watts (watchDropout pauses the ride if it lasts)
    const power = m.power ?? (this.hadPower ? this.lastPower : 0);
    if (m.power !== undefined) this.lastPower = m.power;
    const cadence = m.cadence ?? 0;
    st.power = power;
    st.cadence = cadence;
    st.heartRate = m.heartRate ?? null;
    st.power3s += (power - st.power3s) * (1 - Math.exp(-dt / 1.2));
    st.elapsed += dt;
    st.kj += (power * dt) / 1000;

    // physics along the route (drafting a pacer or a rider of the group cuts drag by 30 %)
    const route = this.route;
    const p = pointAt(route, st.s, tmp);
    const grade = this.feltGrade(st.s, p.grade * st.dir);
    const behind = (gap: number, dir: 1 | -1) => gap > 0.5 && gap < 7 && dir === st.dir;
    st.drafting = st.bots.some((b) => !b.segmentId && behind(b.gap, b.dir)) || st.riders.some((r) => !r.stale && behind(r.gap, r.dir));
    const phys = st.drafting ? { ...this.physics, cda: this.physics.cda * 0.7 } : this.physics;
    const prevS = st.s;
    let v = stepSpeed(st.speed, power, grade, p.ele, dt, phys);
    const vmax = cornerSpeed(p.radius);
    if (v > vmax) v = Math.max(vmax, v - 6 * dt);
    st.speed = v;
    st.groupPull = this.groupPull(v, power);
    const move = v + st.groupPull;
    if (move > 0.3) st.movingTime += dt;
    const mv = advance(route, st.s, st.dir, move * dt);
    st.distance += move * dt;
    if (route.loop) {
      st.s = mv.s;
      if (mv.enteredEnd) {
        st.lap++;
        this.laps.push(this.samples.length);
        this.banner(`Lap ${st.lap}`, `${fmtTime(st.elapsed)} so far`, 4);
        this.fire('lap');
        this.fire('route-end');
      }
    } else {
      st.s = mv.s;
      st.dir = mv.dir;
      if (mv.enteredEnd && st.summitTime === null) {
        st.summitTime = st.elapsed;
        this.banner('Summit', `${Math.round(route.maxEle)} m in ${fmtTime(st.elapsed)}. Round the top and back down.`, 7);
        this.fire('summit');
      }
      if (mv.enteredEnd) this.fire('route-end');
      if (mv.turned === 'end') {
        st.lap++;
        this.laps.push(this.samples.length);
      } else if (mv.turned === 'start') {
        st.lap++;
        this.laps.push(this.samples.length);
        this.banner(`Lap ${Math.ceil(st.lap / 2)}`, 'Back up we go', 4);
      }
    }
    const here = pointAt(route, st.s, riderAt);
    st.grade = here.grade * st.dir;
    st.ele = here.ele;
    if (here.ele > this.gainRef + 1) {
      st.gain += here.ele - this.gainRef;
      this.gainRef = here.ele;
    } else if (here.ele < this.gainRef - 1) this.gainRef = here.ele;

    // workout + trainer
    let target: number | null = null;
    if (this.workout) {
      if (power > 15 || cadence > 20) st.workoutElapsed += dt;
      st.workout = stateAt(this.workout, st.workoutElapsed, this.settings.ftp);
      if (st.workout.done && st.erg) {
        st.erg = false;
        this.banner('Workout complete', 'Free ride — keep going or end the ride', 6);
      }
      target = st.workout.done || st.workout.target === null ? null : Math.round(st.workout.target * st.bias);
    } else if (st.holdWatts !== null) target = st.holdWatts;
    st.targetPower = target;
    if (st.erg && target !== null) {
      this.hub.setMode({ kind: 'erg', watts: target });
      st.trainerMode = 'erg';
    } else {
      const ahead = this.feltGrade(st.s + 4 * st.dir, pointAt(route, st.s + 4 * st.dir, tmp).grade * st.dir);
      const factor = ahead >= 0 ? this.settings.difficulty : this.settings.difficulty * 0.7;
      // momentum: on the road ~85 kg of bike and rider carry you a few seconds into a ramp, a trainer's
      // flywheel far less, so steeper gradient eases in over ~4 s (and lets go faster when it flattens)
      const want = ahead * factor;
      if (this.simGrade === null || st.trainerMode !== 'sim') this.simGrade = want;
      else this.simGrade += (want - this.simGrade) * (1 - Math.exp(-dt / (want > this.simGrade ? 4 : 1.5)));
      this.hub.setMode({ kind: 'sim', params: { grade: this.simGrade, crr: 0.004, cw: 0.51 } });
      st.trainerMode = 'sim';
    }

    // ghost, pacers, segments, ramp test
    if (this.ghost) this.updateGhost();
    if (st.bots.length) this.updateBots(dt);
    this.updateSegments(prevS, power);

    // 1 Hz recording
    this.sampleAcc += dt;
    while (this.sampleAcc >= 1) {
      this.sampleAcc -= 1;
      this.samples.push({
        t: this.start + Math.round(st.elapsed * 1000),
        lat: here.lat,
        lon: here.lon,
        alt: here.ele,
        distance: st.distance,
        speed: st.speed + st.groupPull,
        power: Math.round(power),
        cadence: Math.round(cadence),
        heartRate: st.heartRate ?? undefined,
        grade: st.grade,
      });
      const n = this.samples.length;
      st.avgPower = st.avgPower + (power - st.avgPower) / n;
      const back = this.samples[Math.max(0, n - 1 - VAM_WINDOW)];
      const span = (this.samples[n - 1].t - back.t) / 1000;
      st.vam = span >= 10 ? ((here.ele - back.alt) / span) * 3600 : null;
      if (this.workout?.id === RAMP_TEST_ID && st.rampFtp === null) this.updateRamp(power, cadence);
      if (++this.npAcc >= 5) {
        this.npAcc = 0;
        st.np = normalizedPower(this.samples.map((s) => s.power ?? 0));
      }
    }
    if (st.banner && st.elapsed > st.banner.until) st.banner = null;

    this.emitAcc += dt;
    if (this.emitAcc >= 0.1) {
      this.emitAcc = 0;
      this.emit();
    }
  }

  /**
   * Power data stopped (the trainer or power meter dropped and the hub is reconnecting): after DROPOUT_PAUSE_S the
   * ride pauses itself, so the minutes without data are not ridden at 0 W into NP, TSS and the average; when data
   * comes back it carries on. A rider who paused by hand stays paused.
   */
  private watchDropout(power: number | undefined, dt: number) {
    const st = this.st;
    if (power !== undefined) {
      this.hadPower = true;
      if (this.lostFor > 0) {
        const lost = this.lostFor;
        this.lostFor = 0;
        if (st.dropout !== null) {
          st.dropout = null;
          if (st.status === 'paused') {
            st.status = 'riding';
            this.banner('Power is back', `after ${Math.round(lost)} s; the gap is not in your ride`, 4);
          }
          this.emit();
        }
      }
      return;
    }
    if (!this.hadPower || (st.status !== 'riding' && st.dropout === null)) return;
    this.lostFor += dt;
    if (st.dropout === null && this.lostFor < DROPOUT_PAUSE_S) return;
    if (st.status === 'riding') {
      st.status = 'paused';
      st.speed = 0;
      st.power = 0;
      st.power3s = 0;
      st.cadence = 0;
      this.hub.setMode({ kind: 'idle' });
      st.trainerMode = 'idle';
    }
    st.dropout = this.lostFor;
    // the counter on screen: once a second is enough
    this.dropoutEmit += dt;
    if (this.dropoutEmit >= 1 || st.dropout - dt < DROPOUT_PAUSE_S) {
      this.dropoutEmit = 0;
      this.emit();
    }
  }

  private updateBots(dt: number) {
    const st = this.st;
    st.bots = st.bots.map((b) => {
      if (b.segmentId) return this.stepPacer(b, dt);
      const p = pointAt(this.route, b.s, tmp);
      const speed = stepSpeed(b.speed, b.wkg * this.settings.weight, this.feltGrade(b.s, p.grade * b.dir), p.ele, dt, this.physics);
      const { s, dir } = advance(this.route, b.s, b.dir, speed * dt);
      const distance = b.distance + speed * dt;
      return { ...b, s, dir, speed, distance, gap: distance - st.distance };
    });
  }

  /** Segment pacer: waits at the start line, rides the segment at its constant power, returns to the line. */
  private stepPacer(b: BotState, dt: number): BotState {
    if (!b.active) return b;
    const p = pointAt(this.route, b.s, tmp);
    const speed = stepSpeed(b.speed, b.power ?? 0, p.grade, p.ele, dt, this.physics);
    const s = b.s + speed * dt;
    const end = b.segEnd ?? this.route.length;
    if (s >= end) return { ...b, s: b.segStart ?? 0, speed: 0, active: false, gap: 0 };
    return { ...b, s, speed, distance: b.distance + speed * dt, gap: s - this.st.s };
  }

  private updateSegments(prevS: number, power: number) {
    const st = this.st;
    const dir = st.dir;
    // turning round drops the runs of the other way: the ride back has its own hills (segments.ts findBack)
    this.segRuns = this.segRuns.filter((r) => (r.seg.dir ?? 1) === dir);
    // runs can overlap (a Strava segment inside the full climb)
    for (const seg of this.segments) {
      if ((seg.dir ?? 1) !== dir) continue;
      // <= : a segment from the route's start (s = 0, the full climb without the lead-in) starts on the first metre
      const crossed = dir === 1 ? prevS <= seg.start && st.s > seg.start : prevS >= seg.end && st.s < seg.end;
      if (crossed && !this.segRuns.some((r) => r.seg.id === seg.id)) {
        this.segRuns.push({ seg, t0: st.elapsed, power: 0, n: 0 });
        const sub = `${((seg.end - seg.start) / 1000).toFixed(1)} km at ${seg.avgGrade.toFixed(1)} %`;
        this.banner(seg.name, seg.strava ? `${sub}, from Strava` : sub, 3);
        this.startPacers(seg);
        this.fire('segment-start');
      }
    }
    for (const r of [...this.segRuns]) {
      r.power += power;
      r.n++;
      const t = st.elapsed - r.t0;
      if (!(dir === 1 ? st.s >= r.seg.end || (this.route.loop && st.s < prevS) : st.s <= r.seg.start)) continue;
      const pr = this.prTime(r.seg);
      const kom = r.seg.strava?.kom ?? null;
      const effort = { id: r.seg.id, name: r.seg.name, time: t, power: r.power / Math.max(r.n, 1) };
      this.efforts.push(effort);
      const isPr = pr === null || t < pr;
      const best = this.segmentBests[r.seg.id];
      if (best === undefined || t < best) this.segmentBests[r.seg.id] = t;
      const beatKom = kom !== null && t < kom;
      this.banner(
        beatKom ? 'Faster than the KOM' : isPr ? (pr === null ? `${r.seg.name} done` : 'New record') : r.seg.name,
        beatKom
          ? `${fmtTime(t)}, KOM ${fmtTime(kom)}`
          : isPr && pr !== null
            ? `${fmtTime(t)}, ${fmtTime(pr - t)} faster than before`
            : `${fmtTime(t)} at ${Math.round(effort.power)} W`,
        6,
      );
      this.fire(isPr && pr !== null ? 'segment-pr' : 'segment-end');
      this.segRuns = this.segRuns.filter((x) => x !== r);
    }
    const r = this.segRuns[this.segRuns.length - 1];
    if (!r) {
      st.segment = null;
      return;
    }
    const t = st.elapsed - r.t0;
    const pr = this.prTime(r.seg);
    const kom = r.seg.strava?.kom ?? null;
    const into = dir === 1 ? st.s - r.seg.start : r.seg.end - st.s;
    const frac = Math.min(1, Math.max(0, into / (r.seg.end - r.seg.start)));
    st.segment = {
      id: r.seg.id,
      name: r.seg.name,
      elapsed: t,
      remaining: Math.max(0, dir === 1 ? r.seg.end - st.s : st.s - r.seg.start),
      pr,
      delta: pr !== null && frac > 0.05 ? t - pr * frac : null,
      kom,
      komDelta: kom !== null && frac > 0.05 ? t - kom * frac : null,
      strava: !!r.seg.strava,
    };
  }

  private updateRamp(power: number, cadence: number) {
    const st = this.st;
    const ws = st.workout;
    if (!ws || st.workoutElapsed < 7 * 60) return;
    this.rampWindow.push({ power, cadence, target: ws.target });
    if (this.rampWindow.length > 15) this.rampWindow.shift();
    if (rampFailure(this.rampWindow) || ws.done) {
      const powers = this.samples.map((x) => x.power ?? 0);
      st.rampFtp = ftpFromRamp(powers);
      st.erg = false;
      this.banner('Ramp test complete', `Estimated FTP ${st.rampFtp} W. Spin easy.`, 10);
      this.fire('ramp-done');
    }
  }

  private updateGhost() {
    const g = this.ghost!.samples;
    const st = this.st;
    if (!g.length) return;
    const t = st.elapsed;
    const i = Math.min(Math.floor(t), g.length - 1);
    const j = Math.min(i + 1, g.length - 1);
    const f = Math.min(1, t - i);
    const d = g[i].distance + (g[j].distance - g[i].distance) * f;
    const gp = positionAt(this.route, d);
    st.ghostDir = gp.dir;
    st.ghostS = gp.s;
    // time the ghost needed to reach our distance
    let lo = 0;
    let hi = g.length - 1;
    if (g[hi].distance < st.distance) {
      st.ghostGap = null;
      return;
    }
    while (hi - lo > 1) {
      const mid = (lo + hi) >> 1;
      if (g[mid].distance < st.distance) lo = mid;
      else hi = mid;
    }
    const span = g[hi].distance - g[lo].distance || 1;
    const ghostT = lo + (st.distance - g[lo].distance) / span;
    st.ghostGap = ghostT - st.elapsed;
  }

  finish(): RideRecord {
    this.st.status = 'finished';
    this.hub.setMode({ kind: 'idle' });
    this.hub.setGearRatio(null);
    this.emit();
    return this.record();
  }

  /** The ride so far, as finish() would save it. */
  record(): RideRecord {
    return {
      id: `ride-${this.start || Date.now()}`,
      name: this.route.name,
      routeId: this.route.id,
      workoutId: this.workout?.id,
      workoutName: this.workout?.name,
      start: this.start || Date.now(),
      samples: this.samples,
      laps: this.laps,
      ftp: this.settings.ftp,
      weight: this.settings.weight,
      segments: this.efforts,
      rampFtp: this.st.rampFtp ?? undefined,
      leadIn: this.route.leadIn > 0 ? Math.round(this.route.leadIn) : undefined,
      workoutFrom: this.workoutFrom || undefined,
    };
  }

  snapshot(): SessionSnapshot {
    const st = this.st;
    return {
      start: this.start,
      samples: this.samples,
      laps: this.laps,
      efforts: this.efforts,
      segmentBests: this.segmentBests,
      segRuns: this.segRuns.map((r) => ({ id: r.seg.id, t0: r.t0, power: r.power, n: r.n })),
      gainRef: this.gainRef,
      st: {
        elapsed: st.elapsed, movingTime: st.movingTime, s: st.s, dir: st.dir, lap: st.lap, distance: st.distance, gain: st.gain,
        avgPower: st.avgPower, np: st.np, kj: st.kj, workoutElapsed: st.workoutElapsed, erg: st.erg, summitTime: st.summitTime,
        difficulty: st.difficulty, gear: st.gear, holdWatts: st.holdWatts, bias: st.bias, rampFtp: st.rampFtp, bots: st.bots,
      },
    };
  }

  /** Carry on from a snapshot of the same ride. Pedalling starts it again, as at the start. */
  resume(snap: SessionSnapshot) {
    if (this.st.status !== 'ready') return;
    this.start = snap.start;
    this.samples = [...snap.samples];
    this.laps = [...snap.laps];
    this.efforts = [...snap.efforts];
    this.segmentBests = { ...this.segmentBests, ...snap.segmentBests };
    this.segRuns = snap.segRuns.flatMap((r) => {
      const seg = this.segments.find((g) => g.id === r.id);
      return seg ? [{ seg, t0: r.t0, power: r.power, n: r.n }] : [];
    });
    this.gainRef = snap.gainRef;
    const { bots, gear, ...rest } = snap.st;
    const st = this.st;
    Object.assign(st, rest);
    // the same pacers as before, unless they were changed in Settings since
    if (bots.length === st.bots.length && bots.every((b, i) => b.wkg === st.bots[i].wkg)) st.bots = bots;
    const p = pointAt(this.route, st.s, tmp);
    st.grade = p.grade * st.dir;
    st.ele = p.ele;
    if (this.workout) st.workout = stateAt(this.workout, st.workoutElapsed, this.settings.ftp);
    this.settings.difficulty = st.difficulty;
    // the gear you were in, if virtual gears are still on
    if (st.gear !== null && gear !== null && this.gears[gear - 1]) {
      st.gear = gear;
      this.hub.setGearRatio(trainerRatio(this.drivetrain, this.gears[gear - 1]));
    }
    this.emit();
  }

  /** Debug/testing: teleport along the route. */
  jump(s: number) {
    this.st.s = Math.min(Math.max(s, 0), this.route.length);
    this.gainRef = pointAt(this.route, this.st.s).ele;
    this.st.bots = this.st.bots.map((b) => (b.segmentId ? b : { ...b, s: this.st.s }));
  }

  get summitTime() {
    return this.st.summitTime;
  }
}

export function fmtTime(sec: number): string {
  const s = Math.max(0, Math.floor(sec));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const r = s % 60;
  return h ? `${h}:${String(m).padStart(2, '0')}:${String(r).padStart(2, '0')}` : `${m}:${String(r).padStart(2, '0')}`;
}
