import * as THREE from 'three';
import { markShared } from './dispose.ts';

const cache = new Map<string, { texture: THREE.Texture; ready: Promise<THREE.Texture> }>();

/** Materials can use the texture immediately. The graphics test waits for its image as well. */
export function sharedTexture(url: string, configure: (texture: THREE.Texture) => void) {
  const cached = cache.get(url);
  if (cached) return cached;
  let texture!: THREE.Texture;
  const ready = new Promise<THREE.Texture>((resolve, reject) => {
    texture = new THREE.TextureLoader().load(url, resolve, undefined, reject);
  });
  // A later ride or benchmark can retry just the failed download.
  void ready.catch(() => cache.delete(url));
  configure(texture);
  const entry = { texture: markShared(texture), ready };
  cache.set(url, entry);
  return entry;
}
