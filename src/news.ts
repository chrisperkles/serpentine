// What's new in this version: CHANGELOG.md, read by the app, the release script and the tests.

export interface NewsItem {
  /** The words in bold at the start, if any. */
  lead: string;
  text: string;
}

export interface NewsEntry {
  version: string;
  items: NewsItem[];
}

export function parseChangelog(md: string): NewsEntry[] {
  const entries: NewsEntry[] = [];
  for (const line of md.split(/\r?\n/)) {
    const version = /^## (\d+\.\d+\.\d+)\s*$/.exec(line)?.[1];
    if (version) entries.push({ version, items: [] });
    const item = /^- (?:\*\*(.+?)\*\*)?\s*(.*)$/.exec(line);
    if (item && entries.length) entries[entries.length - 1].items.push({ lead: item[1] ?? '', text: item[2] });
  }
  return entries;
}

/** -1, 0 or 1, for versions like 1.10.2. */
export function compareVersions(a: string, b: string): number {
  const x = a.split('.').map(Number), y = b.split('.').map(Number);
  for (let i = 0; i < 3; i++) if ((x[i] || 0) !== (y[i] || 0)) return (x[i] || 0) < (y[i] || 0) ? -1 : 1;
  return 0;
}

/** Everything newer than what the rider saw last, up to the version that runs. Someone from before this existed
 * (`seen` null) gets the version that runs. */
export function newsSince(entries: NewsEntry[], seen: string | null, now: string): NewsEntry[] {
  return entries.filter((e) => compareVersions(e.version, now) <= 0 && (seen === null ? e.version === now : compareVersions(e.version, seen) > 0));
}
