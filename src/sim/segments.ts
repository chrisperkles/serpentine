// Auto-detected timed segments on a route: the full climb, its steepest kilometre,
// and on rolling/flat routes the notable hills and a sprint straight.

import type { Route } from '../geo/route.ts';
import type { StravaSegment } from './strava.ts';

export interface Segment {
  id: string;
  name: string;
  start: number; // m
  end: number; // m
  kind: 'climb' | 'steep' | 'hill' | 'sprint' | 'strava';
  avgGrade: number;
  /**
   * Which way it is ridden. `start` and `end` are always metres along the route with start < end; a segment ridden on
   * the way back (-1) begins at `end` and finishes at `start`. Absent means 1.
   */
  dir?: 1 | -1;
  /** Strava segments: record times in seconds, from the official API. */
  strava?: { id: number; kom: number | null; qom: number | null; pr: number | null };
}

/** Timed segments from Strava (preset routes), ready to merge into a ride's segment list. */
export function stravaToSegments(list: StravaSegment[]): Segment[] {
  return list.map((g) => ({
    id: `strava-${g.id}`,
    name: g.name,
    start: g.startS,
    end: g.endS,
    kind: 'strava',
    avgGrade: g.averageGrade,
    strava: { id: g.id, kom: g.kom, qom: g.qom, pr: g.prSeconds },
  }));
}

function avgGrade(r: Route, a: number, b: number): number {
  const i = Math.round(a / r.step);
  const j = Math.min(r.n - 1, Math.round(b / r.step));
  return ((r.ele[j] - r.ele[i]) / Math.max(b - a, 1)) * 100;
}

/**
 * The hills of the ride back, which are the descents of the ride out: climbs of the reversed profile, in
 * the route's own distances. Only on routes that turn round (rolling and flat ones); a climb comes back down.
 */
function findBack(r: Route): Segment[] {
  const out = findBackHills(r);
  // the sprint straight is ridden both ways: the same stretch, flipped
  const sprint = findSegments(r, 1).find((g) => g.kind === 'sprint');
  const top = r.length - (r.turnEnd?.rejoin ?? 0) - 12;
  if (sprint && sprint.end <= top && !r.loop && r.category !== 'climb' && r.category !== 'city') {
    out.push({ ...sprint, id: 'sprint-back', avgGrade: -sprint.avgGrade, dir: -1 });
  }
  return out.sort((x, y) => y.start - x.start);
}

function findBackHills(r: Route): Segment[] {
  if (r.loop || r.category === 'climb' || r.category === 'city') return [];
  const L = r.length;
  // the rider joins the road again `rejoin` m before the end: nothing can start in the turnaround
  const top = L - (r.turnEnd?.rejoin ?? 0) - 12;
  const out: Segment[] = [];
  const add = (id: string, name: string, foot: number, summit: number) => {
    const to = Math.min(foot, top);
    if (to - summit < 300) return;
    out.push({ id, name, start: summit, end: to, kind: 'hill', avgGrade: ((r.ele[Math.round(summit / r.step)] - r.ele[Math.round(to / r.step)]) / (to - summit)) * 100, dir: -1 });
  };
  // the same window growing as the way out, over the profile read from the far end
  const step = r.step;
  const grade = (i: number) => -r.grade[r.n - 1 - i];
  let i = 0, n = 0;
  while (i < r.n - 1 && n < 3) {
    if (grade(i) < 2.5) {
      i++;
      continue;
    }
    let j = i, dips = 0;
    while (j < r.n - 1 && (grade(j) > 1 || (dips += step) < 80)) {
      if (grade(j) > 1) dips = 0;
      j++;
    }
    const foot = L - i * step, summit = L - j * step;
    const g = ((r.ele[r.n - 1 - j] - r.ele[r.n - 1 - i]) / Math.max(foot - summit, 1)) * 100;
    if (foot - summit >= 500 && g >= 3) {
      n++;
      add(`hill-back-${n}`, `Hill at km ${(summit / 1000).toFixed(1)}`, foot, summit);
    }
    i = j + 1;
  }
  return out.sort((x, y) => y.start - x.start);
}

/** The timed segments of the ride out (dir 1) or of the ride back (dir -1: only the hills; the way back has no climb record). */
export function findSegments(r: Route, dir: 1 | -1 = 1): Segment[] {
  if (dir === -1) return findBack(r);
  const out: Segment[] = [];
  const L = r.length;
  if (r.category === 'climb') {
    // after a lead-in the climb starts where it joins, a little further up: its own record
    const a0 = r.leadIn;
    const id = a0 > 0 ? 'climb' : 'full';
    out.push({ id, name: `${r.name} climb`, start: a0, end: L, kind: 'climb', avgGrade: avgGrade(r, a0, L) });
    if (L - a0 > 2500) {
      let best = a0;
      let bestG = -Infinity;
      for (let a = a0; a + 1000 <= L; a += 50) {
        const g = avgGrade(r, a, a + 1000);
        if (g > bestG) {
          bestG = g;
          best = a;
        }
      }
      out.push({ id: 'steep-km', name: 'Steepest kilometre', start: best, end: best + 1000, kind: 'steep', avgGrade: bestG });
    }
    return out;
  }
  const step = r.step;
  // hills: grow windows while the smoothed grade stays uphill
  let i = 0;
  let hills = 0;
  while (i < r.n - 1 && hills < 3) {
    if (r.grade[i] < 2.5) {
      i++;
      continue;
    }
    let j = i;
    let dips = 0;
    while (j < r.n - 1 && (r.grade[j] > 1 || (dips += step) < 80)) {
      if (r.grade[j] > 1) dips = 0;
      j++;
    }
    const a = i * step;
    const b = j * step;
    const g = avgGrade(r, a, b);
    if (b - a >= 500 && g >= 3) {
      hills++;
      out.push({ id: `hill-${hills}`, name: `Hill at km ${(a / 1000).toFixed(1)}`, start: a, end: b, kind: 'hill', avgGrade: g });
    }
    i = j + 1;
  }
  // sprint: the flattest straight 400 m in the second half
  let bestA = -1;
  let bestScore = Infinity;
  for (let a = L * 0.45; a + 400 <= L - 50; a += 20) {
    const ia = Math.round(a / step);
    const ib = Math.round((a + 400) / step);
    let score = 0;
    for (let k = ia; k <= ib; k++) score += Math.abs(r.grade[k]) + (r.radius[k] < 150 ? 4 : 0);
    if (score < bestScore) {
      bestScore = score;
      bestA = a;
    }
  }
  if (bestA >= 0 && bestScore / (400 / step) < 2.5) {
    out.push({ id: 'sprint', name: 'Sprint', start: bestA, end: bestA + 400, kind: 'sprint', avgGrade: avgGrade(r, bestA, bestA + 400) });
  }
  return out.sort((x, y) => x.start - y.start);
}

export interface SegmentEffort {
  id: string;
  time: number;
  power: number;
}
