// Where a route meets its own road again, crossing it or riding it back, both passes must be at one height. Each is
// smoothed along its own way, so where they part they came out up to 1.3 m apart (Banff, Sydney), and the rider of the
// lower pass sank into the upper road.

const GAP = 60; // m along the route between the passes: not the two legs of a hairpin
const TOUCH = 3; // m between the two centre lines
const REACH = 60; // m over which a pass eases back to its own profile
const LEVEL = 3; // m: further apart than this, one road passes over the other

/** Brings both passes to the height halfway between them. `skip`: route metres on a bridge, in a tunnel or an underpass. */
export function levelPasses(
  x: ArrayLike<number>, z: ArrayLike<number>, ele: Float32Array, step: number, closed: boolean, skip: (s: number) => boolean,
) {
  const n = x.length, last = n - 1;
  const cell = step + TOUCH;
  const grid = new Map<string, number[]>();
  for (let i = 0; i < last; i++) {
    const k = `${Math.floor(x[i] / cell)},${Math.floor(z[i] / cell)}`;
    (grid.get(k) ?? grid.set(k, []).get(k)!).push(i);
  }
  // for each sample the nearest point of another pass: between samples j and j + 1, at t
  const meets: { i: number; j: number; t: number }[] = [];
  for (let i = 0; i < n; i++) {
    if (skip(i * step)) continue;
    const cx = Math.floor(x[i] / cell), cz = Math.floor(z[i] / cell);
    let best = TOUCH, j = -1, at = 0;
    for (let dx = -1; dx <= 1; dx++) for (let dz = -1; dz <= 1; dz++) {
      for (const k of grid.get(`${cx + dx},${cz + dz}`) ?? []) {
        const apart = Math.abs(i - k);
        if ((closed ? Math.min(apart, last - apart) : apart) * step < GAP || skip(k * step)) continue;
        const ax = x[k + 1] - x[k], az = z[k + 1] - z[k];
        const t = Math.max(0, Math.min(1, ((x[i] - x[k]) * ax + (z[i] - z[k]) * az) / (ax * ax + az * az || 1)));
        const d = Math.hypot(x[i] - x[k] - ax * t, z[i] - z[k] - az * t);
        if (d < best) { best = d; j = k; at = t; }
      }
    }
    if (j >= 0 && Math.abs(ele[j] - ele[i]) <= LEVEL) meets.push({ i, j, t: at });
  }
  if (!meets.length) return;
  const ease = (d: number, reach: number) => (d >= reach ? 0 : 0.5 + 0.5 * Math.cos((Math.PI * d) / reach));
  // moving one pass moves what the other one aims for: a few rounds settle it
  for (let round = 0; round < 6; round++) {
    const by = meets.map(({ i, j, t }) => (ele[j] + (ele[j + 1] - ele[j]) * t - ele[i]) / 2);
    const add = new Float32Array(n);
    meets.forEach((m, k) => (add[m.i] = by[k]));
    // from each end of a shared stretch back to the pass's own profile, or over to the next stretch
    for (let k = 0; k < meets.length; k++) {
      const a = meets[k].i, next = meets[k + 1]?.i ?? (closed ? meets[0].i + last : Infinity);
      if (next - a <= 1) continue;
      const reach = Math.min(REACH / step, next - a);
      const byNext = meets[k + 1] ? by[k + 1] : by[0];
      for (let i = a + 1; i < Math.min(next, a + reach); i++) if (closed || i <= last) add[i % last || (i ? last : 0)] += by[k] * ease(i - a, reach);
      if (next < Infinity) for (let i = Math.max(a + 1, Math.ceil(next - reach)); i < next; i++) add[i % last || last] += byNext * ease(next - i, reach);
    }
    if (!closed) for (let i = Math.max(0, meets[0].i - REACH / step); i < meets[0].i; i++) add[i] += by[0] * ease(meets[0].i - i, REACH / step);
    for (let i = 0; i < n; i++) if (!skip(i * step)) ele[i] += add[i];
    if (closed) ele[0] = ele[last] = add[0] ? ele[0] : ele[last];
  }
}
