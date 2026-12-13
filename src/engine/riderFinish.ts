// Player materials for rider.glb. Coordinates stay in the model's rest frame so the print
// follows the jersey through the pedal stroke. The ghost and distant riders keep the lighter kit.
import * as THREE from 'three';
import { patchMaterial } from './atmosphere.ts';
import { markShared } from './dispose.ts';
import type { RiderStyle } from './Rider.ts';

let print: THREE.Texture | undefined;
function jerseyPrint() {
  if (print) return print;
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 512;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = 'white';
  // Two parallel switchbacks with a shared diagonal.
  ctx.fill(new Path2D('M416 74 H215 Q177 74 156 106 L107 183 H300 L279 217 H86 L55 266 H266 Q307 266 325 236 L386 139 H194 L207 120 H386 Z'));
  ctx.font = 'italic 900 60px Arial, sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText('SERPENTINE', 256, 350, 492);
  ctx.fillRect(216, 394, 80, 5);
  print = markShared(new THREE.CanvasTexture(canvas));
  print.anisotropy = 8;
  return print;
}

const JERSEY = `
  vec3 p = vPart;
  float y = p.y;
  float x = abs(p.x);
  float aa = max(0.0004, fwidth(y));
  float back = 1.0 - smoothstep(-0.06, 0.0, p.z);
  float shoulder = smoothstep(0.155, 0.255, y + x * 0.52);
  vec3 ink = uAccent;
  vec3 fabric = uKit * (0.57 + 0.51 * smoothstep(-0.18, 0.15, y));
  // Raglan panels, narrow piping, the collar and elastic at the waist.
  float seam = x + 0.46 * y;
  fabric *= 1.0 - 0.26 * shoulder;
  fabric *= 1.0 - 0.24 * smoothstep(0.232, 0.24, seam);
  fabric = mix(fabric, ink, 0.75 * (1.0 - smoothstep(0.002, 0.002 + aa, abs(seam - 0.236))));
  float hem = -0.19 - 0.115 * clamp(-p.z / 0.126, 0.0, 1.0);
  fabric = mix(fabric, ink, max(smoothstep(0.312, 0.316, y), 1.0 - smoothstep(hem + 0.021, hem + 0.023, y)));
  // Three rear pockets with separate binding, seam shadows and reflective tabs.
  float pocket = back * (1.0 - smoothstep(0.123, 0.137, x)) * (1.0 - smoothstep(-0.069, -0.063, y));
  float fold = min(abs(x - 0.044), abs(x - 0.126));
  fabric *= 1.0 - pocket * (0.12 + 0.39 * exp(-fold * 260.0));
  float trim = 1.0 - smoothstep(0.003, 0.003 + aa, abs(y + 0.074));
  float tab = (1.0 - smoothstep(0.017, 0.019, abs(x - 0.082))) * (1.0 - smoothstep(0.007, 0.009, abs(y + 0.209)));
  fabric = mix(fabric, ink, pocket * max(trim, tab));
  vec2 uv = vec2(-p.x / 0.255, (y - 0.091) / 0.255) + 0.5;
  float logo = texture2D(uPrint, uv).a * back;
  fabric = mix(fabric, ink, logo);
  diffuseColor.rgb = fabric;
`;

const PAINT = `
  // A satin base coat and a coloured metallic flake visible at grazing angles.
  float edge = 1.0 - abs(dot(normalize(vNormal), normalize(vViewPosition)));
  float band = smoothstep(0.39, 0.73, vPart.y);
  vec3 enamel = diffuseColor.rgb * 0.92 + vec3(0.014, 0.019, 0.025);
  enamel += uKit * (0.025 + 0.22 * edge * edge) * (1.0 - band);
  float fork = step(0.39, vPart.z) * step(0.02, abs(vPart.x));
  float stripe = 1.0 - smoothstep(0.012, 0.015, abs(vPart.y - 0.515 - 0.5 * (vPart.z - 0.46)));
  diffuseColor.rgb = mix(enamel, uKit, fork * stripe);
`;

export function playerFinish(src: THREE.MeshStandardMaterial, part: string, style: RiderStyle) {
  const name = src.name;
  const jersey = part === 'torso' && (name === 'jersey' || name === 'accent');
  const paint = name === 'bike_frame';
  const lens = name === 'lens' || name === 'lens2';
  if (!jersey && !paint && !lens && name !== 'shorts' && name !== 'helmet' && name !== 'bike_carbon') return;
  const m = src.clone();
  if (jersey || paint) {
    if (paint) {
      m.color.set(style.bike);
      m.metalness = 0.48;
      m.roughness = 0.21;
    }
    m.onBeforeCompile = shader => {
      shader.uniforms.uKit = { value: new THREE.Color(style.kit) };
      if (jersey) {
        shader.uniforms.uAccent = { value: new THREE.Color(style.accent) };
        shader.uniforms.uPrint = { value: jerseyPrint() };
      }
      shader.vertexShader = 'varying vec3 vPart;\n' + shader.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\nvPart = position;');
      shader.fragmentShader = 'varying vec3 vPart; uniform vec3 uKit;\n'
        + (jersey ? 'uniform vec3 uAccent; uniform sampler2D uPrint;\n' : '')
        + shader.fragmentShader.replace('#include <color_fragment>', '#include <color_fragment>\n{' + (jersey ? JERSEY : PAINT) + '}');
    };
  } else if (lens) {
    m.color.set(name === 'lens' ? 0x35b9cb : 0x3455a1);
    m.metalness = 0.69;
    m.roughness = 0.13;
    m.envMapIntensity = 2.2;
  } else if (name === 'shorts') {
    m.color.set(0x222534);
    m.roughness = 0.63;
  } else if (name === 'helmet') {
    m.color.set(0xfaf7ef);
    m.roughness = 0.26;
  } else {
    m.color.set(0x282b33);
    m.roughness = 0.34;
  }
  return patchMaterial(m, { key: 'player:' + name });
}
