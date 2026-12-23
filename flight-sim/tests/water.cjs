// Run with a local HTTP server and playwright-core, like browser.cjs.
const { chromium } = require('playwright-core');
const assert = require('node:assert/strict');
const path = require('node:path');
const os = require('node:os');
const url = new URL(process.argv[2] || 'http://127.0.0.1:8879/flight_simulator.html');
url.searchParams.set('test', '');
const channel = process.argv[3] || 'msedge';
const label = process.argv[4] || 'water';
(async () => {
  const browser = await chromium.launch({ headless:true, channel, args:['--enable-gpu','--ignore-gpu-blocklist'] });
  try {
    const page = await browser.newPage({ viewport:{width:1200,height:720} });
    const errors = [];
    page.on('pageerror', e => { console.error(e.stack); errors.push(e.stack); });
    page.on('console', m => {
      if (m.type() === 'error' || /shader error|feedback loop|scenery tile fallback/i.test(m.text())) {
        if (errors.length < 4) console.error(m.text().slice(0,1600));
        errors.push(m.text().slice(0,200));
      }
    });
    page.setDefaultTimeout(60000);
    await page.goto(url.href);
    await page.waitForFunction(() => window.sim?.view.active.imported);
    await page.click('[data-plane=c172]');
    await page.waitForFunction(() => sim.type === 'c172' && sim.view.active.imported);
    await page.click('[data-mode=air]');
    await page.click('[data-mode=sight]');
    for (const [id, lat, lon, alt, heading] of [
      ['dover', 51.128, 1.343, 360, 71],
      ['london', 51.506, -.059, 270, 265],
    ]) {
      await page.fill('#placeSearch', id);
      await page.click('[data-place=' + id + ']');
      await page.click('#launch');
      await page.evaluate(({lat,lon,alt,heading}) => {
        // Hold a repeatable viewpoint while scenery streams and waves move.
        sim.view.autoScale = false;
        sim.view.tilt = .29;
        sim.staging = 0;
        sim.flight.step = () => {};
        Object.assign(sim.s, {lat,lon,alt,heading});
        document.getElementById('play').hidden = true;
      }, {lat,lon,alt,heading});
      await page.waitForFunction(() => {
        const world = sim.view.world;
        return world.selectionLat === sim.s.lat && world.selectionLon === sim.s.lon &&
          [...world.visible].filter(k => world.tiles.get(k)?.vector).length >= 50;
      });
      for (const variant of ['day','sunset','low','wind']) {
        await page.evaluate(v => {
          sim.cfg.hour = v === 'sunset' ? 17.6 : 9;
          sim.cfg.reflections = v !== 'low';
          sim.view.frame.quality = v === 'low' ? 0 : 2;
          sim.cfg.windSpeed = v === 'wind' ? 32 : 4;
          sim.weather.reset();
          sim.timings = [];
        },variant);
        await page.waitForFunction(() => sim.timings.length >= 35);
        const stats = await page.evaluate(() => {
          const times = sim.timings.slice(-30).sort((a,b) => a-b);
          return {median: times[15].toFixed(1), p95: times[28].toFixed(1), draws:sim.view.r.info.render.calls,
            ...sim.view.r.info.memory, world:sim.view.world.stats, probe:!!sim.view.frame.waterEnvironment};
        });
        console.log(id,variant,stats);
        assert.deepEqual(errors, []);
        assert.equal(stats.probe, variant !== 'low');
        assert.equal(await page.evaluate(() => sim.view.r.getContext().getError()), 0);
        await page.screenshot({path:path.join(os.tmpdir(),[label,id,variant].join('-')+'.jpg'), quality:92});
      }
      await page.evaluate(() => {
        sim.cfg.windSpeed = 4;
        sim.cfg.reflections = true;
        sim.view.frame.quality = 2;
        sim.showMenu();
      });
    }
    assert.deepEqual(errors, []);
  } finally { await browser.close(); }
})().catch(e => {console.error(e); process.exitCode=1;});
