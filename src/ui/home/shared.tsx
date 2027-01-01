// Pieces shared by the home tabs: route entries, workout grouping, small form fields, devices.

import { useMemo, useState } from 'react';
import { hub } from '../../devices/index.ts';
import type { RouteData } from '../../geo/route.ts';
import { RAMP_TEST_ID } from '../../training/rampTest.ts';
import type { Workout } from '../../workouts/types.ts';
import { gradeColor, int, km } from '../format.ts';
import { STATUS } from '../deviceStatus.ts';
import { stateOf } from '../../devices/connections.ts';
import type { DeviceConnection } from '../../devices/types.ts';
import { useCanvas, useHub } from '../hooks.ts';
import { climbStats, drawProfile, type ProfileData } from '../profile.ts';
import { host } from '../../native/host.ts';

export interface RouteEntry {
  data: RouteData;
  profile: ProfileData;
  custom: boolean;
}

export type RideMode = 'free' | 'workout' | 'hold';

/**
 * The most finished presets: Gaisberg has every real tree from the canopy height map, two realism passes and an
 * easy lead-in. They come first, so a new rider starts there, and carry a tag. A route joins when its art
 * review (docs/art/scorecard.md) says APPROVE.
 */
export const SHOWCASE = new Set(['gaisberg']);

export const CATEGORIES = [
  { id: 'all', label: 'All' },
  { id: 'climb', label: 'Climbs' },
  { id: 'rolling', label: 'Rolling' },
  { id: 'flat', label: 'Flat' },
  { id: 'city', label: 'City' },
  { id: 'mine', label: 'Yours' },
] as const;

export function matchesCategory(r: RouteEntry, cat: string) {
  if (cat === 'all') return true;
  if (cat === 'mine') return r.custom;
  return (r.data.category ?? (r.custom ? 'rolling' : 'climb')) === cat;
}

export const CATEGORY_LABEL: Record<string, string> = { climb: 'Climb', rolling: 'Rolling', flat: 'Flat', city: 'City' };

export type LengthId = 'any' | 'short' | 'mid' | 'long';
export const LENGTHS: { id: LengthId; label: string; min: number; max: number }[] = [
  { id: 'any', label: 'Any length', min: 0, max: Infinity },
  { id: 'short', label: 'Under 1 h', min: 0, max: 60 },
  { id: 'mid', label: '1 to 1.5 h', min: 60, max: 91 },
  { id: 'long', label: 'Over 1.5 h', min: 91, max: Infinity },
];

export const WORKOUT_GROUPS: { id: string; label: string; match: (w: Workout) => boolean }[] = [
  { id: 'test', label: 'Fitness test', match: (w) => w.id === RAMP_TEST_ID },
  { id: 'mine', label: 'Your workouts', match: (w) => w.source !== 'builtin' && w.id !== RAMP_TEST_ID },
  { id: 'easy', label: 'Easy spin and endurance', match: (w) => w.source === 'builtin' && (w.category === 'recovery' || w.category === 'endurance') },
  { id: 'tempo', label: 'Tempo and sweet spot', match: (w) => w.source === 'builtin' && (w.category === 'tempo' || w.category === 'sweetspot') },
  { id: 'threshold', label: 'Threshold', match: (w) => w.source === 'builtin' && w.category === 'threshold' },
  { id: 'vo2', label: 'VO2 max and sprints', match: (w) => w.source === 'builtin' && (w.category === 'vo2max' || w.category === 'anaerobic') },
  { id: 'climb', label: 'Climbing', match: (w) => w.source === 'builtin' && w.category === 'climbing' },
  { id: 'other', label: 'More', match: (w) => w.source === 'builtin' && w.category === 'custom' && w.id !== RAMP_TEST_ID },
];

/** Duration + load label; the ramp test runs to exhaustion so its plan length is meaningless. */
export function workoutMeta(w: Workout): string {
  if (w.id === RAMP_TEST_ID) return 'about 20 min, to exhaustion';
  return `${Math.round(w.duration / 60)} min, TSS ${Math.round(w.tss)}`;
}

export function useRouteStats(entry: RouteEntry | undefined) {
  return useMemo(() => (entry ? climbStats(entry.profile) : null), [entry]);
}

export function Profile({ entry, height, bins, className }: { entry: RouteEntry; height: number; bins?: number; className?: string }) {
  const ref = useCanvas((c) => drawProfile(c, entry.profile, { padTop: 4, minSpan: 120, bins }), [entry]);
  return <canvas ref={ref} className={className} style={{ height }} />;
}

/** Route outline in plan view, coloured by gradient. */
export function RouteShape({ entry, marker }: { entry: RouteEntry; marker?: number }) {
  const ref = useCanvas(
    (c) => {
      const dpr = window.devicePixelRatio || 1;
      const w = c.clientWidth;
      const h = c.clientHeight;
      if (!w) return;
      c.width = w * dpr;
      c.height = h * dpr;
      const ctx = c.getContext('2d')!;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      const pts = entry.data.coords;
      const lat0 = pts[0][1];
      const kx = Math.cos((lat0 * Math.PI) / 180);
      let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
      for (const p of pts) {
        x0 = Math.min(x0, p[0] * kx); x1 = Math.max(x1, p[0] * kx);
        y0 = Math.min(y0, -p[1]); y1 = Math.max(y1, -p[1]);
      }
      const span = Math.max(x1 - x0, y1 - y0) || 1;
      const sc = (Math.min(w, h) - 16) / span;
      const ox = (w - (x1 - x0) * sc) / 2;
      const oy = (h - (y1 - y0) * sc) / 2;
      const P = (p: number[]) => [ox + (p[0] * kx - x0) * sc, oy + (-p[1] - y0) * sc];
      const d = entry.profile.dist;
      const e = entry.profile.ele;
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      ctx.lineWidth = 6;
      ctx.strokeStyle = 'rgba(5,12,16,0.6)';
      ctx.beginPath();
      pts.forEach((p, i) => (i ? ctx.lineTo(...(P(p) as [number, number])) : ctx.moveTo(...(P(p) as [number, number]))));
      ctx.stroke();
      ctx.lineWidth = 2.6;
      const stride = Math.max(1, Math.floor(pts.length / 300));
      for (let i = stride; i < pts.length; i += stride) {
        const a = i - stride;
        const g = ((e[i] - e[a]) / Math.max(d[i] - d[a], 1)) * 100;
        ctx.strokeStyle = gradeColor(g);
        ctx.beginPath();
        ctx.moveTo(...(P(pts[a]) as [number, number]));
        ctx.lineTo(...(P(pts[i]) as [number, number]));
        ctx.stroke();
      }
      const [sx, sy] = P(pts[0]);
      ctx.fillStyle = '#eef3f4';
      ctx.beginPath();
      ctx.arc(sx, sy, 4, 0, Math.PI * 2);
      ctx.fill();
      if (marker !== undefined) {
        let i = 1;
        while (i < d.length - 1 && d[i] < marker) i++;
        const t = Math.max(0, Math.min(1, (marker - d[i - 1]) / (d[i] - d[i - 1] || 1)));
        const [ax, ay] = P(pts[i - 1]);
        const [bx, by] = P(pts[i]);
        ctx.beginPath();
        ctx.arc(ax + t * (bx - ax), ay + t * (by - ay), 5, 0, Math.PI * 2);
        ctx.fillStyle = '#ffc93c';
        ctx.fill();
        ctx.strokeStyle = '#fff';
        ctx.lineWidth = 2;
        ctx.stroke();
      }
    },
    [entry, marker],
  );
  return <canvas ref={ref} className="route-shape" aria-hidden />;
}

export function RouteStatsLine({ entry }: { entry: RouteEntry }) {
  const s = useRouteStats(entry)!;
  return (
    <span className="r-stats">
      <span>
        <b>{km(s.length)}</b> km
      </span>
      <span>
        <b>{int(s.gain)}</b> hm
      </span>
      <span>
        <b>{s.avgGrade.toFixed(1)}</b> %
      </span>
    </span>
  );
}

/** Number input that lets you type freely: in-range values apply as you type, anything else
 * (empty, half-typed "2" for 250) waits and is clamped when you leave the field or press Enter. */
export function NumberInput({
  value, min, max, step = 1, onChange,
}: { value: number; min: number; max: number; step?: number; onChange: (v: number) => void }) {
  const [draft, setDraft] = useState<string | null>(null);
  const commit = (s: string) => {
    const v = Number(s);
    if (s.trim() !== '' && Number.isFinite(v)) onChange(Math.min(max, Math.max(min, v)));
    setDraft(null);
  };
  return (
    <input
      type="number"
      inputMode="decimal"
      value={draft ?? value}
      min={min}
      max={max}
      step={step}
      onChange={(e) => {
        const s = e.target.value;
        setDraft(s);
        const v = Number(s);
        if (s.trim() !== '' && v >= min && v <= max) onChange(v);
      }}
      onBlur={(e) => commit(e.target.value)}
      onKeyDown={(e) => e.key === 'Enter' && e.currentTarget.blur()}
    />
  );
}

export function NumberField({
  label, unit, value, min, max, step = 1, onChange,
}: { label: string; unit: string; value: number; min: number; max: number; step?: number; onChange: (v: number) => void }) {
  return (
    <label className="num-field">
      <span>{label}</span>
      <span className="num-input">
        <NumberInput value={value} min={min} max={max} step={step} onChange={onChange} />
        <i>{unit}</i>
      </span>
    </label>
  );
}

export function ColorField({ label, value, onChange }: { label: string; value: string; onChange: (v: string) => void }) {
  return (
    <label className="color-field">
      <input type="color" value={value} onChange={(e) => onChange(e.target.value)} />
      <span>{label}</span>
    </label>
  );
}

const ROWS = [
  { role: 'trainer', label: 'Smart trainer', pair: () => hub.pairTrainer() },
  { role: 'controller', label: 'Zwift Ride', pair: () => hub.pairController() },
  { role: 'hr', label: 'Heart rate', pair: () => hub.pairHeartRate() },
  { role: 'power', label: 'Power meter', pair: () => hub.pairPowerMeter() },
] as const;

/** Pairing controls, live values and shifting status. `riding`: only what helps on the bike. */
export function DevicesPanel({ riding = false }: { riding?: boolean }) {
  const { devices, connections, metrics, simulator, shifting, searching } = useHub();
  const [busy, setBusy] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [auto, setAuto] = useState(hub.autoConnect);
  const pair = async (kind: string, fn: () => Promise<void>) => {
    setBusy(kind);
    setErr(null);
    try {
      await fn();
    } catch (e) {
      const msg = (e as Error).message;
      if (!/cancel/i.test(msg)) setErr(msg);
    } finally {
      setBusy(null);
    }
  };
  // a Zwift Ride is two devices, one per side
  const ride = connections.controller.device;
  const otherSide = devices.find((d) => d.role === 'controller' && d.id !== ride?.id) ?? null;
  const row = (id: string, label: string, c: DeviceConnection, connect: () => Promise<void>, hint?: string) => (
    <li key={id} className={STATUS[c.state].dot}>
      <span className="dot" aria-hidden />
      <span className="d-label">{label}</span>
      <span className="d-name muted">
        {c.device && <span>{c.device.name}</span>}
        <span>
          {hint ?? STATUS[c.state].label}
          {c.state === 'connected' && (c.device?.battery !== undefined ? `, battery ${c.device.battery} %` : ', battery level not reported')}
        </span>
      </span>
      {c.device ? (
        <button className="link" aria-label={`Disconnect ${label}`} onClick={() => hub.disconnect(c.device!.id)}>
          Disconnect
        </button>
      ) : (
        <button
          className={`btn small ${id === 'trainer' ? '' : 'ghost'}`}
          aria-label={`Connect ${label}`}
          disabled={!hub.supported || !!busy}
          onClick={() => pair(id, connect)}
        >
          {busy === id ? 'Searching…' : 'Connect'}
        </button>
      )}
    </li>
  );
  return (
    <div className="devices-panel">
      {!hub.supported && (
        <p className="error">
          {host.ios ? "Bluetooth isn't available. Allow it for Serpentine in Settings, then open the app again." : 'Bluetooth needs Chrome or Edge on a desktop. The keyboard simulator still works.'}
        </p>
      )}
      {hub.supported && !hub.remembers && (
        // Chrome only hands back devices from an earlier session behind this flag; without it every reload forgets them
        <p className="error">
          Chrome forgets paired devices on every restart or reload. To keep them: open{' '}
          <code className="copy" onClick={(e) => void navigator.clipboard?.writeText(e.currentTarget.textContent ?? '')} title="Click to copy">
            chrome://flags/#enable-web-bluetooth-new-permissions-backend
          </code>{' '}
          in the address bar, set it to Enabled, relaunch Chrome and connect each device once more.
        </p>
      )}
      <ul className="device-rows">
        {ROWS.flatMap((r) => [
          row(r.role, r.label, connections[r.role], r.pair),
          r.role === 'controller' &&
            ride &&
            row(
              'side2',
              'Its other side',
              { device: otherSide, state: otherSide ? stateOf(otherSide) : 'disconnected' },
              () => hub.pairController(),
              otherSide ? undefined : 'Only if one side does nothing',
            ),
        ])}
      </ul>
      {searching.length > 0 && (
        <p className="muted small">Looking for your saved devices: pedal to wake the trainer, press a button on the Zwift Ride.</p>
      )}
      {!searching.length && auto && hub.missing.length > 0 && (
        <p>
          <button className="link" onClick={() => void hub.reconnectKnown()}>
            Look for my saved devices again
          </button>
        </p>
      )}
      {connections.trainer.state === 'connected' && connections.trainer.device?.capabilities.includes('control') && (
        <p className="muted small">
          {shifting === 'native'
            ? 'Virtual shifting runs natively on the trainer, like in Zwift.'
            : shifting === 'ftms'
              ? 'Virtual shifting is emulated through the gradient. Reconnect once if this is a KICKR Core Zwift One or Zwift Hub.'
              : 'Virtual shifting is off.'}
        </p>
      )}
      {!riding && (
        <>
          <label className="toggle">
            <input type="checkbox" checked={simulator} onChange={(e) => hub.setSimulator(e.target.checked)} />
            <span>{host.ios ? 'Simulator: try a ride without a trainer' : 'Keyboard simulator, ↑ ↓ change watts'}</span>
          </label>
          <label className="toggle">
            <input
              type="checkbox"
              checked={auto}
              onChange={(e) => {
                hub.setAutoConnect(e.target.checked);
                setAuto(e.target.checked);
              }}
            />
            <span>Reconnect saved devices when the app opens</span>
          </label>
        </>
      )}
      {(metrics.power !== undefined || metrics.heartRate !== undefined) && (
        <p className="live">
          {metrics.power !== undefined && <span>{Math.round(metrics.power)} W</span>}
          {metrics.cadence !== undefined && <span>{Math.round(metrics.cadence)} rpm</span>}
          {metrics.heartRate !== undefined && <span>{Math.round(metrics.heartRate)} bpm</span>}
        </p>
      )}
      {err && <p className="error">{err}</p>}
    </div>
  );
}
