// The traffic you hear: a few voices handed to whatever is loudest around the rider right now. Each is the noise of
// tyres on the road plus an engine, placed left or right, duller with distance and behind the rider, and bent in pitch
// as it passes.

import { bearing, doppler, loudness, type Heard, type SourceKind } from './space.ts';

const VOICES = 5;

interface Sound {
  /** Tyres (rails for a tram): centre frequency, width, level. */
  road: [number, number, number];
  /** Engine: frequency at rest, per m/s, level, and how bright it is. */
  engine: [number, number, number, number];
}

const SOUNDS: Record<SourceKind, Sound> = {
  car: { road: [850, 0.4, 1.7], engine: [34, 2.4, 0.12, 260] },
  moto: { road: [1100, 0.5, 0.6], engine: [48, 5.2, 0.12, 1100] },
  bus: { road: [520, 0.4, 1.5], engine: [38, 1.8, 0.2, 320] },
  tram: { road: [300, 0.5, 2.2], engine: [150, 22, 0.04, 900] },
  bike: { road: [2600, 0.6, 1], engine: [40, 0, 0, 200] },
};

interface Voice {
  key: object | null;
  kind: SourceKind;
  /** Distance at the last update, for the pitch bend. */
  d: number;
  approach: number;
  freeAt: number;
  noise: AudioBufferSourceNode;
  road: BiquadFilterNode;
  roadGain: GainNode;
  engine: OscillatorNode[];
  tone: BiquadFilterNode;
  engineGain: GainNode;
  air: BiquadFilterNode;
  gain: GainNode;
  pan: StereoPannerNode;
}

export class Movers {
  private voices: Voice[] = [];

  /** `loop` makes a looping source of the shared noise; `sources` gets whatever has to be started and stopped. */
  constructor(ctx: BaseAudioContext, loop: () => AudioBufferSourceNode, sources: AudioScheduledSourceNode[], out: AudioNode) {
    for (let i = 0; i < VOICES; i++) {
      const filter = (type: BiquadFilterType) => {
        const f = ctx.createBiquadFilter();
        f.type = type;
        return f;
      };
      const silent = () => {
        const g = ctx.createGain();
        g.gain.value = 0;
        return g;
      };
      const v: Voice = {
        key: null, kind: 'car', d: 0, approach: 0, freeAt: 0,
        noise: loop(), road: filter('bandpass'), roadGain: silent(),
        engine: [ctx.createOscillator(), ctx.createOscillator()], tone: filter('lowpass'), engineGain: silent(),
        air: filter('lowpass'), gain: silent(), pan: ctx.createStereoPanner(),
      };
      v.noise.connect(v.road).connect(v.roadGain).connect(v.air);
      for (const o of v.engine) {
        o.type = 'sawtooth';
        o.connect(v.tone);
        sources.push(o);
      }
      v.tone.connect(v.engineGain).connect(v.air);
      v.air.connect(v.gain).connect(v.pan).connect(out);
      this.voices.push(v);
    }
  }

  /** `dt`: seconds since the last call. */
  update(t: number, dt: number, heard: Heard | null) {
    const near = (heard?.sources ?? [])
      .map((s) => {
        const b = bearing(heard!.listener, s.x, s.y, s.z);
        return { s, b, level: loudness(s.kind, b.d, s.speed) };
      })
      .filter((n) => n.level > 0.004)
      .sort((a, b) => b.level - a.level)
      .slice(0, VOICES);

    for (const v of this.voices) {
      if (v.key && !near.some((n) => n.s.key === v.key)) {
        v.key = null;
        v.freeAt = t + 0.5;
        v.gain.gain.cancelScheduledValues(t);
        v.gain.gain.setTargetAtTime(0, t, 0.1);
      }
    }
    for (const n of near) {
      let v = this.voices.find((x) => x.key === n.s.key);
      const k = SOUNDS[n.s.kind];
      if (!v) {
        v = this.voices.find((x) => !x.key && x.freeAt <= t);
        if (!v) continue;
        v.key = n.s.key;
        v.kind = n.s.kind;
        v.d = n.b.d;
        v.approach = 0;
        // silent at this point, so these can jump
        v.road.frequency.setValueAtTime(k.road[0], t);
        v.road.Q.setValueAtTime(k.road[1], t);
        v.roadGain.gain.setValueAtTime(k.road[2], t);
        v.tone.frequency.setValueAtTime(k.engine[3], t);
        v.engineGain.gain.setValueAtTime(k.engine[2], t);
        v.pan.pan.setValueAtTime(n.b.pan, t);
      }
      const step = v.d - n.b.d;
      // a jump along the route is no approach
      const approach = Math.abs(step) < 60 * dt ? step / Math.max(dt, 0.001) : 0;
      v.approach += (approach - v.approach) * 0.4;
      v.d = n.b.d;
      const bend = doppler(v.approach);
      const f = (k.engine[0] + k.engine[1] * n.s.speed) * bend;
      v.engine[0].frequency.setTargetAtTime(f, t, 0.08);
      v.engine[1].frequency.setTargetAtTime(f * 2.02, t, 0.08);
      v.noise.playbackRate.setTargetAtTime(bend, t, 0.08);
      v.air.frequency.setTargetAtTime((9000 / (1 + n.b.d / 45)) * (n.b.behind ? 0.6 : 1), t, 0.1);
      v.pan.pan.setTargetAtTime(n.b.pan, t, 0.06);
      const g = v.gain.gain;
      g.cancelScheduledValues(t);
      g.setTargetAtTime(n.level * (n.b.behind ? 0.85 : 1), t, 0.08);
      // updates stop with the picture (a hidden tab): a car must not stand beside the rider and hum
      g.setTargetAtTime(0, t + 1, 0.4);
    }
  }
}
