// Cuts the 9:16 film for Instagram from the shots of `bake-hero.mjs --tall`, on the beat of its music:
//   node scripts/cut-hero-tall.mjs <folder with the bike and wind sounds>
// The music is licensed (Artlist), so it stays out of Git: shots/hero/audio/Kerei - Apex Action.wav
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

const root = new URL('..', import.meta.url).pathname;
const hero = join(root, 'shots/hero');
const sfx = process.argv[2];
if (!sfx) throw Error('Name the folder with the sounds');
const shots = JSON.parse(readFileSync(join(root, 'scripts/hero-tall.json'), 'utf8'));
const FPS = 30;
const bar = 240 / 145;
// the bass drops at 75.759 s in the track; four quiet bars lead up to it, and Tower Bridge comes with the drop
const from = 75.759 - 4 * bar;
const cuts = [0];
for (const s of shots) cuts.push(cuts.at(-1) + s.bars);
const frame = (b) => Math.round(b * bar * FPS);
const seconds = frame(cuts.at(-1)) / FPS;
const at = (id) => Math.round((frame(cuts[shots.findIndex((s) => s.id === id)]) / FPS) * 1000);

const files = [
  ...shots.map((s) => ['-i', join(hero, 'tall/masters', `${s.id}.mp4`)]),
  ['-ss', from.toFixed(3), '-t', seconds.toFixed(3), '-i', join(hero, 'audio/Kerei - Apex Action.wav')],
  ['-ss', '10', '-t', seconds.toFixed(3), '-i', join(sfx, 'Glitchedtones - Swiss Nature - Leaves Rustling in the Wind.wav')],
  ['-stream_loop', '3', '-ss', '1', '-t', seconds.toFixed(3), '-i', join(sfx, 'RZ Post - Ride on Bike - Bicycle Pass By on Concrete Spinning.wav')],
  ['-i', join(sfx, 'Glitchedtones - Road Bike - Racer Passing By Left to Right.wav')],
].flat();
const n = shots.length;
const stereo = 'aformat=sample_rates=48000:channel_layouts=stereo';
const graph = [
  ...shots.map((_, i) => `[${i}:v]trim=end_frame=${frame(cuts[i + 1]) - frame(cuts[i])},setpts=PTS-STARTPTS,setsar=1[v${i}]`),
  `${shots.map((_, i) => `[v${i}]`).join('')}concat=n=${n}:v=1[v]`,
  `[${n}:a]${stereo},afade=in:d=0.04[music]`,
  // wind and wheels under the music, a little more of them in the quiet lead-in
  `[${n + 1}:a]${stereo},loudnorm=I=-30:TP=-6,${stereo}[wind]`,
  `[${n + 2}:a]${stereo},loudnorm=I=-27:TP=-6,${stereo}[wheels]`,
  `[${n + 3}:a]${stereo},atrim=2.6:5.4,asetpts=PTS-STARTPTS,afade=in:d=0.2,afade=out:st=2.2:d=0.6,loudnorm=I=-22:TP=-4,${stereo},asplit=3[p0][p1][p2]`,
  ...['copacabana', 'central-park', 'wolfgangsee'].map((id, i) => `[p${i}]adelay=${Math.max(0, at(id) - 500)}:all=1[q${i}]`),
  `[music][wind][wheels][q0][q1][q2]amix=inputs=6:normalize=0:duration=first,afade=out:st=${(seconds - 0.7).toFixed(3)}:d=0.7[mix]`,
];
const run = (...args) => execFileSync('ffmpeg', ['-hide_banner', '-y', ...args], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'inherit'] });
const raw = join(hero, 'tall/mix.wav');
run('-v', 'error', ...files, '-filter_complex', graph.join(';'), '-map', '[mix]', '-c:a', 'pcm_f32le', raw, '-map', '[v]', '-c:v', 'libx264', '-crf', '17', '-maxrate', '20M', '-bufsize', '30M', '-preset', 'slow', '-profile:v', 'high',
  '-pix_fmt', 'yuv420p', '-colorspace', 'bt709', '-color_primaries', 'bt709', '-color_trc', 'bt709', '-color_range', 'tv', join(hero, 'tall/picture.mp4'));
// one gain for the whole mix, so the drop stays louder than the lead-in, and a limiter for the peaks
const heard = execFileSync('sh', ['-c', 'ffmpeg -hide_banner -i "$0" -af ebur128 -f null - 2>&1 | grep "I:" | tail -1', raw], { encoding: 'utf8' });
const gain = -14 - Number(heard.match(/-?[\d.]+(?= LUFS)/)[0]);
run('-v', 'error', '-i', join(hero, 'tall/picture.mp4'), '-i', raw, '-map', '0:v', '-map', '1:a', '-c:v', 'copy', '-af', `volume=${gain.toFixed(2)}dB,alimiter=limit=0.84:level=0,aresample=48000`,
  '-c:a', 'aac', '-b:a', '320k', '-movflags', '+faststart', join(hero, 'serpentine-instagram-9x16.mp4'));
console.log(`${n} shots, ${seconds.toFixed(2)} s, gain ${gain.toFixed(1)} dB, cuts at ${cuts.map((b) => (frame(b) / FPS).toFixed(2)).join(' ')}`);
