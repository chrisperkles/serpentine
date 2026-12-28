// Cuts the opening film from the shots that scripts/bake-hero.mjs records from the 3D engine, in the order of
// scenes.json. Plain cuts: every shot has the rider at about the same place in the picture, so the eye stays with them.
// Needs ffmpeg and the masters in shots/hero (not in Git), so run it by hand after recording a shot, and commit what it
// writes to src/.

import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync, statSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const shots = join(here, '../shots/hero');
const scenes = JSON.parse(readFileSync(join(here, 'scenes.json'), 'utf8'));
const master = (s) => join(shots, 'masters', `${s.id}.mp4`);
const missing = scenes.filter((s) => !existsSync(master(s))).map((s) => s.id);
if (missing.length) throw Error(`Record these first with scripts/bake-hero.mjs: ${missing.join(', ')}`);
const ffmpeg = (...args) => execFileSync('ffmpeg', ['-v', 'error', '-y', ...args], { stdio: 'inherit' });
const bt709 = ['-colorspace', 'bt709', '-color_primaries', 'bt709', '-color_trc', 'bt709', '-color_range', 'tv'];
const web = ['-an', '-pix_fmt', 'yuv420p', ...bt709, '-movflags', '+faststart'];

const film = join(shots, 'film.mp4');
const each = scenes.map((s, i) => `[${i}:v]trim=end_frame=${Math.round(s.for * 30)},setpts=PTS-STARTPTS,setsar=1[v${i}]`);
ffmpeg(...scenes.flatMap((s) => ['-i', master(s)]), '-filter_complex', `${each.join(';')};${scenes.map((_, i) => `[v${i}]`).join('')}concat=n=${scenes.length}:v=1[out]`,
  '-map', '[out]', '-an', '-c:v', 'libx264', '-crf', '6', '-preset', 'veryfast', '-pix_fmt', 'yuv420p', ...bt709, film);

/** Encodes at the wanted average bit rate, two passes, so the size on the page is known beforehand. */
const seconds = scenes.reduce((s, x) => s + x.for, 0);
const rate = (megabytes) => `${Math.floor((megabytes * 8000) / seconds)}k`;
const passes = (name, ...args) => {
  const log = ['-passlogfile', join(shots, name)];
  ffmpeg('-i', film, ...args, '-an', '-pass', '1', ...log, '-f', 'null', '-');
  ffmpeg('-i', film, ...args, ...web, '-pass', '2', ...log, join(here, 'src', name));
};
// AV1 for current browsers, H.264 for the rest
passes('hero-av1.mp4', '-c:v', 'libsvtav1', '-preset', '4', '-b:v', rate(5.7), '-g', '150', '-pix_fmt', 'yuv420p');
passes('hero.mp4', '-vf', 'scale=1280:720:flags=lanczos', '-c:v', 'libx264', '-preset', 'veryslow', '-profile:v', 'high', '-refs', '5', '-level', '4.0', '-b:v', rate(5.7), '-pix_fmt', 'yuv420p');
// the poster is the first frame, so nothing jumps when the film starts
for (let q = 2; q < 20; q++) {
  ffmpeg('-i', film, '-frames:v', '1', '-vf', 'scale=out_range=pc', '-pix_fmt', 'yuvj420p', '-q:v', String(q), join(here, 'src/hero.jpg'));
  if (statSync(join(here, 'src/hero.jpg')).size <= 250_000) break;
}
for (const f of ['hero-av1.mp4', 'hero.mp4', 'hero.jpg']) console.log(f, `${(statSync(join(here, 'src', f)).size / 1e6).toFixed(2)} MB`);
console.log(`hero: ${scenes.length} scenes, ${seconds.toFixed(1)} s`);
