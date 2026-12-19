// Focused menu regression. Requires a running local server and playwright-core.
const { chromium } = require('playwright-core');
const assert = require('node:assert/strict');
const os = require('node:os');
const path = require('node:path');

const url = process.argv[2] || 'http://127.0.0.1:8879/flight_simulator.html?test';
const channel = process.argv[3] || 'chrome';

(async () => {
  const browser = await chromium.launch({ headless: true, channel, args: ['--enable-gpu', '--ignore-gpu-blocklist'] });
  try {
    const context = await browser.newContext({ viewport: { width: 1600, height: 1000 } });
    const page = await context.newPage();
    page.setDefaultTimeout(20000);
    const errors = [];
    page.on('pageerror', e => errors.push(e.toString()));
    page.on('console', m => { if (m.type() === 'error' || /shader error/i.test(m.text())) errors.push(m.text()); });
    const target = new URL(url);
    target.searchParams.set('test', '');
    await page.goto(target.href);
    await page.waitForSelector('#continent');
    await page.waitForFunction(() => sim?.view?.active?.imported, null, { timeout: 90000 });
    await page.screenshot({ path: path.join(os.tmpdir(), 'gtj-menu.jpg') });
    await page.waitForFunction(() => sim.nav.airports.size > 1);
    assert.ok(await page.evaluate(() => [...sim.menu.groups.values()].flat().length === sim.nav.airports.size));
    await page.click('#next');
    await page.waitForFunction(() => sim.type === 'c172' && sim.view.active.imported);
    await page.click('#prev');
    await page.waitForFunction(() => sim.type === 'a380' && sim.view.active.imported);
    await page.selectOption('#continent', { label: 'North America' });
    await page.fill('#placeSearch', 'KJFK');
    await page.locator('#places button[data-code="KJFK"]').waitFor();
    await page.click('#places button[data-code="KJFK"]');
    assert.equal(await page.evaluate(() => sim.menu.code), 'KJFK');
    const spot = page.locator('#spot');
    assert.ok(await spot.locator('option').count() > 0, 'runway options should load for KJFK');
    await page.click('#startMode button[data-mode="air"]');
    assert.equal(await page.locator('#startMode button[data-mode="air"]').getAttribute('aria-pressed'), 'true');
    assert.equal(await page.evaluate(() => sim.menu.code), 'KJFK');
    assert.ok(await page.locator('#spot').isVisible(), 'runway selector stays available for approach selection');
    await page.click('[data-air=sight]');
    assert.equal(await page.evaluate(() => sim.menu.code), 'KJFK', 'sight mode preserves selected airport');
    await page.fill('#placeSearch', 'niagara');
    await page.locator('[data-place=niagara]').waitFor();
    await page.click('[data-place=niagara]');
    assert.equal(await page.evaluate(() => sim.menu.choice().kind), 'sight');
    assert.ok(await page.locator('#spot').isHidden());
    await page.click('[data-air=approach]');
    assert.equal(await page.evaluate(() => sim.menu.code), 'KJFK', 'approach restores airport selection');
    await page.click('#startMode button[data-mode="ground"]');
    assert.ok(await page.locator('#spot').isVisible());
    assert.ok(await page.locator('#airMode').isHidden(), 'ground mode hides airborne selector');

    for (const w of ['clear', 'rain', 'snow', 'fog', 'storm']) {
      await page.selectOption('#weather', w);
      assert.equal(await page.locator('#weather').inputValue(), w);
      await page.waitForFunction(w => sim.previewKey === w + '/KJFK', w);
      const preview = await page.evaluate(() => {
        const w = sim.view.frame.wx;
        return { snow: w.snow, weather: w.weather, cover: w.cover, precip: w.precip, storm: w.storm, visibility: w.visibility, kind: w.kind };
      });
      if (w === 'clear') assert.equal(preview.cover, 0);
      if (w === 'fog') assert.ok(preview.visibility < 1);
      if (w === 'rain' || w === 'snow') assert.ok(preview.precip > 0 && (preview.snow > .5) === (w === 'snow'));
      if (w === 'storm') assert.ok(preview.storm > 0);
      console.log('weather preview', w, preview);
      await page.screenshot({ path: path.join(os.tmpdir(), `gtj-menu-${w}.jpg`) });
    }
    await page.selectOption('#hour', '23');
    await page.waitForFunction(() => sim.view.frame.sunDir.y < 0);
    await page.screenshot({ path: path.join(os.tmpdir(), 'gtj-menu-night.jpg') });
    await page.selectOption('#hour', '9');

    await page.waitForFunction(() => window.sim && window.sim.frames > 2);
    await page.click('#startMode button[data-mode="air"]');
    const timing = await page.evaluate(async () => {
      const times = [];
      let prev;
      await new Promise(resolve => {
        function frame(now) { if (prev != null) times.push(now - prev); prev = now; if (times.length < 20) requestAnimationFrame(frame); else resolve(); }
        requestAnimationFrame(frame);
      });
      times.sort((a,b) => a-b);
      return { medianMs: +times[10].toFixed(2), p95Ms: +times[18].toFixed(2), frames: times.length };
    });
    console.log(channel, 'frame timing', timing);
    await page.click('#launch');
    await page.waitForFunction(() => window.sim && sim.staged?.kind === 'final' && !sim.s.grounded, null, { timeout: 90000 });
    const airborne = await page.evaluate(() => ({ grounded: sim.s.grounded, alt: sim.s.alt, kind: sim.staged?.kind }));
    console.log('launch state', airborne);
    assert.equal(airborne.kind, 'final');
    assert.equal(airborne.grounded, false);
    await page.screenshot({ path: path.join(os.tmpdir(), 'gtj-menu-launch.jpg') });
    console.log('browser errors', errors);
    assert.deepEqual(errors, []);
  } finally { await browser.close(); }
})().catch(e => { console.error(e); process.exitCode = 1; });
