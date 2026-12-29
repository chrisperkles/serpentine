import { useEffect, useLayoutEffect, useRef, useState } from 'react';

/** Six stops on the Ride page. `at`: what to point at, the first of these that is on screen. */
const STOPS = [
  {
    at: ['.route-rows', '.routes-pane'],
    title: 'Pick a road',
    text: 'Real climbs, city loops and flat rides. The strip shows how steep it gets. You can also import a GPX file or draw your own route.',
  },
  {
    at: ['.how'],
    title: 'Choose how you ride',
    text: 'Free ride follows the road. A workout tells you what to push. Or let the trainer hold one power for you.',
  },
  {
    at: ['.start-bar .together'],
    title: 'Ride with friends',
    text: 'Start a group ride or a race and send your friends the code. Everyone sets off on the same countdown.',
  },
  {
    at: ['.tabs button:nth-child(2)'],
    title: 'Get stronger',
    text: 'Train has workouts, plans over several weeks and a ramp test that finds your FTP.',
  },
  {
    at: ['.tabs button:nth-child(3)'],
    title: 'Look back',
    text: 'Every ride is saved under History, with a .fit file you can upload to Strava.',
  },
  {
    at: ['.dev-chips', '.start-bar .ready'],
    title: 'Connect your trainer',
    text: 'Pedal a little to wake it up, and close other training apps first. No trainer yet? The simulator lets you look around.',
  },
] as const;

const GAP = 14;
const PAD = 6;

const target = (at: readonly string[]) => {
  for (const sel of at) {
    const el = document.querySelector(sel);
    if (el && el.getClientRects().length) return el;
  }
  return null;
};

/** The guide for a first-time rider. `onDone(true)` when they want to connect their devices next. */
export function Tour({ onDone }: { onDone: (connect: boolean) => void }) {
  const [i, setI] = useState(0);
  const [hole, setHole] = useState<{ x: number; y: number; w: number; h: number } | null>(null);
  const [top, setTop] = useState<number | null>(null);
  const [left, setLeft] = useState(16);
  const card = useRef<HTMLDivElement>(null);
  const next = useRef<HTMLButtonElement>(null);
  const stop = STOPS[i];
  const last = i === STOPS.length - 1;

  useLayoutEffect(() => {
    target(stop.at)?.scrollIntoView({ block: 'center' });
    const place = () => {
      const c = card.current?.getBoundingClientRect();
      if (!c) return;
      const r = target(stop.at)?.getBoundingClientRect();
      const W = window.innerWidth, H = window.innerHeight;
      if (!r) {
        setHole(null);
        setTop((H - c.height) / 2);
        setLeft((W - c.width) / 2);
        return;
      }
      // only what is on screen: the list of roads is longer than the window
      const x = Math.max(4, r.left - PAD), y = Math.max(4, r.top - PAD);
      const w = Math.min(W - 4, r.right + PAD) - x, h = Math.min(H - 4, r.bottom + PAD) - y;
      setHole({ x, y, w, h });
      const fits = (t: number) => t >= 12 && t + c.height <= H - 12;
      const beside = x + w + GAP + c.width <= W - 12;
      const below = y + h + GAP, above = y - GAP - c.height;
      // under it, over it, next to it, or else over its lower end
      setTop(fits(below) ? below : fits(above) ? above : beside ? Math.max(12, Math.min(H - c.height - 12, y)) : H - c.height - 12);
      const l = !fits(below) && !fits(above) && beside ? x + w + GAP : x;
      setLeft(Math.max(12, Math.min(W - c.width - 12, l)));
    };
    place();
    // lists and previews still loading move things; a scroll or a turned phone does too
    const again = setInterval(place, 300);
    window.addEventListener('resize', place);
    window.addEventListener('scroll', place, true);
    next.current?.focus({ preventScroll: true });
    return () => {
      clearInterval(again);
      window.removeEventListener('resize', place);
      window.removeEventListener('scroll', place, true);
    };
  }, [stop]);

  useEffect(() => {
    const k = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onDone(false);
      else if (e.key === 'ArrowRight' && i < STOPS.length - 1) setI(i + 1);
      else if (e.key === 'ArrowLeft' && i > 0) setI(i - 1);
      // the rest of the page is only to look at
      else if (e.key === 'Tab') {
        const all = [...(card.current?.querySelectorAll('button') ?? [])];
        const at = all.indexOf(document.activeElement as HTMLButtonElement);
        all[(at + (e.shiftKey ? all.length - 1 : 1)) % all.length]?.focus();
      } else return;
      e.preventDefault();
    };
    window.addEventListener('keydown', k);
    return () => window.removeEventListener('keydown', k);
  }, [i, onDone]);

  return (
    <div className="tour">
      {hole ? <div className="tour-hole" style={{ left: hole.x, top: hole.y, width: hole.w, height: hole.h }} /> : <div className="tour-shade" />}
      <div
        ref={card}
        className="tour-card"
        role="dialog"
        aria-modal="true"
        aria-labelledby="tour-title"
        aria-describedby="tour-text"
        style={{ top: top ?? 0, left, visibility: top === null ? 'hidden' : undefined }}
      >
        <p className="muted small">
          {i + 1} of {STOPS.length}
        </p>
        <h2 id="tour-title">{stop.title}</h2>
        <p id="tour-text">{stop.text}</p>
        <div className="row">
          <button className="link" onClick={() => onDone(false)}>
            {last ? 'Later' : 'Skip'}
          </button>
          <span className="tour-gap" />
          {i > 0 && (
            <button className="btn ghost small" onClick={() => setI(i - 1)}>
              Back
            </button>
          )}
          <button ref={next} className="btn small" onClick={() => (last ? onDone(true) : setI(i + 1))}>
            {last ? 'Connect devices' : 'Next'}
          </button>
        </div>
      </div>
    </div>
  );
}
