import { useMemo } from 'react';
import type { Route } from '../geo/route.ts';
import { fallbackBlurb, ROUTE_BLURBS } from '../geo/routeBlurbs.ts';
import { findSegments } from '../sim/segments.ts';
import { int, km } from './format.ts';

/** The steepest stretch of the route that is at least `span` m long, in percent. */
function steepest(route: Route, span: number): number {
  const w = Math.max(1, Math.round(span / route.step));
  let best = 0;
  for (let i = 0; i + w < route.n; i++) best = Math.max(best, ((route.ele[i + w] - route.ele[i]) / (w * route.step)) * 100);
  return best;
}

/** What the rider is about to ride: place, distance, height, hills and a sentence about the road. Shown before the start. */
export function RideIntro({ route }: { route: Route }) {
  const facts = useMemo(() => {
    const up = findSegments(route).filter((g) => g.kind === 'hill' || g.kind === 'climb');
    const back = route.loop || route.category === 'climb' ? [] : findSegments(route, -1).filter((g) => g.kind === 'hill');
    return { up, back, steep: steepest(route, 200) };
  }, [route]);
  const hills = facts.up.length;
  const hillText =
    route.category === 'climb' ? 'one long climb' : hills ? `${hills} ${hills === 1 ? 'hill' : 'hills'}` : 'no real hills';
  const backText = facts.back.length ? `, ${facts.back.length} on the way back` : '';
  const blurb = ROUTE_BLURBS[route.id] ?? fallbackBlurb(route.category, route.loop);
  const where = route.region ?? '';
  return (
    <div className="ride-intro" role="note">
      <p className="ri-where">{where}</p>
      <p className="ri-blurb">{blurb}</p>
      <dl className="ri-facts">
        <div>
          <dt>{route.loop ? 'Lap' : 'Distance'}</dt>
          <dd>{km(route.length, 1)} km</dd>
        </div>
        <div>
          <dt>Climbing</dt>
          <dd>{int(route.gain)} m</dd>
        </div>
        <div>
          <dt>Elevation</dt>
          <dd>
            {int(route.minEle)}–{int(route.maxEle)} m
          </dd>
        </div>
        <div>
          <dt>Hills</dt>
          <dd>
            {hillText}
            {backText}
          </dd>
        </div>
        <div>
          <dt>Steepest</dt>
          <dd>{facts.steep.toFixed(0)} %</dd>
        </div>
        {!route.loop && (
          <div>
            <dt>Ride</dt>
            <dd>out and back</dd>
          </div>
        )}
      </dl>
    </div>
  );
}
