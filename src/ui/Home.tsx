import type { Engine } from '../engine/Engine.ts';
import { GraphicsTest } from './GraphicsTest.tsx';
import { lazy, Suspense, useEffect, useMemo, useState, type ReactNode } from 'react';
import { parseGpx } from '../geo/gpx.ts';
import type { RouteData } from '../geo/route.ts';
import {
  deleteCustomRoute, listCustomRoutes, listCustomWorkouts, listRides, saveCustomRoute, saveCustomWorkout,
  type AppSettings, type RideSummary,
} from '../sim/storage.ts';
import { buildRampTest } from '../training/rampTest.ts';
import { LIBRARY, parseZwo } from '../workouts/index.ts';
import type { Workout } from '../workouts/types.ts';
import type { RoomOptions } from '../net/protocol.ts';
import { hub } from '../devices/index.ts';
import { markWelcomed, needsPick, needsWelcome } from '../sim/profiles.ts';
import type { QueuedRoute } from '../sim/queue.ts';
import { Contours } from './Contours.tsx';
import { STATUS } from './deviceStatus.ts';
import { History } from './History.tsx';
import { useArrivals, useHub } from './hooks.ts';
import { profileFromCoords } from './profile.ts';
import { Avatar, RiderPicker } from './RiderPicker.tsx';
import { Tour } from './Tour.tsx';
import { Welcome } from './Welcome.tsx';
import { latestNews, markNewsSeen, unseenNews, WhatsNew } from './WhatsNew.tsx';
import { RideTab } from './home/RideTab.tsx';
import { SettingsTab } from './home/SettingsTab.tsx';
import { DevicesPanel, SHOWCASE, type RideMode, type RouteEntry } from './home/shared.tsx';
import { TrainTab } from './home/TrainTab.tsx';

const customEntry = (data: RouteData): RouteEntry => ({ data, profile: profileFromCoords(data.coords), custom: true });

const RouteBuilder = lazy(() => import('./RouteBuilder.tsx').then((m) => ({ default: m.RouteBuilder })));

export type HomeTab = 'ride' | 'train' | 'history' | 'settings';

export interface StartRequest {
  route: RouteData;
  workout: Workout | null;
  /** Trainer holds these watts for the whole ride (no workout). */
  holdWatts: number | null;
}

/** A group ride to lead (on the chosen route) or to join by its code; the answer is an error to show, or null. */
export type GroupRequest =
  | { kind: 'create'; req: StartRequest; options: RoomOptions }
  | { kind: 'join'; code: string; workout: Workout | null; holdWatts: number | null };

function stored<T extends string>(key: string, fallback: T): T {
  try {
    return (localStorage.getItem(key) as T) ?? fallback;
  } catch {
    return fallback;
  }
}

function store(key: string, v: string) {
  try {
    localStorage.setItem(key, v);
  } catch {
    /* storage blocked */
  }
}

export function Home({
  testEngine, onTesting,
  settings,
  onSettings,
  onStart,
  onGroup,
  invite,
  onInviteTaken,
  tab,
  onTab,
  onOpenRide,
  notice,
  queue,
  onQueue,
}: {
  testEngine: Engine | null;
  onTesting: (running: boolean) => void;
  settings: AppSettings;
  onSettings: (s: AppSettings) => void;
  onStart: (r: StartRequest) => void;
  onGroup: (g: GroupRequest) => Promise<string | null>;
  /** A code from an invite link, to join. */
  invite: string | null;
  onInviteTaken: () => void;
  tab: HomeTab;
  onTab: (t: HomeTab) => void;
  onOpenRide: (id: string) => void;
  /** Shown above the route on the Ride tab. */
  notice?: ReactNode;
  /** Routes ridden after the selected one, each starting at the end of the one before. */
  queue: QueuedRoute[];
  onQueue: (q: QueuedRoute[]) => void;
}) {
  const [routes, setRoutes] = useState<RouteEntry[]>([]);
  const [routeId, setRouteId] = useState<string>(() => stored<string>('serpentine.route', 'gaisberg'));
  const [mode, setMode] = useState<RideMode>(() => stored<RideMode>('serpentine.mode', 'free'));
  const [workoutId, setWorkoutId] = useState<string>(() => stored<string>('serpentine.workout', 'sweet-spot-2x20'));
  const [customWorkouts, setCustomWorkouts] = useState<Workout[]>([]);
  const [rides, setRides] = useState<RideSummary[]>([]);
  const [builder, setBuilder] = useState(false);
  const [devicesOpen, setDevicesOpen] = useState(false);
  // "Who's riding?" on start when the household has more than one rider
  const [picker, setPicker] = useState<'required' | 'open' | null>(() => (needsPick() ? 'required' : null));
  // a new install asks for name, weight and FTP before anything else
  const [welcome, setWelcome] = useState(needsWelcome);
  // the guide follows the welcome; after an update, what it brought
  const [tour, setTour] = useState(false);
  const [offerTest, setOfferTest] = useState(() => welcome || stored<string>('serpentine.offerGraphics', 'no') === 'yes');
  const [news, setNews] = useState(() => (welcome ? [] : unseenNews()));
  const startTour = () => {
    onTab('ride');
    setTour(true);
  };
  const [error, setError] = useState<string | null>(null);
  const [dragging, setDragging] = useState(false);

  const refreshRoutes = async () => {
    const index: { id: string }[] = await (await fetch('/routes/index.json')).json();
    const presets = await Promise.all(
      index.map(async ({ id }) => {
        const data = (await (await fetch(`/routes/${id}.json`)).json()) as RouteData;
        return { data: { ...data, source: 'brouter' as const }, profile: profileFromCoords(data.coords), custom: false };
      }),
    );
    const custom = (await listCustomRoutes()).map(customEntry);
    const showcase = (r: RouteEntry) => (SHOWCASE.has(r.data.id) ? 0 : 1);
    setRoutes([...custom, ...presets.sort((a, b) => showcase(a) - showcase(b))]);
  };

  useEffect(() => {
    void refreshRoutes();
    void listCustomWorkouts().then(setCustomWorkouts);
    void listRides().then(setRides);
  }, []);

  // something came in from another device
  const arrivals = useArrivals();
  const [planVersion, setPlanVersion] = useState(0);
  useEffect(() => {
    if (!arrivals) return;
    void listCustomRoutes().then((list) => setRoutes((all) => [...list.map(customEntry), ...all.filter((r) => !r.custom)]));
    void listCustomWorkouts().then(setCustomWorkouts);
    // the plan is worked out from the rides, so it reads again once they are there
    void listRides().then((list) => {
      setRides(list);
      setPlanVersion(arrivals);
    });
  }, [arrivals]);

  useEffect(() => store('serpentine.route', routeId), [routeId]);
  useEffect(() => store('serpentine.mode', mode), [mode]);
  useEffect(() => store('serpentine.workout', workoutId), [workoutId]);

  const workouts = useMemo(() => [...customWorkouts, buildRampTest(settings.ftp), ...LIBRARY], [customWorkouts, settings.ftp]);
  const route = routes.find((r) => r.data.id === routeId) ?? routes.find((r) => !r.custom) ?? routes[0];
  const workout = workouts.find((w) => w.id === workoutId) ?? null;
  const set = <K extends keyof AppSettings>(k: K, v: AppSettings[K]) => onSettings({ ...settings, [k]: v });

  const importGpx = async (file: File) => {
    try {
      const data = parseGpx(await file.text(), file.name.replace(/\.gpx$/i, ''));
      await saveCustomRoute(data);
      await refreshRoutes();
      setRouteId(data.id);
      setError(null);
      onTab('ride');
    } catch (e) {
      setError(`${file.name}: ${(e as Error).message}`);
    }
  };

  const importZwo = async (file: File) => {
    try {
      const w = parseZwo(await file.text(), `zwo-${file.name}`);
      await saveCustomWorkout(w);
      setCustomWorkouts(await listCustomWorkouts());
      setWorkoutId(w.id);
      setError(null);
    } catch (e) {
      setError(`${file.name}: ${(e as Error).message}`);
    }
  };

  /** From the plan: the workout, and the routes it suggests (the first to ride, the rest queued after it). */
  const rideWorkout = (id: string, routeIds?: string[]) => {
    if (id === 'free') setMode('free');
    else {
      setWorkoutId(id);
      setMode('workout');
    }
    if (routeIds?.length) {
      setRouteId(routeIds[0]);
      onQueue(routeIds.slice(1).map((r) => ({ id: r, name: routes.find((x) => x.data.id === r)?.data.name ?? r })));
    }
    onTab('ride');
  };
  const routeOptions = useMemo(
    () => routes.map((r) => ({ id: r.data.id, name: r.data.name, category: r.data.category, profile: r.profile })),
    [routes],
  );

  return (
    <div
      className="home"
      onDragOver={(e) => {
        e.preventDefault();
        setDragging(true);
      }}
      onDragLeave={() => setDragging(false)}
      onDrop={(e) => {
        e.preventDefault();
        setDragging(false);
        for (const f of e.dataTransfer.files) {
          if (/\.gpx$/i.test(f.name)) void importGpx(f);
          else if (/\.zwo$/i.test(f.name)) void importZwo(f);
        }
      }}
    >
      <Contours />
      <TopBar tab={tab} onTab={onTab} onDevices={() => setDevicesOpen(true)} rider={settings} onRider={() => setPicker('open')} />

      <div className={`tab-body tab-${tab}`}>
        {tab === 'ride' && (
          <RideTab
            routes={routes}
            route={route}
            onRoute={setRouteId}
            onImportGpx={(f) => void importGpx(f)}
            onDrawRoute={() => setBuilder(true)}
            onDeleteRoute={async (id) => {
              await deleteCustomRoute(id);
              onQueue(queue.filter((q) => q.id !== id));
              await refreshRoutes();
            }}
            queue={queue}
            onQueue={onQueue}
            rides={rides}
            workouts={workouts}
            mode={mode}
            onMode={setMode}
            workout={workout}
            onWorkout={setWorkoutId}
            settings={settings}
            set={set}
            onStart={() =>
              route &&
              onStart({
                route: route.data,
                workout: mode === 'workout' ? workout : null,
                holdWatts: mode === 'hold' ? settings.holdWatts : null,
              })
            }
            onGroup={(code, options) => {
              const workoutNow = mode === 'workout' ? workout : null;
              const holdWatts = mode === 'hold' ? settings.holdWatts : null;
              if (code) return onGroup({ kind: 'join', code, workout: workoutNow, holdWatts });
              if (!route) return Promise.resolve('Choose a route first.');
              return onGroup({ kind: 'create', req: { route: route.data, workout: workoutNow, holdWatts }, options });
            }}
            invite={invite}
            onInviteTaken={onInviteTaken}
            onDevices={() => setDevicesOpen(true)}
            error={error}
            notice={notice}
          />
        )}
        {tab === 'train' && (
          <TrainTab
            planVersion={planVersion}
            workouts={workouts}
            settings={settings}
            rides={rides}
            routes={routeOptions}
            onRideWorkout={rideWorkout}
            onWorkoutsChanged={async (id) => {
              setCustomWorkouts(await listCustomWorkouts());
              if (id) setWorkoutId(id);
            }}
            onImportZwo={(f) => void importZwo(f)}
          />
        )}
        {tab === 'history' && <History embedded onBack={() => onTab('ride')} onOpen={onOpenRide} />}
        {tab === 'settings' && <SettingsTab onTest={testEngine ? () => setOfferTest(true) : undefined} settings={settings} set={set} onGuide={startTour} onNews={() => setNews(latestNews())} />}
      </div>

      {devicesOpen && (
        <div className="drawer-scrim" onClick={(e) => e.target === e.currentTarget && setDevicesOpen(false)}>
          <aside className="drawer" aria-label="Devices">
            <header>
              <h2>Devices</h2>
              <button className="btn ghost small" onClick={() => setDevicesOpen(false)}>
                Done
              </button>
            </header>
            <DevicesPanel />
          </aside>
        </div>
      )}

      {builder && (
        <Suspense fallback={<div className="modal" />}>
          <RouteBuilder
            onClose={() => setBuilder(false)}
            onSave={async (data) => {
              await saveCustomRoute(data);
              await refreshRoutes();
              setRouteId(data.id);
              setBuilder(false);
            }}
          />
        </Suspense>
      )}
      {dragging && <div className="dropzone">Drop to import</div>}
      {welcome && (
        <Welcome
          settings={settings}
          onJoined={() => {
            if (testEngine) store('serpentine.offerGraphics', 'yes');
            markWelcomed();
            markNewsSeen();
            // everything reads the riders that came in, and asks who's riding if there are several
            location.reload();
          }}
          onDone={(s) => {
            onSettings(s);
            markWelcomed();
            markNewsSeen();
            setWelcome(false);
            startTour();
          }}
        />
      )}
      {offerTest && testEngine && !welcome && !tour && !picker && !devicesOpen && !invite && (
        <GraphicsTest engine={testEngine} settings={settings} onSettings={onSettings} onTesting={onTesting}
          onClose={() => {
            setOfferTest(false);
            store('serpentine.offerGraphics', 'no');
          }}
        />
      )}
      {tour && (
        <Tour
          onDone={(connect) => {
            setTour(false);
            if (connect) setDevicesOpen(true);
          }}
        />
      )}
      {news.length > 0 && !picker && (
        <WhatsNew
          entries={news}
          onClose={() => {
            markNewsSeen();
            setNews([]);
          }}
        />
      )}
      {picker && (
        <RiderPicker
          required={picker === 'required'}
          onDone={() => {
            // App skipped the silent reconnect until the rider was known
            if (picker === 'required' && !new URLSearchParams(location.search).has('nobt')) void hub.reconnectKnown();
            setPicker(null);
          }}
        />
      )}
    </div>
  );
}

function TopBar({
  tab,
  onTab,
  onDevices,
  rider,
  onRider,
}: {
  tab: HomeTab;
  onTab: (t: HomeTab) => void;
  onDevices: () => void;
  rider: { name: string; kit: string };
  onRider: () => void;
}) {
  const { connections, simulator } = useHub();
  const chips = (
    [
      ['Trainer', connections.trainer.state],
      ['Zwift Ride', connections.controller.state],
      ['Heart rate', connections.hr.state],
    ] as const
  ).map(([label, state]) =>
    label === 'Trainer' && simulator && state === 'disconnected'
      ? { label: 'Simulator', dot: 'alt', says: 'Simulator, On' }
      : { label, dot: STATUS[state].dot, says: `${label}, ${STATUS[state].label}` },
  );
  const tabs: [HomeTab, string][] = [
    ['ride', 'Ride'],
    ['train', 'Train'],
    ['history', 'History'],
    ['settings', 'Settings'],
  ];
  return (
    <header className="topbar">
      <span className="wordmark">Serpentine</span>
      <nav className="tabs" aria-label="Sections">
        {tabs.map(([id, label]) => (
          <button key={id} className={tab === id ? 'on' : ''} aria-current={tab === id ? 'page' : undefined} onClick={() => onTab(id)}>
            {label}
          </button>
        ))}
      </nav>
      <button className="rider-chip" onClick={onRider} aria-label={`Rider: ${rider.name}. Switch rider`}>
        <Avatar p={rider} />
        <span>{rider.name}</span>
      </button>
      <button className="dev-chips" onClick={onDevices} aria-label={`Devices: ${chips.map((c) => c.says).join('. ')}`}>
        {chips.map((c) => (
          <span key={c.label} className={`chip ${c.dot}`} title={c.says}>
            <i aria-hidden />
            {c.label}
          </span>
        ))}
      </button>
    </header>
  );
}
