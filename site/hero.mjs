// Cuts the opening film from the route clips the app ships, following scenes.json. The clips all have the rider at the
// same spot, so plain cuts look like one rider with the world changing around them. Needs ffmpeg, so run it by hand
// after changing a scene or re-recording a clip, and commit what it writes to src/.

import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const clips = join(here, '../public/previews/road');
const scenes = JSON.parse(readFileSync(join(here, 'scenes.json'), 'utf8'));
const ffmpeg = (...args) => execFileSync('ffmpeg', ['-v', 'error', '-y', ...args], { stdio: 'inherit' });

const input = scenes.flatMap((s) => ['-ss', String(s.at), '-t', String(s.for), '-i', join(clips, `${s.road}.webm`)]);
const each = scenes.map((_, i) => `[${i}:v]scale=1280:720:flags=lanczos,unsharp=5:5:0.5,fps=30,setsar=1,setpts=PTS-STARTPTS[v${i}]`);
const film = `${each.join(';')};${scenes.map((_, i) => `[v${i}]`).join('')}concat=n=${scenes.length}:v=1[out]`;
const master = join(process.env.TMPDIR || '/tmp', 'serpentine-hero.mkv');
ffmpeg(...input, '-filter_complex', film, '-map', '[out]', '-an', '-c:v', 'libx264', '-qp', '0', '-preset', 'ultrafast', master);

// small enough to open a page with: AV1 for current browsers, H.264 for the rest
ffmpeg('-i', master, '-c:v', 'libsvtav1', '-preset', '6', '-crf', '54', '-g', '120', '-pix_fmt', 'yuv420p', '-movflags', '+faststart', join(here, 'src/hero-av1.mp4'));
ffmpeg('-i', master, '-vf', 'scale=960:-2', '-c:v', 'libx264', '-crf', '30', '-preset', 'medium', '-pix_fmt', 'yuv420p', '-movflags', '+faststart', join(here, 'src/hero.mp4'));
ffmpeg('-i', master, '-frames:v', '1', '-q:v', '4', join(here, 'src/hero.jpg'));
console.log(`hero: ${scenes.length} scenes, ${scenes.reduce((s, x) => s + x.for, 0).toFixed(1)} s`);
