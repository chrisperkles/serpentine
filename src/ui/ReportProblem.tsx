import { useEffect, useState } from 'react';
import { version } from '../../package.json';
import { host } from '../native/host.ts';
import { mailLink, problems, report, REPORT_TO } from '../problems.ts';
import type { AppSettings } from '../sim/storage.ts';

/** From the Mac app (electron/preload.ts), and from the iOS app (CapacitorView.swift). */
interface Shell {
  serpentineApp?: { about?: () => Promise<{ machine: string[]; log: string[] }> };
  serpentineDevice?: string;
}

async function build(settings: AppSettings): Promise<string> {
  const shell = window as unknown as Shell;
  const mac = await shell.serpentineApp?.about?.().catch(() => null);
  const device = mac?.machine ?? [`Serpentine ${version}, ${host.ios ? (shell.serpentineDevice ?? 'iOS') : navigator.userAgent}`];
  return report(
    [...device, `Window ${innerWidth}×${innerHeight} at ${devicePixelRatio}x, graphics ${settings.quality}, ${settings.frameRate} fps`],
    problems(),
    mac?.log,
  );
}

/** Settings, Report a problem: the rider reads what would go out, and sends it from their own mail app. */
export function ReportProblem({ settings, onClose }: { settings: AppSettings; onClose: () => void }) {
  const [what, setWhat] = useState('');
  const [text, setText] = useState<string | null>(null);
  const [copied, setCopied] = useState<boolean | null>(null);
  useEffect(() => {
    void build(settings).then(setText);
  }, [settings]);
  useEffect(() => {
    const k = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', k);
    return () => window.removeEventListener('keydown', k);
  }, [onClose]);
  return (
    <div className="modal">
      <div className="rider-card welcome-card report" role="dialog" aria-modal="true" aria-labelledby="report-title">
        <h2 id="report-title">Report a problem</h2>
        <label className="text-field">
          <span>What happened?</span>
          <textarea rows={3} autoFocus value={what} onChange={(e) => setWhat(e.target.value)} placeholder="What did you do, and which trainer do you use?" />
        </label>
        <p className="small">
          These details go with it: versions, your Bluetooth devices and the latest errors. No rides, weight, heart rate or login. Nothing is sent
          until you send the email.
        </p>
        <pre tabIndex={0} aria-label="Details">{text ?? '…'}</pre>
        <div className="report-actions">
          <a className={text ? 'btn' : 'btn disabled'} href={text ? mailLink(what, text) : undefined}>
            Write email
          </a>
          <button
            className="btn ghost"
            disabled={!text}
            onClick={() => void navigator.clipboard.writeText(`${what.trim()}\n\n${text}`.trim()).then(() => setCopied(true), () => setCopied(false))}
          >
            Copy
          </button>
          <button className="btn ghost" onClick={onClose}>
            Close
          </button>
        </div>
        <p className="small" role="status">
          {copied === false ? 'Could not copy. Select the details above instead.' : `${copied ? 'Copied. ' : 'No mail app here? Copy it and '}${copied ? 'Send' : 'send'} it to ${REPORT_TO}.`}
        </p>
      </div>
    </div>
  );
}
