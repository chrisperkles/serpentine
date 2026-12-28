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
uniform vec3 uCam, uSunDir, uSunColor;
uniform float uStrength, uTime, uReach, uReversed;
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
  float mu = dot(rd, uSunDir);
  // forward scattering: beams glow towards the sun and stay faint with the sun behind
  float g = 0.6;
  float phase = 0.05 + 0.3 * min(2.6, (1.0 - g * g) / pow(1.0 + g * g - 2.0 * g * mu, 1.5));
  const int N = 22;
  float sum = 0.0;
  for (int i = 0; i < N; i++) {
    // samples lie closer together near the camera
    float t = (float(i) + dither) / float(N);
    float s = end * t * t;
    float ds = end * 2.0 * t / float(N);
    vec3 p = uCam + rd * s;
    vec4 q = uShadowMat * vec4(p, 1.0);
    vec3 sc = q.xyz / q.w;
    float e = min(min(sc.x, sc.y), min(1.0 - sc.x, 1.0 - sc.y));
    float lit = e > 0.0 ? texture(tShadow, vec3(sc.xy, sc.z + (uReversed > 0.5 ? 0.0006 : -0.0006))) : 0.0;
    float mist = 0.55 + 0.9 * n3(p * vec3(0.07, 0.13, 0.07) + vec3(uTime * 0.12, 0.0, uTime * 0.05));
    sum += lit * mist * ds * smoothstep(0.0, 0.08, e) * (1.0 - smoothstep(0.7, 1.0, s / uReach));
  }
  // above the tree line there is hardly anything to cut beams out of the mist, which then only veils the mountain
  // (world y is metres above sea level; Gaisberg's summit stays below the band)
  float thin = 1.0 - 0.7 * smoothstep(1290.0, 1420.0, uCam.y);
  gl_FragColor = vec4(uSunColor * phase * sum * uStrength * thin, min(dist, 60000.0));
}`;

const MERGE = /* glsl */ `
uniform sampler2D tInput, tShafts;
uniform highp sampler2D tDepth;
uniform mat4 uInvProj;
uniform vec2 uTexel;
uniform float uReversed;
varying vec2 vUv;
void main() {
  float d = texture2D(tDepth, vUv).r;
  vec4 v = uInvProj * vec4(vUv * 2.0 - 1.0, uReversed > 0.5 ? max(d, 1e-7) : d * 2.0 - 1.0, 1.0);
  float dist = min(length(v.xyz / v.w), 60000.0);
  vec3 sum = vec3(0.0);
  float w = 1e-4;
  for (int y = 0; y < 4; y++) for (int x = 0; x < 4; x++) {
    vec4 s = texture2D(tShafts, vUv + (vec2(x, y) - 1.5) * uTexel);
    float k = 1.0 / (0.02 + abs(s.a - dist) / max(dist, 1.0));
    sum += s.rgb * k; w += k;
  }
  vec4 c = texture2D(tInput, vUv);
  gl_FragColor = vec4(c.rgb + sum / w, c.a);
}`;

export class SunShaftsPass extends Pass {
  readonly strength = { value: 0 };
  private half = new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, depthBuffer: false, minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter });
  private march: THREE.ShaderMaterial;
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
        uSunDir: atmo.uSunDir, uSunColor: atmo.uSunColor, uTime: atmo.uTime, uStrength: this.strength, uReach: { value: 170 },
      },
    });
    this.merge = new THREE.ShaderMaterial({
      ...off, fragmentShader: MERGE,
      uniforms: { ...shared, tInput: { value: null }, tShafts: { value: this.half.texture }, uTexel: { value: new THREE.Vector2() } },
    });
    this.fullscreenMaterial = this.march;
  }

  override setDepthTexture(t: THREE.Texture) {
    this.march.uniforms.tDepth.value = t;
    this.merge.uniforms.tDepth.value = t;
  }

  override setSize(w: number, h: number) {
    this.half.setSize(Math.max(1, w >> 1), Math.max(1, h >> 1));
    this.merge.uniforms.uTexel.value.set(1 / this.half.width, 1 / this.half.height);
  }

  override render(renderer: THREE.WebGLRenderer, input: THREE.WebGLRenderTarget, output: THREE.WebGLRenderTarget | null) {
    const map = this.sun.shadow.map;
    this.march.uniforms.tShadow.value = map?.depthTexture ?? null;
    this.march.uniforms.uInvProj.value.copy(this.view.projectionMatrixInverse);
    if (map) {
      this.fullscreenMaterial = this.march;
      renderer.setRenderTarget(this.half);
      renderer.render(this.scene, this.camera);
    }
    this.merge.uniforms.tInput.value = input.texture;
    this.fullscreenMaterial = this.merge;
    renderer.setRenderTarget(this.renderToScreen ? null : output);
    renderer.render(this.scene, this.camera);
  }

  override dispose() {
    this.half.dispose();
    this.march.dispose();
    this.merge.dispose();
    super.dispose();
  }
}
