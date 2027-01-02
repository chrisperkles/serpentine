import { useEffect, useRef, useState } from 'react';
import { hub } from '../devices/index.ts';
import { host } from '../native/host.ts';
import { Engine, type LoadProgress } from '../engine/Engine.ts';
import type { CameraMode } from '../engine/CameraRig.ts';
import { RideAudio } from '../audio/RideAudio.ts';
import { sourcesFor } from '../geo/imagery.ts';
import { prefetchRoute } from '../geo/prefetch.ts';
import { withLeadIn } from '../geo/leadIn.ts';
import { buildRoute, findHairpins, type RouteData } from '../geo/route.ts';
import { findSegments, stravaToSegments, type Segment } from '../sim/segments.ts';
import { fetchStravaSegments, getStravaStatus } from '../sim/stravaApi.ts';
import { SimClock } from '../sim/clock.ts';
import { RideSession } from '../sim/session.ts';
import { rideStats } from '../sim/stats.ts';
import {
  bestRideFor, deleteRide, getRide, listCustomRoutes, listCustomWorkouts, listRides, loadSettings, saveRide, saveSettings, type AppSettings,
} from '../sim/storage.ts';
import { intervalFeedback } from '../training/feedback.ts';
import { noteProblem } from '../problems.ts';
import { resolveWorkout } from '../training/resolve.ts';
import type { RideRecord } from '../sim/types.ts';
import { clearUnfinished, loadUnfinished, saveUnfinished, type UnfinishedRide } from '../sim/unfinished.ts';
import { loadQueue, NEXT_COUNTDOWN, saveQueue, type QueuedRoute } from '../sim/queue.ts';
import { LIBRARY } from '../workouts/index.ts';
import { GroupError, GroupRide, newRiderId } from '../net/group.ts';
import type { MemberInfo, Result } from '../net/protocol.ts';
import { fmtTime } from './format.ts';
import { Home, type GroupRequest, type HomeTab, type StartRequest } from './Home.tsx';
import { needsPick, takeOpenSettings } from '../sim/profiles.ts';
import { Hud } from './Hud.tsx';
import { BatteryWarning, lowBattery } from './BatteryWarning.tsx';
import { useBattery } from './hooks.ts';
import { sync } from '../sync/service.ts';
import { onArrival } from '../sync/signal.ts';
import { Loading } from './Loading.tsx';
import { profileFromCoords, type ProfileData } from './profile.ts';
import { Summary, type SummaryData } from './Summary.tsx';

type Screen = 'home' | 'loading' | 'ride' | 'summary' | 'detail';

/** The next queued route, offered at the end of the current one; it loads when the ride clock reaches `until`. */
interface UpNext {
  session: RideSession;
  route: RouteData;
  until: number;
}

interface Ride {
  session: RideSession;
  clock: SimClock;
  hairpins: number[];
  ghostLabel: string | null;
  /** The ride so far, to keep in case the page goes away before it ends. */
  unfinished: () => UnfinishedRide;
  group: GroupRide | null;
  /**
   * Group ride: `late` = the group had started before this ride loaded, so it starts when we pedal, next to the
   * group unless `nearGroup` was turned off. Otherwise everyone starts together when the host's countdown ends.
   */
  groupStart: { late: boolean; nearGroup: boolean };
  /** Space, the A button: start (or, the host in a group's waiting room, start the countdown). */
  begin: () => void;
  /** Our result for the group, as it stands. */
  result: (done: boolean) => Result;
}

function ordinal(n: number): string {
  return `${n}${n % 10 === 1 && n % 100 !== 11 ? 'st' : n % 10 === 2 && n % 100 !== 12 ? 'nd' : n % 10 === 3 && n % 100 !== 13 ? 'rd' : 'th'}`;
}

/** Seconds of countdown when the host starts a group ride. */
const GROUP_COUNTDOWN = 10;

/** Started by a test URL (?ride=…): no unload prompt and no unfinished-ride card. */
const TEST_START = new URLSearchParams(location.search).has('ride');

function supportsGraphicsTest() {
  // iPad Safari can identify itself as a Mac.
  const ipad = navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1;
  return !host.ios && !ipad && /^(Linux|Mac)/.test(navigator.platform) && !/Android|iPhone|iPad|CrOS/.test(navigator.userAgent);
}

function stoppedAt(t: number): string {
  const d = new Date(t);
  const time = d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  return d.toDateString() === new Date().toDateString() ? time : `${d.toLocaleDateString([], { weekday: 'short', day: 'numeric', month: 'short' })} ${time}`;
}

export function App() {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [engine, setEngine] = useState<Engine | null>(null);
  const [settings, setSettingsState] = useState<AppSettings>(loadSettings);
  const [screen, setScreen] = useState<Screen>('home');
  const [homeTab, setHomeTab] = useState<HomeTab>(() => (takeOpenSettings() ? 'settings' : 'ride'));
  const [loadInfo, setLoadInfo] = useState<{ name: string; profile: ProfileData | null }>({ name: '', profile: null });
  const [progress, setProgress] = useState<LoadProgress | null>(null);
  const [ride, setRide] = useState<Ride | null>(null);
  const [summary, setSummary] = useState<SummaryData | null>(null);
  /** The group of the ride just ended: still connected on the summary, so results of those still riding come in. */
  const [summaryGroup, setSummaryGroup] = useState<GroupRide | null>(null);
  /** A code from an invite link (Mac app) or ?join=<CODE>: Home opens Ride together with it once it is on screen. */
  const [invite, setInvite] = useState<string | null>(() => new URLSearchParams(location.search).get('join'));
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [unfinished, setUnfinished] = useState<UnfinishedRide | null>(null);
  const [testing, setTesting] = useState(false);
  const battery = useBattery();
  const onBattery = !!battery && !battery.charging;
  const lastStart = useRef<StartRequest | null>(null);
  const prefetchAbort = useRef<AbortController | null>(null);
  const [audio] = useState(() => new RideAudio());
  const settingsRef = useRef(settings);
  settingsRef.current = settings;
  const [queue, setQueueState] = useState<QueuedRoute[]>(loadQueue);
  const queueRef = useRef(queue);
  const [upNext, setUpNextState] = useState<UpNext | null>(null);
  const upNextRef = useRef<UpNext | null>(null);
  /** Routes saved earlier in a queued ride, for the summary of the last one. */
  const chainRef = useRef<string[]>([]);

  const setQueue = (q: QueuedRoute[]) => {
    queueRef.current = q;
    setQueueState(q);
    saveQueue(q);
  };
  const setUpNext = (u: UpNext | null) => {
    upNextRef.current = u;
    setUpNextState(u);
  };

  useEffect(() => {
    const e = new Engine(canvasRef.current!, settingsRef.current.quality);
    e.paused = true;
    setEngine(e);
    (window as unknown as { engine: Engine }).engine = e;
    // ?nobt=1: never touch Bluetooth on start (someone else is on the trainer). With several riders the
    // devices of whoever is picked reconnect after "Who's riding?" (Home), not the last rider's.
    if (!new URLSearchParams(location.search).has('nobt') && !needsPick()) void hub.reconnectKnown();
    return () => e.dispose();
  }, []);

  // back from the Strava authorisation: /?strava=connected|denied|error|unconfigured
  useEffect(() => {
    const q = new URLSearchParams(location.search);
    const result = q.get('strava');
    if (!result) return;
    q.delete('strava');
    history.replaceState(null, '', `${location.pathname}${q.size ? `?${q}` : ''}`);
    setHomeTab('settings');
    if (result === 'connected') {
      void getStravaStatus(true);
      setNotice('Strava connected. Segments on preset routes will show up.');
    } else setError(result === 'denied' ? 'Strava access was not granted.' : 'Could not connect to Strava. Check the Client ID and secret under Settings.');
    const t = setTimeout(() => setNotice(null), 5000);
    return () => clearTimeout(t);
  }, []);

  useEffect(() => {
    if (!testing) engine?.setQuality(settings.quality);
  }, [engine, settings.quality, testing]);

  useEffect(() => {
    if (!testing) engine?.setFastFxaa(settings.fastFxaa);
  }, [engine, settings.fastFxaa, testing]);

  // sync between devices (src/sync): never while a ride loads or runs. What comes in may be the rider's settings.
  useEffect(() => {
    const off = onArrival(() => setSettingsState(loadSettings()));
    sync.start();
    return off;
  }, []);
  useEffect(() => sync.hold(screen === 'loading' || screen === 'ride'), [screen]);

  // invite links in the Mac app: the one that opened it, then any while it runs
  useEffect(() => {
    const bridge = (window as unknown as { serpentineApp?: { takeInvite?: () => string | null; onInvite?: (fn: (code: string) => void) => void } })
      .serpentineApp;
    const first = bridge?.takeInvite?.();
    if (first) setInvite(first);
    bridge?.onInvite?.((code) => {
      setInvite(code);
      // from the summary straight to Home; mid-ride it waits until the ride ends
      setScreen((s) => (s === 'summary' || s === 'detail' ? 'home' : s));
      setHomeTab('ride');
    });
  }, []);

  // leaving the summary leaves the group
  useEffect(() => {
    if (screen === 'summary' || !summaryGroup) return;
    summaryGroup.leave();
    setSummaryGroup(null);
  }, [screen, summaryGroup]);

  useEffect(() => {
    if (!testing) engine?.setFrameCap(settings.frameRate);
    engine?.setBatterySaver(!testing && settings.batterySaver && onBattery);
  }, [engine, settings.frameRate, settings.batterySaver, onBattery, testing]);

  // a ride that never reached "End ride" (battery, crash, reload): Home offers to carry on, save or discard it
  useEffect(() => {
    if (screen !== 'home' || TEST_START) return;
    void loadUnfinished().then((u) => {
      if (u && u.record.samples.length < 30) void clearUnfinished();
      else {
        if (u) noteProblem('[ride] never ended: closed or crashed after', Math.round(u.snapshot.st.elapsed / 60), 'min, on', new Date(u.savedAt).toLocaleString('sv'));
        setUnfinished(u);
      }
    });
  }, [screen]);

  // kept every 5 s and when the page is hidden, so a dead battery or a reload loses seconds, not the ride
  useEffect(() => {
    if (!ride) return;
    const save = () => {
      const { status } = ride.session.state;
      if (status === 'riding' || status === 'paused') void saveUnfinished(ride.unfinished());
    };
    const timer = setInterval(save, 5000);
    const hidden = () => {
      if (document.visibilityState !== 'hidden') return;
      // iOS suspends the app in the background: stop the clock rather than make the time up later
      if (host.ios && ride.session.state.status === 'riding') ride.session.togglePause();
      save();
    };
    document.addEventListener('visibilitychange', hidden);
    // iOS takes the graphics away when memory runs short, and a world whose copies were let go (engine/lite.ts)
    // can't be drawn again: start fresh, Home offers to carry on with the ride
    const canvas = canvasRef.current;
    const lost = () => {
      noteProblem('[ride] the graphics were taken away');
      if (!host.ios) return;
      const { status } = ride.session.state;
      const kept = status === 'riding' || status === 'paused' ? saveUnfinished(ride.unfinished()) : Promise.resolve();
      void kept.finally(() => location.reload());
    };
    canvas?.addEventListener('webglcontextlost', lost);
    window.addEventListener('pagehide', save);
    return () => {
      clearInterval(timer);
      document.removeEventListener('visibilitychange', hidden);
      window.removeEventListener('pagehide', save);
      canvas?.removeEventListener('webglcontextlost', lost);
    };
  }, [ride]);

  // frames stop in a hidden tab (and come slowly while the GPU is busy): the ride carries on from a timer
  useEffect(() => {
    if (!ride || !engine) return;
    const timer = setInterval(() => {
      const last = ride.clock.lastAt;
      if (!engine.paused && last !== null && performance.now() - last > 300) ride.clock.sync();
    }, 250);
    return () => clearInterval(timer);
  }, [ride, engine]);

  // nobody touches the keyboard for an hour on a trainer: keep the display awake while riding, and ask before
  // the page goes away (Vite's client reloads it when it reconnects after the Mac slept)
  useEffect(() => {
    if (screen !== 'ride') return;
    let lock: WakeLockSentinel | null = null;
    let done = false;
    const acquire = () => {
      if (document.visibilityState !== 'visible' || !('wakeLock' in navigator)) return;
      navigator.wakeLock
        .request('screen')
        .then((l) => {
          if (done) void l.release();
          else lock = l;
        })
        .catch(() => undefined);
    };
    const guard = (e: BeforeUnloadEvent) => e.preventDefault();
    acquire();
    host.keepAwake?.(true);
    document.addEventListener('visibilitychange', acquire);
    if (!TEST_START) window.addEventListener('beforeunload', guard);
    return () => {
      done = true;
      document.removeEventListener('visibilitychange', acquire);
      window.removeEventListener('beforeunload', guard);
      void lock?.release();
      host.keepAwake?.(false);
    };
  }, [screen]);

  useEffect(() => {
    audio.setVolume(settings.volume);
    audio.setMuted(settings.volume <= 0.001);
    audio.setMix({ bike: settings.soundBike, world: settings.soundWorld, signals: settings.soundSignals });
  }, [audio, settings.volume, settings.soundBike, settings.soundWorld, settings.soundSignals]);

  // browsers only allow audio after a gesture
  useEffect(() => {
    const unlock = () => void audio.resume();
    window.addEventListener('pointerdown', unlock);
    // a finger counts as a gesture only when it lifts
    window.addEventListener('pointerup', unlock);
    window.addEventListener('keydown', unlock);
    return () => {
      window.removeEventListener('pointerdown', unlock);
      window.removeEventListener('pointerup', unlock);
      window.removeEventListener('keydown', unlock);
    };
  }, [audio]);

  const updateSettings = (s: AppSettings) => {
    setSettingsState(s);
    saveSettings(s);
  };

  /** One line on how a workout's hard intervals went (training/feedback.ts). */
  const feedbackFor = async (rec: RideRecord): Promise<string | undefined> => {
    if (!rec.workoutId) return undefined;
    const w = resolveWorkout(rec.workoutId, rec.ftp, await listCustomWorkouts().catch(() => []));
    return (w && intervalFeedback(rec, w)) || undefined;
  };

  /** Save a ride to history (under 30 s it is dropped) and forget its unfinished copy. */
  const storeRide = async (rec: RideRecord, summitTime: number | null): Promise<SummaryData> => {
    const stats = rideStats(rec.samples, rec.ftp);
    const prev = await bestRideFor(rec.routeId, !!rec.leadIn);
    const tooShort = rec.samples.length < 30;
    if (!tooShort) {
      await saveRide(rec, {
        id: rec.id,
        name: rec.name,
        routeId: rec.routeId,
        workoutId: rec.workoutId,
        workoutName: rec.workoutName,
        start: rec.start,
        duration: stats.duration,
        distance: stats.distance,
        gain: stats.ascent,
        avgPower: stats.avgPower,
        np: stats.np,
        tss: stats.tss,
        summitTime,
        kj: stats.kj,
        avgHr: stats.avgHr,
        bestEfforts: stats.bestEfforts,
        segments: rec.segments,
        leadIn: rec.leadIn,
      });
    }
    await clearUnfinished();
    setUnfinished(null);
    return { record: rec, stats, tooShort, summitTime, previousBest: prev?.summary.summitTime ?? null, feedback: await feedbackFor(rec) };
  };

  /**
   * Load the world and start a ride. `opts` is for test starts (?ride=…) and for carrying on an unfinished
   * ride; both say whether to ride the lead-in instead of following the setting.
   */
  const start = async (
    req: StartRequest,
    opts?: {
      at?: number; cam?: CameraMode; go?: boolean; leadIn?: boolean; resume?: UnfinishedRide;
      /** Started by the queue: the summary of the last route lists the ones before; a running workout carries on. */
      chained?: boolean; workoutFrom?: number;
      /** A group ride, connected: the route and lead-in are the room's. */
      group?: GroupRide;
    },
  ) => {
    const group = opts?.group ?? null;
    if (!engine) {
      group?.leave();
      return;
    }
    const cfg = settingsRef.current;
    lastStart.current = req;
    setUpNext(null);
    if (!opts?.chained) chainRef.current = [];
    // a new ride from Home keeps an unfinished one in history rather than overwriting it
    if (!opts || group) {
      const pending = await loadUnfinished();
      if (pending) {
        try {
          await storeRide(pending.record, pending.summitTime);
        } catch (e) {
          console.error(e);
          setError(`Could not save your last ride (${(e as Error).message}). It is still kept: try Save ride on Home again.`);
          group?.leave();
          return;
        }
      }
    }
    const resume = opts?.resume;
    // test starts (?ride=…&at=…) keep the route's own distances unless they ask for the lead-in
    const data = (opts ? opts.leadIn : cfg.leadIn) ? withLeadIn(req.route) : req.route;
    noteProblem('[ride] loads', req.route.source === 'brouter' ? req.route.id : 'an own route', cfg.quality);
    setError(null);
    setProgress(null);
    setLoadInfo({ name: req.route.name, profile: profileFromCoords(data.coords) });
    setScreen('loading');
    try {
      const route = await buildRoute(data);
      // Strava segments for preset routes: fetched while the world loads, never waited on for more than 4 s
      const shift = (g: Segment): Segment => ({ ...g, start: g.start + route.leadInShift, end: g.end + route.leadInShift });
      const stravaSegs: Promise<Segment[]> =
        req.route.source === 'brouter'
          ? Promise.race([
              fetchStravaSegments(route.id).then((l) => stravaToSegments(l).map(shift).filter((g) => g.start >= route.leadIn)),
              new Promise<Segment[]>((r) => setTimeout(() => r([]), 4000)),
            ]).catch(() => [])
          : Promise.resolve([]);
      engine.setTime(cfg.time);
      engine.paused = false;
      engine.riderS = resume?.snapshot.st.s ?? opts?.at ?? 0;
      engine.setCameraMode('cinematic');
      const halfWidth = route.category === 'city' ? 4.2 : route.category === 'flat' ? 3.2 : 3.1;
      await engine.loadWorld(route, { kit: cfg.kit, accent: cfg.accent, bike: cfg.bike }, setProgress, halfWidth);
      const best = cfg.ghost ? await bestRideFor(route.id, route.leadIn > 0) : null;
      const history = await listRides();
      const segmentBests: Record<string, number> = {};
      for (const r of history) {
        if (r.routeId !== route.id) continue;
        for (const e of r.segments ?? []) segmentBests[e.id] = Math.min(segmentBests[e.id] ?? Infinity, e.time);
      }
      const segments = [...findSegments(route), ...(await stravaSegs)].sort((a, b) => a.start - b.start);
      const stravaOnly = segments.filter((g) => g.strava);
      const pacerSeg =
        (cfg.stravaKom || cfg.stravaPr) && stravaOnly.length
          ? (stravaOnly.find((g) => g.strava!.id === cfg.stravaPacerSegment) ?? stravaOnly.reduce((a, b) => (b.end - b.start > a.end - a.start ? b : a)))
          : null;
      await engine.setSegments(segments, pacerSeg?.id ?? null);
      prefetchAbort.current?.abort();
      prefetchAbort.current = new AbortController();
      const p0 = route;
      void prefetchRoute(p0, { sources: sourcesFor(p0.lon[0], p0.lat[0]), signal: prefetchAbort.current.signal, concurrency: 4 }).catch(() => undefined);
      const session = new RideSession(
        {
          route,
          workout: req.workout,
          settings: {
            ftp: cfg.ftp, weight: cfg.weight, bikeWeight: cfg.bikeWeight, difficulty: cfg.difficulty,
            drivetrain: cfg.drivetrain, customDrivetrain: cfg.customDrivetrain,
          },
          ghost: best?.ride ?? null,
          erg: cfg.erg,
          holdWatts: req.workout ? null : req.holdWatts,
          gears: cfg.gears,
          segments,
          segmentBests,
          bots: cfg.bots,
          pacers: pacerSeg ? { segmentId: pacerSeg.id, kom: cfg.stravaKom, pr: cfg.stravaPr } : undefined,
          workoutFrom: opts?.workoutFrom,
        },
        hub,
      );
      // user pacers first, then the segment ghosts with their own name tags
      engine.setBots(
        session.state.bots.map((b) => b.wkg),
        session.state.bots.map((b) => b.label),
      );
      if (resume) session.resume(resume.snapshot);
      else if (opts?.at) session.jump(opts.at);
      if (group) session.setPeers(() => group.view(), group.options.together);
      // a race has no lifts: a late rider starts at the start, unranked
      const groupStart = { late: !!group && group.started, nearGroup: !group?.race };
      // seconds to the end of the route (the top, or a lap): from the group's start in a race, our own clock otherwise
      let finish: number | null = null;
      const result = (done: boolean): Result => {
        const st = session.state;
        return { finish, time: st.elapsed, distance: st.distance, gain: st.gain, avgPower: st.avgPower, done, late: groupStart.late };
      };
      const finished = () => {
        if (!group || finish !== null || session.state.status !== 'riding') return;
        if (group.race && group.startAt === null) return;
        finish = group.race ? (group.serverNow() - group.startAt!) / 1000 : session.state.elapsed;
        group.sendResult(result(false));
        if (!group.race || groupStart.late) return;
        const faster = [...group.results.values()].filter((r) => r.id !== group.me.id && !r.late && r.finish !== null && r.finish < finish!);
        const place = faster.length + 1;
        session.announce(place === 1 ? 'You won the race' : `You finished ${ordinal(place)}`, `${fmtTime(finish)}${place > 1 ? `, ${fmtTime(finish - Math.min(...faster.map((r) => r.finish!)))} behind ${faster.reduce((a, b) => (b.finish! < a.finish! ? b : a)).name}` : ''}`, 9);
      };
      group?.onRideOn((from) => {
        audio.rideOn();
        engine.rideOn(from.id);
      });
      (window as unknown as { __session: RideSession }).__session = session;
      let pedal = 0;
      let envT = 0;
      let env = engine.environment();
      session.onEvent((e) => {
        if (e === 'summit') audio.summit();
        else if (e === 'segment-start') audio.segmentStart();
        else if (e === 'segment-pr') audio.segmentEnd(true);
        else if (e === 'segment-end') audio.segmentEnd(false);
        else if (e === 'lap' || e === 'ramp-done') audio.segmentEnd(true);
        // a group stays on its route
        else if (e === 'route-end' && !group) offerNext(session);
        if (e === 'route-end') finished();
      });
      const go = () => {
        if (session.state.status !== 'ready') return;
        if (group && groupStart.late && groupStart.nearGroup) {
          const a = group.anchor();
          if (a) session.placeAt(a.p);
        }
        session.begin();
        if (engine.rig.mode === 'cinematic') engine.setCameraMode('chase');
      };
      const begin = () => {
        // the waiting room: the host's Space starts the countdown, the others' says they're ready
        if (group && !groupStart.late) {
          if (group.startAt === null) {
            if (group.isHost) group.start(GROUP_COUNTDOWN);
            else group.setReady(!group.ready);
          }
          return;
        }
        go();
      };
      // the ride runs on the wall clock; frames only show where it is
      const clock = new SimClock((dt) => {
        group?.tick(dt);
        if (session.state.status === 'ready') {
          if (group && !groupStart.late) {
            // everyone who waited sets off when the countdown ends, pedalling or not
            if (group.started) go();
          } else {
            pedal = (hub.metrics.power ?? 0) > 40 ? pedal + dt : 0;
            if (pedal > 1.2) go();
          }
        }
        session.tick(dt);
        if (group) {
          const st = session.state;
          const moving = st.status === 'riding';
          group.update({ p: session.progress, v: moving ? session.moveSpeed : 0, w: moving ? st.power : 0, c: moving ? st.cadence : 0 });
        }
      });
      engine.setOnFrame((dt, live) => {
        if (live) clock.sync();
        else clock.step(dt);
        const st = session.state;
        const next = upNextRef.current;
        if (next?.session === session && st.elapsed >= next.until) void goNext(next, req.holdWatts);
        engine.riderS = st.s;
        engine.riderDir = st.dir;
        engine.riderSpeed = session.moveSpeed;
        engine.riderCadence = st.status === 'riding' ? st.cadence : 0;
        engine.riderEffort = st.power3s / cfg.ftp;
        engine.ghostS = st.ghostS;
        engine.ghostDir = st.ghostDir;
        engine.bots = st.bots;
        engine.riders = st.riders;
        envT += dt;
        if (envT > 1) {
          envT = 0;
          env = engine.environment();
        }
        audio.update(dt, {
          speed: st.status === 'riding' ? st.speed : 0,
          power: st.power,
          cadence: st.cadence,
          grade: st.grade,
          altitude: st.ele,
          forest: env.forest,
          urban: env.urban,
          sea: env.sea,
          lake: env.lake,
          water: env.water,
          place: env.place,
          descending: st.grade < -2,
        }, () => engine.heard());
      });
      if (opts?.go && !group) {
        session.begin();
        engine.setCameraMode(opts.cam ?? 'chase');
      }
      const leadIn = route.leadIn > 0;
      setRide({
        session,
        clock,
        hairpins: findHairpins(route),
        ghostLabel: best?.summary.summitTime ? `best ${fmtTime(best.summary.summitTime)}` : null,
        unfinished: () => ({
          req, leadIn, snapshot: session.snapshot(), record: session.record(), summitTime: session.summitTime, savedAt: Date.now(),
        }),
        group,
        groupStart,
        begin,
        result,
      });
      setScreen('ride');
      (window as unknown as { __ready: boolean }).__ready = true;
    } catch (e) {
      console.error(e);
      group?.leave();
      engine.unloadWorld();
      engine.paused = true;
      setError(`Could not load ${req.route.name}: ${(e as Error).message}`);
      setScreen('home');
    }
  };

  /** Who we are to the others in a group ride: name, weight for W/kg, kit colours, and a fresh random id. */
  const memberInfo = (): MemberInfo => {
    const c = settingsRef.current;
    return { id: newRiderId(), name: c.name, weight: c.weight, kit: c.kit, accent: c.accent, bike: c.bike };
  };

  /** Start a group ride on the chosen route, or join one by its code; the world loads once the room answers. */
  const startGroup = async (g: GroupRequest): Promise<string | null> => {
    try {
      if (g.kind === 'create') {
        const leadIn = settingsRef.current.leadIn && !!g.req.route.leadIn;
        const group = await GroupRide.create(memberInfo(), { data: g.req.route, leadIn }, g.options);
        await start(g.req, { group, leadIn });
      } else {
        const group = await GroupRide.join(g.code, memberInfo());
        const route = group.routeData();
        if (!route) throw new GroupError('bad');
        await start({ route, workout: g.workout, holdWatts: g.holdWatts }, { group, leadIn: group.route!.leadIn });
      }
      return null;
    } catch (e) {
      return e instanceof GroupError ? e.message : `Could not start the group ride: ${(e as Error).message}`;
    }
  };

  /** The summary of a ride that could not be saved: the copy kept every 5 s stays, and the summary retries. */
  const unsavedSummary = (rec: RideRecord, summitTime: number | null, e: unknown): SummaryData => {
    console.error(e);
    return { record: rec, stats: rideStats(rec.samples, rec.ftp), summitTime, previousBest: null, unsaved: true };
  };

  /** At the end of a route: offer the next queued one. A running workout carries on there. */
  const offerNext = (session: RideSession) => {
    const next = queueRef.current[0];
    if (!next || upNextRef.current?.session === session) return;
    void routeDataFor(next.id).then((route) => {
      if (session.state.status === 'finished') return;
      if (!route) {
        // a custom route that was removed meanwhile
        setQueue(queueRef.current.filter((q) => q.id !== next.id));
        return;
      }
      setUpNext({ session, route, until: session.state.elapsed + NEXT_COUNTDOWN });
    });
  };

  /** Save this ride and start the next queued route; the rider keeps pedalling through the loading screen. */
  const goNext = async (next: UpNext, holdWatts: number | null) => {
    if (!engine || upNextRef.current !== next) return;
    setUpNext(null);
    const { workout } = next.session;
    const ws = next.session.state;
    const carry = workout && ws.workout && !ws.workout.done ? ws.workoutElapsed : null;
    const rec = next.session.finish();
    const summitTime = next.session.summitTime;
    engine.setOnFrame(undefined);
    audio.quiet();
    try {
      await storeRide(rec, summitTime);
    } catch (e) {
      // the queue stops here: the summary offers Save again
      setSummary(unsavedSummary(rec, summitTime, e));
      engine.unloadWorld();
      engine.paused = true;
      setRide(null);
      setScreen('summary');
      return;
    }
    chainRef.current = [...chainRef.current, rec.name];
    setQueue(queueRef.current.filter((q) => q.id !== next.route.id));
    setRide(null);
    await start(
      { route: next.route, workout: carry !== null ? workout : null, holdWatts },
      { leadIn: settingsRef.current.leadIn, chained: true, workoutFrom: carry ?? undefined },
    );
  };

  const end = async () => {
    if (!ride || !engine) return;
    ride.group?.sendResult(ride.result(true));
    ride.session.setPeers(null);
    setUpNext(null);
    const rec = ride.session.finish();
    const summitTime = ride.session.summitTime;
    engine.setOnFrame(undefined);
    audio.quiet();
    const stored = await storeRide(rec, summitTime).catch((e: unknown) => unsavedSummary(rec, summitTime, e));
    setSummary(chainRef.current.length ? { ...stored, earlier: chainRef.current } : stored);
    chainRef.current = [];
    prefetchAbort.current?.abort();
    engine.unloadWorld();
    engine.paused = true;
    setRide(null);
    // with the screen in the same render, or the effect below would see a group off the summary and leave it
    setSummaryGroup(ride.group);
    setScreen('summary');
  };

  const routeDataFor = async (routeId: string): Promise<RouteData | null> => {
    const custom = (await listCustomRoutes()).find((r) => r.id === routeId);
    if (custom) return custom;
    try {
      const res = await fetch(`/routes/${routeId}.json`);
      if (res.ok && res.headers.get('content-type')?.includes('json')) return { ...(await res.json()), source: 'brouter' };
    } catch {
      /* unknown route */
    }
    return null;
  };

  const openRide = async (id: string) => {
    const record = await getRide(id);
    if (!record) return;
    const mine = (await listRides()).find((r) => r.id === id);
    const others = (await listRides()).filter((r) => r.routeId === record.routeId && r.id !== id && r.summitTime !== null && !!r.leadIn === !!mine?.leadIn);
    const prevBest = others.length ? Math.min(...others.map((r) => r.summitTime!)) : null;
    setSummary({
      record, stats: rideStats(record.samples, record.ftp), summitTime: mine?.summitTime ?? null, previousBest: prevBest, feedback: await feedbackFor(record),
    });
    setScreen('detail');
  };

  // ?ride=<preset>&sim=1&workout=<id>&at=<m>&cam=<mode>&time=<id>&leadin=1 — direct start for testing
  useEffect(() => {
    if (!engine) return;
    const q = new URLSearchParams(location.search);
    const id = q.get('ride');
    const code = q.get('group');
    // with ?join=<CODE> too, which opens Ride together on Home
    if (q.get('sim')) {
      hub.setSimulator(true);
      hub.simulator.setEffort(Number(q.get('watts') ?? 230));
      if (q.get('rpm')) hub.simulator.setCadence?.(Number(q.get('rpm')));
    }
    if (!id && !code) return;
    if (q.get('time')) settingsRef.current = { ...settingsRef.current, time: q.get('time')! };
    if (q.get('bots')) settingsRef.current = { ...settingsRef.current, bots: q.get('bots')!.split(',').map(Number) };
    void (async () => {
      const workout = LIBRARY.find((w) => w.id === q.get('workout')) ?? null;
      // ?group=new&ride=<preset>: host a group ride; ?group=<CODE>: join one
      if (code && code !== 'new') {
        const err = await startGroup({ kind: 'join', code, workout, holdWatts: null });
        if (err) setError(err);
        return;
      }
      const data = (await (await fetch(`/routes/${id}.json`)).json()) as RouteData;
      if (code === 'new') {
        const options = { mode: q.get('race') ? ('race' as const) : ('ride' as const), together: q.get('together') === '1' };
        const err = await startGroup({ kind: 'create', req: { route: { ...data, source: 'brouter' }, workout, holdWatts: null }, options });
        if (err) setError(err);
        return;
      }
      await start(
        { route: { ...data, source: 'brouter' }, workout, holdWatts: q.get('hold') ? Number(q.get('hold')) : null },
        { at: Number(q.get('at') ?? 0), cam: (q.get('cam') as CameraMode) ?? 'chase', go: q.get('go') !== '0', leadIn: q.get('leadin') === '1' },
      );
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [engine]);

  const unfinishedCard = unfinished && (
    <div className="unfinished" role="region" aria-label="Unfinished ride">
      <div>
        <b>Your last ride didn't finish</b>
        <span>
          {unfinished.record.name}, {fmtTime(unfinished.snapshot.st.elapsed)}, {(unfinished.snapshot.st.distance / 1000).toFixed(1)} km
          and {Math.round(unfinished.snapshot.st.gain)} m up. Stopped at {stoppedAt(unfinished.savedAt)}.
        </span>
      </div>
      <button className="btn" onClick={() => void start(unfinished.req, { leadIn: unfinished.leadIn, resume: unfinished })}>
        Carry on
      </button>
      <button
        className="btn ghost"
        onClick={async () => {
          lastStart.current = unfinished.req;
          const { record, summitTime } = unfinished;
          setSummary(await storeRide(record, summitTime).catch((e: unknown) => unsavedSummary(record, summitTime, e)));
          setScreen('summary');
        }}
      >
        Save ride
      </button>
      <button
        className="btn ghost"
        onClick={() => {
          if (!confirm('Throw this ride away? It will not be saved.')) return;
          void clearUnfinished();
          setUnfinished(null);
        }}
      >
        Discard
      </button>
    </div>
  );

  return (
    <div className={`app screen-${screen}${screen === 'ride' && lowBattery(battery) !== null ? ' battery-low' : ''}`}>
      <canvas ref={canvasRef} className="scene" />
      {screen === 'home' && (
        <>
          <Home
            testEngine={!TEST_START && supportsGraphicsTest() ? engine : null}
            onTesting={setTesting}
            settings={settings}
            onSettings={updateSettings}
            onStart={(r) => void start(r)}
            onGroup={startGroup}
            invite={invite}
            onInviteTaken={() => setInvite(null)}
            tab={homeTab}
            onTab={setHomeTab}
            onOpenRide={(id) => void openRide(id)}
            notice={unfinishedCard}
            queue={queue}
            onQueue={setQueue}
          />
          {error && (
            <div className="toast error" role="alert" onClick={() => setError(null)}>
              {error}
            </div>
          )}
          {!error && notice && (
            <div className="toast" role="status" onClick={() => setNotice(null)}>
              {notice}
            </div>
          )}
        </>
      )}
      {screen === 'loading' && <Loading name={loadInfo.name} profile={loadInfo.profile} progress={progress} />}
      {screen === 'ride' && ride && engine && (
        <Hud
          session={ride.session}
          engine={engine}
          audio={audio}
          settings={settings}
          hairpins={ride.hairpins}
          ghostLabel={ride.ghostLabel}
          onEnd={() => void end()}
          queued={queue[0]?.name ?? null}
          upNext={upNext?.session === ride.session ? { name: upNext.route.name, until: upNext.until } : null}
          onNextNow={() => upNext && void goNext(upNext, lastStart.current?.holdWatts ?? null)}
          onStay={() => setUpNext(null)}
          group={ride.group}
          groupStart={ride.groupStart}
          onBegin={ride.begin}
        />
      )}
      {screen === 'ride' && <BatteryWarning battery={battery} audio={audio} />}
      {screen === 'summary' && summary && (
        <Summary
          data={summary}
          settings={settings}
          group={summaryGroup}
          backLabel="Back to climbs"
          weight={settings.weight}
          onApplyFtp={(ftp) => updateSettings({ ...settingsRef.current, ftp })}
          onBack={() => setScreen('home')}
          onAgain={() => lastStart.current && void start(lastStart.current)}
          onRetrySave={async () => {
            const { record, summitTime } = summary;
            setSummary(await storeRide(record, summitTime).catch((e: unknown) => unsavedSummary(record, summitTime, e)));
          }}
        />
      )}
      {screen === 'detail' && summary && (
        <Summary
          data={summary}
          settings={settings}
          backLabel="Back to history"
          onBack={() => {
            setHomeTab('history');
            setScreen('home');
          }}
          onAgain={async () => {
            const route = await routeDataFor(summary.record.routeId);
            if (route) void start({ route, workout: null, holdWatts: null });
          }}
          onDelete={async () => {
            await deleteRide(summary.record.id);
            setHomeTab('history');
            setScreen('home');
          }}
        />
      )}
    </div>
  );
}
