// Collisions in the running game. Requires playwright-core on the Node search path
// and a local server. Usage: node collision.cjs [url] [crash|normal]
// crash: both aircraft into a real London building and the Shard.
// normal: taxi routes, take-off runs and automatic landings must touch nothing.
const { chromium } = require('playwright-core');
const assert = require('node:assert/strict');
const os = require('node:os');
const path = require('node:path');
const url = process.argv[2] || 'http://127.0.0.1:8876/flight_simulator.html';
const part = process.argv[3];
(async () => {
  const browser = await chromium.launch({ headless: true, channel: 'chrome', args: ['--enable-gpu', '--ignore-gpu-blocklist'] });
  try {
    const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
    const errors = [];
    page.on('pageerror', (e) => errors.push(e.toString()));
    page.on('console', (m) => {
      if (m.type() === 'error' || /shader error/i.test(m.text())) errors.push(m.text());
    });
    page.setDefaultTimeout(45000);
    await page.goto(url + '?test');
    await page.waitForFunction(() => window.sim?.view?.active?.imported && sim.nav.airports.size > 1);
    const snap = (name) => page.screenshot({ path: path.join(os.tmpdir(), `altitude-collision-${name}.jpg`), quality: 85 });
    async function begin(type, { code, spot, air, sight }) {
      await page.evaluate((type) => {
        sim.showMenu();
        if (sim.type !== type) sim.choose(type);
      }, type);
      await page.waitForFunction((type) => sim.type === type && sim.view.active.imported && !document.querySelector('#launch').disabled, type);
      await page.evaluate(({ code, spot, air, sight }) => {
        const m = sim.menu;
        sim.cfg.wind = 0;
        sim.cfg.windSpeed = 0;
        sim.cfg.weather = 'clear';
        sim.cfg.random = false;
        m.sight = sight ? m.sights().find((p) => p.id === sight) : null;
        if (code) m.code = code;
        m.mode = air ? 'air' : 'ground';
        if (code) m.spots[m.mode + code] = spot;
        sim.start();
      }, { code, spot, air, sight });
      await page.waitForFunction(() => sim.playing && !sim.staging);
    }
    const sources = `({ world: sim.view.world, nav: sim.nav, airport: sim.view.airport, landmarks: sim.view.landmarks })`;

    if (part !== 'normal')
      for (const type of ['c172', 'a380']) {
        await begin(type, { sight: 'london' });
        await page.evaluate(() => sim.action?.('ap'));
        await page.waitForFunction(() => [...sim.view.world.visible].filter((k) => sim.view.world.tiles.get(k).solids?.items.length).length >= 4);
        for (const target of ['building', 'shard']) {
          if (target === 'shard') await begin(type, { sight: 'london' });
          // Line up 5 seconds away, level with the upper floors.
          const aim = await page.evaluate(async ({ target }) => {
            const { STRIDE, carry } = await import('./flight-sim/geo/solids.js');
            const { s, flight, view } = sim;
            let best = null;
            if (target === 'shard') best = { lat: 51.5045, lon: -0.086413, top: 310, size: 40 };
            else
              for (const key of view.world.visible) {
                const t = view.world.tiles.get(key),
                  I = t.solids?.items;
                if (!I) continue;
                for (let k = 0; k < I.length; k += STRIDE) {
                  const w = Math.min(I[k + 6] - I[k + 4], I[k + 7] - I[k + 5]);
                  if (w < 25 || w > 70) continue;
                  const score = I[k + 3];
                  if (best && score <= best.top) continue;
                  const z = (I[k + 5] + I[k + 7]) / 2,
                    lat = t.space.lat - z / 111195,
                    lon = t.space.lon + (I[k + 4] + I[k + 6]) / 2 / 111195 / Math.cos((lat * Math.PI) / 180);
                  best = { lat, lon, top: score, size: w };
                }
              }
            const v = sim.jet ? 75 : 50;
            s.lat = best.lat - (v * 5 + 30) / 111195;
            s.lon = best.lon;
            s.alt = best.top * 0.8;
            s.ap = s.autothrottle = false;
            s.gear = s.gearTarget = sim.jet ? 0 : 1;
            s.flaps = s.flapTarget = sim.jet ? 20 : 0;
            flight.face(0);
            flight.velocity = [v, 0, 0];
            sim.input.throttle = 0.6;
            window.record = { gather: [], step: [], frames: [] };
            const g = sim.surroundings.gather.bind(sim.surroundings),
              m = flight.hull.move.bind(flight.hull);
            sim.surroundings.gather = (...a) => {
              const t = performance.now(), r = g(...a);
              record.gather.push(performance.now() - t);
              record.most = Math.max(record.most || 0, r.items.length);
              return r;
            };
            flight.hull.move = (o) => {
              const t = performance.now(), r = m(o);
              record.step.push(performance.now() - t);
              return r;
            };
            sim.timings = [];
            return best;
          }, { target });
          await page.waitForTimeout(3600);
          await snap(`${type}-${target}-before`);
          await page.waitForFunction(() => sim.s.wreck, null, { timeout: 15000 }).catch(() => {});
          const hit = await page.evaluate(() => ({ wreck: sim.s.wreck, warning: sim.s.warning, impact: sim.s.impact, alt: sim.s.alt, lat: sim.s.lat, panel: sim.panels.name }));
          await page.waitForTimeout(700);
          await snap(`${type}-${target}-after`);
          const end = await page.waitForFunction(() => sim.s.crashed && { alt: sim.s.alt, ground: sim.nav.ground(sim.s, sim.view.world), panel: sim.panels.name, time: sim.flight.wreckTime }, null, { timeout: 30000 }).then((h) => h.jsonValue());
          await snap(`${type}-${target}-rest`);
          const cost = await page.evaluate(() => {
            const at = (l, q) => +(l.sort((a, b) => a - b)[Math.floor((l.length - 1) * q)] ?? 0).toFixed(3);
            return { gather: [at(record.gather, 0.5), at(record.gather, 0.99)], step: [at(record.step, 0.5), at(record.step, 0.99)], most: record.most, frame: [at(sim.timings, 0.5), at(sim.timings, 0.95)] };
          });
          console.log(type, target, aim, hit, end, cost);
          assert.equal(hit.warning, 'BUILDING IMPACT', `${type} ${target}`);
          assert.equal(hit.panel, null, 'the crash is seen before the panel opens');
          assert.ok(end.alt < hit.alt && end.alt > end.ground - 2);
        }
      }

    if (part !== 'crash') {
      // Follow taxi routes with the whole airframe.
      for (const [type, code] of [['a380', 'EGLL'], ['c172', 'EGLL'], ['a380', 'KJFK'], ['a380', 'OMDB'], ['c172', 'EGLC']]) {
        await begin(type, { code, spot: code === 'EGLL' ? 'gate' : 'stand' });
        const result = await page.evaluate(async (src) => {
          const { s, flight, taxi } = sim;
          const out = { hits: [], steps: 0, items: 0, route: taxi.path?.length };
          if (!taxi.path?.length) return out;
          // Heathrow's routes are metres east and north of the airport's reference point.
          const f = taxi.way?.frame,
            place = (p) => (f ? f.from(p[0], p[1]) : [51.4706 + p[1] / 111195, -0.458 + p[0] / (111195 * Math.cos((51.4706 * Math.PI) / 180))]);
          const was = { lat: s.lat, lon: s.lon, rotation: flight.rotation };
          for (let i = 1; i < taxi.path.length; i++) {
            const a = place(taxi.path[i - 1]),
              b = place(taxi.path[i]);
            if (!a) break;
            const north = (b[0] - a[0]) * 111195,
              east = (b[1] - a[1]) * 111195 * Math.cos((a[0] * Math.PI) / 180),
              d = Math.hypot(north, east);
            if (d < 0.05) continue;
            flight.face((Math.atan2(east, north) * 180) / Math.PI);
            for (let q = 0; q < d; q += 1) {
              s.lat = a[0] + ((b[0] - a[0]) * q) / d;
              s.lon = a[1] + ((b[1] - a[1]) * q) / d;
              s.alt = sim.view.world.ground(s.lat, s.lon) + flight.spec.cgHeight;
              const near = sim.surroundings.gather(flight, eval(src)),
                from = flight.pose(near),
                to = { ...from, x: from.x + (east / d) * 0.5, z: from.z - (north / d) * 0.5 };
              out.items = Math.max(out.items, near.items.length);
              const hit = flight.hull.move({ near, from, to, velocity: [east / d, 0, -north / d], spin: [0, 0, 0] });
              if (hit) out.hits.push([Math.round(i), hit.part, hit.speed.toFixed(1)]);
              out.steps++;
            }
          }
          Object.assign(s, { lat: was.lat, lon: was.lon });
          return out;
        }, sources);
        console.log(type, code, 'taxi', JSON.stringify(result).slice(0, 400));
        assert.ok(result.steps > 100, 'has a route');
        assert.equal(result.hits.length, 0, `${type} ${code} taxi route is clear`);
      }
      // Automatic landings and a take-off with collisions on.
      for (const [type, code, end] of [['a380', 'EGLL', '09R'], ['c172', 'EGLC'], ['c172', 'LOWI'], ['a380', 'KJFK'], ['c172', 'LPMA']]) {
        await begin(type, { code, spot: end, air: true });
        await page.waitForTimeout(2500);
        const result = await page.evaluate(async (src) => {
          const { s, nav, flight, cfg } = sim;
          sim.paused = true;
          if (!s.ap) flight.action('ap');
          flight.action('approach');
          let n = 0;
          const run = async (seconds, controls, until) => {
            for (let i = 0; i < 60 * seconds && !until(); i++) {
              const ground = nav.ground(s, sim.view.world),
                near = sim.surroundings.gather(flight, eval(src));
              n = Math.max(n, near.items.length);
              for (let k = 0; k < 2; k++) flight.step(1 / 120, { assist: true, throttle: 0, ...controls }, { ...cfg, near, ground, turbulence: 0, ...nav.solve(s) });
              // Let the scenery and runways follow.
              if (i % 12 === 0) {
                sim.view.render(s, 0.2, false, nav, cfg);
                if (i % 120 === 0) await new Promise((r) => setTimeout(r, 12));
              }
            }
          };
          await run(300, {}, () => s.grounded || s.wreck);
          const landing = { landed: s.grounded, wreck: s.wreck, warning: s.warning, damage: s.damage, vs: s.lastLandingVs, speed: s.impact };
          await run(40, { brake: 0.4 }, () => s.groundSpeed < 5 || s.wreck);
          Object.assign(landing, { stopped: s.groundSpeed < 5, wreckAfter: s.wreck, items: n });
          sim.paused = false;
          return landing;
        }, sources);
        console.log(type, code, 'landing', JSON.stringify(result));
        assert.ok(result.landed && !result.wreck && !result.wreckAfter && result.damage === 0, `${type} ${code} lands untouched`);
      }
    }
    console.log('Errors:', errors);
    assert.equal(errors.length, 0);
  } finally {
    await browser.close();
  }
})().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
