// One decal atlas for Central Park. The left half is a cycling stencil and arrow (2 × 4 m),
// the right a strip of leaf litter (2 × 4 m). Road UVs keep both on the ground through bends.
import * as THREE from 'three';
import { markShared } from './dispose.ts';

let atlas: THREE.Texture | undefined;

export function parkDriveAtlas() {
  if (atlas) return atlas;
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 1024;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = ctx.strokeStyle = '#ffffff';
  ctx.lineWidth = 19;
  ctx.lineJoin = ctx.lineCap = 'round';
  ctx.fill(new Path2D('M256 50 L387 240 L303 212 L303 404 L209 404 L209 212 L125 240 Z'));
  ctx.save();
  ctx.translate(256, 738);
  ctx.scale(1, 1.28);
  for (const x of [-120, 120]) {
    ctx.beginPath();
    ctx.arc(x, 58, 76, 0, Math.PI * 2);
    ctx.stroke();
  }
  ctx.stroke(new Path2D('M-120 58 L-64 -46 L-16 58 Z M-16 58 L72 -46 H-64 L-80 -82 M-111 -82 H-52 M120 58 L55 -92 H112'));
  ctx.restore();

  let seed = 41;
  const rand = () => (seed = Math.imul(1664525, seed) + 1013904223 >>> 0) / 4294967296;
  const leaf = new Path2D('M0 17 L-2 5 L-12 3 L-9 0 L-15 -6 L-7 -5 L-8 -11 L-3 -8 L0 -18 L4 -8 L9 -12 L7 -4 L15 -7 L10 0 L12 3 L1 5 Z');
  const colours = ['#d5872e', '#e6ae3b', '#a94b19', '#a05f26', '#813619', '#d2a449'];
  ctx.beginPath();
  ctx.rect(513, 0, 511, 1024);
  ctx.clip();
  // Half the leaves tuck against the stone lip, with a much sparser scatter on the drive.
  for (let i = 0; i < 460; i++) {
    const x = 995 - 468 * Math.pow(rand(), 3.2);
    const y = rand() * 1024;
    const size = 0.52 + rand() * 0.83;
    const angle = rand() * Math.PI * 2;
    const colour = colours[Math.floor(rand() * colours.length)];
    for (const offset of [0, y < 512 ? 1024 : -1024]) {
      ctx.save();
      ctx.translate(x, y + offset);
      ctx.rotate(angle);
      ctx.scale(size, size);
      ctx.fillStyle = '#392515';
      ctx.fill(leaf);
      ctx.translate(-1.5, -2);
      ctx.fillStyle = colour;
      ctx.fill(leaf);
      ctx.restore();
    }
  }
  atlas = markShared(new THREE.CanvasTexture(canvas));
  atlas.wrapT = THREE.RepeatWrapping;
  atlas.colorSpace = THREE.SRGBColorSpace;
  atlas.anisotropy = 8;
  return atlas;
}

export const PARK_DRIVE_GLSL = `
  vec2 stencilUV = vec2((across - 1.25) * 0.25 + 0.25, (mod(along + 4.0, 76.0) - 2.0) * 0.25 + 0.5);
  vec2 dx = vec2(dFdx(across), dFdx(along)) * 0.25;
  vec2 dy = vec2(dFdy(across), dFdy(along)) * 0.25;
  if (stencilUV.x > 0.01 && stencilUV.x < 0.49 && stencilUV.y < 1.0) {
    float mark = textureGrad(uParkDrive, stencilUV, dx, dy).a * wear;
    col = mix(col, paint, mark * 0.86);
    gPaint = max(gPaint, mark);
  }
  float gutter = a - uHalf;
  if (gutter > -1.65 && gutter < 0.29 && uLeafFall > 0.0) {
    vec2 leafUV = vec2(0.994 + (gutter - 0.29) * 0.25, along * 0.25 + sign(across) * 0.31);
    vec4 leaf = textureGrad(uParkDrive, leafUV, dx, dy);
    float drift = smoothstep(0.14, 0.66, rn(vec2(along * 0.45, sign(across) * 4.0)));
    col = mix(col, leaf.rgb, leaf.a * drift * uLeafFall);
  }
`;
