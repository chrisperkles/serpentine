// PORT=5285 node scripts/e2e-loops.mjs [route ...] against an isolated production preview.
// A route can load successfully while its people and vehicles never initialise.
import assert from 'node:assert/strict';
import { chromium } from 'playwright';

const port = Number(process.env.PORT);
if (!Number.isInteger(port) || port < 1024 || port > 65535 || port === 5198 || port === 5199)
  throw Error('Use an isolated preview server');
const starts = { banff: 150, rio: 6000, london: 12170 };
const selected = process.argv.slice(2);
const browser = await chromium.launch({
  channel: 'chrome', headless: true, args: ['--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist'],
});
try {
  for (const id of selected.length ? selected : Object.keys(starts)) {
    assert.ok(Object.hasOwn(starts, id));
    const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
    const errors = [];
    page.on('pageerror', e => errors.push(e.message));
    page.on('console', m => {
      if (/shader error|context lost|WebGLProgram/i.test(m.text())) errors.push(m.text().slice(0, 300));
    });
    await page.goto(`http://localhost:${port}/?ride=${id}&at=${starts[id]}&nobt=1&sim=1&go=0&cam=chase&time=noon`);
    await page.waitForFunction(() => window.__ready || window.__error, null, { timeout: 150000 });
    assert.ok(!(await page.evaluate(() => window.__error)));
    await page.waitForFunction(() => {
      const e = window.engine;
      return e.world.trees && !e.world.life.pending && e.stats.pending === 0 && !e.world.terrain.coarseAtCamera;
    }, null, { timeout: 90000 });
    const report = await page.evaluate(async () => {
      const e = window.engine;
      e.paused = true;
      e.setOnFrame();
      e.setQuality('high');
      e.setBatterySaver(false);
      e.riderSpeed = 9;
      e.riderCadence = 86;
      const { life, route } = e.world;
      const people = life.rio ? life.rio.agents : life.walkers;
      const at = e.riderS;
      const sample = () => people.filter(a => a.obj.visible && a.obj.position.distanceTo(e.camera.position) < 210);
      for (let i = 0; i < 10; i++) e.frame(1 / 60);
      const positions = sample().map(a => [a.obj, a.obj.position.clone()]);
      for (let i = 0; i < 60; i++) {
        e.riderS = at + i * 0.15;
        e.frame(1 / 60);
        if (i % 5 === 0) await new Promise(resolve => requestAnimationFrame(resolve));
      }
      const moving = positions.filter(([obj, old]) => obj.visible && obj.position.distanceTo(old) > 0.3).length;
      const blocked = life.rio?.agents.filter(a => a.obj.visible && Math.abs(a.lat - e.lateral) < 1).length;
      return { id: route.id, loop: route.loop, moving, blocked, trees: e.stats.trees, buildings: e.stats.buildings };
    });
    console.log(report);
    assert.deepEqual(errors, []);
    assert.equal(report.id, id);
    assert.ok(report.loop && report.trees > 0 && report.buildings > 0);
    assert.ok(report.moving > 0, 'No nearby moving pedestrians on ' + id);
    if (id === 'rio') assert.equal(report.blocked, 0, 'Keep the cyclist lane clear');
    await page.close();
  }
} finally {
  await browser.close();
}
