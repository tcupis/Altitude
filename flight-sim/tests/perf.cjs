// Frame cost by scene: CPU time, GPU time of every render pass, and the costliest
// functions. Run alone, with the server up:
//   node flight-sim/tests/perf.cjs http://127.0.0.1:8876/flight_simulator.html chrome [scene,scene]
// Environment: SIZE=3840x2160, VSYNC=1 to cap at the display rate, SHOTS=folder, OUT=file.json.
// Requires playwright-core on the Node search path. Drawing scale is locked at full.
const { chromium } = require('playwright-core');
const fs = require('node:fs');
const path = require('node:path');
const url = new URL(process.argv[2] || 'http://127.0.0.1:8876/flight_simulator.html');
url.searchParams.set('test', '');
const channel = process.argv[3] || 'chrome';
const only = process.argv[4] && process.argv[4] !== 'all' ? process.argv[4].split(',') : null;
const shots = process.env.SHOTS;
const [width, height] = (process.env.SIZE || '1920x1080').split('x').map(Number);

const at = (o) => ({ lat: 51.47, lon: -0.45, alt: 300, heading: 90, view: 0, weather: 'scattered', hour: 9, jet: true, ...o });
const scenes = {
  runway: at({ ground: true }),
  cockpit: at({ ground: true, view: 1 }),
  city: at({ lat: 51.505, lon: -0.14, alt: 450 }),
  cityNight: at({ lat: 51.505, lon: -0.14, alt: 450, hour: 22 }),
  cruise: at({ lat: 51.3, lon: 0.4, alt: 3600 }),
  storm: at({ lat: 51.49, lon: -0.3, alt: 420, weather: 'storm', view: 1 }),
  cessna: at({ lat: 51.5, lon: -0.2, alt: 500, view: 1, jet: false }),
};

(async () => {
  const browser = await chromium.launch({
    headless: true,
    channel,
    args: ['--enable-gpu', '--ignore-gpu-blocklist', ...(process.env.VSYNC ? [] : ['--disable-gpu-vsync', '--disable-frame-rate-limit'])],
  });
  const all = {};
  try {
    const page = await browser.newPage({ viewport: { width, height } });
    page.on('pageerror', (e) => console.log('page error', e.toString()));
    page.on('console', (m) => m.type() === 'error' && !/Failed to load/.test(m.text()) && console.log(m.text()));
    page.setDefaultTimeout(60000);
    const cdp = await page.context().newCDPSession(page);
    await cdp.send('Profiler.enable');
    await cdp.send('Profiler.setSamplingInterval', { interval: 200 });
    for (const [name, o] of Object.entries(scenes)) {
      if (only && !only.includes(name)) continue;
      await page.goto(url.href);
      await page.waitForFunction(() => window.sim?.frames > 2 && sim.nav.airports?.size);
      if (!o.jet) await page.click('[data-plane=c172]');
      await page.waitForFunction(() => !document.getElementById('launch').disabled);
      await page.evaluate((o) => {
        sim.view.autoScale = false;
        const w = document.getElementById('weather');
        w.value = o.weather;
        w.onchange();
        sim.cfg.hour = o.hour;
        sim.cfg.unlimited = true;
      }, o);
      await page.click('#launch');
      await page.evaluate((o) => {
        const s = sim.s;
        if (!o.ground) {
          // Hold still in the air so that every run draws the same scene.
          Object.assign(s, { lat: o.lat, lon: o.lon, alt: o.alt, heading: o.heading, grounded: false });
          sim.flight.step = function () {};
          s.gear = s.gearTarget = 0;
          s.groundSpeed = s.ias = s.tas = 200;
        }
        sim.view.switchView(o.view);
        sim.guide = false;
      }, o);
      // Scenery has settled when nothing has arrived for a while.
      let last = '', still = 0;
      for (let i = 0; i < 60 && still < 6; i++) {
        await page.waitForTimeout(1000);
        const now = await page.evaluate(() => sim.view.world.stats + '|' + sim.view.r.info.memory.geometries);
        still = now === last ? still + 1 : 0;
        last = now;
      }
      if (shots) await page.screenshot({ path: path.join(shots, name + '.png') });
      // Uninstrumented first: wall time and time inside the frame callback.
      const plain = await page.evaluate(async () => {
        const g = sim, inner = g.frame, cpu = [], wall = [];
        let t0;
        g.frame = function (now) {
          const a = performance.now();
          if (t0 !== undefined) wall.push(a - t0);
          t0 = a;
          inner(now);
          cpu.push(performance.now() - a);
        };
        // frame reschedules itself through this.frame
        await new Promise((r) => setTimeout(r, 4000));
        g.frame = inner;
        const q = (a, k) => a.length ? +a.sort((x, y) => x - y)[Math.floor(a.length * k)].toFixed(2) : null;
        const info = g.view.r.info.render;
        const r = g.view.r;
        return { frames: cpu.length, size: [r.domElement.width, r.domElement.height],
          worldSize: [g.view.atmos.land.width, g.view.atmos.land.height], reversed: r.capabilities.reverseDepthBuffer,
          wall: q(wall, 0.5), wall95: q(wall, 0.95), wall99: q(wall, 0.99), cpu: q(cpu, 0.5), cpu95: q(cpu, 0.95), calls: info.calls, tris: info.triangles };
      });
      const gpu = await page.evaluate(async () => {
        const v = sim.view, r = v.r, a = v.atmos, gl = r.getContext();
        const ext = gl.getExtension('EXT_disjoint_timer_query_webgl2');
        if (!ext) return null;
        const names = new Map();
        for (const k of ['lutPass', 'skyViewPass', 'apPass', 'sky', 'resolve', 'opticsPass', 'final', 'resolvedCopy', 'copy', 'meterPass', 'down', 'up', 'out', 'vapour', 'envScene'])
          if (a[k]) names.set(a[k], k);
        names.set(v.scene, 'world').set(v.model, 'aircraft').set(v.deck, 'deck').set(a.temporal.mesh, 'taa');
        const pending = [], sums = {}, cpu = {}, calls = {};
        const real = r.render;
        r.render = function (scene, camera) {
          let n = names.get(scene) || 'other';
          if (camera === v.blind) n = 'aircraftShadow';
          else if (n === 'world' && camera !== v.camera) n = 'probe';
          else if (n === 'taa' && a.temporal.mesh.material === a.temporal.sharpMaterial) n = 'sharpen';
          const query = gl.createQuery();
          gl.beginQuery(ext.TIME_ELAPSED_EXT, query);
          const t = performance.now(), c = r.info.render.calls;
          real.call(r, scene, camera);
          cpu[n] = (cpu[n] || 0) + performance.now() - t;
          calls[n] = (calls[n] || 0) + r.info.render.calls - c;
          gl.endQuery(ext.TIME_ELAPSED_EXT);
          pending.push([n, query]);
        };
        gl.getParameter(ext.GPU_DISJOINT_EXT); // Clear any earlier disjoint event.
        const start = sim.frames;
        await new Promise((ok) => setTimeout(ok, 4000));
        r.render = real;
        const frames = sim.frames - start;
        await new Promise((ok) => setTimeout(ok, 500));
        let missing = 0;
        for (const [n, q] of pending) {
          if (gl.getQueryParameter(q, gl.QUERY_RESULT_AVAILABLE)) sums[n] = (sums[n] || 0) + gl.getQueryParameter(q, gl.QUERY_RESULT) / 1e6;
          else missing++;
          gl.deleteQuery(q);
        }
        const disjoint = gl.getParameter(ext.GPU_DISJOINT_EXT);
        if (disjoint || missing || !frames) return { invalid: true, disjoint, missing, frames };
        const out = {};
        let total = 0;
        for (const n of Object.keys(sums).sort((x, y) => sums[y] - sums[x])) {
          out[n] = [+(sums[n] / frames).toFixed(2), +(cpu[n] / frames).toFixed(2), Math.round(calls[n] / frames)];
          total += sums[n] / frames;
        }
        return { total: +total.toFixed(2), passes: out };
      });
      await cdp.send('Profiler.start');
      await page.waitForTimeout(4000);
      const frames = await page.evaluate(() => sim.frames);
      const { profile } = await cdp.send('Profiler.stop');
      const self = {}, ids = new Map(profile.nodes.map((n) => [n.id, n]));
      profile.samples.forEach((id, i) => {
        const f = ids.get(id).callFrame;
        const key = f.functionName + ' ' + f.url.split('/').pop() + ':' + (f.lineNumber + 1);
        self[key] = (self[key] || 0) + profile.timeDeltas[i] / 1000;
      });
      const span = (profile.endTime - profile.startTime) / 1000;
      const top = Object.entries(self).sort((x, y) => y[1] - x[1]).slice(0, 22).map(([k, v]) => ((v / span) * 100).toFixed(1) + '% ' + k);
      all[name] = { plain, gpu, top, stats: last };
      console.log('\n== ' + name, JSON.stringify(plain), last);
      if (gpu?.invalid) console.log('Discarded GPU timings', gpu);
      else if (gpu) console.log('gpu total', gpu.total, '[gpu ms, cpu ms, draws]', JSON.stringify(gpu.passes));
      console.log(top.join('\n'));
    }
    if (process.env.OUT) fs.writeFileSync(process.env.OUT, JSON.stringify(all, null, 1));
  } finally {
    await browser.close();
  }
})();
