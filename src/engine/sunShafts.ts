// Sunbeams through the trees: thin mist lit where the sun reaches it. A half-resolution march along each view ray
// through the wide tree shadow map (Engine.sunFar), dithered over 4 × 4 pixels and averaged back when composited.

import * as THREE from 'three';
import { Pass } from 'postprocessing';
import { atmo } from './atmosphere.ts';

const VERT = /* glsl */ `varying vec2 vUv; void main() { vUv = position.xy * 0.5 + 0.5; gl_Position = vec4(position.xy, 1.0, 1.0); }`;

const MARCH = /* glsl */ `
precision highp sampler2DShadow;
uniform highp sampler2D tDepth;
uniform sampler2DShadow tShadow;
uniform mat4 uShadowMat, uInvProj, uCamWorld;
uniform vec3 uCam, uSunDir;
uniform float uTime, uReach, uReversed;
varying vec2 vUv;
float h3(vec3 p) { p = fract(p * 0.3183099 + 0.1); p *= 17.0; return fract(p.x * p.y * p.z * (p.x + p.y + p.z)); }
float n3(vec3 x) {
  vec3 i = floor(x), f = fract(x); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(mix(h3(i), h3(i + vec3(1,0,0)), f.x), mix(h3(i + vec3(0,1,0)), h3(i + vec3(1,1,0)), f.x), f.y),
             mix(mix(h3(i + vec3(0,0,1)), h3(i + vec3(1,0,1)), f.x), mix(h3(i + vec3(0,1,1)), h3(i + vec3(1,1,1)), f.x), f.y), f.z);
}
void main() {
  float d = texture2D(tDepth, vUv).r;
  vec4 v = uInvProj * vec4(vUv * 2.0 - 1.0, uReversed > 0.5 ? max(d, 1e-7) : d * 2.0 - 1.0, 1.0);
  vec3 view = v.xyz / v.w;
  float dist = length(view);
  vec3 rd = normalize(mat3(uCamWorld) * view);
  float end = min(dist, uReach);
  ivec2 c = ivec2(gl_FragCoord.xy) & 3;
  int b = (c.x ^ c.y);
  float dither = (float(((b & 1) << 3) | ((c.y & 1) << 2) | ((b & 2)) | ((c.y & 2) >> 1)) + 0.5) / 16.0;
  const int N = 22;
  float sum = 0.0, lit = 0.0, all = 0.0;
  for (int i = 0; i < N; i++) {
    // samples lie closer together near the camera
    float t = (float(i) + dither) / float(N);
    float s = end * t * t;
    float ds = end * 2.0 * t / float(N);
    vec3 p = uCam + rd * s;
    vec4 q = uShadowMat * vec4(p, 1.0);
    vec3 sc = q.xyz / q.w;
    float e = min(min(sc.x, sc.y), min(1.0 - sc.x, 1.0 - sc.y));
    float vis = e > 0.0 ? texture(tShadow, vec3(sc.xy, sc.z + (uReversed > 0.5 ? 0.0006 : -0.0006))) : 0.0;
    float mist = 0.55 + 0.9 * n3(p * vec3(0.07, 0.13, 0.07) + vec3(uTime * 0.12, 0.0, uTime * 0.05));
    float wt = ds * smoothstep(0.0, 0.08, e) * (1.0 - smoothstep(0.7, 1.0, s / uReach));
    sum += vis * mist * wt;
    lit += vis * wt;
    all += wt;
  }
  gl_FragColor = vec4(sum, lit, all, min(dist, 60000.0));
}`;

// how much of each ray is lit, and its square, over a block of rays: the merge reads this small image widely to tell
// whether anything cuts the light around a pixel
const STATS = /* glsl */ `
uniform sampler2D tShafts;
uniform vec2 uTexel;
varying vec2 vUv;
void main() {
  vec3 acc = vec3(0.0);
  for (int y = 0; y < 4; y++) for (int x = 0; x < 4; x++) {
    vec4 s = texture2D(tShafts, vUv + (vec2(x, y) * 2.0 - 3.0 + vec2(mod(float(y), 2.0), mod(float(x), 2.0))) * uTexel);
    float f = s.g / max(s.b, 1e-3), w = smoothstep(2.0, 20.0, s.b);
    acc += vec3(f, f * f, 1.0) * w;
  }
  gl_FragColor = vec4(acc / 16.0, 1.0);
}`;

const MERGE = /* glsl */ `
uniform sampler2D tInput, tShafts, tStats;
uniform highp sampler2D tDepth;
uniform mat4 uInvProj, uCamWorld;
uniform vec3 uSunDir, uSunColor;
uniform vec2 uTexel;
uniform float uStrength, uReversed, uAspect;
varying vec2 vUv;
void main() {
  float d = texture2D(tDepth, vUv).r;
  vec4 v = uInvProj * vec4(vUv * 2.0 - 1.0, uReversed > 0.5 ? max(d, 1e-7) : d * 2.0 - 1.0, 1.0);
  vec3 view = v.xyz / v.w;
  float dist = min(length(view), 60000.0);
  float sum = 0.0;
  float w = 1e-4;
  for (int y = 0; y < 4; y++) for (int x = 0; x < 4; x++) {
    vec4 s = texture2D(tShafts, vUv + (vec2(x, y) - 1.5) * uTexel);
    float k = 1.0 / (0.02 + abs(s.a - dist) / max(dist, 1.0));
    sum += s.r * k; w += k;
  }
  sum /= w;
  // beams only show where something cuts the light: the spread of the lit share over a wide ring around the pixel.
  // Open slopes (every ray as lit as its neighbour) keep a thin glow, crowns against the sun keep full beams
  vec3 st = texture2D(tStats, vUv).rgb * 2.0;
  for (int i = 0; i < 8; i++) {
    float a = float(i) * 0.7854;
    vec2 o = vec2(cos(a) / uAspect, sin(a));
    st += texture2D(tStats, vUv + o * 0.07).rgb + 0.6 * texture2D(tStats, vUv + o.yx * vec2(1.0 / (uAspect * uAspect), uAspect * uAspect) * 0.16).rgb;
  }
  float mean = st.x / max(st.z, 1e-4);
  float spread = sqrt(max(st.y / max(st.z, 1e-4) - mean * mean, 0.0));
  float cut = smoothstep(0.08, 0.26, spread);
  vec3 rd = normalize(mat3(uCamWorld) * view);
  float mu = dot(rd, uSunDir);
  // forward scattering: beams glow towards the sun and stay faint with the sun behind
  float g = 0.6;
  float phase = 0.05 + 0.3 * min(2.6, (1.0 - g * g) / pow(1.0 + g * g - 2.0 * g * mu, 1.5));
  vec3 add = uSunColor * phase * sum * uStrength * mix(0.45, 1.0, cut);
  vec4 c = texture2D(tInput, vUv);
  // uncut mist over dark ground is only a veil: hold it below the ground's own brightness, so the road keeps contrast
  float lum = dot(add, vec3(0.2126, 0.7152, 0.0722)), under = dot(c.rgb, vec3(0.2126, 0.7152, 0.0722));
  float held = 1.0 / (1.0 + lum / (0.04 + 1.3 * under));
  add *= mix(held, 1.0, max(cut, step(20000.0, dist)));
  gl_FragColor = vec4(c.rgb + add, c.a);
}`;

export class SunShaftsPass extends Pass {
  readonly strength = { value: 0 };
  private half = new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, depthBuffer: false, minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter });
  private march: THREE.ShaderMaterial;
  private stats: THREE.ShaderMaterial;
  private low = new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, depthBuffer: false });
  private merge: THREE.ShaderMaterial;
  private view: THREE.PerspectiveCamera;
  private sun: THREE.DirectionalLight;

  constructor(view: THREE.PerspectiveCamera, sun: THREE.DirectionalLight, reversed: boolean) {
    super('SunShaftsPass');
    this.view = view;
    this.sun = sun;
    this.needsDepthTexture = true;
    const off = { depthTest: false, depthWrite: false, toneMapped: false, vertexShader: VERT };
    const shared = { tDepth: { value: null }, uInvProj: { value: new THREE.Matrix4() }, uReversed: { value: reversed ? 1 : 0 } };
    this.march = new THREE.ShaderMaterial({
      ...off, fragmentShader: MARCH,
      uniforms: {
        ...shared, tShadow: { value: null }, uShadowMat: { value: sun.shadow.matrix }, uCamWorld: { value: view.matrixWorld }, uCam: { value: view.position },
        uSunDir: atmo.uSunDir, uTime: atmo.uTime, uReach: { value: 170 },
      },
    });
    this.merge = new THREE.ShaderMaterial({
      ...off, fragmentShader: MERGE,
      uniforms: {
        ...shared, tInput: { value: null }, tShafts: { value: this.half.texture }, tStats: { value: this.low.texture }, uTexel: { value: new THREE.Vector2() },
        uCamWorld: { value: view.matrixWorld }, uSunDir: atmo.uSunDir, uSunColor: atmo.uSunColor, uStrength: this.strength, uAspect: { value: 1 },
      },
    });
    this.stats = new THREE.ShaderMaterial({ ...off, fragmentShader: STATS, uniforms: { tShafts: { value: this.half.texture }, uTexel: { value: new THREE.Vector2() } } });
    this.fullscreenMaterial = this.march;
  }

  override setDepthTexture(t: THREE.Texture) {
    this.march.uniforms.tDepth.value = t;
    this.merge.uniforms.tDepth.value = t;
  }

  override setSize(w: number, h: number) {
    this.half.setSize(Math.max(1, w >> 1), Math.max(1, h >> 1));
    this.merge.uniforms.uTexel.value.set(1 / this.half.width, 1 / this.half.height);
    this.stats.uniforms.uTexel.value.set(1 / this.half.width, 1 / this.half.height);
    this.merge.uniforms.uAspect.value = w / Math.max(1, h);
    this.low.setSize(Math.max(1, w >> 4), Math.max(1, h >> 4));
  }

  override render(renderer: THREE.WebGLRenderer, input: THREE.WebGLRenderTarget, output: THREE.WebGLRenderTarget | null) {
    const map = this.sun.shadow.map;
    this.march.uniforms.tShadow.value = map?.depthTexture ?? null;
    this.march.uniforms.uInvProj.value.copy(this.view.projectionMatrixInverse);
    if (map) {
      this.fullscreenMaterial = this.march;
      renderer.setRenderTarget(this.half);
      renderer.render(this.scene, this.camera);
      this.fullscreenMaterial = this.stats;
      renderer.setRenderTarget(this.low);
      renderer.render(this.scene, this.camera);
    }
    this.merge.uniforms.tInput.value = input.texture;
    this.fullscreenMaterial = this.merge;
    renderer.setRenderTarget(this.renderToScreen ? null : output);
    renderer.render(this.scene, this.camera);
  }

  override dispose() {
    this.half.dispose();
    this.low.dispose();
    this.stats.dispose();
    this.march.dispose();
    this.merge.dispose();
    super.dispose();
  }
}
