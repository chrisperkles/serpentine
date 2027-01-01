import { useEffect, useRef, useState } from 'react';
import type { Engine } from '../engine/Engine.ts';
import { loadModel } from '../engine/Landmarks.ts';
import { benchmark } from '../engine/graphicsTest.ts';
import { buildRoute } from '../geo/route.ts';
import type { AppSettings } from '../sim/storage.ts';

const START = 12170; // Oxford Circus
const SPEED = 10;

async function run(engine: Engine, settings: AppSettings, status: (text: string) => void, signal: AbortSignal) {
  const response = await fetch('/routes/london.json', { signal });
  if (!response.ok) throw new Error('London unavailable');
  const route = await buildRoute(await response.json());
  signal.throwIfAborted();
  // Normal rides can fall back to simpler cyclists. The test needs the full model.
  await loadModel('rider.glb');
  signal.throwIfAborted();
  engine.setQuality('high');
  engine.setTime('morning');
  engine.setCameraMode('chase');
  engine.riderS = START;
  engine.riderDir = 1;
  engine.ghostS = null;
  engine.paused = false;
  const { kit, accent, bike } = settings;
  await engine.loadWorld(route, { kit, accent, bike }, p => status(p.detail ?? p.stage), 4.2, { benchmark: signal });
  signal.throwIfAborted();

  return benchmark(async (preset, target) => {
    signal.throwIfAborted();
    engine.setFrameCap(target);
    const label = `${preset.name} at ${target} fps`;
    status('Preparing ' + label);
    engine.setFastFxaa(preset.fastFxaa);
    engine.setQuality(preset.quality);
    engine.riderS = START;
    engine.setCameraMode('chase');
    engine.riderSpeed = SPEED;
    engine.riderCadence = 85;
    const intervals: number[] = [];
    await new Promise<void>((resolve, reject) => {
      const deadline = performance.now() + 20000;
      let readySince = 0;
      let start = 0;
      let last = 0;
      engine.setOnFrame(() => {
        // The ride clock clips long frames. Keep the full gap when scoring a stall.
        const now = performance.now();
        if (!start) {
          if (now > deadline) return reject(new Error('Scenery took too long to load.'));
          if (!engine.sceneryReady) {
            readySince = 0;
            return;
          }
          if (!engine.groundVisible) return reject(new Error('Missing ground at the start'));
          readySince ||= now;
          if (now - readySince < 1500) return;
          status('Testing ' + label);
          start = last = now;
          return;
        }
        if (!engine.groundVisible) return reject(new Error('Missing ground during the test'));
        intervals.push(now - last);
        last = now;
        engine.riderS = START + SPEED * (now - start) / 1000;
        if (now - start >= 5000) {
          resolve();
        }
      });
    });
    signal.throwIfAborted();
    return intervals;
  });
}

export function GraphicsTest({ engine, settings, onTesting, onSettings, onClose }: {
  engine: Engine;
  settings: AppSettings;
  onTesting: (running: boolean) => void;
  onSettings: (settings: AppSettings) => void;
  onClose: () => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const active = useRef<AbortController | null>(null);
  const [status, setStatus] = useState('');
  const [error, setError] = useState('');
  const [report, setReport] = useState<Awaited<ReturnType<typeof benchmark>> | null>(null);
  useEffect(() => {
    const el = dialog.current!;
    el.showModal();
    return () => {
      active.current?.abort();
      el.close();
    };
  }, []);

  const start = async () => {
    const canvas = engine.renderer.domElement;
    const lostMessage = 'The graphics stopped working. Try again once they recover, or restart the app.';
    if (engine.renderer.getContext().isContextLost()) {
      setError(lostMessage);
      return;
    }
    const controller = new AbortController();
    active.current = controller;
    const interrupt = () => controller.abort('interrupted');
    const lost = () => controller.abort('lost');
    canvas.addEventListener('webglcontextlost', lost);
    window.addEventListener('resize', interrupt);
    document.addEventListener('visibilitychange', interrupt);
    setError('');
    setStatus('Loading London');
    onTesting(true);
    try {
      // Route data can still be downloading when the rider stops. The loader checks
      // the signal before touching the engine again.
      const { signal } = controller;
      const stopped = new Promise<never>((_, reject) => {
        signal.addEventListener('abort', () => reject(signal.reason), { once: true });
      });
      const test = run(engine, settings, text => { if (!signal.aborted) setStatus(text); }, signal);
      const result = await Promise.race([test, stopped]);
      if (engine.renderer.getContext().isContextLost()) setError(lostMessage);
      else setReport(result);
    } catch {
      if (controller.signal.reason === 'interrupted') setError('Keep this window visible and the same size during the test.');
      else if (controller.signal.reason === 'lost') setError(lostMessage);
      else if (controller.signal.aborted) onClose();
      else setError('London couldn’t load. Check your connection and try again.');
    } finally {
      canvas.removeEventListener('webglcontextlost', lost);
      window.removeEventListener('resize', interrupt);
      document.removeEventListener('visibilitychange', interrupt);
      engine.setOnFrame(undefined);
      engine.paused = true;
      engine.unloadWorld();
      engine.riderSpeed = engine.riderCadence = engine.riderS = 0;
      active.current = null;
      onTesting(false);
      setStatus('');
    }
  };
  const close = () => {
    if (active.current) {
      setStatus('Stopping…');
      active.current.abort();
    } else onClose();
  };
  const choice = report?.best;
  const apply = () => {
    if (!choice) return;
    const { quality, fastFxaa } = choice;
    onSettings({ ...settings, quality, frameRate: choice.frameRate, fastFxaa: quality === 'low' ? fastFxaa : settings.fastFxaa });
    onClose();
  };

  return (
    <dialog ref={dialog} className={'graphics-test' + (status ? ' running' : '')} aria-label="Graphics test"
      onCancel={e => { e.preventDefault(); close(); }}>
      {status ? (
        <strong role="status">{status}</strong>
      ) : choice ? (
        <>
          <h2>{choice.steady
            ? `We recommend ${choice.name} at ${choice.frameRate} fps`
            : `${choice.name} ran best at ${choice.fps.toFixed(1)} fps`}</h2>
          {!choice.steady && <p>No preset held a steady 30 fps. You can apply {choice.name} with a {choice.frameRate} fps limit or try a smaller window.</p>}
          <p className="muted small">Average frame rate and percentage of late frames with each limit</p>
          {report.results.map(r => (
            <div key={r.name + r.frameRate}>{r.name} ({r.frameRate} limit) · {r.fps.toFixed(1)} fps · {Math.round(100 * r.late)}% late</div>
          ))}
          <br />
          <button className="btn small" onClick={apply}>Apply settings</button>
        </>
      ) : (
        <>
          <h2>Find smooth graphics settings</h2>
          <p>Try a short ride through London at this window size. No trainer needed. We won’t save a ride or change your settings unless you apply the result.</p>
          <p className="muted small">Plug in for best results. Battery saver pauses during the test. You can run it again in Settings → World.</p>
          {error && <p role="alert">{error}</p>}
          <button className="btn small" onClick={start}>Run test</button>
        </>
      )}
      <button className="btn ghost small" onClick={close}>{status ? 'Stop' : choice ? 'Keep my settings' : 'Skip'}</button>
    </dialog>
  );
}
