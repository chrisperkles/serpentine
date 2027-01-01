import { useEffect, useState } from 'react';
import { clearTileCache, tileCacheStats } from '../../geo/tileCache.ts';
import { activeProfile, MAIN, removeProfile, switchProfile } from '../../sim/profiles.ts';
import { openRidesFolder, type AppSettings } from '../../sim/storage.ts';
import { takeTrace } from '../../devices/btrace.ts';
import { download } from '../download.ts';
import { AccountCard } from './AccountCard.tsx';
import { ReportProblem } from '../ReportProblem.tsx';
import { DrivetrainSection } from './DrivetrainSection.tsx';
import { ColorField, DevicesPanel, NumberField } from './shared.tsx';
import { StravaCard } from './StravaCard.tsx';
import { sync } from '../../sync/service.ts';
import { syncIsOn } from '../../sync/signal.ts';
import { desktop } from '../../native/desktop.ts';
import { host } from '../../native/host.ts';
import { version } from '../../../package.json';

const SOUND = [
  ['volume', 'Volume', ''],
  ['soundBike', 'Bike', 'Chain, tyres, freewheel, gears and the wind of your own speed.'],
  ['soundWorld', 'World', 'Birds, bells, water, weather and traffic.'],
  ['soundSignals', 'Signals', 'Chimes for summits, segments and laps, and the battery warning.'],
] as const satisfies readonly (readonly [keyof AppSettings, string, string])[];

export function SettingsTab({
  settings,
  set,
  onGuide,
  onNews,
}: {
  settings: AppSettings;
  set: <K extends keyof AppSettings>(k: K, v: AppSettings[K]) => void;
  onGuide: () => void;
  onNews: () => void;
}) {
  const [reporting, setReporting] = useState(false);
  const [checking, setChecking] = useState(false);
  const [copied, setCopied] = useState<boolean | null>(null);
  const app = desktop();
  const [tiles, setTiles] = useState<number | null>(null);
  useEffect(() => {
    void tileCacheStats().then((s) => setTiles(s.entries)).catch(() => setTiles(null));
  }, []);
  return (
    <div className="settings-tab">
      <section>
        <h2>Rider</h2>
        <label className="text-field">
          <span>Name</span>
          <input value={settings.name} onChange={(e) => set('name', e.target.value)} />
        </label>
        <div className="fields">
          <NumberField label="FTP" unit="W" value={settings.ftp} min={80} max={500} onChange={(v) => set('ftp', v)} />
          <NumberField label="Weight" unit="kg" value={settings.weight} min={35} max={150} onChange={(v) => set('weight', v)} />
          <NumberField label="Bike" unit="kg" value={settings.bikeWeight} min={5} max={20} step={0.5} onChange={(v) => set('bikeWeight', v)} />
        </div>
        <div className="kit">
          <ColorField label="Jersey" value={settings.kit} onChange={(v) => set('kit', v)} />
          <ColorField label="Stripe" value={settings.accent} onChange={(v) => set('accent', v)} />
          <ColorField label="Frame" value={settings.bike} onChange={(v) => set('bike', v)} />
        </div>
        {activeProfile() !== MAIN && (
          <button
            className="btn ghost small remove-rider"
            onClick={() => {
              const text = syncIsOn()
                ? `Remove ${settings.name} as a rider on all your devices? Their rides and plan are deleted from your account. The recordings on your devices stay.`
                : `Remove ${settings.name} as a rider? Their rides stay in the rides folder.`;
              if (!confirm(text)) return;
              sync.riderRemoved(activeProfile());
              removeProfile(activeProfile());
              switchProfile(MAIN);
            }}
          >
            Remove rider {settings.name}
          </button>
        )}
      </section>

      <AccountCard />

      <section>
        <h2>Trainer</h2>
        <label className="slider">
          <span>
            Gradient difficulty <b>{Math.round(settings.difficulty * 100)} %</b>
          </span>
          <input type="range" min={0} max={100} value={Math.round(settings.difficulty * 100)} onChange={(e) => set('difficulty', Number(e.target.value) / 100)} />
          <small>100 % feels every percent of the real road. Zwift ships at 50 %.</small>
        </label>
        <label className="toggle">
          <input type="checkbox" checked={settings.gears} onChange={(e) => set('gears', e.target.checked)} />
          <span>{host.ios ? 'Virtual gears on the shifters or the on-screen buttons' : 'Virtual gears on the shifters or the [ and ] keys'}</span>
        </label>
        <label className="toggle">
          <input type="checkbox" checked={settings.erg} onChange={(e) => set('erg', e.target.checked)} />
          <span>Start workouts in ERG mode</span>
        </label>
      </section>

      <DrivetrainSection settings={settings} set={set} />

      {/* Strava goes through the local server, which iOS doesn't have */}
      {!host.ios && <StravaCard />}

      <section className="settings-devices">
        <h2>Devices</h2>
        <DevicesPanel />
      </section>

      <section>
        <h2>World</h2>
        <div className="segmented" role="radiogroup" aria-label="Graphics quality">
          {(['low', 'medium', 'high'] as const).map((q) => (
            <button key={q} role="radio" aria-checked={settings.quality === q} className={settings.quality === q ? 'on' : ''} onClick={() => set('quality', q)}>
              {q === 'low' ? 'Fast' : q === 'medium' ? 'Balanced' : 'Beautiful'}
            </button>
          ))}
        </div>
        <p className="muted small">
          {host.ios
            ? 'Fast is made for iPad and iPhone. The other two need much more memory, and iOS may close the ride. A change counts from the next ride.'
            : 'Resolution adapts on the fly to hold the frame rate either way.'}
        </p>
        {!host.ios && settings.quality === 'low' && (
          <>
            <div className="segmented" role="radiogroup" aria-label="Edge smoothing">
              <button role="radio" aria-checked={!settings.fastFxaa} className={!settings.fastFxaa ? 'on' : ''} onClick={() => set('fastFxaa', false)}>
                4× MSAA (default)
              </button>
              <button role="radio" aria-checked={settings.fastFxaa} className={settings.fastFxaa ? 'on' : ''} onClick={() => set('fastFxaa', true)}>
                FXAA
              </button>
            </div>
            <p className="muted small">Both smooth edges. FXAA can raise the frame rate, but fine details like spokes and leaves may look softer or flicker.</p>
          </>
        )}
        <div className="segmented" role="radiogroup" aria-label="Frame rate">
          {([30, 60, 120] as const).map((f) => (
            <button key={f} role="radio" aria-checked={settings.frameRate === f} className={settings.frameRate === f ? 'on' : ''} onClick={() => set('frameRate', f)}>
              {f} fps
            </button>
          ))}
        </div>
        <p className="muted small">120 fps is only smoother on a ProMotion display and takes about twice the power of 60.</p>
        {/* WebKit tells nothing about the battery */}
        {!host.ios && (
          <label className="toggle">
            <input type="checkbox" checked={settings.batterySaver} onChange={(e) => set('batterySaver', e.target.checked)} />
            <span>Save battery when the laptop is unplugged (30 fps, Balanced graphics)</span>
          </label>
        )}
      </section>

      <section>
        <h2>Sound</h2>
        {SOUND.map(([key, label, note]) => (
          <label key={key} className="slider">
            <span>
              {label} <b>{Math.round(settings[key] * 100)} %</b>
            </span>
            <input type="range" min={0} max={100} value={Math.round(settings[key] * 100)} onChange={(e) => set(key, Number(e.target.value) / 100)} />
            {note && <small>{note}</small>}
          </label>
        ))}
      </section>

      <section>
        <h2>Data</h2>
        {host.ios ? (
          <p className="muted small">Rides are kept in the app, with a copy as .fit and .json in the Files app under Serpentine.</p>
        ) : (
          <>
            <p className="muted small">Rides are saved as .fit and .json in Documents/Serpentine/rides.</p>
            <div className="row">
              <button className="btn ghost small" onClick={() => void openRidesFolder()}>
                Open rides folder
              </button>
            </div>
            <p className="muted small">
              Map tile cache: {tiles === null ? 'unavailable' : `${tiles.toLocaleString('de-AT')} tiles`}. Rides you repeat load from it instantly.
            </p>
            <div className="row">
              <button
                className="link danger"
                onClick={async () => {
                  await clearTileCache();
                  setTiles(0);
                }}
              >
                Clear tile cache
              </button>
            </div>
          </>
        )}
      </section>

      <section>
        <h2>About</h2>
        <p className="muted small">Serpentine {version}</p>
        <div className="row">
          {app?.checkForUpdates && (
            <button
              className="btn ghost small"
              disabled={checking}
              onClick={() => {
                setChecking(true);
                void app.checkForUpdates!().finally(() => setChecking(false));
              }}
            >
              {checking ? 'Checking…' : 'Check for updates'}
            </button>
          )}
          <button className="btn ghost small" onClick={onGuide}>
            Show the guide
          </button>
          <button className="btn ghost small" onClick={onNews}>
            What's new
          </button>
        </div>
        <label className="toggle">
          <input type="checkbox" checked={settings.recordBluetooth} onChange={(e) => set('recordBluetooth', e.target.checked)} />
          <span>Record Bluetooth: every message to and from your trainer, sensors and controllers</span>
        </label>
        {settings.recordBluetooth && (
          <>
            <p className="muted small">
              Left on, it starts with the app, so pairing is included. The log downloads as a .json file (bluetooth-…) when a
              ride ends.
            </p>
            <div className="row">
              <button
                className="btn ghost small"
                onClick={() => {
                  const trace = takeTrace();
                  if (trace) download(JSON.stringify(trace), `bluetooth-${trace.saved.replace(/[:.]/g, '-')}.json`, 'application/json');
                }}
              >
                Save Bluetooth log now
              </button>
            </div>
          </>
        )}
      </section>

      <section>
        <h2>Support</h2>
        <div className="row">
          <button className="btn ghost small" onClick={() => setReporting(true)}>
            Report a problem
          </button>
          {app?.copyDiagnostics && (
            <button className="btn ghost small" onClick={() => void app.copyDiagnostics!().then(() => setCopied(true), () => setCopied(false))}>
              Copy diagnostics
            </button>
          )}
          {app?.showLog && (
            <button className="btn ghost small" onClick={() => void app.showLog!()}>
              Open log folder
            </button>
          )}
        </div>
        {app?.copyDiagnostics && (
          <p className="muted small" role="status">
            {copied === null
              ? 'Diagnostics hold the versions, your saved Bluetooth devices and the last lines of the log.'
              : copied
                ? 'Copied. Paste them into a message to whoever helps you.'
                : 'Could not copy the diagnostics.'}
          </p>
        )}
        {reporting && <ReportProblem settings={settings} onClose={() => setReporting(false)} />}
      </section>

      <section>
        <h2>Map data</h2>
        <p className="muted small">
          Roads, forests and buildings:{' '}
          <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noreferrer">
            © OpenStreetMap contributors
          </a>{' '}
          (ODbL). Aerial photos: basemap.at and Instituto Geográfico Nacional (CC BY 4.0); © Esri, Maxar, Earthstar Geographics. Heights: Terrain
          Tiles on AWS, Bundesamt für Eich- und Vermessungswesen and Instituto Geográfico Nacional (CC BY 4.0), Copernicus. Trees: Meta and World
          Resources Institute (CC BY 4.0), Copernicus.
        </p>
      </section>
    </div>
  );
}
