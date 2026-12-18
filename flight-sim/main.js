import { TaxiGuide } from './taxi.js';
import { View, views } from './view.js';
import { icon, icons } from './icons.js';
import { Flight, AIRCRAFT } from './physics.js';
import { gates, runways } from './airport.js';
import { Navigation, clamp, offset, leg } from './navigation.js';
import { Input, Sound } from './input.js';
import { Panels } from './panels.js';
const $ = (id) => document.getElementById(id);
const rnd = Math.round;
const forecasts = {
  clear: [0, 0, 0],
  scattered: [4, 1, 0.025],
  overcast: [10, 3, 0.12],
  storm: [25, 12, 0.64],
  fog: [2, 1, 0.01],
};
class Game {
  constructor() {
    icons();
    this.modal = $('modal');
    this.cfg = {
      fuelPct: 44,
      payloadPct: 45,
      unlimited: false,
      random: false,
      quality: 2,
      weather: 'scattered',
      hour: 9,
      wind: 90,
      windSpeed: 4,
      gust: 1,
      turbulence: 0.025,
      temp: 15,
      pressure: 1013,
      assist: true,
      mouse: false,
      dead: 0.1,
      sens: 1,
      hud: true,
    };
    this.view = new View($('sky'));
    this.nav = new Navigation(this.view.scene);
    this.sound = new Sound();
    this.input = new Input(this);
    this.panels = new Panels(this);
    this.type = 'c172';
    this.choose();
    $('prev').onclick = $('next').onclick = () => this.choose();
    $('launch').onclick = () => this.start();
    $('sound').onclick = () => {
      this.sound.on = !this.sound.on;
      $('sound').innerHTML = icon(this.sound.on ? 'sound' : 'mute');
      if (this.sound.on) this.sound.unlock();
    };
    $('weather').onchange = () => {
      this.cfg.weather = $('weather').value;
      [this.cfg.windSpeed, this.cfg.gust, this.cfg.turbulence] = forecasts[this.cfg.weather];
    };
    $('hour').onchange = () => (this.cfg.hour = +$('hour').value);
    $('guide').onchange = () => (this.cfg.assist = $('guide').checked);
    $('camera').onclick = () => this.dispatch('camera');
    $('coach').onclick = () => this.dispatch('guide');
    document.addEventListener('click', (e) => {
      const act = e.target.closest('[data-do]')?.dataset.do,
        open = e.target.closest('[data-open]')?.dataset.open;
      if (open) this.panels.open(open);
      if (act) this.dispatch(act);
    });
    document.addEventListener('visibilitychange', () => {
      if (document.hidden && this.playing && !this.paused) this.panels.open('pause');
    });
    this.acc = 0;
    this.last = performance.now();
    this.shown = 0;
    this.frames = 0;
    this.timings = [];
    this.frame = this.frame.bind(this);
    if (new URLSearchParams(location.search).has('debug')) this.debugPanel();
    requestAnimationFrame(this.frame);
  }
  // ?debug: frame time, draw calls, triangles and GPU resource counts.
  debugPanel() {
    const el = document.createElement('pre');
    el.style.cssText =
      'position:fixed;left:8px;bottom:8px;z-index:99;margin:0;padding:6px 9px;font:11px/1.35 monospace;' +
      'color:#d8f3ff;background:#0b1622cc;border-radius:6px;pointer-events:none';
    document.body.append(el);
    const times = [];
    let last = performance.now();
    const tick = (now) => {
      times.push(now - last);
      last = now;
      if (times.length > 120) times.shift();
      requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
    setInterval(() => {
      const t = [...times].sort((a, b) => a - b),
        info = this.view.r.info;
      el.textContent =
        `${(1000 / (t[t.length >> 1] || 16.7)).toFixed(0)} fps · median ${(t[t.length >> 1] || 0).toFixed(1)} ms · p95 ` +
        `${(t[Math.floor(t.length * 0.95)] || 0).toFixed(1)} ms\n${info.render.calls} draws · ` +
        `${(info.render.triangles / 1000).toFixed(0)}k tris · ${info.memory.geometries} geo · ${info.memory.textures} tex` +
        (this.view.world ? '\n' + this.view.world.stats : '');
    }, 500);
  }
  get jet() {
    return this.type === 'a380';
  }
  get s() {
    return this.flight.s;
  }
  choose() {
    this.type = this.jet ? 'c172' : 'a380';
    $('planeTitle').textContent = this.jet ? 'Airbus A380' : 'Cessna 172';
    $('count').textContent = this.jet ? '01 / 02' : '02 / 02';
    $('specs').innerHTML = [
      ['speed', this.jet ? '488 kt' : '124 kt'],
      ['route', this.jet ? '8,000 nm' : '640 nm'],
      ['seats', this.jet ? '555 seats' : '4 seats'],
    ]
      .map(([i, text]) => '<span><i>' + icon(i) + '</i>' + text + '</span>')
      .join('');
    this.view.aircraft(this.type);
    this.flight = new Flight(this.type, { alt: 3100, lat: 51.47, lon: -0.45, airborne: true });
    this.flight.s.gear = this.jet ? 0 : 1;
  }
  showMenu() {
    this.panels.close();
    this.playing = false;
    this.paused = false;
    this.input.clear();
    $('play').hidden = true;
    $('menu').hidden = false;
    this.type = this.jet ? 'c172' : 'a380';
    this.choose();
    this.view.switchView(0);
  }
  start() {
    this.panels.close();
    this.sound.unlock();
    this.view.initWorld();
    this.view.frame.time = 0;
    this.view.frame.drift.set(0, 0, 0);
    const pos = $('start').value,
      air = pos === 'air',
      final = pos === 'final',
      gate = pos === 'gate' || pos === 'stand';
    const strip = runways.find((r) => r.id === (final ? '27L' : pos === 'runway' ? '09R' : pos)) || runways[0];
    const other = runways.find(
      (r) => r.id === (strip.id.startsWith('09') ? '27' : '09') + (strip.id.endsWith('L') ? 'R' : 'L'),
    );
    const course = leg(strip, other).heading;
    const point = gate
      ? gates[this.type]
      : air
        ? { lat: 51.493, lon: -0.255, heading: 80 }
        : final
          ? { ...offset(strip, course + 180, 9300), heading: course }
          : { ...offset(strip, course, 165), heading: course };
    this.flight = new Flight(this.type, {
      ...this.cfg,
      ...point,
      airborne: air || final,
      cold: pos === 'gate',
      gear: final,
      alt: air ? (this.jet ? 1200 : 650) : final ? 528 : 25 + AIRCRAFT[this.type].cgHeight,
      flaps: final ? (this.jet ? 30 : 20) : !air && !gate && this.jet ? 15 : 0,
      ias: final ? (this.jet ? 148 : 65) : undefined,
    });
    this.nav.route = [];
    this.nav.setApproach(final ? '27L' : strip.heading === 90 ? '27L' : '09R');
    this.input.clear();
    this.input.throttle = this.s.throttle;
    this.playing = true;
    this.paused = false;
    this.acc = 0;
    this.guide = $('guide').checked;
    this.hintMarkup = null;
    this.gate = gate;
    this.taxi ??= new TaxiGuide(this.view.airport.root);
    this.taxi.begin(this.type);
    this.shutdown = false;
    this.wasAir = air || final;
    this.touched = false;
    this.onFinal = final;
    this.view.switchView(gate ? 1 : 0);
    this.nextFault = 120 + Math.random() * 480;
    $('menu').hidden = true;
    $('play').hidden = false;
    $('identity').textContent = this.jet ? 'A380' : 'C172';
    $('launch').blur();
    this.last = performance.now();
    this.nav.solve(this.s);
    this.hud();
  }
  tell(text) {
    clearTimeout(this.notice);
    $('toast').textContent = text;
    this.notice = setTimeout(() => ($('toast').textContent = ''), 2600);
  }
  dispatch(a) {
    if (['pause', 'systems', 'fms', 'map'].includes(a)) {
      if (this.modal.open && (this.panels.name === a || a === 'pause')) this.panels.close();
      else this.panels.open(a);
      return;
    }
    if (!this.playing) return;
    const idx = ['chase', 'cockpit', 'wing', 'flyby', 'orbit'].indexOf(a);
    if (idx >= 0 || a === 'camera') {
      this.view.switchView(idx >= 0 ? idx : (this.view.index + 1) % views.length);
      this.hud();
      return;
    }
    switch (a) {
      case 'guide':
        this.guide = !this.guide;
        break;
      case 'hud':
        this.cfg.hud = !this.cfg.hud;
        break;
      case 'taxied':
        this.gate = this.taxi.auto = false;
        break;
      case 'taxi':
        this.taxi.auto = !this.taxi.auto;
        this.input.throttle = 0;
        break;
      case 'ap':
        this.flight.action('ap');
        this.panels.syncTargets();
        break;
      case 'approach':
      case 'nav':
      case 'hdgHold':
      case 'altHold': {
        const s = this.s;
        this.flight.action(a);
        if (s[a]) {
          if (a === 'approach') s.hdgHold = s.altHold = s.nav = false;
          else {
            s.approach = false;
            if (a === 'nav') s.hdgHold = false;
            if (a === 'hdgHold') s.nav = false;
          }
        }
        break;
      }
      case 'assist':
        this.cfg.assist = !this.cfg.assist;
        break;
      case 'landingAssist':
        if (!this.s.grounded && this.flight.powered) {
          if (!this.s.ap) this.flight.action('ap');
          this.s.approach = true;
          this.s.nav = this.s.hdgHold = this.s.altHold = false;
          this.s.autothrottle = true;
          this.s.targetSpeed = this.jet ? 148 : 65;
          this.s.autobrake = this.jet;
          this.input.throttle = 0;
        }
        break;
      case 'full':
        this.input.throttle = 1;
        break;
      case 'idle':
        this.input.throttle = 0;
        break;
      case 'return':
        this.panels.open('fms');
        break;
      case 'shutdown':
        this.input.throttle = 0;
        this.flight.action(a);
        this.shutdown = true;
        break;
      case 'ready':
        this.shutdown = false;
        this.flight.action(a);
        break;
      default:
        this.flight.action(a);
    }
    this.hud();
  }
  guideStep() {
    const s = this.s,
      vr = this.flight.spec.vr;
    if (this.shutdown)
      return [
        'Parked',
        'Engines stopped. Open Systems to restart or Esc to return to the menu.',
        'ready',
        'Restart',
      ];
    const failure = Object.keys(s.failures).find((k) => s.failures[k]);
    if (failure)
      return [
        'Abnormal operation',
        'Check ' + failure + ' in Systems. Maintain speed, isolate the failed equipment and plan a landing.',
        'systems',
        'Inspect',
      ];
    if (s.grounded && this.touched) {
      if (s.groundSpeed > 8)
        return [
          'Rollout',
          'Reduce throttle and hold Space for wheel brakes.' +
            (this.jet ? ' Use X for spoilers and R for reverse.' : ''),
          'idle',
          'Idle power',
        ];
      if (!s.brake)
        return ['Park', 'Taxi clear with A / D, reduce power and press B to park.', 'brake', 'Set brake'];
      return ['Secure the aircraft', 'Shut down the engines and switch off power.', 'shutdown', 'Shut down'];
    }
    if (s.grounded) {
      const todo = [
        ['battery', 'Battery', 'Connect electrical power to the aircraft.'],
        ['fuelOn', 'Fuel selector', 'Open the fuel supply.', 'fuel'],
        [
          this.jet ? 'pump' : 'mixture',
          this.jet ? 'Fuel pumps' : 'Mixture',
          this.jet ? 'Pressurise the fuel lines.' : 'Move the mixture control to rich.',
        ],
      ];
      if (this.jet && !s.engineRunning.some(Boolean))
        todo.push(['apu', 'Auxiliary power', 'Start the APU to supply engine start power.']);
      if (this.jet) todo.push(['hyd', 'Hydraulics', 'Enable powered flight controls.']);
      for (const [key, title, desc, cmd] of todo)
        if (!s[key]) return [title, desc, cmd || key, 'Complete step'];
      if (this.jet && s.apuRpm < 0.83 && !s.engineRunning.some(Boolean))
        return ['APU starting', 'Wait for the APU to reach operating speed. ' + rnd(s.apuRpm * 100) + '%'];
      if (!s.engineRunning.every(Boolean))
        return s.engineStarting.some(Boolean)
          ? ['Starting engines', 'Monitor engine speed until it stabilises.']
          : ['Engine start', 'Press E to start the engines.', 'start', 'Start'];
      if (!s.alternator)
        return ['Generator', 'Connect engine-driven electrical power.', 'alternator', 'Connect'];
      if (this.jet && !s.bleed)
        return ['Cabin air', 'Connect bleed air for cabin pressurisation.', 'bleed', 'Enable'];
      if (!s.avionics) return ['Avionics', 'Power the navigation and flight displays.', 'avionics', 'Power on'];
      if (this.jet && s.apu && s.alternator && s.rpm > 0.15)
        return ['Ground power', 'The engines supply power now. Switch off the APU.', 'apu', 'Switch off'];
      if (s.brake)
        return [
          'Parking brake',
          'Press B to release the parking brake. Use C to change camera.',
          'brake',
          'Release brake',
        ];
      if (this.gate)
        return [
          'Taxi to 09R',
          this.taxi.auto
            ? 'Following the blue arrows. Use A / D or Space to take control.'
            : 'Follow the blue arrows using W / S for power, A / D to steer and Space to brake.',
          'taxi',
          this.taxi.auto ? 'Take control' : 'Assist taxi',
        ];
      if (this.jet && s.flapTarget < 15)
        return ['Takeoff flaps', 'Press F to select 15° for takeoff.', 'flapsDown', 'Extend flaps'];
      if (s.ias < vr - 3)
        return [
          'Takeoff roll',
          'Hold W for full power. Keep straight with A / D. Rotate at ' + vr + ' kt.',
          this.input.throttle < 0.95 ? 'full' : null,
          'Full power',
        ];
      return ['Rotate', 'Hold ↓ gently to lift the nose. Aim for 8–12° of pitch. Release as you climb.'];
    }
    if (this.onFinal || s.approach)
      return [
        'Final approach',
        'Track the runway, gear down. Aim for ' +
          this.flight.spec.vref +
          ' kt. Reduce power over the threshold and gently raise the nose.',
        this.s.ap && this.s.approach ? 'fms' : 'landingAssist',
        this.s.ap && this.s.approach ? 'Approach' : 'Assist landing',
      ];
    if (this.jet && s.gearTarget > 0.5 && s.vs > 0)
      return ['Positive climb', 'Press G to retract the landing gear.', 'gear', 'Gear up'];
    if (s.flapTarget > 0 && s.ias > vr + 20)
      return ['Clean up', 'Press V to retract flaps one step at a time.', 'flapsUp', 'Retract flaps'];
    return [
      'Free flight',
      'Use ↑ / ↓ for pitch, ← / → to bank, W / S for power. Open the flight computer to plan a route or approach.',
      'fms',
      'Flight plan',
    ];
  }
  hud() {
    const s = this.s;
    $('camera').lastElementChild.textContent = views[this.view.index];
    $('coach').classList.toggle('active', this.guide);
    const text = s.warning || (s.brake ? 'PARKING BRAKE' : s.stall ? 'STALL' : '');
    $('status').textContent = text;
    $('hud').classList.toggle('compact', this.view.index === 1);
    $('hud').style.display = this.cfg.hud ? 'flex' : 'none';
    const data = [
      ['IAS · KT', rnd(s.ias)],
      ['ALT · FT', rnd(s.alt / 0.3048).toLocaleString('en-US')],
      ['HDG', String(rnd(s.heading) % 360).padStart(3, '0') + '°'],
      ['VS · FPM', rnd(s.vs * 196.85)],
      ['THR', rnd(s.throttleTarget * 100) + '%'],
      ['FLAPS', rnd(s.flaps) + '°'],
      [
        this.jet ? 'GEAR' : 'FUEL · KG',
        this.jet ? (s.gear > 0.99 ? 'DN' : s.gear < 0.01 ? 'UP' : '···') : rnd(s.fuel),
      ],
      ['FLIGHT', s.mode],
    ];
    $('hud').innerHTML = data.map(([a, b]) => '<div><small>' + a + '</small>' + b + '</div>').join('');
    $('hints').hidden = !this.guide;
    s.guideAction = null;
    if (this.guide) {
      const [title, desc, a, label] = this.guideStep();
      const markup =
        '<div class="cap">FLIGHT GUIDE</div><h3>' +
        title +
        '</h3><p>' +
        desc +
        '</p>' +
        (a ? '<button data-do="' + a + '">' + label + '</button>' : '') +
        (a === 'taxi' ? '<button data-do="taxied">Lined up</button>' : '') +
        '<button data-do="assist">Assist ' +
        (this.cfg.assist ? 'on' : 'off') +
        '</button>';
      if (markup !== this.hintMarkup) {
        $('hints').innerHTML = markup;
        this.hintMarkup = markup;
      }
      s.guideAction = a;
    }
    this.panels.refresh();
  }
  frame(now) {
    const elapsed = Math.max(0, (now - this.last) / 1000),
      dt = Math.min(elapsed, 0.2);
    this.last = now;
    if (this.playing) this.input.pauseControl();
    if (!this.paused) {
      if (this.playing) {
        const s = this.s,
          cfg = this.cfg,
          ctrl = this.input.read(dt),
          ground = this.nav.ground(s, this.view.world);
        const env = { ...cfg, ground, icing: cfg.weather === 'storm' && s.outsideTemp < 2 ? 0.45 : 0 };
        this.acc += dt;
        while (this.acc >= 1 / 120) {
          const stepControls = this.gate ? { ...ctrl } : ctrl;
          if (this.gate && s.grounded && this.taxi.steer(s, stepControls, this.guide)) {
            this.gate = false;
            this.input.throttle = 0;
          }
          Object.assign(env, this.nav.solve(s));
          this.flight.step(1 / 120, stepControls, env);
          this.acc -= 1 / 120;
        }
        this.taxi.draw(this.guide && this.gate && s.grounded);
        s.toWaypoint = this.nav.info.name;
        s.toDistance = this.nav.info.distance / 1852;
        s.toHeading = this.nav.info.heading;
        if (s.grounded && this.wasAir && !this.touched) this.input.throttle = 0;
        if (!s.grounded) this.wasAir = true;
        else if (this.wasAir) this.touched = true;
        if (cfg.random && this.flight.time > this.nextFault) {
          this.flight.fail(['pitot', 'engine1', 'electrical', 'flaps'][Math.floor(Math.random() * 4)]);
          this.nextFault += 300 + Math.random() * 720;
        }
        if (s.crashed) this.panels.open('crash');
        if (now - this.shown > 100) {
          this.hud();
          this.shown = now;
        }
        this.timings.push(elapsed * 1000);
        if (this.timings.length > 240) this.timings.shift();
      }
      this.view.render(this.s, dt, !this.playing, this.nav, this.cfg);
    }
    this.sound.update(this.s, this.jet, this.playing && !this.paused);
    if (this.frames++ === 1) {
      $('launch').disabled = false;
      $('ready').textContent = 'Simulator ready';
    }
    requestAnimationFrame(this.frame);
  }
}
try {
  const game = new Game();
  if (new URLSearchParams(location.search).has('test')) window.sim = game;
} catch (e) {
  $('ready').textContent = 'Unable to initialise WebGL 2 · ' + e.message;
  console.error(e);
}
