// Wait until the terrain has stopped streaming in: no near tiles pending and the visible tile count unchanged for
// three polls a second apart. Far tiles keep arriving for up to a minute after "pending 0", and fps read during
// that is the loading, not the scene (v18 logged 16 fps where the settled scene held 60).
// Returns { settled, ms }; ms is how long it waited, capped at maxMs.
export async function settle(page, maxMs = 120000) {
  const t0 = Date.now();
  let last = -1, still = 0;
  while (Date.now() - t0 < maxMs) {
    const s = await page.evaluate(() => window.engine?.stats);
    if (s && s.pending === 0 && s.tiles === last) {
      if (++still >= 3) return { settled: true, ms: Date.now() - t0 };
    } else still = 0;
    last = s?.tiles ?? -1;
    await page.waitForTimeout(1000);
  }
  return { settled: false, ms: Date.now() - t0 };
}

/** --settle=<ms>: the longest settle wait (default 120000; 0 skips it). */
export const settleFlag = (args) => Number(args.find((a) => a.startsWith('--settle='))?.slice(9) ?? 120000);
