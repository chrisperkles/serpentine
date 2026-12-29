import { useEffect } from 'react';
import changelog from '../../CHANGELOG.md?raw';
import { version } from '../../package.json';
import { newsSince, parseChangelog, type NewsEntry } from '../news.ts';

const SEEN_KEY = 'serpentine.newsSeen';
const all = parseChangelog(changelog);

/** What this rider hasn't been told yet. */
export function unseenNews(): NewsEntry[] {
  try {
    return newsSince(all, localStorage.getItem(SEEN_KEY), version);
  } catch {
    return [];
  }
}

export function markNewsSeen() {
  try {
    localStorage.setItem(SEEN_KEY, version);
  } catch {
    /* storage blocked */
  }
}

/** The latest news up to this version, to read again from Settings. */
export const latestNews = () => newsSince(all, '0.0.0', version).slice(0, 1);

export function WhatsNew({ entries, onClose }: { entries: NewsEntry[]; onClose: () => void }) {
  useEffect(() => {
    const k = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', k);
    return () => window.removeEventListener('keydown', k);
  }, [onClose]);
  return (
    <div className="modal" onClick={(e) => e.target === e.currentTarget && onClose()}>
      <div className="rider-card welcome-card news" role="dialog" aria-modal="true" aria-labelledby="news-title">
        <h2 id="news-title">What's new in {entries[0].version}</h2>
        <div className="news-list">
          {entries.map((e, i) => (
            <section key={e.version}>
              {i > 0 && <h3>{e.version}</h3>}
              <ul>
                {e.items.map((n) => (
                  <li key={n.lead + n.text}>
                    {n.lead && <b>{n.lead}</b>} {n.text}
                  </li>
                ))}
              </ul>
            </section>
          ))}
        </div>
        <button className="btn" autoFocus onClick={onClose}>
          Got it
        </button>
      </div>
    </div>
  );
}
