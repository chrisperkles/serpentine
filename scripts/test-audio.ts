// The ride sounds without a sound card (src/audio): what is heard where, from which side, and that no tone starts before
// its envelope does. A fake AudioContext keeps the graph and every scheduled value. Run with: node scripts/test-audio.ts
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { RideAudio, type RideAudioState } from '../src/audio/RideAudio.ts';
import { placeOf } from '../src/audio/places.ts';
import { bearing, doppler, loudness, panOf, type Heard, type SourceKind } from '../src/audio/space.ts';
import { biomeFor } from '../src/engine/biome.ts';
import type { Route } from '../src/geo/route.ts';

// ---- where: every route in the app ----

const dir = new URL('../public/', import.meta.url);
const read = (path: string) => JSON.parse(readFileSync(new URL(path, dir), 'utf8'));
const scenes = new Set(readdirSync(new URL('scenes/', dir)));
const place = (id: string) => {
  const [lon, lat] = read(`routes/${id}.json`).coords[0] as [number, number];
  const scene = scenes.has(`${id}.json`) ? read(`scenes/${id}.json`) : {};
  return placeOf(biomeFor({ lat: [lat], lon: [lon] } as unknown as Route, scene.biome, scene.biomeTweaks), lat, lon);
};
for (const id of ['gaisberg', 'grossglockner', 'stelvio', 'alpe-dhuez', 'kitzbueheler-horn']) assert.ok(place(id).cowbells, `${id}: cowbells`);
for (const id of ['banff', 'ventoux', 'london', 'rio', 'sydney', 'central-park', 'formentor', 'sa-calobra']) assert.ok(!place(id).cowbells, `${id}: no cowbells`);
for (const id of ['formentor', 'sa-calobra', 'sydney']) assert.ok(place(id).gulls, `${id}: gulls`);
for (const id of ['wachau', 'london']) assert.ok(place(id).river, `${id}: a river`);
for (const id of ['wolfgangsee', 'neusiedler-see', 'banff']) assert.ok(!place(id).river, `${id}: a lake`);
assert.ok(place('ventoux').pines && place('formentor').pines && !place('stelvio').pines);
// an imported road in Norway or Colorado gets the alpine look, but not the bells
assert.ok(!placeOf(biomeFor({ lat: [61.5], lon: [7.8] } as unknown as Route), 61.5, 7.8).cowbells);
assert.ok(!placeOf(biomeFor({ lat: [39.6], lon: [-105.6] } as unknown as Route), 39.6, -105.6).cowbells);

// ---- from which side: north is -z, east is +x ----

const north = { x: 100, y: 0, z: 100, fx: 0, fz: -1 };
const south = { ...north, fz: 1 };
assert.ok(bearing(north, 120, 0, 100).pan > 0.8, 'east is right when looking north');
assert.ok(bearing(south, 120, 0, 100).pan < -0.8, 'and left when looking south');
assert.ok(Math.abs(bearing(north, 100, 0, 40).pan) < 0.01, 'straight ahead is in the middle');
assert.ok(!bearing(north, 100, 0, 40).behind && bearing(north, 100, 0, 160).behind);
assert.ok(panOf(north, 0.6, 0) > 0.5 && panOf(south, 0.6, 0) < -0.5 && panOf(north, 0, 0) === 0);
assert.ok(doppler(15) > 1.03 && doppler(-15) < 0.97 && doppler(0) === 1);
for (const kind of ['car', 'moto', 'bus', 'tram', 'bike'] as SourceKind[]) {
  let last = Infinity;
  for (let d = 0; d <= 400; d += 5) {
    const l = loudness(kind, d, 10);
    assert.ok(l <= last, `${kind} gets quieter with distance`);
    last = l;
  }
  assert.equal(last, 0, `${kind} is gone at the end`);
}

// ---- a fake AudioContext: params remember their events, nodes their connections ----

type Ev = { t: number; v: number; kind: 'set' | 'ramp' | 'target'; tc: number };
class Param {
  value: number;
  events: Ev[] = [];
  constructor(v: number) {
    this.value = v;
  }
  private add(e: Ev) {
    this.events.push(e);
    this.events.sort((a, b) => a.t - b.t);
    return this;
  }
  setValueAtTime = (v: number, t: number) => this.add({ t, v, kind: 'set', tc: 0 });
  linearRampToValueAtTime = (v: number, t: number) => this.add({ t, v, kind: 'ramp', tc: 0 });
  exponentialRampToValueAtTime = (v: number, t: number) => this.add({ t, v, kind: 'ramp', tc: 0 });
  setTargetAtTime = (v: number, t: number, tc: number) => this.add({ t, v, kind: 'target', tc });
  cancelScheduledValues = (t: number) => {
    this.events = this.events.filter((e) => e.t < t);
    return this;
  };
  at(time: number): number {
    let v = this.value, from = 0;
    let target: Ev | null = null;
    const settle = (t: number) => (target ? target.v + (v - target.v) * Math.exp(-(t - target.t) / target.tc) : v);
    for (const e of this.events) {
      if (e.t > time) {
        if (e.kind === 'ramp') return v + ((e.v - v) * (time - from)) / (e.t - from);
        break;
      }
      v = e.kind === 'target' ? settle(e.t) : e.v;
      target = e.kind === 'target' ? e : null;
      from = e.t;
    }
    return settle(time);
  }
}

class Node {
  outs: (Node | Param)[] = [];
  gain?: Param;
  startedAt = Infinity;
  stoppedAt = Infinity;
  kind: string;
  buffer: { duration: number } | null = null;
  [k: string]: unknown;
  constructor(kind: string) {
    this.kind = kind;
    for (const p of ['frequency', 'Q', 'pan', 'playbackRate', 'detune', 'threshold', 'ratio']) this[p] = new Param(p === 'playbackRate' ? 1 : 0);
    if (kind === 'gain') this.gain = new Param(1);
  }
  connect(to: Node | Param) {
    this.outs.push(to);
    return to;
  }
  start(t = 0) {
    this.startedAt = t;
  }
  stop(t = 0) {
    this.stoppedAt = t;
  }
}

class FakeContext {
  currentTime = 0;
  sampleRate = 8000;
  state = 'running';
  destination = new Node('destination');
  nodes: Node[] = [];
  private make(kind: string) {
    const n = new Node(kind);
    this.nodes.push(n);
    return n;
  }
  createGain = () => this.make('gain');
  createBiquadFilter = () => this.make('filter');
  createOscillator = () => this.make('oscillator');
  createBufferSource = () => this.make('buffer');
  createStereoPanner = () => this.make('pan');
  createConvolver = () => this.make('convolver');
  createDynamicsCompressor = () => this.make('compressor');
  createBuffer = (_c: number, n: number, sr: number) => {
    const data = new Float32Array(n);
    return { duration: n / sr, getChannelData: () => data };
  };
  resume = async () => undefined;
  close = async () => undefined;
}

/** The loudest way from a node to the speakers at one moment. */
function heardAt(n: Node, t: number): number {
  if (n.kind === 'destination') return 1;
  let best = 0;
  for (const o of n.outs) if (o instanceof Node) best = Math.max(best, heardAt(o, t));
  return best * (n.gain ? n.gain.at(t) : 1);
}

async function player() {
  const ctx = new FakeContext();
  (globalThis as { AudioContext?: unknown }).AudioContext = function () {
    return ctx;
  };
  const audio = new RideAudio();
  await audio.resume();
  return { ctx, audio, inside: audio as unknown as Record<string, (...a: unknown[]) => void> & Record<string, Node> };
}

// ---- no tone before its envelope (every birdsong used to start with a beep) ----

const grazer = { kind: 'cow', id: 3, x: 130, y: 1500, z: 90 };
const heard: Heard = { listener: north, sources: [], grazers: [], tunnel: false };
const shots: [string, unknown[]][] = [
  ['chirp', [1]], ['cowbells', []], ['goatBells', []], ['gulls', [1]], ['horn', []], ['animalBell', [grazer, heard]], ['animalBell', [{ ...grazer, kind: 'goat' }, heard]],
];
for (const [name, args] of shots) {
  for (let k = 0; k < 10; k++) {
    const { ctx, inside } = await player();
    const before = ctx.nodes.length;
    ctx.currentTime = 1;
    inside[name](ctx, ...args);
    const tones = ctx.nodes.slice(before).filter((n) => n.kind === 'oscillator');
    assert.ok(tones.length, `${name} makes a sound`);
    for (const o of tones) {
      assert.ok(heardAt(o, o.startedAt) < 1e-4, `${name}: a tone at full volume before its first note`);
      assert.ok(o.stoppedAt < 30 && heardAt(o, o.stoppedAt) < 2e-3, `${name}: a tone cut off`);
    }
  }
}

// ---- a ride: 20 s of it at a time ----

const ride: RideAudioState = {
  speed: 3.1, power: 240, cadence: 75, grade: 8, altitude: 1500, forest: 0.1, urban: 0, descending: false, place: place('stelvio'),
};
type Player = Awaited<ReturnType<typeof player>>;
function go({ ctx, audio }: Player, s: RideAudioState, hear: () => Heard | null, seconds: number) {
  for (const end = ctx.currentTime + seconds; ctx.currentTime < end; ctx.currentTime += 0.06) audio.update(0.06, s, hear);
}

{
  // a car on the other side of the road gets a voice, moves to its side, and gives the voice back
  const p = await player();
  const car = {};
  let z = -200;
  const hear = (): Heard => ({ ...heard, listener: { ...north, x: 0, z: 0 }, sources: [{ key: car, kind: 'car', x: -3.4, y: 0, z: (z += 1), speed: 14 }] });
  const voices = (p.inside.movers as unknown as { voices: { key: object | null; gain: Node; pan: Node }[] }).voices;
  go(p, ride, hear, 11.7);
  const v = voices.find((x) => x.key === car);
  assert.ok(v && v.gain.gain!.at(p.ctx.currentTime) > 0.2, 'heard close by');
  assert.ok((v.pan.pan as Param).at(p.ctx.currentTime) < -0.4, 'on the left');
  assert.equal(voices.filter((x) => x.key).length, 1);
  // the picture stops, and with it the updates: nothing may go on humming
  assert.ok(v.gain.gain!.at(p.ctx.currentTime + 5) < 1e-3, 'silent once the updates stop');
  z = 400;
  go(p, ride, hear, 3);
  assert.ok(voices.every((x) => !x.key && x.gain.gain!.at(p.ctx.currentTime) < 1e-3), 'gone');
}
{
  // more traffic than voices: the nearest are heard, and no car is heard twice
  const p = await player();
  const cars = Array.from({ length: 12 }, (_, i) => ({ key: { i }, kind: 'car' as const, x: 3, y: 0, z: -10 - i * 15, speed: 12 }));
  const voices = (p.inside.movers as unknown as { voices: { key: { i: number } | null }[] }).voices;
  go(p, ride, () => ({ ...heard, listener: { ...north, x: 0, z: 0 }, sources: cars }), 2);
  const playing = voices.map((x) => x.key?.i).sort();
  assert.deepEqual(playing, voices.map((_, i) => i));
}
{
  // in a tunnel it echoes, and the birds stay outside
  const p = await player();
  const at = (n: string) => (p.inside[n] as Node).gain!.at(p.ctx.currentTime);
  go(p, ride, () => heard, 5);
  assert.ok(at('tunnel') < 0.01 && at('outdoor') > 0.95);
  go(p, ride, () => ({ ...heard, tunnel: true }), 5);
  assert.ok(at('tunnel') > 0.5 && at('outdoor') < 0.2);
  go(p, ride, () => heard, 5);
  assert.ok(at('tunnel') < 0.01 && at('outdoor') > 0.95);
}
{
  // surf only at the sea, water only at a lake
  const p = await player();
  const peak = (n: string, s: RideAudioState) => {
    let m = 0;
    for (let k = 0; k < 40; k++) {
      go(p, s, () => heard, 0.5);
      m = Math.max(m, (p.inside[n] as Node).gain!.at(p.ctx.currentTime));
    }
    return m;
  };
  const inland = { ...ride, place: place('rio') };
  assert.ok(peak('surfGain', { ...inland, sea: 0.5 }) > 0.05, 'Copacabana has surf');
  assert.ok(peak('lapGain', { ...inland, sea: 0, lake: 0.4 }) > 0.03, 'the lagoon laps');
  go(p, inland, () => heard, 5);
  assert.ok(peak('surfGain', inland) < 1e-3 && peak('lapGain', inland) < 1e-3, 'neither away from the water');
}
{
  // the sliders turn down their own group; after the ride all is quiet
  const p = await player();
  const gain = (n: Node) => n.gain!.at(p.ctx.currentTime);
  p.audio.setMix({ bike: 1, world: 0, signals: 0.5 });
  go(p, ride, () => heard, 5);
  const world = p.inside.world as unknown as Node[];
  assert.ok(gain(p.inside.bike) > 0.99 && world.every((g) => gain(g) < 1e-3));
  assert.ok(Math.abs(gain(p.inside.signals) - 0.25) < 0.01);
  p.audio.quiet();
  p.ctx.currentTime += 4;
  const loops = p.ctx.nodes.filter((n) => n.kind === 'buffer' && n.stoppedAt === Infinity);
  assert.ok(loops.length > 8 && loops.every((n) => heardAt(n, p.ctx.currentTime) < 1e-3), 'silence under the menus');
}

console.log('audio: places, directions, envelopes, traffic, tunnel, water and sliders ok');
