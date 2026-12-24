import { by, PLANES } from './kinds.js';
import { profiles, readGraphics, rememberProfile, saveGraphics } from './graphics.js';
import { Losses } from './losses.js';
import { NoGraphics } from './depth.js';
import { standBy } from './recovery.js';
import { readSettings, saveSettings } from './settings.js';
import { readFlight, writeFlight, clearFlight, snapshot, intact } from './saved-flight.js';
import { View, views } from './view.js';
import { icon, icons } from './icons.js';
import { Flight } from './physics.js';
import { start, resume, stage } from './departure.js';
import { guideStep, refusal } from './guide.js';
import { hud, landingCard } from './hud.js';
import { Warp } from './warp.js';
import { Pacer } from './pace.js';
import { Benchmark, report } from './benchmark.js';
import { StartMenu } from './menu.js';
import { Navigation } from './navigation.js';
import { TouchControls } from './touch.js';
import { Input } from './input.js';
import { CockpitMouse } from './cockpit-mouse.js';
import { Sound } from './sound.js';
import { Surroundings } from './surroundings.js';
import { Panels } from './panels.js';
import { conditions, taken } from './missions.js';
import { Weather, presets, middleCover } from './weather.js';
const $ = (id) => document.getElementById(id);
const rnd = Math.round;
class Game {
  constructor() {
    icons();
    this.modal = $('modal');
    this.cfg = {
      fuelPct: 44,
      payloadPct: 45,
      unlimited: false,
      random: false,
      ...readGraphics(),
      weather: 'scattered',
      hour: 9,
      wind: 90,
      ...presets.scattered,
      optics:1, radarEnabled:true, radarCockpit:false, radarRange:40, radarTilt:0, radarGain:1,
      upperWind: 110,
      upperSpeed: 22,
      assist: true,
      mouse: false,
      steer: 'tilt',
      invert: false,
      dead: 0.1,
      sens: 1,
      hud: true,
    };
    const remembered = readSettings(Object.keys(presets).concat('live'));
    Object.assign(this.cfg, remembered);
    this.weather = new Weather();
    this.view = new View($('sky'), this.cfg);
    this.nav = new Navigation(this.view.scene);
    this.surroundings = new Surroundings();
    this.sound = new Sound();
    this.pacer = new Pacer();
    this.losses = new Losses();
    this.warp = new Warp();
    this.ahead = 0; // seconds that time warp has put the clock forward
    this.faults = 0;
    this.view.onLost = () => this.graphicsLost();
    this.view.onRestored = () => this.graphicsBack();
    this.mouse = new CockpitMouse(this);
    this.touch = new TouchControls(this);
    this.input = new Input(this);
    this.panels = new Panels(this);
    this.menu = new StartMenu(this);
    this.restoreChoices(remembered);
    this.choose('a380');
    this.showResume();
    $('resume').onclick = () => this.resume();
    $('airportRetry').onclick = () => this.loadAirports();
    $('launch').onclick = () => this.loadFailed ? this.loadAircraft() : this.start();
    $('sound').onclick = () => {
      this.setSound(!this.sound.on);
    };
    $('weather').onchange = () => {
      this.cfg.weather = $('weather').value;
      this.mission?.void('The weather was changed, so this one does not count.');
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
      this.saveSettings();
    };
    $('hour').onchange = () => {
      this.cfg.hour = +$('hour').value;
      this.saveSettings();
    };
    this.loadAirports();
    $('benchStop').onclick = () => this.bench?.stop();
    $('landing').onclick = () => ($('landing').hidden = true);
    $('guide').onchange = () => {
      this.cfg.assist = $('guide').checked;
      this.saveSettings();
    };
    $('camera').onclick = () => this.dispatch('camera');
    $('coach').onclick = () => this.dispatch('guide');
    document.addEventListener('click', (e) => {
      const act = e.target.closest('[data-do]')?.dataset.do,
        open = e.target.closest('[data-open]')?.dataset.open;
      if (open) this.panels.open(open);
      if (act) this.dispatch(act);
    });
    document.addEventListener('visibilitychange', () => {
      if (document.hidden) this.bench?.stop();
      if (document.hidden && this.playing && !this.paused) this.panels.open('pause');
    });
    window.addEventListener('pagehide', () => this.keepFlight());
    this.acc = 0;
    this.last = performance.now();
    this.shown = 0;
    this.frames = 0;
    this.timings = [];
    this.frame = this.frame.bind(this);
    if (new URLSearchParams(location.search).has('debug')) this.debugPanel();
    requestAnimationFrame(this.frame);
  }
  // Put remembered choices back into the start menu.
  restoreChoices({ sound = true, guide = true }) {
    const { weather, hour } = this.cfg;
    $('weather').value = weather;
    $('hour').value = String(hour);
    // An hour that is no longer on offer would leave the list blank.
    if (!$('hour').value) $('hour').value = String((this.cfg.hour = 9));
    $('guide').checked = guide;
    this.sound.on = sound;
    this.showSound();
  }
  setSound(on) {
    this.sound.on = on;
    this.showSound();
    if (on) this.sound.unlock();
    this.saveSettings();
  }
  showSound() {
    $('sound').innerHTML = '<i>' + icon(this.sound.on ? 'sound' : 'mute') + '</i>';
    $('sound').setAttribute('aria-pressed', this.sound.on);
  }
  // The larger airports arrive first, then the small fields.
  async loadAirports() {
    $('airportRetry').hidden = true;
    const show = () => {
      if (!this.playing) this.menu.render();
      this.panels.ready();
    };
    await this.nav.load(show);
    show();
    $('airportRetry').hidden = !this.nav.offline;
  }
  setGraphicsMode(mode) {
    this.cfg.graphicsMode = mode;
    this.view.applyGraphics(this.cfg);
    saveGraphics('graphicsMode', mode);
  }
  // Goes on in another profile; keep: also on later visits.
  useProfile(profile, keep) {
    const { view, cfg } = this, auto = cfg.graphicsMode === 'auto', before = view.frame.profile;
    if (auto) view.detectedQuality = profile;
    else cfg.graphicsMode = profile.id;
    view.applyGraphics(cfg);
    if (!keep) return;
    if (auto) rememberProfile(view.card, before, profiles.indexOf(profile) - profiles.indexOf(before));
    else saveGraphics('graphicsMode', profile.id);
  }
  // ?debug: frame time, draw calls, triangles, GPU resource counts and memory.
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
        { info, memory } = this.view.r,
        mb = memory.megabytes();
      el.textContent =
        `${(1000 / (t[t.length >> 1] || 16.7)).toFixed(0)} fps · median ${(t[t.length >> 1] || 0).toFixed(1)} ms · p95 ` +
        `${(t[Math.floor(t.length * 0.95)] || 0).toFixed(1)} ms\n${info.render.calls} draws · ` +
        `${(info.render.triangles / 1000).toFixed(0)}k tris · ${info.memory.geometries} geo · ${info.memory.textures} tex\n` +
        `${mb.total} MB · pictures ${mb.targets} · textures ${mb.textures} · shapes ${mb.buffers} · most ${mb.peak} · ${this.view.frame.profile.label}` +
        (this.view.world ? '\n' + this.view.world.stats : '');
    }, 500);
  }
  // Speed test: draws the present scene in several ways while the flight stands still.
  startBenchmark() {
    if (!this.playing || this.staging || this.bench) return;
    this.panels.backToPause = false;
    this.panels.close();
    $('bench').hidden = false;
    this.input.clear();
    this.bench = new Benchmark(this, (result) => {
      this.bench = null;
      this.pacer = new Pacer(this.view.scale);
      $('bench').hidden = true;
      if (!result) return this.panels.open('settings');
      const { view } = this, { profile } = view.frame, wx = this.weather.current;
      result.report = report(result, {
        'Graphics card': view.card.name || 'not told by the browser',
        Browser: navigator.userAgent,
        Screen: innerWidth + ' x ' + innerHeight + ' at ' + devicePixelRatio + 'x, drawn at ' + result.parts.outside.size.join(' x '),
        Quality: profile.label + (this.cfg.graphicsMode === 'auto' ? ' (automatic)' : ''),
        Scene: [this.type, Math.round(this.s.alt / 0.3048) + ' ft', this.s.lat.toFixed(1) + ', ' + this.s.lon.toFixed(1), this.cfg.weather, wx ? 'cover ' + wx.cover.toFixed(2) : ''].join(', '),
      });
      result.lower = result.limit === 'graphics' ? profiles[profiles.indexOf(profile) - 1] ?? null : null;
      this.benchmark = result;
      this.panels.open('speed');
    });
  }
  // What the time warp needs to know.
  warpState() {
    const { s, nav, view } = this;
    return {
      s, light: this.type === 'c172', staging: this.staging, wx: this.weather.current, waypoint: nav.route.length > 0,
      nav: nav.info ?? {}, height: s.alt - (view.world?.ground(s.lat, s.lon) ?? 0),
    };
  }
  // Turbine engines, hydraulics and a retractable gear.
  get jet() {
    return this.type !== 'c172';
  }
  get airliner() {
    return this.type === 'a380';
  }
  get fighter() {
    return this.type === 'f16';
  }
  // The value for this aircraft: airliner, light aircraft or fighter.
  pick(airliner, light, fighter) {
    return by(this.type, airliner, light, fighter);
  }
  get s() {
    return this.flight.s;
  }
  choose(type) {
    this.type = type;
    $('planeTitle').textContent = PLANES[type].name;
    $('specs').innerHTML = PLANES[type].specs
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
    this.bench?.stop();
    if (this.playing) this.keepFlight();
    this.previewKey = null;
    this.panels.close();
    this.playing = false;
    this.mission = null;
    this.setConditions(null);
    this.paused = false;
    this.input.clear();
    $('play').hidden = true;
    $('menu').hidden = false;
    this.choose(this.type);
    this.showResume();
    this.touch.rest();
    this.view.switchView(0);
  }
  start() {
    this.touch.begin();
    start(this);
  }
  // Continue the flight kept from an earlier visit.
  async resume() {
    const saved = readFlight();
    if (!saved || this.resuming) return;
    this.resuming = true;
    this.touch.begin();
    $('resume').disabled = true;
    try {
      if (this.type !== saved.flight.type) this.choose(saved.flight.type);
      await Promise.all([this.view.aircraft(this.type), this.nav.ready]);
      if (!this.playing && this.type === saved.flight.type) resume(this, saved);
    } catch (error) {
      console.warn('Saved flight not resumed', error);
      this.tell('The saved flight could not be loaded. Try again.');
    } finally {
      this.resuming = false;
      $('resume').disabled = false;
    }
  }
  keepFlight() {
    this.savedAt = performance.now();
    if (this.mission) return; // begun again from the menu, and an earlier flight stays kept
    if (!this.playing || this.staging || !intact(this.s)) return;
    const { nav } = this;
    writeFlight({
      flight: snapshot(this.flight),
      nav: { dest: nav.dest.id, handPicked: nav.handPicked, route: nav.route.map(({ id, lat, lon, level, speed }) => ({ id, lat, lon, level, speed })) },
      clock: this.view.frame.time + this.ahead, zone: this.zone,
      wasAir: this.wasAir, touched: this.touched, onFinal: this.onFinal, shutdown: this.shutdown,
    });
  }
  showResume() {
    const saved = readFlight();
    $('resume').hidden = !saved;
    if (!saved) return;
    const { type, state } = saved.flight;
    $('resumeInfo').textContent = [
      PLANES[type].short,
      state.grounded ? 'on the ground' : (rnd(state.alt / 30.48) * 100).toLocaleString('en-US') + ' ft',
      'to ' + saved.nav.dest,
    ].join(' · ');
  }
  // A mission brings its own weather and load. The player's choices come back afterwards.
  setConditions(mission, end) {
    const { cfg } = this;
    if (this.own) Object.assign(cfg, this.own);
    this.own = null;
    if (mission) {
      this.own = taken(cfg);
      const { weather } = mission.sky;
      Object.assign(cfg, conditions(mission, end.course, presets[weather], middleCover(weather)));
      this.weather.cancel();
    }
    $('weather').value = cfg.weather;
    $('hour').value = String(cfg.hour);
  }
  saveSettings() {
    saveSettings({ ...this.cfg, ...this.own, sound: this.sound.on, guide: $('guide').checked });
  }
  tell(text) {
    clearTimeout(this.notice);
    $('toast').textContent = text;
    this.notice = setTimeout(() => ($('toast').textContent = ''), Math.max(2600, text.length * 55));
  }
  dispatch(a) {
    if (this.bench) {
      if (a === 'pause') this.bench.stop();
      return;
    }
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
    const why = refusal(this, a);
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
        this.saveSettings();
        break;
      case 'taxied':
        this.gate = this.taxi.auto = false;
        break;
      case 'taxi':
        this.taxi.auto = !this.taxi.auto;
        this.input.throttle = 0;
        break;
      case 'warp':
      case 'warpUp':
      case 'warpDown': {
        const refused = this.warp.change({ warp: 0, warpUp: 1, warpDown: -1 }[a], this.warpState());
        this.tell(refused || (this.warp.rate > 1 ? 'Time runs ' + this.warp.rate + ' times as fast' : 'Time runs normally'));
        break;
      }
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
        this.saveSettings();
        break;
      case 'landingAssist':
        if (!this.s.ap) this.flight.action('ap');
        if (this.s.ap && !this.s.approach) this.flight.action('approach');
        this.wasAp = this.s.ap;
        if (!this.s.ap) this.tell('Autopilot unavailable');
        break;
      case 'fire1':
      case 'fire2':
      case 'fire3':
      case 'fire4':
        this.flight.extinguish(+a.slice(4));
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
        this.tell((this.airliner ? 'Window heat ' : 'Defroster ') + (this.s.windowHeat ? 'on' : 'off') + (!this.jet && this.s.windowHeat && this.s.rpm < 0.2 ? '. It needs the engine running.' : ''));
        break;
      case 'panelLights':
        this.flight.action(a);
        this.tell('Panel lighting ' + ['off', 'dim', 'medium', 'bright'][this.s.panelLights]);
        break;
      case 'wipers':
        this.flight.action(a);
        this.tell(this.airliner ? 'Wipers ' + ['automatic', 'off', 'slow', 'fast'][this.s.wipers] : this.fighter ? 'The fighter has no wipers. The airflow clears the canopy.' : 'The Cessna has no wipers. The propeller blows the glass clear.');
        break;
      default:
        this.flight.action(a);
    }
    this.hud();
  }
  hud() {
    hud(this);
  }
  guideStep() {
    return guideStep(this);
  }
  pace(ms) {
    const { view, pacer } = this;
    if (view.autoScale === false || document.hidden) return;
    const next = pacer.add(ms, view.timer.reading, !this.playing);
    view.trims = pacer.trims;
    const auto = this.cfg.graphicsMode === 'auto', lower = profiles[profiles.indexOf(view.frame.profile) - 1];
    if (pacer.swamped && lower) {
      this.useProfile(lower, auto);
      this.pacer = new Pacer(next);
      this.tell('The graphics card cannot keep up. Quality is now ' + lower.label + '.');
    }
    // What a whole flight showed decides where Automatic starts next time. It goes no higher
    // while the browser has lately had to interrupt the graphics.
    if (pacer.verdict && !this.judged && auto) {
      this.judged = true;
      if (pacer.verdict < 0 || !this.losses.own) rememberProfile(view.card, view.frame.profile, pacer.verdict);
    }
    if (Math.abs(next - view.scale) < 0.01 && view.output === this.pacer.output) return;
    view.scale = next;
    view.output = this.pacer.output;
    view.timer.clear();
    view.resize();
  }
  // One bad frame is skipped. A run of them stops the flight and says so, because the
  // picture has frozen anyway.
  frame(now) {
    requestAnimationFrame(this.frame);
    if (this.halted) return;
    try {
      this.tick(now);
      this.faults = Math.max(0, this.faults - 0.1);
    } catch (error) {
      if (this.faults < 5) console.error('Frame failed', error);
      if (++this.faults < 5) return;
      this.halted = true;
      this.sound.hush();
      try {
        this.panels.open('fault');
      } catch (inner) {
        console.error(inner);
        $('toast').textContent = 'Something went wrong. Reload the page to continue.';
      }
    }
  }
  // Called when the player asks to go on after such a stop.
  recover() {
    this.halted = false;
    this.faults = 0;
  }
  graphicsLost() {
    this.bench?.stop();
    const { view, losses } = this, times = [...this.timings].sort((a, b) => a - b);
    if (this.playing) this.keepFlight();
    this.sound.hush();
    this.panels.open('graphics');
    clearInterval(this.waiting);
    this.waiting = setInterval(() => {
      if (view.lost) view.recovery.tick();
      this.panels.graphicsNews();
    }, 1000);
    // Go on with less, before anything is made anew.
    losses.add({
      ...view.figures(), mode: this.cfg.graphicsMode, view: this.playing ? views[view.index] : 'menu',
      frame: times.length ? +times[times.length >> 1].toFixed(1) : undefined, longest: Math.round(times.at(-1) ?? 0), up: performance.now() / 1000,
    });
    const { profile } = view.frame, relief = losses.relief(profiles, profile);
    this.eased = null;
    if (relief) {
      view.scale = Math.min(view.scale, 0.8); // the frame-rate guard raises it again
      this.useProfile(relief.profile, relief.keep);
      if (relief.profile !== profile) losses.amend({ lowered: (this.eased = relief.profile.label) });
    }
    this.pacer = new Pacer(view.scale);
    console.warn('Altitude: ' + losses.report());
  }
  // The first whole picture is up again.
  graphicsBack() {
    const { view, panels, eased } = this, { took, blocked } = view.recovery;
    clearInterval(this.waiting);
    this.losses.amend({ back: took, refused: blocked });
    if (panels.name !== 'graphics') return;
    panels.name = null;
    const news = 'Graphics restored.' + (eased ? ' Quality is now ' + eased + ', which is easier on the graphics card.' : '');
    if (this.playing) panels.open('pause', news);
    else {
      panels.close();
      this.tell(news);
    }
  }
  tick(now) {
    const elapsed = Math.max(0, (now - this.last) / 1000),
      dt = Math.min(elapsed, 0.2);
    this.last = now;
    const began = performance.now();
    if (this.playing && !this.bench) this.input.pauseControl();
    if (!this.paused) {
      // The flight waits while the picture does.
      if (this.playing && !this.view.holding && !this.bench) {
        const s = this.s,
          cfg = this.cfg,
          ctrl = this.input.read(dt),
          ground = this.nav.ground(s, this.view.world);
        const slip = this.warp.update(this.warpState(), dt), pace = this.warp.factor;
        if (slip) this.tell(slip);
        this.ahead += dt * (pace - 1);
        const wx = this.weather.update(cfg,s,ground,dt*pace,this.view.world,this.nav);
        s.wxRadar = {enabled:cfg.radarEnabled,cockpit:cfg.radarCockpit,range:cfg.radarRange,tilt:cfg.radarTilt,gain:cfg.radarGain,
          cells:wx.cells,backgroundRain:wx.backgroundRain,rainAt:wx.sky?.mix===1 ? wx.sky.rainAt : null,ground,top:wx.base+wx.thickness};
        s.windShear = !!(cfg.radarEnabled && s.electrical && s.avionics && !s.failures.avionics &&
          wx.shearRisk>.55 && (!s.grounded || s.groundSpeed>30));
        const env = { ...cfg, ...wx, ground, hail: this.view.outside?.hail ?? 0 };
        // Solid things within a short distance, for collisions.
        env.near = this.staging ? null : this.surroundings.gather(this.flight, { world: this.view.world, nav: this.nav, airport: this.view.airport, landmarks: this.view.landmarks });
        this.view.near = env.near;
        this.acc += dt * pace;
        if (this.staging) {
          this.acc = 0;
          stage(this);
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
        // The route ahead, for the map and flight plan displays.
        const place = ({ id, lat, lon, level = null, speed = null, elev = 0, course = 0, length = 0 }) => ({ id, lat, lon, level, speed, elev, course, length });
        s.plan = { route: this.nav.route.slice(0, 12).map(place), dest: place(this.nav.dest), glide: this.nav.info.glide, cross: this.nav.info.cross, along: this.nav.info.along };
        if (s.grounded && this.wasAir && !this.touched) this.input.throttle = 0;
        if (!s.grounded) this.wasAir = true;
        else if (this.wasAir && !this.touched) {
          this.touched = true;
          if (!s.wreck && s.lastLandingVs != null) landingCard(this);
        }
        if (cfg.random && this.flight.time > this.nextFault) {
          this.flight.fail(['pitot', 'engine1', 'electrical', 'flaps'][Math.floor(Math.random() * 4)]);
          this.nextFault += 300 + Math.random() * 720;
        }
        const over = !this.staging && this.mission?.update(dt * pace);
        if (over) this.panels.open('verdict');
        else if (s.crashed) {
          if (!this.mission) clearFlight();
          this.panels.open('crash');
        } else if (now - this.savedAt > 15000) this.keepFlight();
        if (now - this.shown > 100) {
          this.hud();
          this.shown = now;
        }
        this.timings.push(elapsed * 1000);
        if (this.timings.length > 240) this.timings.shift();
      }
      if (!this.view.holding && this.view.active.imported && !this.bench) this.pace(elapsed * 1000);
      this.draw(this.view.holding ? 0 : dt);
      // The last picture stays up while the next one is made ready. Say so if that takes long.
      if (!this.playing || !this.view.holding) this.stillSince = now;
      else if (now - this.stillSince > 900) {
        this.tell('Preparing the picture\u2026');
        this.stillSince = now + 900;
      }
    } else if (this.view.stale) this.draw(0); // a resize clears the canvas
    this.sound.update(this.s, this.type, this.playing && !this.paused, {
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
    if (this.bench) {
      this.bench.frame(now, elapsed * 1000, performance.now() - began);
      if (this.bench) $('benchShare').style.width = Math.round(this.bench.share * 100) + '%';
    }
  }
  draw(dt) {
    if (this.view.lost) return;
    // The chosen time of day is local to where the flight started.
    const cfg = { ...this.cfg, wx: this.playing ? this.weather.current : null };
    if (!this.playing) this.previewWeather(cfg, dt);
    if (cfg.hour === -1) {
      const now = new Date();
      cfg.utc = (now.getTime()%86400000)/3600000;
      cfg.year = now.getUTCFullYear();
      cfg.day = Math.floor((now.getTime()-Date.UTC(now.getUTCFullYear(),0,1))/86400000)+1;
    } else cfg.hour -= this.playing ? this.zone || 0 : this.s.lon / 15;
    if (this.playing) {
      if (cfg.utc != null) cfg.utc += this.ahead / 3600;
      else cfg.hour += this.ahead / 3600;
    }
    this.view.render(this.s, dt, !this.playing, this.nav, cfg);
    this.mouse.frame(dt);
  }
}
async function begin() {
  try {
    const game = new Game();
    if (new URLSearchParams(location.search).has('test')) window.sim = game;
  } catch (e) {
    console.error(e);
    const canvas = $('sky');
    if (!(e instanceof NoGraphics) && !canvas.getContext('webgl2')?.isContextLost()) return ($('ready').textContent = 'The simulator could not start · ' + e.message);
    await standBy(e.message, new Losses().since);
    canvas.replaceWith(canvas.cloneNode()); // one that has failed may be of no more use
    begin();
  }
}
begin();
