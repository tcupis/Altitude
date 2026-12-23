// The page in a real browser, without the internet: it starts, flies, and recovers from the
// failures that once froze or emptied it. Starts its own server.
// Usage: node tests/smoke.cjs   (needs playwright and its Chromium)
const { chromium } = require('playwright');
const http = require('node:http'),
  fs = require('node:fs'),
  path = require('node:path'),
  assert = require('node:assert/strict');
const root = path.resolve(__dirname, '../..');
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.glb': 'model/gltf-binary', '.svg': 'image/svg+xml', '.webp': 'image/webp', '.jpg': 'image/jpeg', '.png': 'image/png' };
const server = http.createServer((req, res) => {
  const file = path.join(root, path.normalize(decodeURIComponent(new URL(req.url, 'http://x').pathname)));
  if (!file.startsWith(root + path.sep) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) return res.writeHead(404).end();
  res.writeHead(200, { 'content-type': TYPES[path.extname(file)] || 'application/octet-stream' });
  fs.createReadStream(file).pipe(res);
});

(async () => {
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const base = `http://127.0.0.1:${server.address().port}/flight_simulator.html?test`;
  const browser = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
  const errors = [];
  let refuse = () => false;
  // Each visit is a separate page of one browser profile, so storage carries over.
  const context = await browser.newContext({ viewport: { width: 640, height: 400 } });
  await context.route('**/*', (route) => {
    const url = new URL(route.request().url());
    if (url.hostname !== '127.0.0.1') return route.abort();
    return refuse(url) ? route.fulfill({ status: 503, body: 'busy' }) : route.continue();
  });
  const visit = async () => {
    const page = await context.newPage();
    page.setDefaultTimeout(60000);
    page.on('pageerror', (e) => errors.push(e.message));
    await page.goto(base);
    await page.waitForFunction(() => window.sim?.view.active?.imported && sim.frames > 2);
    // Software drawing is slow, so draw little.
    await page.evaluate(() => { sim.view.autoScale = false; sim.view.scale = 0.3; sim.view.resize(); });
    return page;
  };
  const step = async (name, run) => {
    const t = Date.now();
    await run();
    console.log(`  ${name} (${((Date.now() - t) / 1000).toFixed(1)} s)`);
  };
  const frames = (page, n) => page.evaluate((n) => (window.until = sim.frames + n), n).then(() => page.waitForFunction(() => sim.frames >= until));
  try {
    let page;
    await step('a failed airport download says so, and can be repeated', async () => {
      refuse = (url) => /airports-\w+\.json/.test(url.pathname);
      page = await visit();
      await page.waitForSelector('#airportRetry', { state: 'visible' });
      assert.equal(await page.isVisible('#resume'), false, 'nothing to continue on a first visit');
      assert.equal(await page.evaluate(() => sim.nav.airports.size), 1);
      refuse = () => false;
      await page.click('#airportRetry');
      await page.waitForFunction(() => sim.nav.airports.size > 29000);
      await page.waitForSelector('#airportRetry', { state: 'hidden' });
      assert.ok(await page.evaluate(() => sim.menu.groups.size > 4), 'the menu lists the airports that came later');
    });
    await step('a flight starts and moves', async () => {
      await page.click('#launch');
      await page.waitForFunction(() => sim.playing && sim.flight.time > 0.5);
      assert.equal(await page.evaluate(() => !document.getElementById('play').hidden && document.getElementById('menu').hidden), true);
    });
    await step('one bad frame is skipped', async () => {
      await page.evaluate(() => {
        const draw = sim.view.render;
        sim.view.render = () => { sim.view.render = draw; throw new Error('test fault'); };
      });
      await frames(page, 3);
      assert.equal(await page.evaluate(() => sim.halted || sim.modal.open || false), false);
    });
    await step('lasting errors stop the flight with a message', async () => {
      await page.evaluate(() => { const v = sim.view, draw = v.render; v.render = () => { throw new Error('test fault'); }; window.mend = () => (v.render = draw); });
      await page.waitForFunction(() => sim.modal.open && sim.panels.name === 'fault');
      assert.match(await page.textContent('#content'), /repeated errors/);
      await page.evaluate(() => mend());
      await page.click('#done');
      await frames(page, 3);
      assert.equal(await page.evaluate(() => sim.modal.open || sim.paused || Boolean(sim.halted)), false);
    });
    await step('lost graphics come back complete', async () => {
      // Count what is drawn in the cloud weather map, which is made once on the GPU.
      const drawn = () => page.evaluate(() => {
        const target = sim.view.atmos.weatherTarget, data = new Uint8Array(64 * 64 * 4);
        sim.view.r.readRenderTargetPixels(target, 0, 0, 64, 64, data);
        return data.filter(Boolean).length;
      });
      // The spread of brightness over the picture: an empty or black one has none.
      const contrast = async () => {
        const shot = (await page.locator('canvas').first().screenshot()).toString('base64');
        return page.evaluate(async (shot) => {
          const image = await createImageBitmap(await (await fetch('data:image/png;base64,' + shot)).blob()),
            c = new OffscreenCanvas(64, 40).getContext('2d');
          c.drawImage(image, 0, 0, 64, 40);
          const light = [...c.getImageData(0, 0, 64, 40).data].filter((_, i) => i % 4 === 1),
            mean = light.reduce((a, b) => a + b) / light.length;
          return Math.sqrt(light.reduce((a, b) => a + (b - mean) ** 2, 0) / light.length);
        }, shot);
      };
      const before = await drawn(),
        spread = await contrast();
      assert.ok(before > 1000);
      await page.evaluate(() => (window.gl = sim.view.r.getContext().getExtension('WEBGL_lose_context')).loseContext());
      await page.waitForFunction(() => sim.modal.open && sim.panels.name === 'graphics' && sim.paused);
      await page.keyboard.press('Escape');
      await frames(page, 2);
      assert.equal(await page.evaluate(() => sim.modal.open), true, 'the message stays while there is nothing to show');
      await page.evaluate(() => gl.restoreContext());
      await page.waitForFunction(() => sim.panels.name === 'pause' && !sim.view.lost);
      await page.click('#done');
      await frames(page, 4);
      assert.equal(await drawn(), before);
      const after = await contrast();
      assert.ok(spread > 10 && Math.abs(after - spread) < spread * 0.4, `picture ${spread.toFixed(1)} -> ${after.toFixed(1)}`);
      if (process.env.SHOTS) await page.screenshot({ path: path.join(process.env.SHOTS, 'restored.png') });
    });
    let left;
    await step('settings and the flight survive a reload', async () => {
      left = await page.evaluate(() => {
        sim.cfg.sens = 1.7;
        sim.saveSettings();
        sim.flight.action('flapsDown');
        return { type: sim.type, dest: sim.nav.dest.id };
      });
      await page.reload();
      await page.waitForFunction(() => window.sim?.view.active?.imported && sim.frames > 2);
      assert.equal(await page.evaluate(() => sim.cfg.sens), 1.7);
      assert.equal(await page.isVisible('#resume'), true);
      await page.evaluate(() => { sim.view.autoScale = false; sim.view.scale = 0.3; sim.view.resize(); });
      await page.click('#resume');
      await page.waitForFunction(() => sim.playing);
      const now = await page.evaluate(() => ({ type: sim.type, dest: sim.nav.dest.id }));
      assert.deepEqual(now, left);
    });
    await step('scenery workers that fail are replaced', async () => {
      await page.close();
      refuse = (url) => url.pathname.endsWith('/tile-worker.js');
      page = await visit();
      await page.click('#launch');
      await page.waitForFunction(() => sim.view.world && (sim.view.world.failedAt || !sim.view.world.workers.length));
      assert.equal(await page.evaluate(() => [...sim.view.world.tiles.values()].some((t) => t.dem)), false, 'no ground without workers');
      refuse = () => false;
      const full = () => page.waitForFunction(() => sim.view.world.workers.length >= 2 && sim.view.world.workers.every((w) => w.answered));
      await full();
      // The heights around Heathrow come with the simulator, so they load without the internet.
      await page.waitForFunction(() => [...sim.view.world.tiles.values()].some((t) => t.dem));
      // A worker that crashes later is replaced too, and its tiles wait.
      const held = await page.evaluate(() => {
        const w = sim.view.world,
          worker = w.workers[0],
          tile = [...w.tiles.values()].find((t) => !t.pending);
        tile.pending = tile.attempted = true;
        tile.job = ++w.jobId;
        w.jobs.set(tile.job, tile);
        worker.tasks.add(tile.job);
        worker.dispatchEvent(new ErrorEvent('error', { message: 'test fault' }));
        return { wait: tile.retryAt - performance.now(), pending: tile.pending, gone: !w.workers.includes(worker) };
      });
      assert.ok(held.gone && !held.pending && held.wait > 19000, JSON.stringify(held));
      await page.waitForFunction(() => sim.view.world.workers.length === sim.view.world.crew);
      // The airfield loader starts a new worker after a failure.
      const answer = await page.evaluate(async () => {
        const f = sim.nav.fields,
          ask = () => f.ask({ type: 'locate', row: {} }).then(() => 'answered', (e) => e.message),
          first = ask();
        f.worker.dispatchEvent(new ErrorEvent('error', { message: 'test fault' }));
        const dead = !f.worker;
        return { first: await first, dead, second: await Promise.race([ask(), new Promise((r) => setTimeout(r, 30000, 'silent'))]) };
      });
      assert.ok(answer.dead && answer.first === 'test fault' && answer.second !== 'silent', JSON.stringify(answer));
    });
    assert.deepEqual(errors, []);
    console.log('Browser checks passed.');
  } finally {
    await browser.close();
    server.close();
  }
})().catch((error) => {
  console.error(error);
  process.exit(1);
});
