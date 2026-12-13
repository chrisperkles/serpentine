import { useEffect, useRef, useState } from 'react';
import { km } from '../format.ts';
import { useCanvas } from '../hooks.ts';
import { drawProfile } from '../profile.ts';
import timing from './flyoverTiming.json';
import shots from './roadShots.json';
import { RouteShape, type RouteEntry } from './shared.tsx';

type View = 'road' | 'full';
function asset(id: string, view: View) {
  return '/previews/' + (view === 'road' ? 'road/' : '') + id;
}

export function RoutePreview({ entry }: { entry: RouteEntry }) {
  const [open, setOpen] = useState(false);
  const [missing, setMissing] = useState(false);
  const { id, name } = entry.data;
  if (entry.custom || missing) return null;
  const initial: View = Object.hasOwn(shots, id) ? 'road' : 'full';
  const poster = asset(id, initial) + '.jpg';
  return (
    <>
      <button
        type="button"
        className="preview-tile"
        aria-label={'Preview ' + name}
        aria-haspopup="dialog"
        onClick={() => setOpen(true)}
      >
        <img src={poster} alt="" onError={() => setMissing(true)} />
        <span>
          <svg width="32" height="32" viewBox="0 0 32 32" aria-hidden="true">
            <circle cx="16" cy="16" r="16" fill="var(--signal)" />
            <path d="M13 9.5 23 16 13 22.5Z" fill="var(--ink)" />
          </svg>
          Preview
          <small>0:{String(timing.seconds).padStart(2, '0')}</small>
        </span>
      </button>
      {open && <PreviewPlayer entry={entry} initial={initial} dismiss={() => setOpen(false)} />}
    </>
  );
}

function PreviewPlayer({ entry, initial, dismiss }: { entry: RouteEntry; initial: View; dismiss: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [view, setView] = useState(initial);
  const { name, region } = entry.data;
  useEffect(() => {
    dialog.current?.showModal();
  }, []);

  return (
    <dialog
      className="preview-dialog"
      ref={dialog}
      aria-label={'Preview ' + name}
      onClose={dismiss}
      onClick={(e) => {
        if (e.target === e.currentTarget) e.currentTarget.close();
      }}
    >
      <div>
        <header>
          <h2>{name}</h2>
          <span>{region}</span>
          {initial === 'road' && (
            <div className="segmented preview-switch" role="group" aria-label="Camera view">
              {(['road', 'full'] as const).map((mode) => (
                <button
                  key={mode}
                  type="button"
                  className={view === mode ? 'on' : ''}
                  aria-pressed={view === mode}
                  onClick={() => setView(mode)}
                >
                  {mode === 'road' ? 'Road flyover' : 'Full route'}
                </button>
              ))}
            </div>
          )}
          <button
            className="preview-close"
            type="button"
            aria-label="Close preview"
            onClick={() => dialog.current?.close()}
          >
            ×
          </button>
        </header>
        <PreviewClip key={view} entry={entry} view={view} />
      </div>
    </dialog>
  );
}

function PreviewClip({ entry, view }: { entry: RouteEntry; view: View }) {
  const [src, setSrc] = useState<string>();
  const [failed, setFailed] = useState(false);
  const [time, setTime] = useState(0);
  const { id, name } = entry.data;
  const path = asset(id, view);
  const shot = view === 'road' ? shots[id as keyof typeof shots] : undefined;
  const video = useRef<HTMLVideoElement>(null);
  const { dist } = entry.profile;
  const length = dist[dist.length - 1];
  const fraction = (time / timing.seconds - timing.start) / (timing.finish - timing.start);
  const marker = shot ? shot.start + time * shot.speed : length * Math.min(1, Math.max(0, fraction));
  const profile = useCanvas(
    (c) => drawProfile(c, entry.profile, { marker: failed ? undefined : marker, bins: 70, minSpan: 120 }),
    [entry, marker, failed],
  );

  // Keep the profile aligned with the route trace while playing, looping or seeking.
  useEffect(() => {
    const player = video.current;
    if (!player || !src || failed) return;
    let frame: number;
    const update: VideoFrameRequestCallback = (_, metadata) => {
      setTime(metadata.mediaTime);
      frame = player.requestVideoFrameCallback(update);
    };
    frame = player.requestVideoFrameCallback(update);
    return () => player.cancelVideoFrameCallback(frame);
  }, [src, failed]);

  useEffect(() => {
    // Load only on demand. A local blob also supports seeking on the desktop server without HTTP range requests.
    const controller = new AbortController();
    const { signal } = controller;
    let url: string | undefined;
    async function load() {
      const response = await fetch(path + '.webm', { signal });
      if (!response.ok) throw Error('Preview unavailable');
      const data = await response.blob();
      if (signal.aborted) return;
      url = URL.createObjectURL(data.slice(0, data.size, 'video/webm'));
      setSrc(url);
    }
    load().catch(() => {
      if (!signal.aborted) setFailed(true);
    });
    return () => {
      controller.abort();
      if (url) URL.revokeObjectURL(url);
    };
  }, [path]);

  return (
    <>
      {failed ? (
        <img src={path + '.jpg'} alt={name} />
      ) : (
        <video
          aria-label={name + (shot ? ' road flyover' : ' full route')}
          src={src}
          poster={path + '.jpg'}
          playsInline
          autoPlay
          muted
          loop
          controls
          ref={video}
          onSeeked={(e) => setTime(e.currentTarget.currentTime)}
          onError={() => setFailed(true)}
        />
      )}
      <footer>
        {shot && !failed && <RouteShape entry={entry} marker={marker} />}
        {failed ? (
          <span role="status">Video unavailable</span>
        ) : (
          <span>
            {km(marker, shot ? 2 : 1)} / {km(length)} km
          </span>
        )}
        <canvas ref={profile} aria-hidden="true" />
      </footer>
    </>
  );
}
