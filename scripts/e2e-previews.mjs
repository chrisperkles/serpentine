// PORT=5275 node scripts/e2e-previews.mjs against the isolated preview from bake-previews.mjs.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { chromium } from 'playwright';

const port = Number(process.env.PORT);
if (!Number.isInteger(port) || port < 1024 || port > 65535 || port === 5198 || port === 5199)
  throw Error('Use an isolated preview server');
const routes = JSON.parse(readFileSync('public/routes/index.json', 'utf8'));
const shots = JSON.parse(readFileSync('src/ui/home/roadShots.json', 'utf8'));
const timing = JSON.parse(readFileSync('src/ui/home/flyoverTiming.json', 'utf8'));
const browser = await chromium.launch({ channel: 'chrome', headless: true });
try {
  const page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
  const errors = [],
    clips = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('request', (r) => {
    if (r.url().endsWith('.webm')) clips.push(new URL(r.url()).pathname);
  });
  await page.goto(`http://localhost:${port}/?nobt=1`);
  await page.getByRole('button', { name: /^Let.s ride/ }).click();
  await page.getByRole('button', { name: 'Done', exact: true }).click();
  const tile = page.locator('.preview-tile');
  const video = page.locator('dialog video');
  const playing = () =>
    page.waitForFunction(() => {
      const v = document.querySelector('dialog video');
      return v && v.muted && v.loop && !v.paused && v.currentTime > 0 && v.readyState >= 2;
    });
  for (const [i, route] of routes.entries()) {
    await page.locator('.route-row').filter({ hasText: route.name }).click();
    await page.waitForFunction((id) => {
      const img = document.querySelector('.preview-tile img');
      return img?.naturalWidth && img.src.endsWith('/' + id + '.jpg');
    }, route.id);
    assert.equal(clips.length, 2 * i, 'No video should load while browsing routes');
    await tile.click();
    await playing();
    assert.equal(clips[2 * i], '/previews/road/' + route.id + '.webm');
    const shot = shots[route.id];
    await video.evaluate((v) => {
      v.pause();
      v.currentTime = 4;
    });
    await page.waitForFunction(
      (expected) => {
        const km = parseFloat(document.querySelector('dialog footer span').textContent);
        return Math.abs(km * 1000 - expected) < 7;
      },
      shot.start + 4 * shot.speed,
    );
    await page.getByRole('button', { name: 'Full route', exact: true }).click();
    await playing();
    assert.equal(clips[2 * i + 1], '/previews/' + route.id + '.webm');
    const duration = await video.evaluate((v) => {
      v.pause();
      return v.duration;
    });
    assert.ok(Math.abs(duration - timing.seconds) < 0.05);
    for (const progress of [0.5, 1]) {
      const time = duration * (timing.start + progress * (timing.finish - timing.start));
      await video.evaluate((v, t) => {
        v.currentTime = t;
      }, time);
      await page.waitForFunction((p) => {
        const [distance, total] = document.querySelector('dialog footer').textContent.split(' / ').map(parseFloat);
        return Math.abs(distance / total - p) < 0.02;
      }, progress);
    }
    await page.keyboard.press('Escape');
    await video.waitFor({ state: 'detached' });
    assert.ok(await tile.evaluate((b) => document.activeElement === b && !window.__session));
    console.log('ok', route.id);
  }
  assert.deepEqual(errors, []);
} finally {
  await browser.close();
}
