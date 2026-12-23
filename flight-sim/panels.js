import { cities, leg, DEG, NM, clamp, bestEnd } from './navigation.js';
import { icon } from './icons.js';
import { profiles, saveGraphics } from './graphics.js';
import { clock, REFUSED, RELOAD } from './recovery.js';
import { tileXY } from './geo/geodesy.js';
const $ = (id) => document.getElementById(id),
  rnd = Math.round;
import { drawRadar } from './radar.js';
import { cloudNames, middleCover } from './weather.js';
const titles = {
  weather: 'Weather',
  flight: 'Flight options',
  settings: 'Settings',
  controls: 'Controls',
  pause: 'Flight paused',
  crash: 'Flight ended',
  fault: 'Something went wrong',
  graphics: 'Graphics interrupted',
  systems: 'Aircraft systems',
  fms: 'Flight computer',
  map: 'Navigation map',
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
const cmd = (id, title, enabled = false) =>
  '<button data-do="' + id + '" class="' + (enabled ? 'on' : '') + '">' + title + '</button>';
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
const faultLabels = {
  engine1: 'Engine 1',
  engine2: 'Engine 2',
  engine3: 'Engine 3',
  engine4: 'Engine 4',
  engineFire1: 'Engine fire',
  fuel: 'Fuel loss',
  hydraulic: 'Hydraulics',
  green: 'Green circuit',
  yellow: 'Yellow circuit',
  pressurisation: 'Cabin pressure',
  electrical: 'Electrical',
  pitot: 'Pitot',
  flaps: 'Flaps',
  gear: 'Landing gear',
  icing: 'Icing',
};
const keys = [
  ['Throttle up / down', 'W / S'],
  ['Pitch up / down', '↓ / ↑'],
  ['Bank left / right', '← / →'],
  ['Rudder and nosewheel', 'A / D'],
  ['Parking brake · Wheel brakes', 'B · Space'],
  ['Extend / retract flaps', 'F / V'],
  ['Landing gear · Engine start', 'G · E'],
  ['Pitch trim up / down', 'K / Z'],
  ['Spoilers · Reverse thrust', 'X · R'],
  ['Autopilot · Autothrottle', 'P · T'],
  ['Lights · HUD · Guide', 'L · U · H'],
  ['Wipers (A380) · Window heat', 'J · O'],
  ['Cycle camera · Select view', 'C · 1–5'],
  ['Systems · Map · Flight computer', 'I · M · N'],
  ['Pause / close', 'Esc'],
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
    if (this.name === 'crash' && this.g.s.crashed) {
      this.name = null;
      this.g.showMenu();
      return;
    }
    this.modal.close();
    this.g.paused = false;
    this.name = null;
    this.g.last = performance.now();
    this.g.input.clear();
  }
  // note: something to say above the pause menu.
  open(name, note = '') {
    const g = this.g,
      c = g.cfg,
      s = g.s;
    const live = ['systems', 'fms', 'map', 'weather'].includes(name);
    if (this.modal.open && this.modal.classList.contains('live') !== live) this.modal.close();
    this.backToPause = (name === 'settings' || name === 'controls') &&
      (this.name === 'pause' || this.backToPause);
    this.name = name;
    const close = $('close');
    close.setAttribute('aria-label', this.backToPause ? 'Back to pause menu' : 'Close');
    close.innerHTML = '<i>' + icon(this.backToPause ? 'left' : 'close') + '</i>';
    close.hidden = name === 'graphics'; // there is nothing to go back to yet
    this.modal.classList.toggle('paused', name === 'pause');
    g.paused = !live && g.playing;
    if (name === 'pause') g.keepFlight();
    g.input.clear();
    this.modal.classList.toggle('live', live);
    $('modalTitle').textContent = titles[name];
    this.modal.scrollTop = 0;
    let html = '';
    if (name === 'flight' || name === 'settings' || name === 'weather') {
      if (name === 'flight')
        html +=
          num('fuelPct', 'Fuel load (%)', c.fuelPct, 1, 100) +
          num('payloadPct', 'Payload (%)', c.payloadPct, 0, 100) +
          '<div class="data" id="mass"></div>';
      else if (name === 'settings')
        html +=
          '<div class="quality-box"><div><label for="quality">Graphics quality</label>' +
          '<output for="quality" id="qualityLabel"></output><button id="autoQuality">Auto</button></div>' +
          '<input type="range" id="quality" data-key="quality" list="qualitySteps" min="1" max="5" step="1">' +
          '<datalist id="qualitySteps">' + profiles.map((p, i) => '<option value="' + (i + 1) + '" label="' + p.label + '"></option>').join('') + '</datalist>' +
          '<div class="quality-ends"><span>Minimum</span><span>High</span></div></div>' +
          '<details class="options"><summary>Graphics options</summary>' +
          select('resolution', 'Render scale', [50,65,80,100].map(n => [n,n + '%']), c.resolution) +
          select('imagery','Terrain imagery',[['enhanced','Enhanced'],['classic','Classic (2016)']],c.imagery) +
          check('adaptiveExposure','Adaptive exposure',c.adaptiveExposure) +
          check('shadows','Dynamic shadows',c.shadows) +
          check('bloom','Light bloom',c.bloom) +
          check('temporal','Temporal anti-aliasing',c.temporal) +
          check('reflections','Scenery and wet reflections',c.reflections) +
          check('multisampling','4× multisampling',c.multisampling) +
          '<p id="qualityHint"></p><small>Enhanced imagery uses EOX 2025 satellite data (non-commercial licence).</small>' +
          (g.losses.list.length ? '<p>The browser has interrupted the graphics lately. The report says when, and what they were doing.</p><button class="minor" id="copyReport">Copy report</button>' : '') +
          '</details>' +
          '<details class="options"><summary>Flight and controls</summary>' +
          check('hud', 'Flight data overlay', c.hud) +
          check('assist', 'Stabilisation assist', c.assist) +
          check('mouse', 'Mouse steering', c.mouse);
      if (name !== 'weather') html +=
        check('unlimited', 'Unlimited fuel', c.unlimited) +
        check('random', 'Random failures', c.random) +
        (name === 'settings' ? '</details><details class="options" id="atmosphere"><summary>Weather and atmosphere</summary>' : '<h3>Atmosphere</h3>');
      if (name==='weather' && g.playing) html +=
        '<canvas id="wxRadar" width="512" height="440" style="width:100%;height:auto" aria-label="Simulated precipitation radar"></canvas>' +
        check('radarEnabled','Weather radar',c.radarEnabled) +
        (g.jet ? check('radarCockpit','Show on A380 navigation displays',c.radarCockpit) : '') +
        select('radarRange','Range (NM)',[10,20,40,80].map(n=>[n,n]),c.radarRange) +
        num('radarTilt','Tilt (degrees)',c.radarTilt,-10,10,.5) +
        num('radarGain','Gain',c.radarGain,.5,2,.1) +
        '<p>Simulated precipitation returns, including in live mode. Negative tilt looks below the aircraft.</p>';
      html += (g.playing ? '<div id="wxNow"></div>' : '') +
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
        num('optics','Atmospheric optics (0-1)',c.optics,0,1,.1) +
        (c.weather === 'live' ?
          '<p>Open-Meteo fills a weather map reaching about 190 km around the aircraft, so you can see weather coming and steer around it. Points refresh every 15 minutes and fade in slowly. Nearby airport reports are added where a station has one. Scattered weather is used offline when no recent report is available.</p>' :
        (c.weather === 'dynamic' ? '<p>Fronts cross the area about 160 km apart, varying the conditions below. Look for them on the horizon and the radar.</p>' : '') +
        '<h3>Cloud and precipitation</h3>' +
        num('cover','Main cloud cover (0–1)',c.cover,0,1,.01) +
        num('midCover','Middle cloud cover (0-1)',c.midCover ?? middleCover(c.weather),0,1,.01) +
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
        num('pressure', 'Sea-level pressure (hPa)', c.pressure, 900, 1080)) +
        (name === 'settings' ? '</details>' : '') +
        '<button class="primary" id="done">Done</button>';
    }
    if (name === 'controls') {
      const devices = g.input.devices();
      const options = [
        ['-1:0', 'Unassigned'],
        ...devices.flatMap((p) =>
          p.axes.map((v, i) => [p.index + ':' + i, 'Device ' + (p.index + 1) + ' · Axis ' + (i + 1)]),
        ),
      ];
      html =
        '<p>Drag to look around, scroll to zoom and double-click to centre. In cockpit view click a switch to operate it. Mouse steering uses left drag for pitch and roll, right drag for the camera.</p>' +
        check('mouse', 'Mouse steering', c.mouse) +
        keys.map(([label, key]) => row(label, '<kbd>' + key + '</kbd>')).join('') +
        '<h3>Gamepad and flight peripherals</h3><p>Connect your controller, press a button, then refresh devices. Standard gamepad triggers adjust power. A toggles gear, B parking brake, X flaps and Y camera.</p><button id="refresh" class="minor">Refresh devices</button><p id="devices"></p>' +
        Object.entries(g.input.mapping)
          .map(([axis, [device, n, sign]]) =>
            row(
              axis.toUpperCase(),
              '<select data-axis="' +
                axis +
                '">' +
                opt(options, device + ':' + n) +
                '</select>Invert <input type="checkbox" data-inv="' +
                axis +
                '" ' +
                (sign === -1 ? 'checked' : '') +
                '>',
            ),
          )
          .join('') +
        num('dead', 'Dead zone', c.dead, 0, 0.5, 0.01) +
        num('sens', 'Sensitivity', c.sens, 0.1, 2, 0.1) +
        '<div class="switches"><button id="calibrate">Calibrate centre</button><button id="done">Done</button></div>';
    }
    if (name === 'pause' || name === 'crash') {
      const times = g.timings.filter((x) => x > 0 && x < 1000),
        avg = times.reduce((a, b) => a + b, 0) / times.length,
        fps = rnd(1000 / avg || 0),
        min = Math.floor(g.flight.time / 60),
        aircraft = g.jet ? 'Airbus A380-800' : 'Cessna 172S',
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
            ['AIRCRAFT', aircraft],
            ['PHASE', phase],
            ['ELAPSED', min + ' min'],
            ['FRAME RATE', fps + ' fps', fps < 30 ? 'warn' : ''],
            ['FRAME TIME', rnd(avg || 0) + ' ms'],
          ]) +
          '<small class="pos">' + position + '</small>' + disclaimer;
      }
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
      const toggles = [
        ['battery', 'Battery'],
        ['alternator', g.jet ? 'Generators' : 'Alternator'],
        ['avionics', 'Avionics'],
        ['lights', 'Navigation'],
        ['cabinLights', 'Cabin'],
        ['landingLights', 'Taxi / landing'],
        ['strobes', 'Auto strobes'],
        ['beacon', 'Auto beacon'],
        ['fuel', 'Fuel valve'],
        ['pump', 'Fuel pump'],
        ...(g.jet
          ? [
              ['logoLights', 'Logo lights'],
              ['wingLights', 'Wing scan lights'],
              ['seatBelts', 'Seat belt signs'],
              ['panelLights', 'Panel lighting'],
              ['crossfeed', 'Crossfeed'],
              ['apu', 'APU'],
              ['hyd', 'Hydraulics'],
              ['greenPump', 'Green pump'],
              ['yellowPump', 'Yellow pump'],
              ['bleed', 'Bleed air'],
              ['transferLeft', 'Transfer left'],
              ['transferRight', 'Transfer right'],
            ]
          : [
              ['mixture', 'Rich mixture'],
              ['tank', 'Fuel tank'],
            ]),
        ...s.engines.map((_, i) => ['start' + (i + 1), 'Engine ' + (i + 1)]),
      ];
      const ctrl = [
        ['brake', 'Parking brake'],
        ['flapsDown', 'Flaps +'],
        ['flapsUp', 'Flaps −'],
        ['trimUp', 'Trim +'],
        ['trimDown', 'Trim −'],
        ['windowHeat', g.jet ? 'Window heat' : 'Defroster'],
        ...(g.jet
          ? [
              ['gear', 'Gear'],
              ['autobrake', 'Autobrake'],
              ['antiIce', 'Anti-ice'],
              ['wipers', 'Wipers: ' + ['auto', 'off', 'slow', 'fast'][s.wipers || 0]],
              ['spoiler', 'Spoilers'],
              ['reverse', 'Reverse'],
            ]
          : []),
      ];
      const buttons = (items) =>
        '<div class="switches">' + items.map(([a, b]) => cmd(a, b)).join('') + '</div>';
      html =
        '<div id="telemetry"></div><h3>Power and engines</h3>' +
        buttons(toggles) +
        buttons([
          ['ready', 'Auto start'],
          ['shutdown', 'Shut down'],
        ]) +
        '<h3>Flight controls</h3>' +
        buttons(ctrl) +
        open('fms', 'Autopilot & navigation') +
        '<h3>Engine fire</h3><small>' +
        (g.jet ? 'A fire handle cuts the fuel, hydraulics and air to one engine and empties its extinguisher.' : 'Close the fuel valve to starve a fire.') +
        '</small><div class="switches">' +
        (g.jet ? s.engines.map((_, i) => '<button data-fire="' + (i + 1) + '">Fire handle ' + (i + 1) + '</button>').join('') : cmd('fuel', 'Fuel valve')) +
        '</div>' +
        '<h3>Simulate failures</h3><small>Toggle a fault to inject or clear it.</small><div class="switches">' +
        Object.entries(faultLabels)
          .filter(
            ([key]) =>
              g.jet ||
              ![
                'hydraulic',
                'engine2',
                'engine3',
                'engine4',
                'gear',
                'green',
                'yellow',
                'pressurisation',
              ].includes(key),
          )
          .map(([k, n]) => '<button data-fail="' + k + '">' + n + '</button>')
          .join('') +
        '</div><p id="faultHelp"></p><button class="minor" id="repair">Repair and clear failures</button>';
    }
    if (name === 'fms') {
      html =
        '<div id="navInfo"></div><div class="switches modes">' +
        [
          ['ap', 'AP'],
          ['hdgHold', 'HDG'],
          ['altHold', 'ALT'],
          ['nav', 'NAV'],
          ['approach', 'APP'],
          ['autothrottle', 'A/THR'],
        ]
          .map(([a, n]) => cmd(a, n))
          .join('') +
        '</div>' +
        num('targetHdg', 'Heading (°)', rnd(s.targetHdg), 0, 359) +
        num('targetAlt', 'Altitude (ft)', rnd(s.targetAlt), 0, g.jet ? 43000 : 14500, 100) +
        num('targetSpeed', 'Airspeed (kt)', rnd(s.targetSpeed), 35, g.jet ? 340 : 160) +
        '<div class="switches">' +
        cmd('managed', 'Automatic speed') +
        '</div><h3>Destination</h3><div id="destination"></div><select data-key="dest" id="dest" aria-label="Landing runway"></select>' +
        '<input type="text" id="search" placeholder="Find an airport, city or code" autocomplete="off"><div id="results"></div>' +
        '<p>NAV follows the route, then descends and lands at the destination. APP turns on to final from wherever you are. Both need AP.</p>' +
        '<h3>Route</h3><div id="routeList"></div><small>Optional altitude and speed apply from the start of the leg.</small>' +
        num('level', 'Altitude constraint (ft)', 0, 0, g.jet ? 43000 : 14500, 100) +
        num('speed', 'Speed constraint (kt)', 0, 0, g.jet ? 340 : 160) +
        select(
          'point',
          'Waypoint',
          cities.map((city, i) => [i, city.id]),
          0,
        ) +
        '<div class="switches"><button id="addCity">Add waypoint</button><button id="skip">Next leg</button><button id="clear">Clear route</button></div>' +
        row('Coordinates', '<input type="text" placeholder="51.50, -0.12" id="coordinates">') +
        '<button class="minor" id="addPoint">Add coordinates</button> <small id="routeError"></small><p></p>' +
        open('map', 'View map');
    }
    if (name === 'map')
      html =
        '<canvas width="720" height="610" id="navmap"></canvas><div class="switches"><button id="near">Zoom in</button><button id="far">Zoom out</button>' +
        open('fms', 'Flight plan') +
        '</div><div id="navInfo"></div>';
    this.content.innerHTML = html;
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
    this.modal.scrollTop = 0;
  }
  // What is happening to the graphics, once a second until they are back.
  graphicsNews() {
    if (this.name !== 'graphics') return;
    const { view } = this.g, { recovery } = view, { refused, seconds, wait } = recovery;
    $('news').innerHTML = view.returning
      ? 'The graphics are back. Getting the picture ready…'
      : refused
        ? REFUSED + ' The game goes on by itself <b>' + (wait ? 'in ' + clock(wait) + ' at the latest' : 'as soon as it can') + '</b>.<br>' + RELOAD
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
    const { nav, cfg, jet } = this.g,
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
      (jet && nav.dest.length < 2000 ? '<small class="caution">Short for an A380. It may run off the end.</small>' : '');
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
  async copyReport(button) {
    const text = this.g.losses.report();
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
    if (k === 'dest') {
      g.nav.setApproach(v);
      this.runwayList();
    } else if (k.startsWith('target')) g.flight.select(k, v);
    else if (k === 'weather' || k === 'hour') {
      $(k).value = v;
      $(k).onchange();
      this.open(this.name);
      if (this.name === 'settings') $('atmosphere').open = true;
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
      if (speed && speed < (g.jet ? 125 : 45)) {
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
      const summary = tiles([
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
      ])+'<p>'+source+' · '+s.lat.toFixed(2)+'°, '+s.lon.toFixed(2)+'°</p>';
      if ($('wxNow').innerHTML !== summary) $('wxNow').innerHTML = summary;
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
      b.classList.toggle(
        'on',
        !!(k === 'fuel' ? s.fuelOn : k === 'managed' ? s.speedManaged : k.startsWith('start') ? s.engineRunning[+k.slice(-1) - 1] : s[k]),
      );
    }
    if ($('telemetry')) {
      const tanks = g.flight.tanks,
        fuelMax = g.flight.spec.maxFuel / tanks.length,
        state = (v, lo) => (v < lo ? 'warn' : 'ok');
      $('telemetry').innerHTML =
        tiles(
          s.engines.map((n, i) => [
            'ENGINE ' + (i + 1),
            rnd(n * 100) + '%',
            s.failures['engine' + (i + 1)] ? 'bad' : s.engineRunning[i] ? 'ok' : 'off',
            n,
          ]),
          'engines',
        ) +
        tiles([
          ...(g.jet ? [['APU', rnd(s.apuRpm * 100) + '%', s.apuRpm > 0.83 ? 'ok' : 'off', s.apuRpm]] : []),
          ['BATTERY', rnd(s.batteryCharge * 100) + '%', state(s.batteryCharge, 0.25), s.batteryCharge],
          ...(g.jet
            ? [
                [
                  'HYD GREEN',
                  rnd((s.greenPressure ?? s.hydraulicPressure) * 100) + '%',
                  state(s.greenPressure ?? s.hydraulicPressure, 0.5),
                  s.greenPressure ?? s.hydraulicPressure,
                ],
                [
                  'HYD YELLOW',
                  rnd((s.yellowPressure ?? s.hydraulicPressure) * 100) + '%',
                  state(s.yellowPressure ?? s.hydraulicPressure, 0.5),
                  s.yellowPressure ?? s.hydraulicPressure,
                ],
                ['CABIN ALT', num1(s.cabinAltitude || 0) + ' ft', (s.cabinAltitude || 0) > 8000 ? 'bad' : ''],
              ]
            : [
                ['MIXTURE', rnd(s.mixture * 100) + '%', '', s.mixture],
                ['TANK', s.tank || 'BOTH'],
              ]),
          ...tanks.map((n, i) => [
            tanks.length === 2 ? (i ? 'FUEL RIGHT' : 'FUEL LEFT') : 'TANK ' + (i + 1),
            num1(n) + ' kg',
            n / fuelMax < 0.1 ? 'warn' : '',
            n / fuelMax,
          ]),
          ['FUEL FLOW', num1(s.fuelFlow) + ' kg/h'],
          ['MASS', num1(s.mass) + ' kg'],
          ['LOAD', s.gLoad.toFixed(2) + ' g', Math.abs(s.gLoad - 1) > 1 ? 'warn' : ''],
          ...(s.damage ? [['DAMAGE', rnd(100 * s.damage) + '%', 'bad', s.damage]] : []),
          ...(s.lost.length ? [['TORN OFF', lostParts(g).join(', '), 'bad']] : []),
        ]);
      for (const b of this.content.querySelectorAll('[data-fail]'))
        b.classList.toggle('fault', !!s.failures[b.dataset.fail]);
      for (const b of this.content.querySelectorAll('[data-fire]'))
        b.classList.toggle('fault', s.fire[b.dataset.fire - 1] > 0.004);
      const fault = Object.keys(s.failures).find((k) => s.failures[k]);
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
          ['NEXT', info.name],
          ['BEARING', heading(info.heading)],
          ['DISTANCE', (info.distance / NM).toFixed(1) + ' nm'],
          ['GND SPEED', rnd(s.groundSpeed) + ' kt'],
        ], 'quad') +
        '<div class="devs"><b>' +
        info.target +
        '</b>' +
        dev('LOC', (Math.abs(info.cross) > 2000 ? (Math.abs(info.cross) / NM).toFixed(1) + ' nm ' : rnd(Math.abs(info.cross)) + ' m ') + (info.cross > 0 ? 'left' : 'right'), -info.cross / 300, ['L', 'R']) +
        dev('G/S', (gs > 0 ? '+' : '') + rnd(gs) + ' ft', gs / 300, ['LOW', 'HIGH']) +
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
