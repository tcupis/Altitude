import { readGraphicsMode, saveGraphicsMode } from './graphics.js';
import { TaxiGuide } from './taxi.js';
import { View, views } from './view.js';
import { icon, icons } from './icons.js';
import { Flight, AIRCRAFT } from './physics.js';
import { gates, runways } from './airport.js';
import { StartMenu } from './menu.js';
import { sightPoint } from './starts.js';
import { Navigation, offset, leg } from './navigation.js';
import { Input } from './input.js';
import { CockpitMouse } from './cockpit-mouse.js';
import { Sound } from './sound.js';
import { Surroundings } from './surroundings.js';
import { Panels } from './panels.js';
import { Weather, presets, middleCover } from './weather.js';
const $ = (id) => document.getElementById(id);
const rnd = Math.round;
const kbd = (x) => '<kbd>' + x + '</kbd>';
// Flight phases shown in the top bar and the guide card.
const phases = ['Start-up', 'Taxi', 'Takeoff', 'Climb', 'Cruise', 'Descent', 'Approach', 'Landing', 'Parked'];
class Game {
  constructor() {
    icons();
    this.modal = $('modal');
    this.cfg = {
      fuelPct: 44,
      payloadPct: 45,
      unlimited: false,
      random: false,
      graphicsMode: readGraphicsMode(),
      imagery: 'enhanced',
      temporal: true,
      adaptiveExposure: true,
      reflections: true,
      weather: 'scattered',
      hour: 9,
      wind: 90,
      ...presets.scattered,
      optics:1, radarEnabled:true, radarCockpit:false, radarRange:40, radarTilt:0, radarGain:1,
      upperWind: 110,
      upperSpeed: 22,
      assist: true,
      mouse: false,
      dead: 0.1,
      sens: 1,
      hud: true,
    };
    this.weather = new Weather();
    this.view = new View($('sky'), this.cfg.graphicsMode);
    this.cfg.quality = this.view.frame.quality;
    this.nav = new Navigation(this.view.scene);
    this.surroundings = new Surroundings();
    this.sound = new Sound();
    this.mouse = new CockpitMouse(this);
    this.input = new Input(this);
    this.panels = new Panels(this);
    this.menu = new StartMenu(this);
    this.type = 'c172';
    this.choose();
    $('prev').onclick = $('next').onclick = () => this.choose();
    $('launch').onclick = () => this.loadFailed ? this.loadAircraft() : this.start();
    $('sound').onclick = () => {
      this.sound.on = !this.sound.on;
      $('sound').innerHTML = icon(this.sound.on ? 'sound' : 'mute');
      if (this.sound.on) this.sound.unlock();
    };
    $('weather').onchange = () => {
      this.cfg.weather = $('weather').value;
      const c = this.cfg;
      if (c.weather === 'live') {
        $('hour').value = '-1';
        c.hour = -1;
      } else {
        this.weather.cancel();
        Object.assign(c,presets[c.weather]);
        c.midCover = middleCover(c.weather);
        c.highCover = ({cirrus:.76,clear:0,storm:.48,tower:.3,altocumulus:.22})[c.weather] ?? .12;
        c.upperWind = (c.wind+20)%360;
        c.upperSpeed = c.windSpeed ? c.windSpeed+18 : 0;
      }
      if (!this.playing && this.view.active.imported) $('ready').textContent = 'Simulator ready';
      this.menu.renderSpot(); // the wind can change the best runway
    };
    $('hour').onchange = () => (this.cfg.hour = +$('hour').value);
    this.nav.ready.then(() => {
      this.menu.render();
      this.panels.ready();
    });
    $('landing').onclick = () => ($('landing').hidden = true);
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
  setGraphicsMode(mode) {
    this.cfg.graphicsMode = mode;
    const quality = mode === 'auto' ? this.view.detectedQuality : Number(mode);
    if (quality !== this.cfg.quality) {
      this.cfg.quality = this.view.frame.quality = quality;
      this.view.resize();
    }
    saveGraphicsMode(mode);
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
    this.loadAircraft();
    this.flight = new Flight(this.type, { alt: 3100, lat: 51.47, lon: -0.45, airborne: true });
    this.flight.s.gear = this.jet ? 0 : 1;
    this.menu.render();
  }
  async loadAircraft() {
    const type = this.type, button = $('launch');
    this.loadFailed = false;
    button.disabled = true;
    button.textContent = $('ready').textContent = 'Loading aircraft\u2026';
    try {
      await this.view.aircraft(type);
      if (type !== this.type) return;
      button.innerHTML = 'Start flight<i>' + icon('takeoff') + '</i>';
      $('ready').textContent = 'Simulator ready';
    } catch (error) {
      if (type !== this.type) return;
      console.warn('Aircraft load failed', error);
      this.loadFailed = true;
      button.textContent = 'Retry aircraft download';
      $('ready').textContent = 'Could not load aircraft';
    }
    button.disabled = false;
  }
  previewWeather(cfg, dt) {
    const { code, sight } = this.menu;
    const point = sight || this.nav.airports.get(code).ends[0];
    const ground = cfg.previewGround = point.elev ?? 0;
    const key = cfg.weather + '/' + (sight?.id || code);
    if (this.previewKey !== key) {
      this.weather.reset();
      this.previewKey = key;
    }
    const live = cfg.weather === 'live';
    const base = live ? (this.weather.local?.base ?? ground + 1150) - ground : cfg.base;
    this.s.lat = point.lat;
    this.s.lon = point.lon;
    // Stay under low cloud decks, above fair-weather cumulus.
    this.s.alt = ground + (cfg.weather === 'scattered' ? base + cfg.thickness + 500 : Math.max(90, Math.min(2800, base * .72)));
    this.weather.settle(); // Slow fades are for flight. The menu shows the current report.
    cfg.wx = this.weather.update(cfg, this.s, ground, dt, null, this.nav);
    if (live && this.view.active.imported && $('ready').textContent !== this.weather.status)
      $('ready').textContent = this.weather.status;
  }
  showMenu() {
    this.previewKey = null;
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
    if (!this.view.active.imported) return;
    this.panels.close();
    this.sound.unlock();
    this.view.initWorld();
    this.view.world.clearings = (tile) => this.nav.clearings(tile);
    this.view.world.runwaysNear = (tile) => this.nav.runwaysNear(tile);
    this.view.frame.time = 0;
    this.view.frame.drift.set(0, 0, 0);
    const { kind, place, end } = this.menu.choice(),
      gate = kind === 'gate' || kind === 'stand',
      final = kind === 'final',
      air = final || kind === 'sight',
      heathrow = (gate && !end) || end?.airport === 'EGLL',
      strip = heathrow && !gate ? runways.find((r) => r.id === end.end) : null;
    const run = heathrow || this.jet ? 9300 : 6000; // metres from the runway for an approach start
    const point = gate && heathrow
      ? gates[this.type]
      : kind === 'sight'
        ? sightPoint(place, this.type)
        : { ...offset(end, end.course, final ? -run : strip ? 165 : end.length < 1000 ? 12 : this.jet ? 90 : 55), heading: end.course };
    this.flight = new Flight(this.type, {
      seed: 1 + Math.floor(Math.random() * 1e9),
      ...this.cfg,
      ...point,
      airborne: air,
      cold: kind === 'gate',
      gear: final,
      alt: final ? end.elev + run * 0.0524 + 15 : (point.alt ?? (end?.elev ?? 25) + AIRCRAFT[this.type].cgHeight),
      flaps: final ? (this.jet ? 30 : 20) : kind === 'runway' && this.jet ? 15 : 0,
      ias: final ? (this.jet ? 148 : 65) : undefined,
    });
    if (!this.playing && this.cfg.weather === 'live') {
      // Keep the preview's station report and in-flight request for this departure.
      this.weather.background = null;
      this.weather.settle();
    } else this.weather.reset();
    this.nav.begin(this.type);
    // Away from Heathrow the terrain has to load before the aircraft can be placed on it.
    this.staging = heathrow ? 0 : performance.now();
    this.staged = { kind, end, at: end || point };
    this.zone = heathrow ? 0 : point.lon / 15;
    if (kind === 'sight') {
      const near = this.nav.nearest(point, this.type, 25);
      this.nav.setApproach((near.find((n) => n.airport.size) || near[0]).airport.code, this.type, this.cfg.wind, this.cfg.windSpeed);
    } else if (strip && !final) this.nav.setApproach(strip.heading === 90 ? 'EGLL 27L' : 'EGLL 09R');
    else if (gate && heathrow) this.nav.setApproach('EGLL 27L');
    else {
      this.nav.setApproach(end.id);
      // Let hills turn the approach round unless this runway was asked for.
      this.nav.handPicked = Boolean(place.end || this.menu.spots['air' + place.id]);
    }
    this.wasAp = false;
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
    this.taxiTo = '09R';
    this.shutdown = false;
    this.wasAir = air;
    this.touched = false;
    this.phaseIdx = 0;
    $('landing').hidden = true;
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
  // Starts away from Heathrow hold until the elevation data is in, so the aircraft can be
  // stood on its runway or put on a path that clears the hills.
  stage() {
    const { nav, s, view } = this,
      { kind, end: planned, at } = this.staged,
      waited = performance.now() - this.staging;
    // Check a runway without surveyed ends against the map before using it.
    const strip = planned?.strip;
    if (strip?.approx && !strip.located && waited < 15000) {
      nav.locate(strip);
      return;
    }
    const parked = kind === 'gate' || kind === 'stand',
      field = parked && nav.fields.load(planned.airport, nav.stripsOf(planned.airport));
    if (parked && field.state === 'loading' && waited < 30000) return;
    // A runway needs the detailed tiles: coarse ones can be tens of metres out.
    const detailed =
      (kind !== 'runway' && !parked) || waited > 12000 || (nav.mapped(at, view.world, 13) && nav.mapped(nav.opposite(planned), view.world, 11));
    if (waited < 30000 && !(detailed && nav.settled(view.world, at))) return;
    nav.last = null;
    nav.terrainAt = 0;
    nav.update(view.frame, view.world);
    // Replace heights read from coarse tiles now, rather than easing away from them in flight.
    for (const r of nav.visible) {
      r.surveyed = 0;
      r.settle = true;
    }
    for (let i = 0; i < nav.visible.length; i += 2) nav.update(view.frame, view.world);
    if (kind === 'runway' || parked) {
      const out = field?.state === 'ready' && nav.fields.departure(field, planned, this.jet);
      if (out) {
        Object.assign(s, { lat: out.lat, lon: out.lon });
        this.flight.face(out.heading);
        this.taxiTo = planned.end;
        this.taxi.begin(this.type, {
          path: out.path,
          frame: field.frame,
          heading: field.data.heading,
          course: planned.course,
          root: field.group,
          height: (x, along) => view.world.ground(...field.frame.from(x, along)),
        });
        this.tell(planned.airport + ', ' + out.name);
      } else {
        // The runway may have moved to where the map shows it.
        Object.assign(s, offset(planned, planned.course, planned.length < 1000 ? 12 : this.jet ? 90 : 55));
        this.flight.face(planned.course);
        this.gate = false;
        if (parked) this.tell('No taxi route is mapped here for this aircraft. Starting on runway ' + planned.end + '.');
      }
      s.alt = nav.ground(s, view.world) + this.flight.spec.cgHeight;
    } else if (kind === 'sight') {
      let top = -Infinity;
      for (let d = 0; d <= (this.jet ? 6000 : 2500); d += 250) {
        const p = offset(s, s.heading, d);
        top = Math.max(top, view.world.ground(p.lat, p.lon));
      }
      s.alt = Math.max(s.alt, top + (this.jet ? 300 : 150));
      s.targetAlt = rnd(s.alt / 30.48) * 100;
    } else {
      nav.scan(view.frame, view.world);
      const end = nav.dest.airport === planned.airport ? nav.dest : planned,
        run = Math.min(this.jet ? 9300 : 6000, end.clear || Infinity),
        p = offset(end, end.course + 180, run),
        ground = view.world.ground(p.lat, p.lon);
      Object.assign(s, p, { alt: Math.max(nav.guidance.path(end, run) + 5, ground + 120) });
      this.flight.face(end.course);
      if (end.steep) this.tell('Hills close to ' + end.id + '. This one needs flying by hand.');
    }
    this.staging = 0;
    nav.guidance.reset();
    nav.solve(s);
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
    // Say why a control does nothing, instead of leaving it dead.
    const why = this.refusal(a);
    if (why) {
      this.tell(why);
      return;
    }
    switch (a) {
      case 'showMe':
        this.mouse.showMe();
        break;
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
        if (!this.s.ap && !this.wasAp)
          this.tell(this.s.grounded ? 'Autopilot engages after takeoff' : 'Autopilot unavailable. Check power and faults.');
        this.wasAp = this.s.ap;
        this.panels.syncTargets();
        break;
      case 'approach':
      case 'nav':
      case 'hdgHold':
      case 'altHold':
      case 'autothrottle':
      case 'managed':
        this.flight.action(a);
        this.panels.syncTargets();
        break;
      case 'assist':
        this.cfg.assist = !this.cfg.assist;
        break;
      case 'landingAssist':
        if (!this.s.ap) this.flight.action('ap');
        if (this.s.ap && !this.s.approach) this.flight.action('approach');
        this.wasAp = this.s.ap;
        if (!this.s.ap) this.tell('Autopilot unavailable');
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
      case 'windowHeat':
        this.flight.action(a);
        this.tell((this.jet ? 'Window heat ' : 'Defroster ') + (this.s.windowHeat ? 'on' : 'off') + (!this.jet && this.s.windowHeat && this.s.rpm < 0.2 ? '. It needs the engine running.' : ''));
        break;
      case 'panelLights':
        this.flight.action(a);
        this.tell('Panel lighting ' + ['off', 'dim', 'medium', 'bright'][this.s.panelLights]);
        break;
      case 'wipers':
        this.flight.action(a);
        this.tell(this.jet ? 'Wipers ' + ['automatic', 'off', 'slow', 'fast'][this.s.wipers] : 'The Cessna has no wipers. The propeller blows the glass clear.');
        break;
      default:
        this.flight.action(a);
    }
    this.hud();
  }
  refusal(a) {
    const s = this.s,
      starting = /^start[1-4]?$/.test(a) && (a === 'start' ? !s.engineRunning.every(Boolean) : !s.engineRunning[a.slice(5) - 1]);
    if (a === 'gear' && this.jet && s.grounded) return 'The gear is locked down on the ground.';
    if (a === 'reverse' && this.jet && !s.grounded) return 'Reverse thrust works only on the ground.';
    if (starting && !s.engineStarting.some(Boolean)) {
      const need = !s.battery
        ? 'the battery on'
        : !s.fuelOn
          ? 'the fuel supply open'
          : this.jet && !s.pump
            ? 'the fuel pumps on'
            : !this.jet && !(s.mixture > 0)
              ? 'the mixture rich'
              : this.jet && s.apuRpm < 0.83 && !s.engineRunning.some(Boolean)
                ? 'the APU running'
                : '';
      if (need) return 'Starting needs ' + need + ' first.';
    }
    return '';
  }
  guideStep() {
    const s = this.s,
      vr = this.flight.spec.vr;
    if (this.shutdown)
      return [
        'Parked',
        'Engines stopped. Open Systems to restart or ' + kbd('Esc') + ' to return to the menu.',
        'ready',
        'Restart',
      ];
    if (s.wreck) return s.soft
      ? ['Sliding', 'The landing gear is not holding the aircraft. Wait for it to come to rest.', 'systems', 'Inspect']
      : ['Out of control', 'The aircraft is breaking up. Wait for it to come to rest.', 'systems', 'Inspect'];
    const torn = s.shed?.at(-1);
    if (torn)
      return [
        'Structural damage',
        torn.label + ' has torn off. Keep the speed down, turn gently and land as soon as you can.',
        'systems',
        'Inspect',
      ];
    const burning = s.fire.findIndex((v) => v > 0.02);
    if (burning >= 0 && s.failures['engineFire' + (burning + 1)])
      return [
        'Engine fire',
        this.jet
          ? 'Engine ' + (burning + 1) + ' is on fire. Use the fire handle in Systems to cut its fuel. Left alone, it will weaken the wing.'
          : 'The engine is on fire. Close the fuel valve in Systems, then glide to a landing.',
        'systems',
        'Inspect',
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
          'Reduce throttle and hold ' + kbd('Space') + ' for wheel brakes.' +
            (this.jet ? ' Use ' + kbd('X') + ' for spoilers and ' + kbd('R') + ' for reverse.' : ''),
          'idle',
          'Idle power',
        ];
      if (!s.brake)
        return ['Park', 'Taxi clear with ' + kbd('A') + ' ' + kbd('D') + ', reduce power and press ' + kbd('B') + ' to park.', 'brake', 'Set brake'];
      return ['Secure the aircraft', 'Shut down the engines and switch off power.', 'shutdown', 'Shut down'];
    }
    if (s.grounded) {
      const todo = [
        ['battery', 'Battery', 'Connect electrical power to the aircraft.'],
        ['fuelOn', 'Fuel supply', 'Open the fuel supply valve.', 'fuel'],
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
          : ['Engine start', 'Press ' + kbd('E') + ' to start the engines.', 'start', 'Start'];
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
          'Press ' + kbd('B') + ' to release the parking brake. ' + kbd('C') + ' changes camera.',
          'brake',
          'Release brake',
        ];
      if (this.gate)
        return [
          'Taxi to ' + this.taxiTo,
          this.taxi.auto
            ? 'Following the blue arrows. Press ' + kbd('A') + ' ' + kbd('D') + ' or ' + kbd('Space') + ' to take control.'
            : 'Follow the blue arrows. ' + kbd('W') + ' ' + kbd('S') + ' power, ' + kbd('A') + ' ' + kbd('D') + ' steer, ' + kbd('Space') + ' brake.',
          'taxi',
          this.taxi.auto ? 'Take control' : 'Assist taxi',
        ];
      if (this.jet && s.flapTarget < 15)
        return ['Takeoff flaps', 'Press ' + kbd('F') + ' to select 15° for takeoff.', 'flapsDown', 'Extend flaps'];
      if (s.ias < vr - 3)
        return [
          'Takeoff roll',
          'Hold ' + kbd('W') + ' for full power. Keep straight with ' + kbd('A') + ' ' + kbd('D') + '. Rotate at ' + vr + ' kt.',
          this.input.throttle < 0.95 ? 'full' : null,
          'Full power',
        ];
      return ['Rotate', 'Hold ' + kbd('↓') + ' gently to lift the nose. Aim for 8–12° of pitch, then ease off as you climb.'];
    }
    if (s.ap && s.approach) {
      if (this.nav.info.blocked && this.nav.info.phase !== 'LOC')
        return [
          'Hills on the approach',
          'There is no safe straight-in path to ' + this.nav.info.target + '. Pick another runway or airport, or fly it by hand.',
          'fms',
          'Choose runway',
        ];
      const to = this.nav.info.target,
        text = {
          VEC: 'Turning on to final for ' + to + '. Speed, flaps and gear are automatic.',
          LOC: 'Lined up with ' + to + '. The autopilot will flare, land and brake to a stop.',
          GA: 'The approach was not stable. Climbing away to try again.',
        }[this.nav.info.phase];
      return [
        this.nav.info.phase === 'GA' ? 'Going around' : 'Automatic landing',
        (text || 'Joining the approach to ' + to + '.') + ' Any firm stick input takes control.',
        'ap',
        'Take control',
      ];
    }
    if (this.onFinal || s.approach)
      return [
        'Final approach',
        'Track ' + this.nav.info.target + ' with gear and flaps down. Aim for ' +
          rnd(this.flight.speeds(30).approach) +
          ' kt. Reduce power over the threshold and gently raise the nose.',
        'landingAssist',
        'Assist landing',
      ];
    if (this.jet && s.gearTarget > 0.5 && s.vs > 0)
      return ['Positive climb', 'Press ' + kbd('G') + ' to retract the landing gear.', 'gear', 'Gear up'];
    if (s.flapTarget > 0 && s.ias > vr + 20)
      return ['Clean up', 'Press ' + kbd('V') + ' to retract flaps one step at a time.', 'flapsUp', 'Retract flaps'];
    if (s.ap && s.nav)
      return [
        'On route',
        'Flying to ' + this.nav.info.name + '. The autopilot descends and lands at ' + this.nav.info.target + '.',
        'fms',
        'Flight plan',
      ];
    return [
      'Free flight',
      kbd('↑') + ' ' + kbd('↓') + ' pitch, ' + kbd('←') + ' ' + kbd('→') + ' bank, ' + kbd('W') + ' ' + kbd('S') + ' power. Open the flight computer to plan a route or approach.',
      'fms',
      'Flight plan',
    ];
  }
  // 0-8 index into `phases`. Climb and descent use a dead band so the label does not flicker.
  phase() {
    const s = this.s,
      fpm = s.vs * 196.85;
    if (this.shutdown) return 8;
    if (s.grounded && this.touched) return 7;
    if (s.grounded) {
      if (!s.engineRunning.every(Boolean) || !s.avionics) return 0;
      return this.gate ? 1 : 2;
    }
    if (this.onFinal || s.approach) return (this.air = 6);
    if (this.jet && s.gearTarget > 0.5 && fpm > 0) return (this.air = 2);
    const was = this.air;
    this.air = fpm > (was === 3 ? 100 : 400) ? 3 : fpm < (was === 5 ? -100 : -500) ? 5 : 4;
    return this.air;
  }
  // Keeps motion smooth on slower graphics hardware: when frames run long, draw
  // fewer pixels, and try full resolution again once there has been time to spare.
  pace(ms) {
    const p = (this.paced ??= { times: [], rest: 0, cooldown: 20000, trial: 0 }),
      v = this.view;
    if (v.autoScale === false || ms > 250 || document.hidden) return;
    p.rest -= ms;
    if (p.trial > 0 && (p.trial -= ms) <= 0) p.cooldown = 20000;
    p.times.push(ms);
    if (p.times.length < 90) return;
    const median = p.times.sort((a, b) => a - b)[45];
    p.times.length = 0;
    let next = v.scale;
    if (median > 19.5) next = Math.max(0.6, v.scale - (median > 27 ? 0.2 : 0.1));
    else if (median < 17.4 && v.scale < 1 && p.rest <= 0) {
      next = Math.min(1, Math.round(v.scale * 10 + 1) / 10);
      p.trial = 10000;
      p.rest = 3000;
    }
    if (Math.abs(next - v.scale) < 0.01) return;
    // Back off after a failed increase, but always allow recovery later in the flight.
    if (next < v.scale) {
      if (p.trial > 0) p.cooldown = Math.min(120000, p.cooldown * 2);
      p.rest = p.cooldown;
      p.trial = 0;
    }
    v.scale = next;
    v.resize();
  }
  hud() {
    const s = this.s;
    const live = this.cfg.weather === 'live';
    const state = this.weather.status;
    $('wxLabel').textContent = live ? (state === 'Live' ? 'Live WX' : state === 'Connecting' ? 'WX…' :
      state === 'Updating' ? 'Updating' : this.weather.report ? 'Last WX' : 'Offline') : 'Weather';
    $('wxButton').classList.toggle('active',live);
    $('camera').lastElementChild.textContent = views[this.view.index];
    $('coach').classList.toggle('active', this.guide);
    const text = (this.staging ? 'LOADING SCENERY' : '') || s.warning || (s.windShear ? 'WINDSHEAR AHEAD' : '') || (s.brake ? 'PARKING BRAKE' : s.stall ? 'STALL' : '');
    $('status').textContent = text;
    $('hud').classList.toggle('compact', this.view.index === 1);
    $('hud').classList.toggle('low', !this.jet);
    // Looking up or down, the strip gets out of the way of the switches.
    $('hud').classList.toggle('aside', this.view.tilt > 0.2 || this.view.tilt < -0.5);
    $('hud').style.display = this.cfg.hud ? 'flex' : 'none';
    const phase = this.phase();
    this.phaseIdx = phase;
    $('phase').textContent = phases[phase];
    const fpm = rnd(s.vs * 196.85),
      geared = s.gear > 0.99,
      moving = s.gear >= 0.01 && !geared,
      pad = (n) => String(n).padStart(3, '0');
    // [label, value, state class, sub line, bar fill 0-1]
    const data = [
      ['IAS · KT', rnd(s.ias), s.stall ? 'bad' : '', s.autothrottle ? '→ ' + rnd(s.targetSpeed) : ''],
      [
        'ALT · FT',
        rnd(s.alt / 0.3048).toLocaleString('en-US'),
        '',
        s.ap && s.apVert !== 'G/S' && s.apVert !== 'FLARE' && !s.approach ? '→ ' + rnd(s.targetAlt).toLocaleString('en-US') : '',
      ],
      ['HDG', pad(rnd(s.heading) % 360) + '°', '', s.ap && s.apLat === 'HDG' ? '→ ' + pad(rnd(s.targetHdg)) + '°' : ''],
      ['VS · FPM', (fpm > 50 ? '▲ ' : fpm < -50 ? '▼ ' : '') + Math.abs(fpm), fpm < -1500 && !s.grounded ? 'warn' : ''],
      ['THR', rnd(s.throttleTarget * 100) + '%', '', '', s.throttleTarget],
      ['FLAPS', rnd(s.flaps) + '°', s.flaps > 0 ? 'on' : ''],
      this.jet
        ? ['GEAR', geared ? 'DN' : s.gear < 0.01 ? 'UP' : '···', geared ? 'on' : moving ? 'warn' : '']
        : ['FUEL · KG', rnd(s.fuel), s.fuel < 20 ? 'bad' : ''],
      [s.ap ? 'AUTOPILOT' : 'FLIGHT', s.mode, s.mode === 'MANUAL' ? '' : 'on'],
    ];
    $('hud').innerHTML = data
      .map(
        ([a, b, c, sub, f]) =>
          '<div class="' +
          (c || '') +
          '"' +
          (f != null ? ' style="--f:' + rnd(f * 100) + '%"' : '') +
          '><small>' +
          a +
          '</small>' +
          b +
          '<em>' +
          (sub || '') +
          '</em></div>',
      )
      .join('');
    $('hints').hidden = !this.guide;
    s.guideAction = null;
    if (this.guide) {
      const [title, desc, a, label] = this.guideStep();
      // Mark the control only when the step asks for it. Opening the flight computer and
      // switching off a working autopilot are offers, not instructions.
      const ask = a === 'landingAssist' ? (s.ap ? 'approach' : 'ap') : a === 'fms' || a === 'ap' ? null : a,
        point = Boolean(ask) && this.mouse.has(ask);
      const markup =
        '<div class="cap">FLIGHT GUIDE<span>' +
        phases[phase].toUpperCase() +
        '</span></div><div class="steps">' +
        phases.map((_, i) => '<i class="' + (i < phase ? 'done' : i === phase ? 'now' : '') + '"></i>').join('') +
        '</div><h3>' +
        title +
        '</h3><p>' +
        desc +
        '</p>' +
        (a ? '<button data-do="' + a + '">' + label + '</button>' : '') +
        (point ? '<button data-do="showMe">Show me</button>' : '') +
        (a === 'taxi' ? '<button data-do="taxied">Lined up</button>' : '') +
        '<button data-do="assist">Assist ' +
        (this.cfg.assist ? 'on' : 'off') +
        '</button>';
      if (markup !== this.hintMarkup) {
        $('hints').innerHTML = markup;
        this.hintMarkup = markup;
      }
      s.guideAction = point ? ask : null;
    }
    this.panels.refresh();
  }
  // Touchdown summary. Shown once per landing; click to dismiss.
  landingCard() {
    const s = this.s,
      fpm = rnd(s.lastLandingVs * 196.85),
      info = this.nav.info,
      onRunway = Math.abs(info.cross) < 150 && Math.abs(info.along) < 4000;
    const grade = fpm < 120 ? ['Butter', 'good'] : fpm < 250 ? ['Smooth', 'good'] : fpm < 450 ? ['Firm', 'warn'] : ['Hard', 'bad'];
    const tile = (a, b) => '<div><small>' + a + '</small><b>' + b + '</b></div>';
    $('landing').innerHTML =
      '<div class="cap">TOUCHDOWN</div><h3 class="' +
      grade[1] +
      '">' +
      grade[0] +
      ' landing</h3><div class="tiles">' +
      tile('SINK RATE', fpm + ' <u>fpm</u>') +
      tile('SPEED', rnd(s.ias) + ' <u>kt</u>') +
      (onRunway ? tile('FROM CENTRELINE', rnd(Math.abs(info.cross)) + ' <u>m</u>') : tile('GROUND SPEED', rnd(s.groundSpeed) + ' <u>kt</u>')) +
      '</div>';
    $('landing').hidden = false;
    clearTimeout(this.landingTimer);
    this.landingTimer = setTimeout(() => ($('landing').hidden = true), 12000);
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
        const wx = this.weather.update(cfg,s,ground,dt,this.view.world,this.nav);
        s.wxRadar = {enabled:cfg.radarEnabled,cockpit:cfg.radarCockpit,range:cfg.radarRange,tilt:cfg.radarTilt,gain:cfg.radarGain,
          cells:wx.cells,backgroundRain:wx.backgroundRain,rainAt:wx.sky?.mix===1 ? wx.sky.rainAt : null,ground,top:wx.base+wx.thickness};
        s.windShear = !!(cfg.radarEnabled && s.electrical && s.avionics && !s.failures.avionics &&
          wx.shearRisk>.55 && (!s.grounded || s.groundSpeed>30));
        const env = { ...cfg, ...wx, ground, hail: this.view.outside?.hail ?? 0 };
        // Solid things within a short distance, for collisions.
        env.near = this.staging ? null : this.surroundings.gather(this.flight, { world: this.view.world, nav: this.nav, airport: this.view.airport, landmarks: this.view.landmarks });
        this.view.near = env.near;
        this.acc += dt;
        if (this.staging) {
          this.acc = 0;
          this.stage();
        }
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
        if (this.wasAp && !s.ap && !s.wreck)
          this.tell(s.grounded && s.groundSpeed < 2 ? 'Landed. Parking brake set.' : 'Autopilot off. You have control.');
        this.wasAp = s.ap;
        s.toWaypoint = this.nav.info.name;
        s.toDistance = this.nav.info.distance / 1852;
        s.toHeading = this.nav.info.heading;
        if (s.grounded && this.wasAir && !this.touched) this.input.throttle = 0;
        if (!s.grounded) this.wasAir = true;
        else if (this.wasAir && !this.touched) {
          this.touched = true;
          if (!s.wreck && s.lastLandingVs != null) this.landingCard();
        }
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
        this.pace(elapsed * 1000);
      }
      // The chosen time of day is local to where the flight started.
      const cfg = { ...this.cfg, wx: this.playing ? this.weather.current : null };
      if (!this.playing) this.previewWeather(cfg, dt);
      if (cfg.hour === -1) {
        const now = new Date();
        cfg.utc = (now.getTime()%86400000)/3600000;
        cfg.year = now.getUTCFullYear();
        cfg.day = Math.floor((now.getTime()-Date.UTC(now.getUTCFullYear(),0,1))/86400000)+1;
      } else cfg.hour -= this.playing ? this.zone || 0 : this.s.lon / 15;
      this.view.render(this.s, dt, !this.playing, this.nav, cfg);
      this.mouse.frame(dt);
    }
    this.sound.update(this.s, this.jet, this.playing && !this.paused, {
      dt,
      inside: this.view.index === 1,
      height: this.s.alt - (this.view.world?.ground(this.s.lat, this.s.lon) ?? 0),
      rain: this.view.outside?.rain ?? 0,
      wiper: this.view.windscreen.wiper,
      thunder: this.view.outside?.thunder,
      heavy: this.view.outside?.heavy ?? 0,
      hail: this.view.outside?.hail ?? 0,
      slush: this.view.outside?.slush ?? 0,
      spec: this.flight.spec,
    });
    this.frames++;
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
