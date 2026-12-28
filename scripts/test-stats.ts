import assert from 'node:assert/strict';
// @ts-expect-error plain JavaScript, so the workflow can run it without an install
import { DAYS, DOWNLOADS, parseCsv, perDay, releaseTotals, report, toCsv, upsert } from './stats.mjs';

// 1. a release's files, by what they stand for: blockmaps are neither a download nor an update
{
  const assets = [
    ['Serpentine-1.2.0.dmg', 5],
    ['Serpentine-1.2.0.dmg.blockmap', 7],
    ['Serpentine-1.2.0-mac.zip', 3],
    ['Serpentine-1.2.0-mac.zip.blockmap', 9],
    ['latest-mac.yml', 34],
  ].map(([name, download_count]) => ({ name, download_count }));
  assert.deepEqual(releaseTotals({ tag_name: 'v1.2.0', assets }), { version: '1.2.0', dmg: 5, zip: 3, checks: 34 });
}

// 2. totals become counts per day, a new version counts in full, and a file uploaded again never counts negative
{
  const rows = [
    { date: '2026-12-01', version: '1.0', dmg: '10', zip: '0', checks: '4' },
    { date: '2026-12-02', version: '1.0', dmg: '12', zip: '0', checks: '9' },
    { date: '2026-12-02', version: '1.1', dmg: '3', zip: '2', checks: '1' },
    { date: '2026-12-03', version: '1.0', dmg: '1', zip: '0', checks: '9' },
    { date: '2026-12-03', version: '1.1', dmg: '4', zip: '2', checks: '6' },
  ];
  assert.deepEqual(perDay(rows), [
    { date: '2026-12-02', dmg: 5, zip: 2, checks: 6 },
    { date: '2026-12-03', dmg: 1, zip: 0, checks: 5 },
  ]);
}

// 3. counting a day twice replaces it, and a run without visitor numbers keeps the ones already there
{
  const first = upsert([], [{ date: '2026-12-02', stars: 11, forks: 2, views: 40, visitors: 9 }], ['date']);
  const again = upsert(first, [{ date: '2026-12-02', stars: 12, forks: 2 }, { date: '2026-12-01', views: 3, visitors: 1 }], ['date']);
  assert.deepEqual(again, [
    { date: '2026-12-01', views: 3, visitors: 1 },
    { date: '2026-12-02', stars: 12, forks: 2, views: 40, visitors: 9 },
  ]);
}

// 4. files survive a round trip, and a referrer can't break out of its cell
{
  const rows = [{ date: '2026-12-02', stars: '11', forks: '2', views: '', visitors: '' }];
  assert.deepEqual(parseCsv(toCsv(rows, DAYS), DAYS), rows);
  assert.equal(toCsv([{ date: 'a,b\nc' }], ['date']), 'date\na b c\n');
}

// 5. the page: newest day first, and a dash where nothing was counted
{
  const downloads = parseCsv(
    `${DOWNLOADS.join(',')}\n2026-12-01,1.0,10,0,4\n2026-12-02,1.0,12,1,9\n`,
    DOWNLOADS,
  );
  const page = report({
    downloads,
    days: [{ date: '2026-12-01', stars: '10', views: '5', visitors: '2' }, { date: '2026-12-02', stars: '11' }],
    referrers: [{ date: '2026-12-02', referrer: 'Google|<b>', views: 18, visitors: 16 }],
  });
  assert.match(page, /\*\*12 downloads\*\*/);
  assert.match(page, /\| 2026-12-02 \| 2 \| 1 \| 5 \| – \| – \| 11 \|\n\| 2026-12-01 \| – \| – \| – \| 2 \| 5 \| 10 \|/);
  assert.match(page, /\| Google {2}b {2}\| 16 \| 18 \|/);
}

console.log('stats: ok');
