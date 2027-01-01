// Playwright's chromium with map tiles kept on disk between runs. Every page Playwright opens starts with an empty
// cache, so each shot used to download its whole view again (tens of MB).
// The tiles live outside the repo, in ~/.cache/serpentine/tiles, shared by every port, worktree and parallel run.
// One folder per month; a tile is used until the end of the month after it was fetched. Delete the folder to start fresh.
import { createHash, randomUUID } from 'node:crypto';
import { mkdirSync, readdirSync, rmSync } from 'node:fs';
import { readFile, rename, writeFile } from 'node:fs/promises';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { chromium as playwright } from 'playwright';

const ROOT = join(homedir(), '.cache', 'serpentine', 'tiles');
// the imagery and elevation hosts of src/geo/imagery.ts and elevation.ts
const TILES = /^https:\/\/(server\.arcgisonline\.com\/ArcGIS\/rest\/services\/World_Imagery\/|mapsneu\.wien\.gv\.at\/basemap\/|www\.ign\.es\/wmts\/pnoa-ma|data\.geopf\.fr\/wmts|geoservices\.buergernetz\.bz\.it\/mapproxy\/|maps\.six\.nsw\.gov\.au\/arcgis\/rest\/services\/public\/NSW_Imagery\/|tiles\.maps\.eox\.at\/wmts\/|s3\.amazonaws\.com\/elevation-tiles-prod\/)/;

const month = (back) => {
  const d = new Date();
  return new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() - back, 1)).toISOString().slice(0, 7);
};

/** Tiles served from disk and downloaded by this process. */
export const tileStats = { cached: 0, fetched: 0, fetchedBytes: 0 };

async function serve(route) {
  const url = route.request().url();
  const name = createHash('sha1').update(url).digest('hex');
  for (const m of [month(0), month(1)]) {
    const body = await readFile(join(ROOT, m, name)).catch(() => null);
    if (!body) continue;
    tileStats.cached++;
    return route.fulfill({
      body,
      contentType: body[0] === 0x89 ? 'image/png' : 'image/jpeg',
      headers: { 'access-control-allow-origin': '*' },
    });
  }
  // Chrome downloads it, not route.fetch: Node took 5 s to reach Esri where Chrome takes 0.6
  await route.continue();
  const response = await route.request().response();
  const body = await response.body();
  tileStats.fetched++;
  tileStats.fetchedBytes += body.length;
  // only real images: an error page must not stick
  if (response.status() !== 200 || (body[0] !== 0x89 && body[0] !== 0xff)) return;
  const file = join(ROOT, month(0), name);
  const tmp = `${file}.${randomUUID()}`;
  // renamed into place, so a parallel run never reads half a tile
  await writeFile(tmp, body).then(() => rename(tmp, file)).catch(() => rmSync(tmp, { force: true }));
}

async function cacheTiles(context) {
  // the app's own tile cache (public/sw.js) would fetch from its worker, where routes don't reach
  await context.addInitScript(() => {
    if (self.ServiceWorkerContainer) ServiceWorkerContainer.prototype.register = () => Promise.reject(new Error('off in captures'));
  });
  // a page that closes mid-tile, or a host that fails, only costs the saved copy
  await context.route(TILES, (route) => serve(route).catch(() => route.abort().catch(() => {})));
}

export const chromium = {
  async launch(options) {
    mkdirSync(join(ROOT, month(0)), { recursive: true });
    for (const m of readdirSync(ROOT)) if (m < month(1)) rmSync(join(ROOT, m), { recursive: true, force: true });
    const browser = await playwright.launch(options);
    const newContext = browser.newContext.bind(browser);
    // browser.newPage opens its context through newContext too
    browser.newContext = async (o) => {
      const context = await newContext(o);
      await cacheTiles(context);
      return context;
    };
    return browser;
  },
};
