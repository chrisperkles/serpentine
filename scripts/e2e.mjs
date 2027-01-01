// End-to-end: home → simulator → pick climb + workout → ride → end → summary → .fit → history
// npm run e2e -- --fxaa runs the ride on Fast with FXAA instead of Beautiful.
import assert from 'node:assert/strict';
import { chromium } from './browser.mjs';
import { BlendFunction } from 'postprocessing';
import pkg from '../package.json' with { type: 'json' };
const browser = await chromium.launch({ channel: 'chrome', headless: true, args: [...(process.platform === 'darwin' ? ['--use-angle=metal'] : []), '--enable-gpu', '--ignore-gpu-blocklist'] });
const ctx = await browser.newContext({ viewport: { width: 1600, height: 900 }, acceptDownloads: true });
// A fresh profile would open the welcome or the release notes over Settings.
await ctx.addInitScript((version) => {
  localStorage.setItem('serpentine.welcomed', 'true');
  localStorage.setItem('serpentine.newsSeen', version);
}, pkg.version);
const page = await ctx.newPage();
const errors = [];
page.on('pageerror', (e) => errors.push(e.message));
page.on('console', (m) => { if (m.type() === 'error' && !m.text().includes('404')) errors.push(m.text()); });
const step = (s) => console.log(`· ${s}`);
const rideWithFxaa = process.argv.includes('--fxaa');

await page.goto(`http://localhost:${process.env.PORT ?? 5199}/?nobt=1`);
await page.getByRole('button', { name: 'Settings', exact: true }).click();
const graphics = page.getByRole('radiogroup', { name: 'Graphics quality' });
const selectQuality = (name) => graphics.getByRole('radio', { name }).click();
const smoothing = page.getByRole('radiogroup', { name: 'Edge smoothing' });
const msaaOption = smoothing.getByRole('radio', { name: /MSAA/ });
const fxaaOption = smoothing.getByRole('radio', { name: 'FXAA' });

const MSAA = { samples: 4, blend: BlendFunction.DST };
const FXAA = { samples: 0, blend: BlendFunction.SRC };
async function checkSmoothing(expected) {
  await page.waitForFunction(({ samples, blend }) => {
    const { composer, ao, finish, fxaa } = window.engine;
    return composer.multisampling === samples && fxaa.blendMode.blendFunction === blend &&
      ao.enabled && composer.passes.includes(finish) && finish.effects.includes(fxaa) &&
      finish.effects.some((effect) => effect.name === 'BloomEffect');
  }, expected);
}

await selectQuality('Fast');
assert.equal(await msaaOption.isChecked(), true);
await checkSmoothing(MSAA);
await fxaaOption.click();
await checkSmoothing(FXAA);
await page.reload();
await page.getByRole('button', { name: 'Settings', exact: true }).click();
assert.equal(await fxaaOption.isChecked(), true);
await checkSmoothing(FXAA);
for (const name of ['Balanced', 'Beautiful']) {
  await selectQuality(name);
  assert.equal(await smoothing.count(), 0);
  await checkSmoothing(MSAA);
}
await selectQuality('Fast');
await checkSmoothing(FXAA);
await msaaOption.click();
await checkSmoothing(MSAA);
if (rideWithFxaa) await fxaaOption.click();
else await selectQuality('Beautiful');
step('Fast remembers edge smoothing and leaves the other presets alone');
await page.getByRole('checkbox', { name: /Keyboard simulator/ }).click();
await page.getByRole('checkbox', { name: /Keyboard simulator/, checked: true }).waitFor();
step('simulator on');
await page.getByRole('button', { name: 'Ride', exact: true }).click();
await page.locator('.route-row', { hasText: 'Kitzbüheler Horn' }).click();
await page.getByRole('radio', { name: 'Hold watts' }).click();
const startLabel = await page.locator('.start-main').textContent();
step(`start button: "${startLabel}"`);
await page.locator('.start').click();
await page.waitForSelector('.loading');
step('loading screen');
await page.screenshot({ path: 'shots/e2e-loading.png' });
await page.waitForSelector('.hud', { timeout: 120000 });
await checkSmoothing(rideWithFxaa ? FXAA : MSAA);
step('hud visible, status ready');
await page.waitForTimeout(1500);
await page.screenshot({ path: 'shots/e2e-ready.png' });
for (let i = 0; i < 6; i++) await page.keyboard.press('ArrowUp');
await page.waitForTimeout(20000);
for (let i = 0; i < 3; i++) await page.keyboard.press('BracketRight');
await page.keyboard.press('Equal');
await page.waitForTimeout(3000);
console.log('gearbox:', await page.locator('.gearbox').first().textContent().catch(() => 'none'));
await page.screenshot({ path: 'shots/e2e-riding.png' });
const hud = await page.evaluate(() => ({
  power: document.querySelector('.hud-power .value')?.textContent,
  stats: [...document.querySelectorAll('.hud-stats .stat')].map((s) => s.textContent),
  groups: [...document.querySelectorAll('.hud-group .stat')].map((s) => s.textContent),
  interval: document.querySelector('.hud-workout .interval')?.textContent,
}));
step(`riding: ${JSON.stringify(hud)}`);
await page.keyboard.press('Digit2');
await page.waitForTimeout(2500);
await page.screenshot({ path: 'shots/e2e-drone.png' });
await page.keyboard.press('Digit3');
await page.waitForTimeout(2500);
await page.screenshot({ path: 'shots/e2e-moto.png' });
await page.keyboard.press('Digit1');
await page.waitForTimeout(12000);
await page.keyboard.press('Escape');
await page.getByRole('button', { name: 'Save and finish' }).click();
await page.waitForSelector('.summary');
step('summary visible');
await page.waitForTimeout(800);
await page.screenshot({ path: 'shots/e2e-summary.png' });
const [dl] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: /Download \.fit/ }).click()]);
const path = `shots/${dl.suggestedFilename()}`;
await dl.saveAs(path);
step(`downloaded ${path}`);
await page.getByRole('button', { name: 'Back to climbs' }).click();
await page.waitForSelector('.ride-tab');
step(`hero after ride: ${await page.locator('.hero-stats').textContent()}`);
await page.getByRole('button', { name: 'History', exact: true }).click();
await page.waitForSelector('.history-embedded .ride-table tr');
step(`history page rides: ${await page.locator('.ride-table tr').count()}`);
await page.waitForTimeout(500);
await page.screenshot({ path: 'shots/e2e-history.png' });
await page.locator('.ride-table tr').first().click();
await page.waitForSelector('.summary');
step(`detail: ${await page.locator('.s-title').textContent()}`);
await page.screenshot({ path: 'shots/e2e-home-after.png', fullPage: false });
console.log(errors.length ? `ERRORS:\n${errors.join('\n')}` : 'no page errors');
await browser.close();
assert.deepEqual(errors, []);
