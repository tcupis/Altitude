// Requires playwright-core on the Node search path and a running local server.
const { chromium } = require('playwright-core');
const assert = require('node:assert/strict');
const os = require('node:os');
const path = require('node:path');
const url = process.argv[2] || 'http://127.0.0.1:8876/flight_simulator.html';
const channel = process.argv[3] || 'chrome';
(async () => {
  const browser = await chromium.launch({
    headless: true,
    channel,
    args: ['--enable-gpu', '--ignore-gpu-blocklist'],
  });
  try {
    const page = await browser.newPage({ viewport: { width: 1920, height: 1080 } });
    const errors = [];
    page.on('pageerror', (e) => errors.push(e.toString()));
    page.on('console', (m) => {
      if (m.type() === 'error' || /shader error/i.test(m.text())) errors.push(m.text());
    });
    page.setDefaultTimeout(15000);
    await page.goto(url + '?test');
    await page.waitForFunction(() => window.sim?.frames > 2);
    async function snap(name) {
      const file = path.join(os.tmpdir(), 'altitude-' + channel + '-' + name + '.jpg');
      await page.screenshot({ path: file, quality: 87 });
    }
    async function perf(name) {
      await page.evaluate(() => {
        sim.timings = [];
      });
      await page.waitForFunction(() => sim.timings.length >= 125);
      const result = await page.evaluate(() => {
        const times = sim.timings.slice(-120).sort((a, b) => a - b);
        return {
          median: times[60].toFixed(1),
          p95: times[114].toFixed(1),
          fps: Math.round(120000 / times.reduce((a, b) => a + b)),
          draws: sim.view.r.info.render.calls,
          world: sim.view.world.stats,
        };
      });
      console.log(channel, name, result);
    }
    await snap('menu');
    await page.click('#launch');
    await page.waitForFunction(() => sim.view.world.stats.includes('map') && sim.view.world.tiles.size > 10);
    await page.waitForTimeout(1800);
    await perf('runway');
    await snap('runway');
    assert.equal(await page.evaluate(() => sim.guideStep()[2]), 'brake');
    await page.keyboard.press('b');
    await page.keyboard.down('w');
    await page.waitForTimeout(750);
    await page.keyboard.up('w');
    assert.ok(await page.evaluate(() => !sim.s.brake && sim.s.throttleTarget > 0.1));
    for (const key of ['1', '2', '3', '4', '5']) {
      await page.keyboard.press(key);
      await page.waitForTimeout(150);
      if (key === '1') await snap('cockpit');
    }
    await page.keyboard.press('i');
    await page.click('[data-fail=engine1]');
    await page.waitForFunction(() => !sim.s.engineRunning[0]);
    await page.click('#repair');
    assert.equal(await page.evaluate(() => sim.s.engineRunning[0]), false);
    await page.click('#close');
    await page.keyboard.press('n');
    await page.selectOption('[data-key=point]', '1');
    await page.click('#addCity');
    assert.equal(await page.evaluate(() => sim.nav.route[0].id), 'Paris');
    await page.click('#close');
    await page.keyboard.press('m');
    await page.click('#near');
    await page.click('#close');
    await page.keyboard.press('Escape');
    await page.click('#menuBtn');
    await page.click('#next');
    await page.selectOption('#spot', 'gate');
    await page.click('#launch');
    await page.waitForFunction(() => sim.s.grounded && !sim.s.battery);
    await page.click('#hints [data-do=battery]');
    assert.equal(await page.evaluate(() => sim.s.battery), true);
    await page.evaluate(() => sim.showMenu());
    await page.click('[data-mode=air]');
    await page.click('[data-air=sight]');
    await page.click('#placeSearch');
    await page.click('[data-place=london]');
    await page.click('#launch');
    await page.waitForFunction(() => !sim.staging, null, { timeout: 35000 });
    await page.waitForTimeout(3500);
    await perf('London');
    await snap('london');
    for (const weather of ['storm', 'clear', 'overcast', 'fog', 'scattered']) {
      await page.evaluate((w) => {
        sim.cfg.weather = w;
        sim.cfg.hour = w === 'clear' ? 23 : 10;
      }, weather);
      await page.waitForTimeout(240);
    }
    // Exercise the same 120 Hz autopilot and radio-guidance code as the running game.
    for (const type of ['c172', 'a380']) {
      await page.evaluate((type) => {
        sim.showMenu();
        if (sim.type !== type) sim.choose();
      }, type);
      await page.click('[data-air=approach]');
      await page.selectOption('#continent', 'Europe');
      await page.fill('#placeSearch', 'EGLL');
      await page.click('[data-code=EGLL]');
      await page.click('[data-mode=air]');
      await page.click('#launch');
      await page.click('[data-do=landingAssist]');
      const result = await page.evaluate(() => {
        const { s, nav, flight, cfg } = sim;
        for (let i = 0; i < 120 * 365 && !s.grounded; i++) {
          flight.step(1 / 120, { assist: true, throttle: 0 }, { ...cfg, ground: 25, ...nav.solve(s) });
        }
        return {
          ground: s.grounded,
          crash: s.crashed,
          td: s.lastLandingVs,
          cross: nav.info.cross,
          along: nav.info.along,
        };
      });
      console.log(type, result);
      assert.ok(
        result.ground &&
          !result.crash &&
          Math.abs(result.cross) < 24 &&
          result.along < 0 &&
          result.along > -2500,
      );
    }
    const wraps = await page.evaluate(() => {
      const s = sim.s;
      s.lat = 0;
      s.lon = 179.999999;
      s.heading = 90;
      s.grounded = false;
      s.alt = 2500;
      sim.flight.velocity = [0, 100, 0];
      sim.flight.step(1 / 120, {}, { ground: 0 });
      return s.lon;
    });
    assert.ok(wraps < -179);
    console.log('Errors:', errors);
    assert.equal(errors.length, 0);
  } finally {
    await browser.close();
  }
})().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
