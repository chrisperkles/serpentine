// Where a sound comes from and how loud it is by the time it reaches the rider. Plain maths, tested in Node.

export type SourceKind = 'car' | 'moto' | 'bus' | 'tram' | 'bike';

/** Something that moves and makes a noise. */
export interface SoundSource {
  /** The same object for as long as it is the same car, so its voice stays with it. */
  key: object;
  kind: SourceKind;
  x: number;
  y: number;
  z: number;
  /** m/s */
  speed: number;
}

/** A grazing animal that may wear a bell. */
export interface Grazer {
  kind: 'cow' | 'goat';
  /** Every animal keeps its own bell, and so its own pitch. */
  id: number;
  x: number;
  y: number;
  z: number;
}

/** The rider's ears, turned the way the camera looks: what is on the right of the picture is heard on the right. */
export interface Listener {
  x: number;
  y: number;
  z: number;
  /** Where the camera looks, on the ground, unit length. */
  fx: number;
  fz: number;
}

export interface Heard {
  listener: Listener;
  sources: SoundSource[];
  grazers: Grazer[];
  tunnel: boolean;
}

export interface Bearing {
  /** m */
  d: number;
  /** -1 left .. 1 right */
  pan: number;
  behind: boolean;
}

export function bearing(l: Listener, x: number, y: number, z: number): Bearing {
  const dx = x - l.x, dy = y - l.y, dz = z - l.z;
  const d = Math.hypot(dx, dy, dz);
  // never harder left or right than 0.9, and not at all when it is right on top of the rider: no jump as it passes
  const pan = ((-l.fz * dx + l.fx * dz) / Math.max(d, 3)) * 0.9;
  return { d, pan, behind: l.fx * dx + l.fz * dz < 0 };
}

/** Pan of a direction on the ground that needn't have unit length: 0 where water lies on both sides. */
export function panOf(l: Listener, x: number, z: number): number {
  return Math.max(-0.9, Math.min(0.9, -l.fz * x + l.fx * z));
}

/** How far each one carries (m), how loud it is close by, and the speed (m/s) that is measured at. */
const CARRY: Record<SourceKind, { reach: number; level: number; at: number }> = {
  car: { reach: 200, level: 1, at: 14 },
  moto: { reach: 280, level: 1.1, at: 14 },
  bus: { reach: 220, level: 1.2, at: 9 },
  tram: { reach: 170, level: 1, at: 8 },
  bike: { reach: 28, level: 0.3, at: 9 },
};

/** 0..about 1.5: falls with the distance and reaches nothing at the end of its reach. */
export function loudness(kind: SourceKind, d: number, speed: number): number {
  const c = CARRY[kind];
  if (d >= c.reach) return 0;
  const fade = Math.min(1, (c.reach - d) / (c.reach * 0.4));
  return c.level * (5 / (5 + d)) * fade * Math.min(1.4, Math.max(0.15, speed / c.at));
}

/** Pitch factor of something coming nearer at `approach` m/s (negative: going away). */
export function doppler(approach: number): number {
  const v = Math.max(-45, Math.min(45, approach));
  return 343 / (343 - v);
}
