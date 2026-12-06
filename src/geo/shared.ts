// Stretches where a route rides the same road twice (an out-and-back on one two-way road, a loop that closes on
// itself): the second pass lies on the first, so everything drawn per sample (asphalt, delineator posts) would be
// drawn twice and z-fight. This finds the later pass so the builders can skip it.

const NEAR = 1.5; // m between the two passes' centre lines
const MIN_RUN = 6; // samples: a crossing at an angle is a few samples, a shared road is hundreds of metres
const GAP = 40; // samples between the passes (160 m): not the neighbours of a hairpin

/** 1 where sample i lies on an earlier part of the route, running along it (either direction). */
export function coincidentSamples(x: ArrayLike<number>, z: ArrayLike<number>, heading: ArrayLike<number>, step: number): Uint8Array {
  const n = x.length;
  const dupe = new Uint8Array(n);
  const cell = 4;
  const grid = new Map<number, number[]>();
  const key = (cx: number, cz: number) => cx * 73856093 ^ cz * 19349663;
  for (let i = 0; i < n; i++) {
    const k = key(Math.floor(x[i] / cell), Math.floor(z[i] / cell));
    (grid.get(k) ?? grid.set(k, []).get(k)!).push(i);
  }
  const raw = new Uint8Array(n);
  for (let i = 0; i < n; i++) {
    const cx = Math.floor(x[i] / cell), cz = Math.floor(z[i] / cell);
    search: for (let dx = -1; dx <= 1; dx++) for (let dz = -1; dz <= 1; dz++) {
      for (const j of grid.get(key(cx + dx, cz + dz)) ?? []) {
        if (j >= i - GAP) continue;
        if (Math.hypot(x[i] - x[j], z[i] - z[j]) > NEAR) continue;
        if (Math.abs(Math.cos(heading[i] - heading[j])) < 0.95) continue;
        raw[i] = 1;
        break search;
      }
    }
  }
  for (let i = 0; i < n; ) {
    if (!raw[i]) { i++; continue; }
    let j = i;
    while (j < n && raw[j]) j++;
    if (j - i >= MIN_RUN) dupe.fill(1, i, j);
    i = j;
  }
  void step;
  return dupe;
}
