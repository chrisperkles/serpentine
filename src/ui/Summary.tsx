import { useEffect, useState } from 'react';
import { desktop } from '../native/desktop.ts';
import type { AppSettings } from '../sim/storage.ts';
import { uploadLinks } from './activitySharing.ts';
import { encodeFit, fitFileName } from '../sim/fit.ts';
import type { RideStats } from '../sim/stats.ts';
import type { RideRecord } from '../sim/types.ts';
import { Contours } from './Contours.tsx';
import { FtpResult } from './FtpResult.tsx';
import { download } from './download.ts';
import { fmtTime, int, km, ZONE_HEX } from './format.ts';
import { useCanvas } from './hooks.ts';
import type { GroupRide } from '../net/group.ts';
import { GroupResults } from './GroupHud.tsx';
import { host } from '../native/host.ts';
import { syncIsOn } from '../sync/signal.ts';

export interface SummaryData {
  record: RideRecord;
  stats: RideStats;
  summitTime: number | null;
  previousBest: number | null;
  /** Saving failed (disk full, server gone): shown with a retry, the ride's autosaved copy is kept meanwhile. */
  unsaved?: boolean;
  /** Short rides can still be exported, but have no file in History. */
  tooShort?: boolean;
  /** A queued ride: the routes before this one, each saved as its own ride. */
  earlier?: string[];
  /** One line on the workout's hard intervals. */
  feedback?: string;
}

export function Summary({
  data,
  settings,
  backLabel,
  onBack,
  onAgain,
  onDelete,
  weight,
  onApplyFtp,
  onRetrySave,
  group,
}: {
  data: SummaryData;
  settings: AppSettings;
  /** The group of the ride just ended, still connected: results of those still riding arrive here. */
  group?: GroupRide | null;
  backLabel: string;
  onBack: () => void;
  onAgain?: () => void;
  onDelete?: () => void;
  weight?: number;
  onApplyFtp?: (ftp: number) => void;
  onRetrySave?: () => Promise<void>;
}) {
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [retrying, setRetrying] = useState(false);
  const { record, stats, summitTime, previousBest } = data;
  const pb = summitTime !== null && (previousBest === null || summitTime < previousBest);
  const chart = useCanvas((c) => drawRideChart(c, record), [record]);
  const zonesTotal = stats.timeInZones.reduce((a, b) => a + b, 0) || 1;
  return (
    <div className="summary">
      <Contours />
      <div className="summary-inner">
        <p className="muted">{new Date(record.start).toLocaleString('de-AT', { weekday: 'long', day: '2-digit', month: 'long', hour: '2-digit', minute: '2-digit' })}</p>
        <h1 className="s-title">{record.name}</h1>
        {data.earlier && <p className="muted s-earlier">After {data.earlier.join(', ')}: each route is its own ride in History.</p>}
        {data.unsaved && (
          <div className="s-unsaved" role="alert">
            <span>This ride isn't saved yet. {host.ios ? 'Share' : 'Download'} the .fit to be safe, or try again.</span>
            {onRetrySave && (
              <button
                className="btn"
                disabled={retrying}
                onClick={() => {
                  setRetrying(true);
                  void onRetrySave().finally(() => setRetrying(false));
                }}
              >
                {retrying ? 'Saving…' : 'Save again'}
              </button>
            )}
          </div>
        )}
        {record.workoutName && <p className="s-workout">{record.workoutName}</p>}
        {data.feedback && <p className="s-feedback">{data.feedback}</p>}
        {summitTime !== null && (
          <p className={`s-summit ${pb ? 'pb' : ''}`}>
            Summit in {fmtTime(summitTime)}
            {pb && previousBest !== null && <span> — new best by {fmtTime(previousBest - summitTime)}</span>}
            {pb && previousBest === null && <span> — your first time to the top</span>}
            {!pb && previousBest !== null && <span> — best is {fmtTime(previousBest)}</span>}
          </p>
        )}
        {group && <GroupResults group={group} />}
        {record.rampFtp && onApplyFtp && (
          <FtpResult newFtp={record.rampFtp} oldFtp={record.ftp} weight={weight} onApply={() => onApplyFtp(record.rampFtp!)} />
        )}
        <dl className="s-stats">
          <div><dt>Time</dt><dd>{fmtTime(stats.duration)}</dd></div>
          <div><dt>Distance</dt><dd>{km(stats.distance)} <small>km</small></dd></div>
          <div><dt>Climbed</dt><dd>{int(stats.ascent)} <small>hm</small></dd></div>
          <div><dt>Avg power</dt><dd>{Math.round(stats.avgPower)} <small>W</small></dd></div>
          <div><dt>Normalized</dt><dd>{Math.round(stats.np)} <small>W</small></dd></div>
          <div><dt>TSS</dt><dd>{Math.round(stats.tss)}</dd></div>
          <div><dt>Energy</dt><dd>{int(stats.kj)} <small>kJ</small></dd></div>
          <div><dt>Avg heart rate</dt><dd>{stats.avgHr ? Math.round(stats.avgHr) : '–'} <small>bpm</small></dd></div>
        </dl>
        <canvas ref={chart} className="s-chart" />
        <div className="s-row">
          <div className="s-efforts">
            <h2>Best efforts</h2>
            <ul>
              {(['5', '60', '300', '1200'] as const).map((k) => (
                <li key={k}>
                  <span>{k === '5' ? '5 s' : k === '60' ? '1 min' : k === '300' ? '5 min' : '20 min'}</span>
                  <b>{stats.bestEfforts[Number(k) as 5] ? `${Math.round(stats.bestEfforts[Number(k) as 5])} W` : '–'}</b>
                </li>
              ))}
            </ul>
          </div>
          <div className="s-zones">
            <h2>Time in zones</h2>
            <div className="zone-strip">
              {stats.timeInZones.map((t, i) => (
                <span key={i} style={{ flexGrow: t / zonesTotal, background: ZONE_HEX[i] }} title={`Z${i + 1} ${fmtTime(t)}`} />
              ))}
            </div>
            <ul className="zone-legend">
              {stats.timeInZones.map((t, i) => (
                <li key={i}>
                  <i style={{ background: ZONE_HEX[i] }} /> Z{i + 1} {fmtTime(t)}
                </li>
              ))}
            </ul>
          </div>
        </div>
        {record.segments && record.segments.length > 0 && (
          <div className="s-segments">
            <h2>Segments</h2>
            <ul>
              {record.segments.map((e, i) => (
                <li key={i}>
                  <span>{e.name}</span>
                  <b>{fmtTime(e.time)}</b>
                  <span className="muted">{Math.round(e.power)} W</span>
                </li>
              ))}
            </ul>
          </div>
        )}
        <ShareRide key={record.id} data={data} settings={settings} />
        <div className="s-actions">
          {onAgain && (
            <button className="btn ghost" onClick={onAgain}>
              Ride it again
            </button>
          )}
          <button className="btn ghost" onClick={onBack}>
            {backLabel}
          </button>
          {onDelete &&
            (confirmDelete ? (
              <button className="btn danger" onClick={onDelete}>
                {syncIsOn() ? 'Delete on all devices' : 'Delete for good'}
              </button>
            ) : (
              <button className="link danger" onClick={() => setConfirmDelete(true)}>
                Delete ride
              </button>
            ))}
        </div>
      </div>
    </div>
  );
}

function ShareRide({ data, settings }: { data: SummaryData; settings: AppSettings }) {
  const { record, unsaved, tooShort } = data;
  const links = uploadLinks.filter(([key]) => settings[key]);
  const { fitName, dragFit } = desktop() ?? {};
  const [name, setName] = useState<string | null>();
  useEffect(() => {
    if (!fitName || unsaved || tooShort) return;
    let active = true;
    const refresh = () => void fitName(record.id).catch(() => null).then((file) => {
      if (active) setName(file);
    });
    refresh();
    window.addEventListener('focus', refresh);
    return () => {
      active = false;
      window.removeEventListener('focus', refresh);
    };
  }, [fitName, record.id, unsaved, tooShort]);

  function hint() {
    if (tooShort) return 'Rides under 30 seconds are not saved. You can still export this ride as a FIT file.';
    if (unsaved) return 'This ride hasn\'t been saved. You can still export a copy.';
    if (host.ios) return 'Share the FIT file from your device or find it in the Files app under Serpentine.';
    if (!fitName || !dragFit) return 'Download the FIT file, then upload it manually. You can drag saved rides from the desktop app.';
    if (name === null) return 'The saved FIT file is unavailable. Download a new copy to upload it.';
    return null;
  }

  return (
    <section className="s-share" aria-label="Share ride">
      <header>
        <h2>Share ride</h2>
        <button className="btn" onClick={() => download(encodeFit(record), fitFileName(record), 'application/vnd.ant.fit')}>
          {host.ios ? 'Share FIT file' : 'Download FIT file'}
        </button>
      </header>
      {links.length > 0 && (
        <div className="s-uploads">
          <span>Open upload page</span>
          {links.map(([key, label, url]) => (
            <a key={key} className="btn ghost small" href={url} target="_blank" rel="noreferrer">
              {label} <span aria-hidden="true">↗</span>
            </a>
          ))}
        </div>
      )}
      {name && dragFit && !unsaved && !tooShort ? (
        <div className="s-fit" draggable onDragStart={(event) => {
          event.preventDefault();
          void dragFit(record.id).catch(() => false).then((ok) => {
            if (!ok) setName(null);
          });
        }}>
          <svg width="16" height="24" viewBox="0 0 16 24" fill="currentColor" aria-hidden="true">
            <circle cx="4" cy="4" r="2" /><circle cx="12" cy="4" r="2" />
            <circle cx="4" cy="12" r="2" /><circle cx="12" cy="12" r="2" />
            <circle cx="4" cy="20" r="2" /><circle cx="12" cy="20" r="2" />
          </svg>
          <div>
            <b>Drag to upload</b>
            <div>{name}</div>
          </div>
        </div>
      ) : (
        <p>{hint()}</p>
      )}
    </section>
  );
}

function drawRideChart(c: HTMLCanvasElement, rec: RideRecord) {
  const dpr = window.devicePixelRatio || 1;
  const w = c.clientWidth;
  const h = c.clientHeight;
  if (!w || rec.samples.length < 2) return;
  c.width = w * dpr;
  c.height = h * dpr;
  const ctx = c.getContext('2d')!;
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  const s = rec.samples;
  let minA = Infinity, maxA = -Infinity, maxP = 1;
  for (const x of s) {
    minA = Math.min(minA, x.alt);
    maxA = Math.max(maxA, x.alt);
    maxP = Math.max(maxP, x.power ?? 0);
  }
  const X = (i: number) => (i / (s.length - 1)) * w;
  const A = (a: number) => h - 4 - ((a - minA) / Math.max(maxA - minA, 50)) * (h * 0.7);
  ctx.beginPath();
  ctx.moveTo(0, h);
  s.forEach((x, i) => ctx.lineTo(X(i), A(x.alt)));
  ctx.lineTo(w, h);
  ctx.closePath();
  ctx.fillStyle = 'rgba(143,163,173,0.22)';
  ctx.fill();
  // 10 s smoothed power
  ctx.beginPath();
  let acc = 0;
  const win = 10;
  s.forEach((x, i) => {
    acc += x.power ?? 0;
    if (i >= win) acc -= s[i - win].power ?? 0;
    const p = acc / Math.min(i + 1, win);
    const y = h - (p / (maxP * 1.1)) * h;
    if (i === 0) ctx.moveTo(X(i), y);
    else ctx.lineTo(X(i), y);
  });
  ctx.strokeStyle = '#ffc93c';
  ctx.lineWidth = 1.5;
  ctx.stroke();
}
