import { cities, leg, DEG, NM, clamp, bestEnd } from './navigation.js';
import { icon } from './icons.js';
import { profiles, saveGraphics } from './graphics.js';
import { clock, REFUSED, reloading } from './recovery.js';
import { tileXY } from './geo/geodesy.js';
const $ = (id) => document.getElementById(id),
  rnd = Math.round;
import { faultLabels } from './guide.js';
import { PLANES } from './kinds.js';
import { drawRadar } from './radar.js';
import { cloudNames, middleCover } from './weather.js';
const titles = {
  weather: 'Weather',
  flight: 'Fuel, load and weather',
  settings: 'Settings',
  controls: 'Controls',
  pause: 'Flight paused',
  crash: 'Flight ended',
  fault: 'Something went wrong',
  graphics: 'Graphics interrupted',
  verdict: 'Result',
  speed: 'Speed test',
  systems: 'Aircraft systems',
  fms: 'Autopilot and route',
  map: 'Map',
};
// Damage in words. What went down with a larger part is not listed again.
const lostParts = (g) => [...new Set((g.s.shed ?? []).filter((e, i, all) => !all.slice(i + 1).some((l) => l.name === e.name)).map((e) => e.label))];
const report = (g) => {
  const parts = lostParts(g),
    hit = g.s.impact?.speed;
  return (
    '<div class="notice">' +
    (hit ? 'Impact at ' + rnd(hit * 1.94384) + ' kt. ' : '') +
    (g.s.soft ? 'The aircraft came to rest in one piece and the cabin survived. ' : '') +
    (parts.length ? 'Torn off: ' + parts.join(', ') + '.' : (g.s.soft ? 'Nothing was torn off.' : 'The airframe held together.')) +
    '</div>'
  );
};
// A part that stays folded until it is wanted. Its id keeps it open when the panel is redrawn.
const fold = (id, title, body, isOpen = false) =>
  '<details class="options" id="' + id + '"' + (isOpen ? ' open' : '') + '><summary>' + title + '</summary>' + body + '</details>';
// Buttons that do something once, as opposed to switches that stay on or off.
const once = new Set(['flapsUp', 'flapsDown', 'trimUp', 'trimDown', 'ready', 'shutdown']);
const wiperText = (s) => 'Wipers: ' + ['auto', 'off', 'slow', 'fast'][s.wipers || 0];
const cmd = (id, title) => '<button data-do="' + id + '">' + title + '</button>';
const open = (id, title) => '<button class="minor" data-open="' + id + '">' + title + '</button>';
const row = (name, field) => '<label class="row">' + name + field + '</label>';
const opt = (items, current) =>
  items
    .map(([k, v]) => '<option value="' + k + '" ' + (k == current ? 'selected' : '') + '>' + v + '</option>')
    .join('');
const check = (id, title, val) =>
  row(title, '<input type="checkbox" data-key="' + id + '" ' + (val ? 'checked' : '') + '>');
const num = (key, label, value, min, max, step = 1) =>
  row(
    label,
    '<input data-key="' +
      key +
      '" type="number" min="' +
      min +
      '" max="' +
      max +
      '" step="' +
      step +
      '" value="' +
      value +
      '">',
  );
// A number with buttons to step it, for the autopilot targets.
const stepper = (key, label, value, max, step) =>
  '<div class="row">' + label + '<span class="stepper"><button data-step="-' + step + '" data-for="' + key + '" aria-label="' + label + ' down">' + icon('minus') +
  '</button><input data-key="' + key + '" aria-label="' + label + '" type="number" inputmode="numeric" min="' + (key === 'targetSpeed' ? 35 : 0) + '" max="' + max + '" value="' + value +
  '"><button data-step="' + step + '" data-for="' + key + '" aria-label="' + label + ' up">' + icon('plus') + '</button></span></div>';
const select = (key, label, options, value) =>
  row(label, '<select data-key="' + key + '">' + opt(options, value) + '</select>');
// Readout tile: [label, value, state ('' | 'ok' | 'warn' | 'bad' | 'off'), fill 0-1 or null].
const tiles = (items, cls = '') =>
  '<div class="tiles ' +
  cls +
  '">' +
  items
    .map(
      ([a, b, c, f]) =>
        '<div class="' +
        (c || '') +
        '"' +
        (f != null ? ' style="--f:' + Math.round(clamp(f, 0, 1) * 100) + '%"' : '') +
        '><small>' +
        a +
        '</small><b>' +
        b +
        '</b>' +
        (f != null ? '<i></i>' : '') +
        '</div>',
    )
    .join('') +
  '</div>';
// Deviation scale with a moving dot: v is -1..1.
const dev = (name, text, v, ends) =>
  '<div class="dev"><small>' +
  name +
  '</small><span class="scale" data-lo="' +
  ends[0] +
  '" data-hi="' +
  ends[1] +
  '"><u style="left:' +
  Math.round(50 + clamp(v, -1, 1) * 50) +
  '%"></u></span><b>' +
  text +
  '</b></div>';
const num1 = (n) => rnd(n).toLocaleString('en-US');
const safe = (text) => String(text).replace(/[&<>"]/g, (c) => '&#' + c.charCodeAt(0) + ';');
const metres = (n) => rnd(n).toLocaleString('en-US') + ' m';
// One search result or nearby airport, with its action buttons.
const airportRow = (a, note, buttons) =>
  '<div class="airport"><div><b>' +
  safe(a.name) +
  '</b><small>' +
  safe([a.iata ? a.code + ' / ' + a.iata : a.code, a.city, a.country, note].filter(Boolean).join(' · ')) +
  '</small></div>' +
  buttons.map(([key, label]) => '<button class="minor" data-' + key + '="' + safe(a.code) + '">' + label + '</button>').join('') +
  '</div>';
const longest = (a) => Math.max(...a.ends.map((e) => e.length));
const heading = (n) => String(rnd(n) % 360).padStart(3, '0') + '°';
const keys = [
  ['Flying', [
    ['Power up / down', 'W / S'],
    ['Nose up / down', '↓ / ↑'],
    ['Bank left / right', '← / →'],
    ['Rudder and nosewheel', 'A / D'],
    ['Wheel brakes', 'Space'],
    ['Parking brake', 'B'],
    ['Flaps out / in', 'F / V'],
    ['Landing gear', 'G'],
    ['Autopilot', 'P'],
  ]],
  ['View and panels', [
    ['Next camera', 'C'],
    ['Choose a camera', '1–5'],
    ['Map', 'M'],
    ['Autopilot and route', 'N'],
    ['Aircraft systems', 'I'],
    ['Guide', 'H'],
    ['Flight data', 'U'],
    ['Pause or close', 'Esc'],
  ]],
  ['More', [
    ['Start engines', 'E'],
    ['Pitch trim up / down', 'K / Z'],
    ['Speedbrake', 'X'],
    ['Reverse thrust', 'R'],
    ['Autothrottle', 'T'],
    ['Time faster / slower', '. / ,'],
    ['Lights', 'L'],
    ['Wipers (A380)', 'J'],
    ['Window heat', 'O'],
  ]],
];
export class Panels {
  constructor(g) {
    this.g = g;
    this.modal = g.modal;
    this.content = $('content');
    this.zoom = 25;
    $('close').onclick = () => this.close();
    g.modal.oncancel = (e) => {
      e.preventDefault();
      this.close();
    };
    this.content.addEventListener('input', (e) => {
      if (e.target.id === 'quality') this.showQuality(profiles[e.target.value - 1], false);
      if (e.target.id !== 'search') return;
      this.results();
      e.target.scrollIntoView({ block: 'start' });
    });
    this.content.addEventListener('change', (e) => this.change(e.target));
    this.content.addEventListener('click', (e) => this.click(e.target.closest('button')));
  }
  close() {
    if (this.name === 'graphics' && (this.g.view.lost || this.g.view.returning)) return; // nothing to go back to yet
    if (this.name === 'fault') this.g.recover();
    if (this.backToPause) {
      this.open('pause');
      return;
    }
    if ((this.name === 'crash' || this.name === 'verdict') && this.g.s.crashed) {
      this.name = null;
      this.g.showMenu();
      return;
    }
    this.modal.close();
    this.g.paused = false;
    this.name = null;
    this.g.last = performance.now();
    this.g.input.clear();
    this.g.touch.ready();
    if (this.g.playing) this.g.hud();
  }
  // note: something to say above the pause menu.
  open(name, note = '') {
    // Drawing the same panel again keeps its open parts and its place.
    const again = this.modal.open && this.name === name,
      unfolded = again ? [...this.content.querySelectorAll('details[open]')].map((d) => d.id) : [],
      place = again ? this.modal.scrollTop : 0;
    const g = this.g,
      c = g.cfg,
      s = g.s;
    const live = ['systems', 'fms', 'map', 'weather'].includes(name);
    if (this.modal.open && this.modal.classList.contains('live') !== live) this.modal.close();
    this.backToPause = (name === 'settings' || name === 'controls' || name === 'speed') &&
      (this.name === 'pause' || this.backToPause);
    this.name = name;
    const close = $('close');
    close.setAttribute('aria-label', this.backToPause ? 'Back to pause menu' : 'Close');
    close.innerHTML = '<i>' + icon(this.backToPause ? 'left' : 'close') + '</i>';
    close.hidden = name === 'graphics'; // there is nothing to go back to yet
    this.modal.classList.toggle('paused', name === 'pause');
    g.paused = !live && g.playing;
    if (g.paused) g.touch.rest();
    if (name === 'pause') g.keepFlight();
    g.input.clear();
    this.modal.classList.toggle('live', live);
    $('modalTitle').textContent = titles[name];
    this.modal.scrollTop = 0;
    let html = '';
    const done = '<button class="primary" id="done">Done</button>';
    const steering = () =>
      select('steer', 'Steer by', [['tilt', 'Tilting the device'], ['stick', 'On-screen stick']], c.steer) +
      check('invert', 'Swap nose up and down', c.invert);
    if (name === 'settings')
      html =
        '<div class="quality-box"><div><label for="quality">Graphics quality</label>' +
        '<output for="quality" id="qualityLabel"></output><button id="autoQuality">Auto</button></div>' +
        '<input type="range" id="quality" data-key="quality" list="qualitySteps" min="1" max="5" step="1">' +
        '<datalist id="qualitySteps">' + profiles.map((p, i) => '<option value="' + (i + 1) + '" label="' + p.label + '"></option>').join('') + '</datalist>' +
        '<div class="quality-ends"><span>Faster</span><span>Better looking</span></div></div>' +
        (g.touch.active ? steering() : '') +
        check('assist', 'Help hold the aircraft steady', c.assist) +
        check('sound', 'Sound', g.sound.on) +
        check('hud', 'Show flight data', c.hud) +
        check('unlimited', 'Unlimited fuel', c.unlimited) +
        check('random', 'Random failures', c.random) +
        (g.touch.active ? '' : check('mouse', 'Steer by dragging the mouse', c.mouse)) +
        (g.playing ? '<button class="minor" id="benchmark">Test the speed of this device</button>' : '') +
        fold('graphicsMore', 'Graphics details',
          select('resolution', 'Render scale', [50,65,80,100].map(n => [n,n + '%']), c.resolution) +
          select('imagery','Terrain imagery',[['enhanced','Enhanced'],['classic','Classic (2016)']],c.imagery) +
          check('adaptiveExposure','Adaptive exposure',c.adaptiveExposure) +
          check('shadows','Dynamic shadows',c.shadows) +
          check('bloom','Light bloom',c.bloom) +
          check('temporal','Temporal anti-aliasing',c.temporal) +
          check('reflections','Scenery and wet reflections',c.reflections) +
          check('multisampling','4× multisampling',c.multisampling) +
          '<p id="qualityHint"></p><small>Enhanced imagery uses EOX 2025 satellite data (non-commercial licence).</small>' +
          (g.losses.list.length ? '<p>The browser has interrupted the graphics lately. The report says when, and what they were doing.</p><button class="minor" id="copyReport">Copy report</button>' : '')) +
        done;
    if (name === 'speed') {
      const { parts, text, lower } = g.benchmark, rate = (p) => rnd(1000 / p.frame) + ' fps';
      html = '<p><b>' + text + '</b></p>' +
        tiles(Object.values(parts).map((p) => [p.name, rate(p), p.frame > 34 ? 'bad' : p.frame > 19 ? 'warn' : 'ok'])) +
        '<p>To get help with speed, copy the result and paste it into your message.</p>' +
        '<div class="switches"><button id="copySpeed">Copy result</button>' +
        (lower ? '<button id="lowerQuality">Use ' + lower.label + ' quality</button>' : '') + '</div>' + done;
    }
    if (name === 'flight' || name === 'weather') {
      if (name === 'flight')
        html +=
          num('fuelPct', 'Fuel (%)', c.fuelPct, 1, 100) +
          num('payloadPct', 'Passengers and cargo (%)', c.payloadPct, 0, 100) +
          '<p id="mass"></p>' +
          check('unlimited', 'Unlimited fuel', c.unlimited) +
          check('random', 'Random failures', c.random) +
          '<h3>Weather</h3>';
      html +=
        select(
          'weather',
          'Conditions',
          [...$('weather').options].map((o) => [o.value, o.text]),
          c.weather,
        ) +
        select(
          'hour',
          'Time of day',
          [...$('hour').options].map((o) => [o.value, o.text]),
          c.hour,
        ) +
        (g.playing ? '<div id="wxNow"></div>' : '') +
        (c.weather === 'live' ?
          '<p>Real weather from Open-Meteo for about 190 km around you, refreshed every 15 minutes. Nearby airport reports are added where there are any. Without a connection you get scattered clouds.</p>' :
        c.weather === 'dynamic' ? '<p>Fronts cross the area about 160 km apart. Look for them on the horizon and the radar.</p>' : '');
      if (name === 'weather' && g.playing) html +=
        '<h3>Rain radar</h3><canvas id="wxRadar" width="512" height="440" aria-label="Simulated precipitation radar"></canvas>' +
        select('radarRange','Range (NM)',[10,20,40,80].map(n=>[n,n]),c.radarRange) +
        fold('radarMore', 'Radar settings',
          check('radarEnabled','Weather radar',c.radarEnabled) +
          (g.jet ? check('radarCockpit',g.airliner ? 'Show on A380 navigation displays' : 'Show on the map in the cockpit',c.radarCockpit) : '') +
          num('radarTilt','Tilt (degrees)',c.radarTilt,-10,10,.5) +
          num('radarGain','Gain',c.radarGain,.5,2,.1) +
          '<p>Shows simulated rain, with live weather too. Negative tilt looks below the aircraft.</p>') +
        fold('wxAll', 'All readings', '<div id="wxMore"></div>');
      html += fold('wxTune', 'Fine-tune the weather',
        num('optics','Atmospheric optics (0–1)',c.optics,0,1,.1) +
        (c.weather === 'live' ? '<p>Choose other conditions to set clouds, rain and wind yourself.</p>' :
        '<h3>Cloud and precipitation</h3>' +
        num('cover','Main cloud cover (0–1)',c.cover,0,1,.01) +
        num('midCover','Middle cloud cover (0–1)',c.midCover ?? middleCover(c.weather),0,1,.01) +
        num('midBase','Middle base (m AGL)',c.midBase ?? 4000,0,12000,50) +
        num('midDepth','Middle depth (m)',c.midDepth ?? 1100,100,6000,50) +
        num('highCover','High cirrus cover (0–1)',c.highCover ?? .12,0,1,.01) +
        num('base','Cloud base (m AGL)',c.base,0,12000,10) +
        num('thickness','Cloud depth (m)',c.thickness,100,10000,50) +
        num('visibility','Visibility (km)',c.visibility,.1,200,.05) +
        num('precip','Precipitation (mm/h)',c.precip,0,100,.1) +
        num('storm','Thunderstorm intensity (0–1)',c.storm,0,1,.05) +
        '<h3>Wind and air</h3>' +
        num('wind', 'Wind from (°)', c.wind, 0, 359) +
        num('windSpeed', 'Wind speed (kt)', c.windSpeed, 0, 90) +
        num('gust', 'Gust increase (kt)', c.gust, 0, 50) +
        num('upperWind','Wind aloft from (°)',c.upperWind,0,359) +
        num('upperSpeed','Wind aloft (kt)',c.upperSpeed,0,220) +
        num('turbulence', 'Turbulence (0–1)', c.turbulence, 0, 1, 0.005) +
        num('temp', 'Sea-level temperature (°C)', c.temp, -40, 50) +
        num('pressure', 'Sea-level pressure (hPa)', c.pressure, 900, 1080)));
      if (name === 'flight') html += done;
    }
    if (name === 'controls') {
      const devices = g.input.devices();
      const options = [
        ['-1:0', 'Unassigned'],
        ...devices.flatMap((p) =>
          p.axes.map((v, i) => [p.index + ':' + i, 'Device ' + (p.index + 1) + ' · Axis ' + (i + 1)]),
        ),
      ];
      const list = (rows) => rows.map(([label, key]) => '<div class="row">' + label + '<kbd>' + key + '</kbd></div>').join('');
      const keyboard = keys.map(([title, rows]) => '<section><h3>' + title + '</h3>' + list(rows) + '</section>').join('');
      const pads =
        '<p>Connect a controller, press a button on it, then refresh. The triggers set power. A works the gear, B the parking brake, X the flaps and Y the camera.</p><button id="refresh" class="minor">Refresh devices</button><p id="devices"></p>' +
        Object.entries(g.input.mapping)
          .map(([axis, [device, n, sign]]) =>
            '<div class="row axis"><span>' + axis[0].toUpperCase() + axis.slice(1) + '</span>' +
            '<select aria-label="' + axis + ' axis" data-axis="' + axis + '">' + opt(options, device + ':' + n) + '</select>' +
            '<label>Invert <input type="checkbox" data-inv="' + axis + '" ' + (sign === -1 ? 'checked' : '') + '></label></div>',
          )
          .join('') +
        num('dead', 'Dead zone', c.dead, 0, 0.5, 0.01) +
        '<button id="calibrate" class="minor">Save centre position</button>';
      html = g.touch.active
        ? steering() +
          num('sens', 'Sensitivity', c.sens, 0.1, 2, 0.1) +
          '<p>' +
          (c.steer === 'tilt'
            ? 'Tilt left or right to turn. Tip the top of the phone towards you to climb and away to descend. Tap the circle to make your present grip level.'
            : 'Move the stick left or right to turn. Pull it down to climb, push it up to descend.') +
          '</p><p>Slide <b>Power</b> with your right thumb. <b>Rudder</b> points the nose sideways, which helps in a crosswind. Drag the picture to look around and pinch to zoom. In the cockpit you can tap the switches.</p>' +
          fold('keysMore', 'Keyboard', keyboard) + fold('padMore', 'Gamepad and joystick', pads) + done
        : '<p>Drag to look around, scroll to zoom and double-click to centre the view. In the cockpit, click a switch to work it.</p>' +
          '<div class="keys">' + keyboard + '</div>' +
          check('mouse', 'Steer by dragging the mouse', c.mouse) +
          '<p>With this on, drag with the left button to steer and the right button to look around.</p>' +
          num('sens', 'Sensitivity', c.sens, 0.1, 2, 0.1) +
          fold('padMore', 'Gamepad and joystick', pads) + done;
    }
    if (name === 'pause' || name === 'crash') {
      const times = g.timings.filter((x) => x > 0 && x < 1000),
        avg = times.reduce((a, b) => a + b, 0) / times.length,
        fps = rnd(1000 / avg || 0),
        min = Math.floor(g.flight.time / 60),
        aircraft = PLANES[g.type].full,
        phase = $('phase').textContent,
        position = s.lat.toFixed(4) + '°, ' + s.lon.toFixed(4) + '°',
        actions = '<button id="restart">Restart flight</button><button id="menuBtn">Main menu</button>',
        disclaimer = '<p>Use this simulator for entertainment only. Its instruments, scenery and systems are approximations.</p>';
      if (name === 'pause') {
        html =
          (note && '<div class="news">' + note + '</div>') +
          '<button id="done" class="primary">Resume flight</button>' +
          '<div class="pause-tools">' + open('settings', 'Settings') + open('controls', 'Controls') + '</div>' +
          '<div class="pause-exit">' + actions + '</div>' +
          '<details class="pause-details"><summary>Flight details and credits</summary>' +
          '<p>' + aircraft + ' · ' + phase + ' · ' + min + ' min<br>' +
          position + (times.length ? ' · ' + fps + ' fps · ' + rnd(avg) + ' ms' : '') + '</p>' +
          disclaimer + '<div class="credits">' + $('credits').querySelector('.list').innerHTML + '</div></details>';
      } else {
        html = '<div class="alert">' + s.warning + '</div>' + report(g) +
          '<div class="switches">' + actions + '</div>' +
          tiles([
            ['Aircraft', aircraft],
            ['Phase', phase],
            ['Time flown', min + ' min'],
            ['Frame rate', fps + ' fps', fps < 30 ? 'warn' : ''],
            ['Frame time', rnd(avg || 0) + ' ms'],
          ]) +
          '<small class="pos">' + position + '</small>' + disclaimer;
      }
    }
    if (name === 'verdict') {
      const { result, def } = g.mission, stars = (n) => '<span class="stars" role="img" aria-label="' + n + ' of 3 stars">' + '★'.repeat(n) + '<i>' + '★'.repeat(3 - n) + '</i></span>';
      $('modalTitle').textContent = def.name;
      html = '<div class="verdict">' + stars(result.medal) + '<div><b>' + result.title + '</b><small>' + result.score + ' of 100 points' +
        (result.record ? ' · Your best so far' : result.best != null ? ' · Your best: ' + result.best : '') + '</small></div></div>' +
        (s.crashed ? '<div class="alert">' + s.warning + '</div>' : '') + (result.note && '<div class="notice">' + result.note + '</div>') +
        '<ul class="checks">' + result.parts.map((p) => '<li class="' + p.state + '"><span>' + p.name + '</span><b>' + p.text + '</b></li>').join('') + '</ul>' +
        '<button id="restart" class="primary">Try again</button><div class="switches"><button id="menuBtn">Main menu</button>' +
        (s.crashed ? '' : '<button id="done">Fly on</button>') + '</div>';
    }
    if (name === 'fault' || name === 'graphics') {
      const kept = g.playing ? ' Your flight is saved in this browser, unless the aircraft is damaged. Choose <b>Continue flight</b> in the main menu after reloading.' : '';
      html = name === 'fault'
        ? '<div class="alert">The simulator stopped after repeated errors.</div><p>Try again first. If it stops again, reload the page.' + kept + '</p>' +
          '<div class="switches"><button id="done">Try again</button><button id="reload">Reload page</button></div>'
        : '<p id="news" role="status"></p>' + (kept && '<p>' + kept + '</p>') +
          '<div class="switches"><button id="reload">Reload page</button><button id="copyReport">Copy report</button></div>';
    }
    if (name === 'systems') {
      const buttons = (items) => '<div class="switches">' + items.map(([a, b]) => cmd(a, b)).join('') + '</div>';
      const burning = s.fire.some((v) => v > 0.004);
      const faults = Object.entries(faultLabels).filter(
        ([key]) => g.airliner || !(g.fighter ? ['engine2', 'engine3', 'engine4', 'engineFire2', 'engineFire3', 'engineFire4', 'flaps'] : ['hydraulic', 'engine2', 'engine3', 'engine4', 'gear', 'green', 'yellow', 'pressurisation']).includes(key),
      );
      html =
        '<p id="faultHelp" class="alert" hidden></p><div id="brief"></div>' +
        '<h3>Engines</h3>' +
        buttons([['ready', 'Start everything'], ['shutdown', 'Shut down'], ...s.engines.map((_, i) => ['start' + (i + 1), s.engines.length > 1 ? 'Engine ' + (i + 1) : 'Engine'])]) +
        '<h3>Flying</h3>' +
        buttons([
          ['brake', 'Parking brake'],
          ...(g.jet ? [['gear', 'Gear'], ['spoiler', 'Speedbrake']] : []),
          ...(g.airliner ? [['reverse', 'Reverse'], ['autobrake', 'Autobrake']] : []),
          ...(g.fighter ? [] : [['flapsDown', 'Flaps +'], ['flapsUp', 'Flaps −']]),
          ['trimUp', 'Trim +'],
          ['trimDown', 'Trim −'],
        ]) +
        '<h3>Lights and cabin</h3>' +
        buttons([
          ['lights', 'Navigation'],
          ['landingLights', 'Taxi and landing'],
          ['strobes', 'Strobes'],
          ...(g.fighter ? [] : [['beacon', 'Beacon']]),
          ['cabinLights', 'Cabin'],
          ...(g.airliner ? [['logoLights', 'Logo'], ['wingLights', 'Wing'], ['seatBelts', 'Seat belt signs']] : []),
          ...(g.jet ? [['panelLights', 'Panel']] : []),
        ]) +
        '<h3>Ice and rain</h3>' +
        buttons([['windowHeat', g.pick('Window heat', 'Defroster', 'Canopy defog')], ...(g.jet ? [['antiIce', 'Anti-ice']] : []), ...(g.airliner ? [['wipers', wiperText(s)]] : [])]) +
        fold('fires', 'Engine fire',
          '<p>' + (g.airliner ? 'A fire handle cuts the fuel, hydraulics and air to one engine and empties its extinguisher.' : g.fighter ? 'There is no extinguisher. Close the fuel valve to starve a fire, then glide.' : 'Close the fuel valve to starve a fire.') + '</p><div class="switches">' +
          (g.airliner ? s.engines.map((_, i) => '<button data-fire="' + (i + 1) + '">Fire handle ' + (i + 1) + '</button>').join('') : cmd('fuel', 'Fuel valve')) +
          '</div>', burning) +
        fold('power', 'Power, fuel and hydraulics',
          buttons([
            ['battery', 'Battery'],
            ['alternator', g.pick('Generators', 'Alternator', 'Generator')],
            ['avionics', 'Avionics'],
            ['fuel', 'Fuel valve'],
            ['pump', 'Fuel pump'],
            ...(g.jet
              ? [['apu', g.fighter ? 'Jet fuel starter' : 'APU'], ['bleed', 'Bleed air'], ['hyd', 'Hydraulics'], ['greenPump', g.fighter ? 'Electric pump A' : 'Green pump'], ['yellowPump', g.fighter ? 'Electric pump B' : 'Yellow pump'],
                ['crossfeed', 'Crossfeed'], ['transferLeft', 'Transfer left'], ['transferRight', 'Transfer right']]
              : [['mixture', 'Rich mixture'], ['tank', 'Fuel tank']]),
          ])) +
        fold('readings', 'All readings', '<div id="telemetry"></div>') +
        fold('faults', 'Practise failures',
          '<p>Choose a failure to cause it. Choose it again to clear it.</p><div class="switches">' +
          faults.map(([k, n]) => '<button data-fail="' + k + '">' + n + '</button>').join('') + '</div>') +
        '<button class="minor" id="repair" hidden>Repair everything</button>';
    }
    if (name === 'fms') {
      html =
        '<div class="modes">' +
        [
          ['ap', 'Autopilot'],
          ['nav', 'Follow route'],
          ['approach', 'Land'],
          ['hdgHold', 'Hold heading'],
          ['altHold', 'Hold altitude'],
          ['autothrottle', 'Hold speed'],
        ]
          .map(([a, n]) => cmd(a, n))
          .join('') +
        '</div>' +
        '<p>Switch on <b>Autopilot</b> after takeoff. <b>Follow route</b> flies to the destination and lands there. <b>Land</b> turns on to final from wherever you are.</p>' +
        stepper('targetHdg', 'Heading (°)', rnd(s.targetHdg), 359, 10) +
        stepper('targetAlt', 'Altitude (ft)', rnd(s.targetAlt), PLANES[g.type].ceiling, g.jet ? 1000 : 500) +
        stepper('targetSpeed', 'Speed (kt)', rnd(s.targetSpeed), PLANES[g.type].top, g.jet ? 10 : 5) +
        '<div class="switches">' +
        cmd('managed', 'Choose speed for me') + cmd('warp', 'Time ×1') +
        '</div><h3>Destination</h3><div id="destination"></div><select data-key="dest" id="dest" aria-label="Landing runway"></select>' +
        '<input type="text" id="search" aria-label="Find another airport" placeholder="Find another airport" autocomplete="off"><div id="results"></div>' +
        '<h3>Progress</h3><div id="navInfo"></div>' +
        fold('route', 'Waypoints',
        '<div id="routeList"></div>' +
        select(
          'point',
          'Waypoint',
          cities.map((city, i) => [i, city.id]),
          0,
        ) +
        '<div class="switches"><button id="addCity">Add waypoint</button><button id="skip">Skip next</button><button id="clear">Clear route</button></div>' +
        '<label class="row">Coordinates<input type="text" placeholder="51.50, -0.12" id="coordinates"></label>' +
        '<button class="minor" id="addPoint">Add coordinates</button> <small id="routeError"></small>' +
        '<p>Set a limit before you add a waypoint. It applies from the start of that leg.</p>' +
        num('level', 'Altitude limit (ft)', 0, 0, PLANES[g.type].ceiling, 100) +
        num('speed', 'Speed limit (kt)', 0, 0, PLANES[g.type].top)) +
        open('map', 'View map');
    }
    if (name === 'map')
      html =
        '<canvas width="720" height="610" id="navmap"></canvas><div class="switches"><button id="near">Zoom in</button><button id="far">Zoom out</button>' +
        open('fms', 'Autopilot and route') +
        '</div><div id="navInfo"></div>';
    this.content.innerHTML = html;
    for (const id of unfolded) if ($(id)) $(id).open = true;
    if (name === 'settings') this.showQuality(g.view.frame.profile, c.graphicsMode === 'auto');
    if (name === 'graphics') this.graphicsNews();
    this.runwayList();
    this.results();
    if ($('devices'))
      $('devices').textContent =
        g.input
          .devices()
          .map((p) => 'Device ' + (p.index + 1) + ' · ' + p.id)
          .join(' / ') || 'No devices detected';
    if (!this.modal.open) {
      if (live) this.modal.show();
      else this.modal.showModal();
    }
    // Keep focus inside the dialog without ringing the close button on open.
    this.modal.tabIndex = -1;
    this.modal.focus({ focusVisible: false, preventScroll: true });
    this.refresh();
    this.modal.scrollTop = place;
    if (g.playing) g.hud();
  }
  // What is happening to the graphics, once a second until they are back.
  graphicsNews() {
    if (this.name !== 'graphics') return;
    const { view } = this.g, { recovery } = view, { refused, seconds, wait } = recovery;
    $('news').innerHTML = view.returning
      ? 'The graphics are back. Getting the picture ready…'
      : refused
        ? REFUSED + ' The game goes on by itself <b>' + (wait ? 'in ' + clock(wait) + ' at the latest' : 'as soon as it can') + '</b>.<br>' + reloading()
        : seconds < 15
          ? 'The browser has reset its connection to the graphics card. It usually returns by itself within seconds.'
          : 'The browser has not returned the graphics yet. The game keeps asking. If this lasts, close the browser completely and open it again.';
    $('reload').hidden = refused; // the browser would refuse that as well
  }
  ready() {
    if (this.modal.open) this.results();
  }
  // Runways at the destination, with length and wind component.
  runwayList() {
    const list = $('dest');
    if (!list) return;
    const { nav, cfg, jet, airliner } = this.g,
      a = nav.airports.get(nav.dest.airport);
    const wx = this.g.weather.current;
    const wind = (e) => rnd(Math.cos(((wx?.surfaceWind ?? cfg.wind) - e.course) * DEG) * (wx?.surfaceSpeed ?? cfg.windSpeed));
    list.innerHTML = opt(
      a.ends.map((e) => [
        e.id,
        'Runway ' +
          safe(e.end) +
          ' · ' +
          metres(e.length) +
          (wind(e) ? ' · ' + Math.abs(wind(e)) + ' kt ' + (wind(e) > 0 ? 'headwind' : 'tailwind') : ''),
      ]),
      nav.dest.id,
    );
    list.value = nav.dest.id;
    $('destination').innerHTML =
      airportRow(a, '', []) +
      (nav.dest.approx ? '<small>The published data has no surveyed runway position here, so it may not match the imagery.</small>' : '') +
      (jet && nav.dest.length < (airliner ? 2000 : 1500) ? '<small class="caution">Short for ' + (airliner ? 'an A380' : 'an F-16') + '. It may run off the end.</small>' : '');
  }
  results() {
    const box = $('results');
    if (!box) return;
    const { nav, s, type } = this.g,
      text = $('search').value;
    const buttons = [
      ['land', 'Land here'],
      ['via', 'Via'],
    ];
    let html = '';
    if (nav.offline) html = '<small>The airport list could not be loaded.</small>';
    else if (text.trim()) {
      const found = nav.search(text);
      html = found.length
        ? found.map((a) => airportRow(a, metres(longest(a)), buttons)).join('')
        : '<small>No airport with a known runway matches.</small>';
    } else
      html =
        '<small>Nearest airports</small>' +
        nav
          .nearest(s, type)
          .map(({ airport, distance }) => airportRow(airport, rnd(distance / NM) + ' nm', buttons))
          .join('');
    box.innerHTML = html;
  }
  showQuality(profile, auto) {
    const slider = $('quality');
    slider.value = profiles.indexOf(profile) + 1;
    slider.setAttribute('aria-valuetext', profile.label);
    $('qualityLabel').textContent = profile.label;
    $('autoQuality').setAttribute('aria-pressed', auto);
    for (const key of ['shadows', 'bloom', 'temporal', 'reflections', 'multisampling']) {
      const field = this.content.querySelector('[data-key="' + key + '"]');
      field.disabled = key === 'multisampling' ? !profile.msaa : key !== 'temporal' && profile.quality === 0;
      field.checked = !field.disabled && this.g.cfg[key];
    }
    $('qualityHint').textContent = profile.quality === 0
      ? 'Shadows, bloom, reflections and anti-aliasing require Balanced or higher.'
      : profile.msaa ? '' : 'Multisampling requires Detailed or High.';
  }
  async copyReport(button, text = this.g.losses.report()) {
    try {
      await navigator.clipboard.writeText(text);
      button.textContent = 'Report copied';
    } catch {
      // Not allowed here: show it, ready to be copied by hand.
      const box = document.createElement('textarea');
      box.readOnly = true;
      box.rows = 9;
      box.value = text;
      button.replaceWith(box);
      box.select();
    }
  }
  change(el) {
    const k = el.dataset.key,
      g = this.g;
    if (el.dataset.axis || el.dataset.inv) {
      if (el.dataset.axis) {
        const m = g.input.mapping[el.dataset.axis];
        [m[0], m[1]] = el.value.split(':').map(Number);
        m[3] = 0;
      } else g.input.mapping[el.dataset.inv][2] = el.checked ? -1 : 1;
      g.input.save();
      return;
    }
    if (!k || k === 'point' || k === 'speed' || k === 'level') return;
    let v = el.type === 'checkbox' ? el.checked : el.value;
    if (el.type === 'number') {
      v = clamp(Number(v), +el.min, +el.max);
      el.value = v;
    }
    if (k === 'sound') g.setSound(v);
    else if (k === 'dest') {
      g.nav.setApproach(v);
      this.runwayList();
    } else if (k.startsWith('target')) g.flight.select(k, v);
    else if (k === 'weather' || k === 'hour') {
      $(k).value = v;
      $(k).onchange();
      this.open(this.name);
    } else if (k === 'quality') {
      g.setGraphicsMode(profiles[v - 1].id);
      this.showQuality(g.view.frame.profile, false);
    } else {
      g.cfg[k] = k === 'radarRange' || k === 'resolution' ? Number(v) : v;
      if (k === 'resolution') g.view.applyGraphics(g.cfg);
      saveGraphics(k, g.cfg[k]);
      g.saveSettings();
    }
    if (k === 'unlimited') g.flight.unlimited = v;
    if (k === 'steer') {
      g.touch.begin();
      this.open(this.name);
    }
    this.refresh();
  }
  click(el) {
    if (!el) return;
    const g = this.g,
      route = g.nav.route;
    const add = (point) => {
      const get = (k) => this.content.querySelector('[data-key="' + k + '"]');
      const value = (k) => clamp(+get(k).value, 0, +get(k).max);
      const speed = value('speed'),
        level = value('level');
      if (speed && speed < g.pick(125, 45, 150)) {
        $('routeError').textContent = 'Speed constraint below safe range.';
        return;
      }
      route.push({ ...point, level, speed });
      $('routeError').textContent = '';
    };
    const { land, via } = el.dataset;
    if (land) {
      const wx = g.weather.current;
      g.nav.setApproach(land, g.type, wx?.surfaceWind ?? g.cfg.wind, wx?.surfaceSpeed ?? g.cfg.windSpeed);
      $('search').value = '';
      this.runwayList();
      this.results();
      g.tell('Destination ' + g.nav.dest.id);
    }
    if (via) {
      const a = bestEnd(g.nav.airports.get(via).ends, g.type);
      add({ id: via, lat: a.lat, lon: a.lon });
    }
    if (el.dataset.step) {
      // To the next round number, so 4,120 ft goes to 5,000.
      const field = this.content.querySelector('[data-key="' + el.dataset.for + '"]'),
        by = +el.dataset.step, size = Math.abs(by);
      const next = (by > 0 ? Math.floor(+field.value / size + 1) : Math.ceil(+field.value / size - 1)) * size;
      field.value = el.dataset.for === 'targetHdg' ? (next + 360) % 360 : next;
      this.change(field);
    }
    if (el.dataset.fail || el.id === 'repair') g.mission?.void('A fault was set or repaired by hand, so this one does not count.');
    if (el.dataset.fail) g.flight.fail(el.dataset.fail);
    if (el.dataset.fire) g.flight.extinguish(+el.dataset.fire);
    switch (el.id) {
      case 'autoQuality':
        g.setGraphicsMode('auto');
        this.showQuality(g.view.frame.profile, true);
        return;
      case 'done':
        this.close();
        return;
      case 'refresh':
        this.open('controls');
        return;
      case 'calibrate':
        g.input.calibrate();
        el.textContent = 'Centre saved';
        break;
      case 'benchmark':
        g.startBenchmark();
        return;
      case 'copySpeed':
        this.copyReport(el, g.benchmark.report);
        return;
      case 'lowerQuality':
        g.setGraphicsMode(g.benchmark.lower.id);
        el.replaceWith('Quality is now ' + g.benchmark.lower.label + '.');
        return;
      case 'copyReport':
        this.copyReport(el);
        return;
      case 'reload':
        g.keepFlight();
        location.reload();
        return;
      case 'restart':
        this.name = null;
        g.start();
        return;
      case 'menuBtn':
        this.name = null;
        g.showMenu();
        return;
      case 'near':
        this.zoom = Math.max(1, this.zoom / 2);
        break;
      case 'far':
        this.zoom = Math.min(12000, this.zoom * 2);
        break;
      case 'addPoint': {
        const coords = $('coordinates')
          .value.split(',')
          .map((x) => x.trim());
        if (
          coords.length !== 2 ||
          coords.some((x) => x === '' || !Number.isFinite(+x)) ||
          Math.abs(+coords[0]) > 90 ||
          Math.abs(+coords[1]) > 180
        ) {
          $('routeError').textContent = 'Enter latitude, longitude in decimal degrees.';
          return;
        }
        add({ id: 'FIX ' + (route.length + 1), lat: +coords[0], lon: +coords[1] });
        break;
      }
      case 'addCity':
        add(cities[+this.content.querySelector('[data-key="point"]').value]);
        break;
      case 'skip':
        route.shift();
        break;
      case 'clear':
        route.length = 0;
        break;
      case 'repair':
        g.s.failures = {};
        g.s.ice = 0;
        g.flight.mend();
        break;
    }
    this.refresh();
  }
  syncTargets() {
    for (const k of ['targetAlt', 'targetHdg', 'targetSpeed']) {
      const field = this.content.querySelector('[data-key="' + k + '"]');
      if (field && field !== document.activeElement) field.value = rnd(this.g.s[k]);
    }
  }
  refresh() {
    if (!this.modal.open) return;
    const g = this.g,
      s = g.s,
      nav = g.nav,
      c = g.cfg;
    if ($('wxRadar')) drawRadar($('wxRadar'),g.s);
    if ($('wxNow') && g.weather.current) {
      const wx = g.weather.current, live = c.weather === 'live', report = g.weather.report;
      const asUTC = sec => new Date(sec*1000).toISOString().slice(11,16)+' UTC';
      let source = live ? g.weather.status + (report ? ' · Open-Meteo · '+asUTC(report.observed) : '') : 'Simulated';
      if(live && report) {
        const age=sec=>Math.max(0,Math.floor((Date.now()/1000-sec)/60))+' min ago';
        source+=' ('+age(report.observed)+') / '+((report.grid?.filter(Boolean).length??1)+(wx.sky?.points??0))+' points';
        if(g.weather.stationDistance<32) {
          const st=g.weather.station;
          source+='<br>METAR '+st.code+' / '+rnd(g.weather.stationDistance)+' km / '+asUTC(st.observed)+' ('+age(st.observed)+')';
        }
      }
      const all = [
        ['Wind',rnd(wx.wind)%360+'° / '+rnd(wx.windSpeed)+' kt'],
        ['Outside air',wx.actualTemp.toFixed(1)+' °C'],
        ['Pressure',rnd(wx.pressure)+' hPa'],
        ['Visibility',wx.visibility.toFixed(1)+' km'],
        [wx.cover<.03?'High cirrus':cloudNames[wx.kind],rnd((wx.cover<.03?wx.highCover:wx.cover)*100)+'%'],
        ['Base MSL',wx.cover<.03?(wx.highCover>.03?'29,856 ft':'Clear'):rnd(wx.base*3.281)+' ft'],
        [wx.surfaceSnow>.5?'Snow (water)':'Rain at surface',wx.precip.toFixed(1)+' mm/h'],
        ...(live && report ? [['Dew point',g.weather.local.dew.toFixed(1)+' &deg;C'],
          ['Freezing level',rnd(wx.freezing*3.281)+' ft MSL']] : []),
        ['Middle deck',wx.midCover>.01 ? rnd(wx.midCover*100)+'% / '+rnd(wx.midBase*3.281)+' ft' : 'Clear'],
        ['Vertical wind',(wx.updraft>0?'+':'')+rnd(wx.updraft*196.85)+' ft/min'],
        ['Icing',wx.icing>.1?'Risk':'Low',wx.icing>.1?'warn':''],
        ['Turbulence',wx.turbulence>.5?'Heavy':wx.turbulence>.15?'Moderate':'Light'],
        ['Surface wind',rnd(wx.surfaceWind)%360+'° / '+rnd(wx.surfaceSpeed)+' kt'],
        ['Humidity',rnd(wx.humidity)+'%'],
        ['Runway',wx.wetness<.1?'Dry':wx.surfaceSnow>.5?'Snow':'Wet'],
      ];
      const fill = (id, html) => $(id) && $(id).innerHTML !== html && ($(id).innerHTML = html);
      fill('wxNow', tiles(all.slice(0, 6)) + '<p>' + source + '</p>');
      fill('wxMore', tiles(all.slice(6)));
    }
    if ($('mass')) {
      const a = g.flight.spec,
        w = a.emptyMass + (a.maxFuel * c.fuelPct) / 100 + (a.maxPayload * c.payloadPct) / 100;
      $('mass').textContent =
        'Takeoff mass ' +
        rnd(w).toLocaleString() +
        ' kg  ·  ' +
        (w > a.maxMass ? 'Above maximum mass' : 'Max ' + a.maxMass.toLocaleString() + ' kg');
    }
    for (const b of this.content.querySelectorAll('[data-do]')) {
      const k = b.dataset.do;
      if (k === 'wipers') b.textContent = wiperText(s);
      if (k === 'warp') b.textContent = 'Time ×' + g.warp.rate;
      if (once.has(k)) continue;
      b.setAttribute('aria-pressed', !!(k === 'fuel' ? s.fuelOn : k === 'managed' ? s.speedManaged : k === 'warp' ? g.warp.rate > 1 : k.startsWith('start') ? s.engineRunning[+k.slice(-1) - 1] : s[k]));
    }
    if ($('telemetry')) {
      const tanks = g.flight.tanks,
        fuelMax = g.flight.spec.maxFuel / tanks.length,
        state = (v, lo) => (v < lo ? 'warn' : 'ok');
      $('brief').innerHTML = tiles(
        s.engines.map((n, i) => [
          s.engines.length > 1 ? 'Engine ' + (i + 1) : 'Engine',
          rnd(n * 100) + '%',
          s.failures['engine' + (i + 1)] ? 'bad' : s.engineRunning[i] ? 'ok' : 'off',
          n,
        ]),
        'engines',
      ) + tiles([['Fuel', num1(s.fuel) + ' kg', s.fuel / g.flight.spec.maxFuel < 0.06 ? 'bad' : '', s.fuel / g.flight.spec.maxFuel], ['Burning', num1(s.fuelFlow) + ' kg/h']], 'engines');
      $('telemetry').innerHTML =
        tiles([
          ...(g.jet ? [[g.fighter ? 'Jet fuel starter' : 'APU', rnd(s.apuRpm * 100) + '%', s.apuRpm > 0.83 ? 'ok' : 'off', s.apuRpm]] : []),
          ['Battery', rnd(s.batteryCharge * 100) + '%', state(s.batteryCharge, 0.25), s.batteryCharge],
          ...(g.jet
            ? [
                [
                  g.fighter ? 'Hydraulics A' : 'Hydraulics green',
                  rnd((s.greenPressure ?? s.hydraulicPressure) * 100) + '%',
                  state(s.greenPressure ?? s.hydraulicPressure, 0.5),
                  s.greenPressure ?? s.hydraulicPressure,
                ],
                [
                  g.fighter ? 'Hydraulics B' : 'Hydraulics yellow',
                  rnd((s.yellowPressure ?? s.hydraulicPressure) * 100) + '%',
                  state(s.yellowPressure ?? s.hydraulicPressure, 0.5),
                  s.yellowPressure ?? s.hydraulicPressure,
                ],
                ['Cabin altitude', num1(s.cabinAltitude || 0) + ' ft', (s.cabinAltitude || 0) > (g.fighter ? 25000 : 8000) ? 'bad' : ''],
                ...(g.fighter ? [['Emergency power', s.epuRunning ? 'Running, ' + rnd(s.epu / 60) + ' min' : 'Ready', s.epuRunning ? 'warn' : ''], ['Afterburner', rnd(s.burner * 100) + '%', '', s.burner]] : []),
              ]
            : [
                ['Mixture', rnd(s.mixture * 100) + '%', '', s.mixture],
                ['Tank', s.tank || 'BOTH'],
              ]),
          ...tanks.map((n, i) => [
            tanks.length === 2 ? (i ? 'Fuel right' : 'Fuel left') : 'Tank ' + (i + 1),
            num1(n) + ' kg',
            n / fuelMax < 0.1 ? 'warn' : '',
            n / fuelMax,
          ]),
          ['Fuel flow', num1(s.fuelFlow) + ' kg/h'],
          ['Mass', num1(s.mass) + ' kg'],
          ['Load', s.gLoad.toFixed(2) + ' g', Math.abs(s.gLoad - 1) > 1 ? 'warn' : ''],
          ...(s.damage ? [['Damage', rnd(100 * s.damage) + '%', 'bad', s.damage]] : []),
          ...(s.lost.length ? [['Torn off', lostParts(g).join(', '), 'bad']] : []),
        ]);
      for (const b of this.content.querySelectorAll('[data-fail]'))
        b.classList.toggle('fault', !!s.failures[b.dataset.fail]);
      for (const b of this.content.querySelectorAll('[data-fire]'))
        b.classList.toggle('fault', s.fire[b.dataset.fire - 1] > 0.004);
      const fault = Object.keys(s.failures).find((k) => s.failures[k]);
      $('repair').hidden = !fault && !s.damage;
      $('faultHelp').hidden = !fault;
      $('faultHelp').textContent = !fault
        ? ''
        : fault.startsWith('engine')
          ? 'Reduce thrust, isolate the affected engine and divert. After clearing the fault, restart the engine.'
          : {
              fuel: 'Close the fuel valve to isolate supply. Clear the simulated leak, restore flow and restart.',
              pitot:
                'Airspeed indication is frozen. Check ground speed on the map and maintain a safe attitude.',
              electrical:
                'AP disconnected. Check battery and generators, clear the fault and restore avionics.',
              green: 'Check green pump, cross-check yellow circuit and monitor control authority.',
              yellow: 'Check yellow pump, cross-check green circuit and monitor control authority.',
              pressurisation: 'Check bleed air, descend to a lower altitude and monitor cabin pressure.',
              hydraulic: 'Control authority reduced. Check pump power and gear position before approach.',
              gear: 'Gear locked. Check hydraulic pressure before attempting another extension.',
              flaps: 'Maintain a safe speed for the current flap angle. Allow extra stopping distance.',
              icing: 'Descend to warmer air and maintain speed.',
            }[fault];
    }
    if ($('navInfo')) {
      this.syncTargets();
      const info = nav.info;
      const gs = (s.alt - info.glide) / 0.3048;
      $('navInfo').innerHTML =
        tiles([
          ['Next', info.name],
          ['Bearing', heading(info.heading)],
          ['Distance', (info.distance / NM).toFixed(1) + ' nm'],
          ['Ground speed', rnd(s.groundSpeed) + ' kt'],
        ], 'quad') +
        '<div class="devs"><b>' +
        info.target +
        '</b>' +
        dev('Side', (Math.abs(info.cross) > 2000 ? (Math.abs(info.cross) / NM).toFixed(1) + ' nm ' : rnd(Math.abs(info.cross)) + ' m ') + (info.cross > 0 ? 'left' : 'right'), -info.cross / 300, ['Left', 'Right']) +
        dev('Height', (gs > 0 ? '+' : '') + rnd(gs) + ' ft', gs / 300, ['Low', 'High']) +
        '</div><small class="pos">' +
        s.lat.toFixed(4) +
        '°, ' +
        s.lon.toFixed(4) +
        '°</small>';
      if ($('routeList'))
        $('routeList').textContent = nav.route
          .map(
            (r) => r.id + (r.level ? ' / ' + r.level + ' ft' : '') + (r.speed ? ' / ' + r.speed + ' kt' : ''),
          )
          .concat(nav.dest.id)
          .join(' → ');
      if ($('navmap')) this.map();
    }
  }
  map() {
    const ctx = $('navmap').getContext('2d', { willReadFrequently: true }),
      { s, nav } = this.g;
    ctx.fillStyle = '#193448';
    ctx.fillRect(0, 0, 720, 610);
    ctx.save();
    ctx.translate(360, 305);
    ctx.lineWidth = 2;
    ctx.font = 'bold 18px sans-serif';
    const xy = (p) => {
      const a = leg(s, p),
        d = (a.distance * 280) / (this.zoom * NM);
      return [Math.sin(a.heading * DEG) * d, -Math.cos(a.heading * DEG) * d];
    };
    // Reuse the visible map bitmaps, preserving heading north without additional requests.
    const world = this.g.view.world;
    ctx.globalAlpha = 0.55;
    for (const key of world.visible) {
      const tile = world.tiles.get(key),
        n = 2 ** tile.z,
        [cx, cy] = tileXY(s.lat, s.lon, tile.z);
      const width = (((40030173.6 * Math.cos(s.lat * DEG)) / n) * 280) / (this.zoom * NM);
      const dx = tile.x - cx - Math.round((tile.x - cx) / n) * n;
      const bitmap = world.picture(tile, width);
      if (!bitmap) continue;
      ctx.drawImage(bitmap, dx * width, (tile.y - cy) * width, width + 0.5, width + 0.5);
    }
    ctx.globalAlpha = 1;
    ctx.shadowColor = '#081927';
    ctx.shadowBlur = 4;
    ctx.strokeStyle = '#d1e6f17a';
    for (const r of [70, 140, 210, 280]) {
      ctx.beginPath();
      ctx.arc(0, 0, r, 0, Math.PI * 2);
      ctx.stroke();
    }
    ctx.fillStyle = '#bed4df';
    ctx.fillText('N', -6, -282);
    ctx.fillText(this.zoom + ' NM', -334, 282);
    ctx.beginPath();
    ctx.moveTo(0, 0);
    for (const p of [...nav.route, nav.dest]) ctx.lineTo(...xy(p));
    ctx.strokeStyle = '#ff9969';
    ctx.lineWidth = 4;
    ctx.stroke();
    ctx.fillStyle = '#99dcec';
    for (const p of [...cities, ...nav.visible, ...nav.airports.get('EGLL').ends, ...nav.route, nav.dest]) {
      const [x, y] = xy(p);
      if (Math.abs(x) > 355 || Math.abs(y) > 305) continue;
      if (p.length) {
        ctx.save();
        ctx.translate(x, y);
        ctx.rotate((p.heading ?? p.course) * DEG);
        ctx.fillRect(-3, 0, 6, -Math.max(8, (p.length * 280) / (this.zoom * NM)));
        ctx.restore();
      }
      if (p.length && this.zoom > 15 && p !== nav.dest) continue;
      ctx.fillText(p.id ?? p.airport, x + 6, y - 6);
    }
    ctx.rotate(s.heading * DEG);
    ctx.fillStyle = 'white';
    ctx.beginPath();
    ctx.moveTo(0, -22);
    ctx.lineTo(12, 14);
    ctx.lineTo(0, 8);
    ctx.lineTo(-12, 14);
    ctx.fill();
    ctx.restore();
  }
}
