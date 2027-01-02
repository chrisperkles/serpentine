// What's new: the changelog, what a rider gets to see after an update, and the notes in the Mac app's update window.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { noteLines } from '../electron/notes.ts';
import { compareVersions, newsSince, parseChangelog } from '../src/news.ts';

const read = (p: string) => readFileSync(new URL(`../${p}`, import.meta.url), 'utf8');
const { version } = JSON.parse(read('package.json')) as { version: string };
const entries = parseChangelog(read('CHANGELOG.md'));

assert.ok(entries.find((e) => e.version === version)?.items.length, `CHANGELOG.md says nothing about ${version}`);
for (let i = 1; i < entries.length; i++) assert.equal(compareVersions(entries[i - 1].version, entries[i].version), 1, 'newest first');
assert.ok(entries.every((e) => e.items.every((n) => n.text || n.lead)));
for (const [, v] of read('ios/App/App.xcodeproj/project.pbxproj').matchAll(/MARKETING_VERSION = ([^;]+);/g)) assert.equal(v, version, 'the iOS app has another version');

const list = parseChangelog('# x\n\n- not in a version\n## 1.10.0\n- **New.** Text\n- plain\n## 1.9.0\n- a\n## 1.2.0\n- b\n');
assert.deepEqual(list[0].items, [{ lead: 'New.', text: 'Text' }, { lead: '', text: 'plain' }]);
const seen = (s: string | null, now: string) => newsSince(list, s, now).map((e) => e.version);
assert.deepEqual(seen('1.2.0', '1.10.0'), ['1.10.0', '1.9.0'], 'everything skipped over');
assert.deepEqual(seen('1.10.0', '1.10.0'), [], 'only once');
assert.deepEqual(seen(null, '1.10.0'), ['1.10.0'], 'from before the news existed');
assert.deepEqual(seen('1.2.0', '1.9.0'), ['1.9.0'], 'nothing that is not installed yet');

// as GitHub's feed sends it
assert.deepEqual(noteLines('<p>Intro</p>\n<ul>\n<li><strong>Bends</strong> feel &amp; look right.</li>\n<li>It&#39;s <a href="x">new</a></li>\n</ul>'), ['Bends feel & look right.', "It's new"]);
assert.deepEqual(noteLines('- **One** two\n- three'), ['One two', 'three']);
assert.deepEqual(noteLines('<li>&lt;img src=x onerror=alert(1)&gt;</li>'), ['<img src=x onerror=alert(1)>'], 'text, shown with textContent');
assert.deepEqual(noteLines(null), []);

// not .pathname: on Windows that gives /C:/…
const script = fileURLToPath(new URL('release-notes.ts', import.meta.url));
const notes = execFileSync(process.execPath, [script, version], { encoding: 'utf8' });
assert.equal(noteLines(notes, 99).length, entries.find((e) => e.version === version)!.items.length);
assert.throws(() => execFileSync(process.execPath, [script, '0.0.1'], { stdio: 'pipe' }));
console.log('news: ok');
