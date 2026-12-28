// How many people find, download and use Serpentine, from numbers GitHub already has. Nothing in the app reports
// anything. .github/workflows/stats.yml runs this once a day and keeps the files on the `stats` branch, because GitHub
// only shows totals for downloads and forgets visitors after 14 days.
//
//   GITHUB_TOKEN=… [TRAFFIC_TOKEN=…] node scripts/stats.mjs <folder>
//
// Each .dmg download is a person trying the app (or a bot). Each .zip is a Mac updating itself. latest-mac.yml is what
// the app reads to look for a new version, once when it starts and every four hours after that: a rough measure of use.

import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

const REPO = process.env.GITHUB_REPOSITORY ?? 'chrisperkles/serpentine';

export const DOWNLOADS = ['date', 'version', 'dmg', 'zip', 'checks'];
export const DAYS = ['date', 'stars', 'forks', 'views', 'visitors'];
export const REFERRERS = ['date', 'referrer', 'views', 'visitors'];

/** Running totals of one release, by what the file is for. */
export function releaseTotals(release) {
  const sum = (test) => release.assets.filter((a) => test(a.name)).reduce((n, a) => n + a.download_count, 0);
  return {
    version: release.tag_name.replace(/^v/, ''),
    dmg: sum((n) => n.endsWith('.dmg')),
    zip: sum((n) => n.endsWith('.zip')),
    checks: sum((n) => n === 'latest-mac.yml'),
  };
}

export function parseCsv(text, cols) {
  return text
    .split('\n')
    .slice(1)
    .filter(Boolean)
    .map((line) => {
      const cells = line.split(',');
      return Object.fromEntries(cols.map((c, i) => [c, cells[i] ?? '']));
    });
}

export function toCsv(rows, cols) {
  // names come from outside (a referrer): keep them to one cell
  const cell = (v) => String(v ?? '').replace(/[,\r\n]/g, ' ');
  return [cols.join(','), ...rows.map((r) => cols.map((c) => cell(r[c])).join(','))].join('\n') + '\n';
}

/** Adds rows; one with the same key replaces what it has a value for, so a day can be counted again. */
export function upsert(rows, added, keys) {
  const id = (r) => keys.map((k) => r[k]).join('\n');
  const byId = new Map(rows.map((r) => [id(r), r]));
  for (const r of added) {
    const known = Object.fromEntries(Object.entries(r).filter(([, v]) => v !== undefined && v !== ''));
    byId.set(id(r), { ...byId.get(id(r)), ...known });
  }
  return [...byId.values()].sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0));
}

/** What came in per counted day. The first day has nothing to compare with, so it is left out. */
export function perDay(downloads) {
  const dates = [...new Set(downloads.map((r) => r.date))].sort();
  const last = new Map();
  const out = [];
  for (const [i, date] of dates.entries()) {
    const day = { date, dmg: 0, zip: 0, checks: 0 };
    for (const r of downloads.filter((x) => x.date === date)) {
      const before = last.get(r.version);
      // a file uploaded again starts at zero, which is no negative download
      for (const k of ['dmg', 'zip', 'checks']) day[k] += Math.max(0, Number(r[k]) - Number(before?.[k] ?? 0));
      last.set(r.version, r);
    }
    if (i > 0) out.push(day);
  }
  return out;
}

export function report({ downloads, days, referrers }) {
  const perDate = new Map(perDay(downloads).map((d) => [d.date, d]));
  const info = new Map(days.map((d) => [d.date, d]));
  const dates = [...new Set([...perDate.keys(), ...info.keys()])].sort().reverse().slice(0, 60);
  const cell = (v) => (v === undefined || v === '' ? '–' : String(v));
  const latest = downloads.at(-1)?.date;
  const now = downloads.filter((r) => r.date === latest).reverse();
  const seen = referrers.at(-1)?.date;
  const lines = [
    '# Serpentine in numbers',
    '',
    'Counted once a day by `scripts/stats.mjs` from what GitHub publishes. The app reports nothing.',
    '',
    `**${now.reduce((n, r) => n + Number(r.dmg), 0)} downloads** of the Mac app so far.`,
    '',
    '| Day | New downloads | Updates | App looked for an update | Visitors | Page views | Stars |',
    '| --- | ---: | ---: | ---: | ---: | ---: | ---: |',
    ...dates.map((d) => {
      const n = perDate.get(d);
      const i = info.get(d);
      return `| ${d} | ${cell(n?.dmg)} | ${cell(n?.zip)} | ${cell(n?.checks)} | ${cell(i?.visitors)} | ${cell(i?.views)} | ${cell(i?.stars)} |`;
    }),
    '',
    '"App looked for an update" happens once per start and every four hours after that, so it shows how much Serpentine is',
    'used. Visitors are people on the GitHub page, not on the website. Days are UTC. A dash means it was not counted.',
    '',
    '## Per version, in total',
    '',
    '| Version | Downloads | Updates | Looked for an update |',
    '| --- | ---: | ---: | ---: |',
    ...now.map((r) => `| ${r.version} | ${r.dmg} | ${r.zip} | ${r.checks} |`),
  ];
  if (seen) {
    lines.push('', `## Where visitors came from, 14 days to ${seen}`, '', '| From | Visitors | Views |', '| --- | ---: | ---: |');
    for (const r of referrers.filter((x) => x.date === seen)) {
      lines.push(`| ${r.referrer.replace(/[|<>[\]`]/g, ' ')} | ${r.visitors} | ${r.views} |`);
    }
  }
  return lines.join('\n') + '\n';
}

async function get(path, token) {
  const res = await fetch(`https://api.github.com/repos/${REPO}${path}`, {
    headers: { accept: 'application/vnd.github+json', 'user-agent': 'serpentine-stats', ...(token && { authorization: `Bearer ${token}` }) },
  });
  if (!res.ok) throw new Error(`GitHub answered ${res.status} for ${path}`);
  return res.json();
}

async function main(dir) {
  mkdirSync(dir, { recursive: true });
  const read = (name, cols) => {
    try {
      return parseCsv(readFileSync(join(dir, name), 'utf8'), cols);
    } catch (e) {
      if (e.code === 'ENOENT') return [];
      throw e;
    }
  };
  // it runs in the early morning and counts the day that just ended
  const date = new Date(Date.now() - 86_400_000).toISOString().slice(0, 10);
  const token = process.env.GITHUB_TOKEN;

  const releases = [];
  for (let page = 1; ; page++) {
    const some = await get(`/releases?per_page=100&page=${page}`, token);
    releases.push(...some);
    if (some.length < 100) break;
  }
  const totals = releases.filter((r) => !r.draft).map((r) => ({ date, ...releaseTotals(r) })).reverse();
  const downloads = upsert(read('downloads.csv', DOWNLOADS), totals, ['date', 'version']);

  const repo = await get('', token);
  let days = upsert(read('days.csv', DAYS), [{ date, stars: repo.stargazers_count, forks: repo.forks_count }], ['date']);
  let referrers = read('referrers.csv', REFERRERS);

  // the workflow's own token may not read visitor numbers: that takes one with "Administration: read"
  if (process.env.TRAFFIC_TOKEN) {
    const traffic = process.env.TRAFFIC_TOKEN;
    const { views } = await get('/traffic/views', traffic);
    const seen = views.map((v) => ({ date: v.timestamp.slice(0, 10), views: v.count, visitors: v.uniques }));
    days = upsert(days, seen.filter((v) => v.date <= date), ['date']);
    const from = await get('/traffic/popular/referrers', traffic);
    referrers = upsert(
      referrers.filter((r) => r.date !== date),
      from.map((r) => ({ date, referrer: r.referrer, views: r.count, visitors: r.uniques })),
      ['date', 'referrer'],
    );
  } else console.log('No TRAFFIC_TOKEN: visitors are not counted.');

  writeFileSync(join(dir, 'downloads.csv'), toCsv(downloads, DOWNLOADS));
  writeFileSync(join(dir, 'days.csv'), toCsv(days, DAYS));
  writeFileSync(join(dir, 'referrers.csv'), toCsv(referrers, REFERRERS));
  writeFileSync(join(dir, 'README.md'), report({ downloads, days, referrers }));
  console.log(`Counted ${date}: ${totals.reduce((n, r) => n + r.dmg, 0)} downloads in total.`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  if (!process.argv[2]) throw new Error('Usage: node scripts/stats.mjs <folder>');
  await main(process.argv[2]);
}
