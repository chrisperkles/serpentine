// Prints a version's section of CHANGELOG.md for the GitHub release; fails if there is none.
//   node scripts/release-notes.ts 1.3.0
import { readFileSync } from 'node:fs';
import { parseChangelog } from '../src/news.ts';

const version = process.argv[2];
const entry = parseChangelog(readFileSync(new URL('../CHANGELOG.md', import.meta.url), 'utf8')).find((e) => e.version === version);
if (!entry?.items.length) {
  console.error(`CHANGELOG.md has nothing under "## ${version}".`);
  process.exit(1);
}
console.log(entry.items.map((i) => `- ${i.lead ? `**${i.lead}** ` : ''}${i.text}`.trimEnd()).join('\n'));
