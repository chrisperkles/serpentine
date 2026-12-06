// Rio's seafront ground that is not terrain: the calçadão, drawn on the road ribbon's right-hand ledge.

import type { Biome } from './biome.ts';

/** Ledge width beside an ordinary city carriageway (Road.ts STREET_LEDGE); the promenade grows out of it. */
const ORDINARY = 3.0;
const RAMP = 40;

/** Width of the right-hand pavement ledge and the mosaic pattern (0 none, 1 Ipanema pills, 2 Copacabana waves) at route metre s. */
export function promenadeAt(biome: Biome, s: number): { width: number; kind: number } {
  const p = biome.promenade;
  if (!p) return { width: ORDINARY, kind: 0 };
  let width = ORDINARY;
  let kind = 0;
  for (const [a, b, k] of p.spans) {
    const t = Math.min(Math.max(Math.min((s - a) / RAMP, (b - s) / RAMP), 0), 1);
    const f = t * t * (3 - 2 * t);
    if (f > 0) {
      width = ORDINARY + (p.width - ORDINARY) * f;
      kind = k;
    }
  }
  return { width, kind };
}

/**
 * Portuguese pavement of black basalt and pale limestone cobbles. q: metres from the kerb across the walk, metres along
 * it; pix: the pixel's footprint in metres, so the pattern fades to its mean tone before it can shimmer.
 */
export const MOSAIC_GLSL = /* glsl */ `
vec3 rioMosaic(vec2 q, float kind, float pix) {
  vec3 blk = vec3(0.07, 0.07, 0.075);
  vec3 wht = vec3(0.4, 0.38, 0.35);
  float v;
  float mean = 0.5;
  float w = max(pix, 0.004) * 1.4;
  if (kind < 1.5) {
    // Ipanema and Leblon: black pills ringed in white stone, rows offset by half a pill
    vec2 cell = vec2(1.3, 0.7);
    float row = floor(q.x / cell.y);
    vec2 f = vec2(fract(q.y / cell.x + 0.5 * mod(row, 2.0)) - 0.5, fract(q.x / cell.y) - 0.5) * cell;
    vec2 d = vec2(max(abs(f.x) - 0.33, 0.0), f.y);
    float sd = length(d) - 0.22;
    float ring = 1.0 - smoothstep(0.07 - w, 0.07 + w, abs(sd + 0.03));
    float core = (1.0 - smoothstep(-w, w, sd + 0.1)) * 0.0;
    v = max(ring, core);
    mean = 0.34;
  } else {
    // Copacabana: long black and white waves running along the beach, 0.4 m bands that swing 0.6 m across every 8 m
    float n = q.x + 0.6 * sin(q.y * 0.785);
    float sl = (3.14159 / 0.4);
    float s = sin(n * sl);
    v = 0.5 + 0.5 * clamp(s / max(sl * w * 1.2, 1e-3), -1.0, 1.0);
    mean = 0.5;
  }
  v = mix(v, mean, smoothstep(0.03, 0.2, pix));
  return mix(blk, wht, v);
}
`;
