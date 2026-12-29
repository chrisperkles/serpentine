// Settings, Report a problem: what is noted, and above all what must never be in a report.
// Run with: node scripts/test-problems.ts
import assert from 'node:assert/strict';
import { add, clean, describe, mailLink, report, REPORT_TO, type Problem } from '../src/problems.ts';
import { formatCode, newCode } from '../src/sync/seal.ts';

// 1. nothing private survives, wherever a message quotes it
{
  const code = newCode();
  const vault = '0123456789abcdef0123456789abcdef';
  const secrets: [string, string][] = [
    ['taken: rider.name+x@example.co.at', 'rider.name'],
    [`bad code ${code}`, code],
    [`bad code ${formatCode(code)}`, formatCode(code)],
    [`bad code ${formatCode(code).toLowerCase()}`, formatCode(code).toLowerCase()],
    [`POST https://serpentine-sync.skyline-media.workers.dev/vault/${vault}/pull failed`, vault],
    [`key ${vault}`, vault],
    ['device 5f0c1b9e-1234-4abc-9def-0123456789ab', '5f0c1b9e'],
    ['GET https://s3.amazonaws.com/elevation-tiles-prod/terrarium/14/8765/5678.png 404', '8765'],
    ['https://nominatim.openstreetmap.org/search?q=Home+Street+1&format=json', 'Home'],
    ['serpentine://join/ABCDEF', 'ABCDEF'],
    ['http://localhost:5198/api/rides/2026-12-29_1804_Chris_gaisberg.json', 'Chris'],
    ["ENOENT: open '/Users/somebody/Documents/Serpentine/rides/2026-12-29_Chris P_gaisberg.json'", 'Chris'],
    ["ENOENT: open '/Users/somebody/Library/x'", 'somebody'],
    ['near 13.04567,47.80123', '47.80123'],
  ];
  for (const [text, secret] of secrets) assert.ok(!clean(text).includes(secret), `${text} -> ${clean(text)}`);
  assert.equal(describe(['ride', { weight: 72, samples: [1] }, [140, 141]]), 'ride {…} {…}', 'objects are never written out');
}

// 2. what helps stays: names of errors, devices, servers, and where in the app it happened
{
  assert.equal(clean('KICKR CORE 1A2B (trainer) lost, reconnecting'), 'KICKR CORE 1A2B (trainer) lost, reconnecting');
  assert.equal(clean('Chromium 156.0.7432.48'), 'Chromium 156.0.7432.48');
  assert.equal(clean('https://s3.amazonaws.com/a/b.png'), 's3.amazonaws.com/…');
  assert.equal(clean('at x (http://localhost:5198/assets/index-Ab12.js:10:200)'), 'at x (/assets/index-Ab12.js:10:200)');
  assert.equal(clean('start@capacitor://localhost/assets/index-Ab12.js:10:200'), 'start@/assets/index-Ab12.js:10:200');
  const e = new TypeError('x is undefined');
  e.stack = 'TypeError: x is undefined\n    at ride (http://localhost:5198/assets/a.js:1:2)\n    at b (http://localhost:5198/assets/a.js:3:4)';
  assert.equal(clean(describe(['error:', e])), 'error: TypeError: x is undefined | at ride (/assets/a.js:1:2) | at b (/assets/a.js:3:4)');
}

// 3. a line that keeps coming counts up instead of pushing the others out, and the list stays short
{
  let list: Problem[] = [];
  list = add(list, 'the one that matters', 1);
  for (let i = 0; i < 5000; i++) list = add(list, 'material broken', 2 + i);
  assert.deepEqual(list.map((p) => [p.text, p.times]), [['the one that matters', 1], ['material broken', 5000]]);
  for (let i = 0; i < 500; i++) list = add(list, `line ${i} ${'x'.repeat(1000)}`, i);
  assert.equal(list.length, 60);
  assert.ok(list.every((p) => p.text.length <= 400));

  // 4. the report starts with the newest and fits into a mail link
  const text = report(['Serpentine 1.3.0', ''], list, ['2026-12-29T20:00:00Z renderer gone oom 5']);
  assert.ok(text.length <= 5000 && text.includes('line 499') && !text.includes('line 100 '));
  assert.ok(text.startsWith('Serpentine 1.3.0\n\nLatest first\n') && text.includes('renderer gone oom'));
  const link = new URL(mailLink('It stopped & "hung"\nafter 5 min?', text));
  assert.equal(link.pathname, REPORT_TO);
  assert.ok(link.searchParams.get('body')!.startsWith('It stopped & "hung"\r\nafter 5 min?\r\n'));
  assert.ok(report([], []).includes('nothing noted'));
}

console.log('problems: ok');
