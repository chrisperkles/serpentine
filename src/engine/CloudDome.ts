// Cumulus with real volume, ray-marched once per time of day into a panorama of the upper sky (Sky.ts reads it).
// Baked in strips over consecutive frames, so changing the time never stalls a ride; afterwards it costs one lookup.

import * as THREE from 'three';
import { ATMO_GLSL, atmo } from './atmosphere.ts';

const W = 6144, H = 1024, STRIPS = 128;

export const cloudDome = {
  uCloudMap: { value: null as THREE.Texture | null },
  uCloudMapOn: { value: 0 },
};

const FRAG = /* glsl */ `
varying vec2 vUv;
uniform vec2 uSeed;
uniform float uCover;
${ATMO_GLSL}
float h3(vec3 p) { p = fract(p * 0.3183099 + vec3(0.1, 0.17, 0.13)); p *= 17.0; return fract(p.x * p.y * p.z * (p.x + p.y + p.z)); }
float n3(vec3 x) {
  vec3 i = floor(x), f = fract(x); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(mix(h3(i), h3(i + vec3(1,0,0)), f.x), mix(h3(i + vec3(0,1,0)), h3(i + vec3(1,1,0)), f.x), f.y),
             mix(mix(h3(i + vec3(0,0,1)), h3(i + vec3(1,0,1)), f.x), mix(h3(i + vec3(0,1,1)), h3(i + vec3(1,1,1)), f.x), f.y), f.z);
}
const float BASE = 1350.0, TOP = 2750.0;
float dens(vec3 p, int oct) {
  float h = (p.y - BASE) / (TOP - BASE);
  if (h < 0.0 || h > 1.0) return 0.0;
  vec2 q = p.xz / 3000.0 + uSeed;
  // ragged outlines: the cells of a value noise alone are round
  q += 0.3 * (vec2(atmoNoise(q * 3.1 + 11.0), atmoNoise(q * 3.1 + 23.0)) - 0.5) + 0.12 * (vec2(atmoNoise(q * 9.0 + 3.0), atmoNoise(q * 9.0 + 31.0)) - 0.5);
  float cov = atmoNoise(q) * 0.62 + atmoNoise(q * 2.3 + 5.0) * 0.38;
  cov = smoothstep(1.0 - uCover, 1.0 - uCover + 0.34, cov);
  // flat bases, towers only where the cell is strong
  float shape = cov * smoothstep(0.0, 0.07, h) * (1.0 - smoothstep(0.25 + 0.6 * cov, 0.45 + 0.6 * cov, h));
  if (shape <= 0.0) return 0.0;
  float n = 0.0, a = 0.38;
  vec3 r = p / 430.0;
  // slow gain: small lobes matter as much as the big ones, or cumulus turns to marshmallow
  for (int i = 0; i < oct; i++) { n += a * n3(r); r = r * 2.13 + 3.7; a *= 0.63; }
  n *= oct < 5 ? 1.28 : 1.0;
  return clamp(shape * 2.1 - n * (2.0 + 0.8 * h), 0.0, 1.0);
}
void main() {
  float az = vUv.x * 6.2831853;
  float y = vUv.y * vUv.y;
  float c = sqrt(max(0.0, 1.0 - y * y));
  vec3 rd = vec3(cos(az) * c, y, sin(az) * c);
  gl_FragColor = vec4(0.0, 0.0, 0.0, 1.0);
  if (y < 0.012) return;
  float t0 = BASE / y, t1 = min(TOP / y, t0 + 14000.0);
  if (t0 > 60000.0) return;
  const int N = 72;
  float dt = (t1 - t0) / float(N);
  float mu = dot(rd, uSunDir);
  float ph = 0.55 + 0.9 * pow(max(mu, 0.0), 8.0) + 0.6 * pow(max(mu, 0.0), 40.0);
  float T = 1.0; vec3 L = vec3(0.0);
  vec3 sky = mix(uZenith, uCoolHz * vec3(0.732, 0.795, 0.896), 0.55) * 0.75;
  float jit = atmoHash(gl_FragCoord.xy);
  for (int i = 0; i < N; i++) {
    vec3 p = rd * (t0 + (float(i) + jit) * dt);
    float d = dens(p, 7);
    if (d <= 0.004) continue;
    float od = 0.0, s = 70.0;
    vec3 lp = p;
    for (int j = 0; j < 5; j++) { lp += uSunDir * s; od += dens(lp, 3) * s; s *= 1.6; }
    float k = 0.0042;
    // two scattering lobes: hard edge light plus the soft glow deep inside; powder darkens thin edges facing us
    float sun = exp(-od * k) + 0.35 * exp(-od * k * 0.22);
    float powder = 1.0 - 0.6 * exp(-d * 5.0);
    float h = clamp((p.y - BASE) / (TOP - BASE), 0.0, 1.0);
    vec3 S = uSunColor * sun * ph * powder * 1.5 + sky * (0.55 + 0.6 * h);
    float a = 1.0 - exp(-d * k * dt * 1.6);
    // distance softens clouds into the horizon
    float far = 1.0 - exp(-length(p) / 38000.0);
    S = mix(S, atmoSky(rd), far);
    L += T * a * S; T *= 1.0 - a;
    if (T < 0.01) break;
  }
  float fade = smoothstep(0.012, 0.05, y);
  gl_FragColor = vec4(L * fade, mix(1.0, T, fade));
}`;

export class CloudDome {
  private rt = new THREE.WebGLRenderTarget(W, H, { type: THREE.HalfFloatType, depthBuffer: false, wrapS: THREE.RepeatWrapping });
  private mat = new THREE.ShaderMaterial({
    vertexShader: 'varying vec2 vUv; void main() { vUv = position.xy * 0.5 + 0.5; gl_Position = vec4(position.xy, 0.5, 1.0); }',
    fragmentShader: FRAG, depthTest: false, depthWrite: false, toneMapped: false,
    uniforms: { ...atmo, uSeed: { value: new THREE.Vector2(3.7, 9.2) }, uCover: { value: 0.56 } },
  });
  private quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), this.mat);
  private scene = new THREE.Scene();
  private cam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  private next = STRIPS;

  constructor() {
    this.cam.updateMatrixWorld();
    this.quad.frustumCulled = false;
    this.scene.add(this.quad);
  }

  /** Bake again (time of day or coverage changed). */
  start(cover: number) {
    this.mat.uniforms.uCover.value = cover;
    this.next = 0;
  }

  /** One strip per frame until done. */
  step(r: THREE.WebGLRenderer) {
    if (this.next >= STRIPS) return;
    const old = r.getRenderTarget(), auto = r.autoClear;
    const h = H / STRIPS;
    r.autoClear = false;
    this.rt.scissorTest = true;
    this.rt.scissor.set(0, this.next * h, W, h);
    r.setRenderTarget(this.rt);
    r.render(this.scene, this.cam);
    r.setRenderTarget(old);
    r.autoClear = auto;
    if (++this.next === STRIPS) {
      cloudDome.uCloudMap.value = this.rt.texture;
      cloudDome.uCloudMapOn.value = 1;
    }
  }

  dispose() {
    cloudDome.uCloudMapOn.value = 0;
    cloudDome.uCloudMap.value = null;
    this.rt.dispose();
    this.mat.dispose();
    this.quad.geometry.dispose();
  }
}
