// Real pointer input on every cockpit control: hover, click, scroll, drag, and the guide's marker.
// node flight-sim/tests/mouse.cjs [url] [chrome|msedge] [a380|c172|f16] [screenshot folder]
const assert = require('node:assert/strict');
const { chromium } = require('playwright-core');
const url = process.argv[2] || 'http://127.0.0.1:8876/flight_simulator.html',
  channel = process.argv[3] || 'chrome',
  only = process.argv[4],
  shots = process.argv[5];
(async () => {
  const browser = await chromium.launch({ headless: true, channel, args: ['--enable-gpu', '--ignore-gpu-blocklist'] });
  const page = await browser.newPage({ viewport: { width: 1600, height: 900 } });
  const errors = [],
    problems = [];
  page.on('pageerror', (e) => errors.push(e.stack));
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
  const fly = async (type, cold) => {
    await page.goto(url + '?test');
    await page.waitForFunction(() => window.sim?.frames > 2, null, { timeout: 40000 });
    await page.evaluate((type) => {
      if (sim.type !== type) sim.choose(type);
      sim.view.autoScale = false;
    }, type);
    await page.click('#launch');
    await page.waitForFunction(() => !sim.staging && sim.view.active.imported, null, { timeout: 40000 });
    await page.evaluate((cold) => {
      sim.view.switchView(1);
      sim.guide = cold;
      if (cold) sim.flight.action('shutdown');
    }, cold);
    await page.waitForTimeout(300);
  };
  // Turn the head to a control and return where it is on the screen.
  const aim = (pick) =>
    page.evaluate(async (pick) => {
      const m = sim.mouse;
      m.list();
      const o = typeof pick === 'number' ? m.all[pick] : m.all.filter((o) => Object.entries(pick).every(([k, v]) => o.userData[k] === v))[0];
      if (!o) return null;
      m.show(o);
      Object.assign(sim.view, m.look);
      m.look = null;
      for (let i = 0; i < 2; i++) await new Promise(requestAnimationFrame);
      const r = m.rect(o);
      return r && { x: (r.x0 + r.x1) / 2, y: (r.y0 + r.y1) / 2 };
    }, pick);
  const state = () => page.evaluate(() => ({ ...JSON.parse(JSON.stringify(sim.s)), lever: sim.input.throttle, range: sim.cfg.radarRange, yaw: sim.view.yaw, tilt: sim.view.tilt }));
  const check = (name, ok, detail = '') => {
    if (!ok) problems.push(name + ' ' + detail);
  };
  for (const type of ['a380', 'c172', 'f16'].filter((t) => !only || t === only)) {
    await fly(type, false);
    const actions = await page.evaluate(() => {
      sim.mouse.list();
      // Log what a click sends without doing it, so that no control changes another.
      window.sent = [];
      sim.realDispatch = sim.dispatch;
      sim.dispatch = (a) => window.sent.push(a);
      const seen = new Set();
      return sim.mouse.all.map((o, i) => [i, o.userData.action, o.name]).filter(([, a, n]) => a && !seen.has(a + n) && seen.add(a + n));
    });
    for (const [i, action, name] of actions) {
      const at = await aim(i);
      if (!at) {
        check(type + ' ' + name, false, 'cannot be brought into view');
        continue;
      }
      await page.mouse.move(at.x, at.y);
      await page.evaluate(async () => {
        for (let i = 0; i < 2; i++) await new Promise(requestAnimationFrame);
      });
      const tip = await page.evaluate(() => (document.getElementById('tip').hidden ? '' : document.getElementById('tip').innerText));
      await page.mouse.down();
      await page.mouse.up();
      const sent = await page.evaluate(() => window.sent.splice(0));
      check(type + ' click ' + (name || action), sent.length === 1 && sent[0] === action, 'sent ' + sent);
      check(type + ' tip ' + (name || action), tip.length > 3 && !/undefined/.test(tip), JSON.stringify(tip));
    }
    await page.evaluate(() => (sim.dispatch = sim.realDispatch));
    const scroll = async (dy, n = 1) => {
      for (let i = 0; i < n; i++) {
        await page.mouse.wheel(0, dy);
        await page.waitForTimeout(70);
      }
    };
    const drag = async (at, dx, dy) => {
      await page.mouse.move(at.x, at.y);
      await page.mouse.down();
      await page.mouse.move(at.x + dx / 2, at.y + dy / 2, { steps: 4 });
      await page.waitForTimeout(80);
      await page.mouse.move(at.x + dx, at.y + dy, { steps: 4 });
      await page.waitForTimeout(80);
      const held = await state();
      await page.mouse.up();
      return held;
    };
    // Dials.
    for (const [dial, key, step] of [['targetHdg', 'targetHdg', 1], ['targetAlt', 'targetAlt', 100], ...(type !== 'c172' ? [['targetSpeed', 'targetSpeed', 1]] : [])]) {
      const at = await aim({ dial });
      await page.mouse.move(at.x, at.y);
      const a = await state();
      await scroll(-100, 3);
      const b = await state();
      check(type + ' scroll ' + dial, b[key] - Math.round(a[key]) === 3 * step, a[key] + ' to ' + b[key]);
      await drag(at, 0, 40);
      const c = await state();
      check(type + ' drag ' + dial, c[key] < b[key] && c.yaw === b.yaw, b[key] + ' to ' + c[key]);
    }
    if (type === 'a380') {
      const at = await aim({ dial: 'radarRange' });
      await page.mouse.move(at.x, at.y);
      const a = await state();
      await scroll(-100);
      check('a380 map range', (await state()).range === a.range * 2);
    }
    // Levers.
    let at = await aim({ lever: 'throttle' });
    const before = await state();
    let held = await drag(at, 0, -130);
    check(type + ' drag throttle', held.lever > before.lever + 0.35 && held.yaw === before.yaw, before.lever + ' to ' + held.lever + ' on ' + (await page.evaluate((at) => { const u = sim.mouse.find(at.x, at.y)?.userData; return JSON.stringify(u); }, at)));
    await page.evaluate(() => (sim.input.throttle = 0));
    // The lever swings back first; aim once it is still.
    await page.waitForFunction(() => sim.s.throttle < 0.005);
    await page.waitForTimeout(400);
    at = await aim({ lever: 'throttle' });
    await page.mouse.move(at.x, at.y);
    await scroll(-100, 2);
    check(type + ' scroll throttle', (await state()).lever > 0.05, await page.evaluate(() => JSON.stringify(sim.mouse.over?.userData)));
    await page.evaluate(() => (sim.input.throttle = 0));
    // The fighter's flaps follow its gear and have no lever.
    if (type !== 'f16') {
    at = await aim({ lever: 'flaps' });
    const f0 = (await state()).flapTarget;
    await drag(at, 0, 45);
    const f1 = (await state()).flapTarget;
    check(type + ' drag flaps', f1 > f0, f0 + ' to ' + f1);
    at = await aim({ lever: 'flaps' });
    await page.mouse.move(at.x, at.y);
    await scroll(-100);
    check(type + ' scroll flaps', (await state()).flapTarget < f1);
    }
    at = await aim({ lever: 'trim', action: 'trimUp' });
    const t0 = (await state()).trim;
    await page.mouse.move(at.x, at.y);
    await page.mouse.down();
    await page.waitForTimeout(900);
    await page.mouse.up();
    check(type + ' hold trim', (await state()).trim > t0 + 0.25, t0 + ' to ' + (await state()).trim);
    at = await aim({ lever: 'stick' });
    held = await drag(at, 60, 60);
    check(type + ' drag stick', held.aileron > 0.1 && held.elevator !== 0, held.aileron + ' ' + held.elevator);
    await page.waitForTimeout(1200);
    check(type + ' stick returns', Math.abs((await state()).aileron) < 0.1, (await state()).aileron);
    // Two quick clicks switch twice and leave the view alone.
    at = await aim({ action: 'battery' });
    const v0 = await state();
    await page.mouse.dblclick(at.x, at.y);
    const v1 = await state();
    check(type + ' double click', v1.yaw === v0.yaw && v1.battery === v0.battery, v0.yaw + ' ' + v1.yaw);
    // Dragging on an empty part still looks around.
    await page.evaluate(() => sim.view.switchView(1));
    await page.waitForTimeout(100);
    await drag({ x: 900, y: 200 }, 100, 0);
    check(type + ' look around', Math.abs((await state()).yaw) > 0.3);

    // The guide from a cold aircraft: click only what it marks, until it asks for the runway.
    await fly(type, true);
    const steps = [];
    for (let i = 0; i < 60; i++) {
      // Wait until the view has stopped turning and no engine is spinning up.
      await page.waitForTimeout(400);
      await page.waitForFunction(
        () => {
          const busy = sim.mouse.look || sim.mouse.step !== (sim.s.guideAction || 'none') || (!sim.s.guideAction && sim.s.engineStarting.some(Boolean));
          if (busy) window.still = performance.now();
          return performance.now() - (window.still ??= performance.now()) > 350;
        },
        null,
        { timeout: 30000 },
      );
      const step = await page.evaluate(() => {
        const m = document.getElementById('mark'),
          r = m.getBoundingClientRect();
        return { title: sim.guideStep()[0], ask: sim.s.guideAction, hidden: m.hidden, away: m.classList.contains('away'), text: m.innerText, x: r.x + r.width / 2, y: r.y + r.height / 2, card: document.getElementById('hints').getBoundingClientRect().right };
      });
      if (steps.at(-1)?.title !== step.title) {
        steps.push(step);
        if (shots) await page.screenshot({ path: shots + '/guide-' + type + '-' + steps.length + '.jpg', quality: 85 });
      } else if (step.ask) {
        check(type + ' guide ' + step.title, false, 'click on the marker did not finish the step');
        break;
      }
      if (step.ask === 'full' || step.title === 'Parked') break;
      if (!step.ask) continue;
      check(type + ' marker ' + step.title, !step.hidden && !step.away && step.x > step.card, JSON.stringify(step));
      await page.mouse.click(step.x, step.y);
    }
    console.log(type, actions.length + ' controls clicked;', 'guide:', steps.map((s) => s.title + (s.ask ? ' [' + s.text.trim() + ']' : '')).join(' > '));
    check(type + ' guide reaches take-off', steps.at(-1).ask === 'full', steps.at(-1).title);
  }
  await browser.close();
  console.log('Errors:', errors);
  console.log('Problems:', problems);
  assert.equal(errors.length + problems.length, 0);
})().catch((e) => {
  console.error(e.message);
  process.exit(1);
});
