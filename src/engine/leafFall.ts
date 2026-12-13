import * as THREE from 'three';
import { patchMaterial } from './atmosphere.ts';

// One instanced draw for the drive. The instance translation is the tree base, scale.y the
// release height. Flutter and drift are evaluated in world space so turning never moves the leaves.
export function leafFall(anchors: number[]) {
  const shape = new THREE.Shape();
  const edge = [[0, 1], [0.24, 0.39], [0.46, 0.58], [0.39, 0.17], [0.88, 0.24],
    [0.64, -0.07], [0.77, -0.26], [0.06, -0.45], [0, -0.9]];
  shape.moveTo(0, 1);
  for (const [x, y] of edge.slice(1)) shape.lineTo(x, y);
  for (const [x, y] of edge.slice(0, -1).reverse()) shape.lineTo(-x, y);
  const geo = new THREE.ShapeGeometry(shape);
  const mat = new THREE.MeshBasicMaterial({ side: THREE.DoubleSide });
  mat.onBeforeCompile = shader => {
    shader.vertexShader = shader.vertexShader.replace('#include <begin_vertex>', `
      vec3 anchor = instanceMatrix[3].xyz;
      float height = instanceMatrix[1].y;
      float seed = fract(dot(anchor.xz, vec2(0.731, 0.147)));
      float age = fract(seed + uTime * (0.65 + 0.35 * seed) / height);
      float phase = age * height + seed * 31.0;
      float spin = phase * 4.7;
      float fade = smoothstep(0.0, 0.1, age) * (1.0 - smoothstep(0.88, 1.0, age))
                 * (1.0 - smoothstep(26.0, 60.0, distance(cameraPosition, anchor)));
      vec2 p = position.xy * (0.052 + 0.036 * seed) * fade;
      vec3 transformed = vec3(p.x * cos(spin), p.y, p.x * sin(spin));
      transformed.xy = mat2(cos(phase), sin(phase), -sin(phase), cos(phase)) * transformed.xy;
      transformed += vec3(3.0 * sin(seed * 68.0) + 2.3 * age + 0.52 * sin(phase * 2.3),
        height * (1.0 - age) + 0.15 * sin(phase * 4.0), 3.0 * cos(seed * 68.0) + 0.63 * cos(phase));
      transformed.y /= height;
    `);
  };
  const mesh = new THREE.InstancedMesh(geo, patchMaterial(mat, { key: 'fallingLeaves' }), anchors.length / 4);
  const m = new THREE.Matrix4(), col = new THREE.Color();
  for (let i = 0; i < mesh.count; i++) {
    const k = i * 4;
    mesh.setMatrixAt(i, m.makeScale(1, anchors[k + 3], 1).setPosition(anchors[k], anchors[k + 1], anchors[k + 2]));
    mesh.setColorAt(i, col.set([0xc37d2c, 0xa9441b, 0xe7b34d, 0xd8871b][i % 4]));
  }
  mesh.computeBoundingSphere();
  mesh.boundingSphere!.radius += 10;
  return mesh;
}
