import { cities, leg, angle, DEG, NM, clamp } from './navigation.js';
import { tileXY } from './geo/geodesy.js';
import { runways } from './airport.js';
const $ = (id) => document.getElementById(id),
  rnd = Math.round;
const titles = {
  flight: 'Flight options',
  settings: 'Settings',
  controls: 'Controls',
  airport: 'Departure airport',
  pause: 'Flight paused',
  crash: 'Flight ended',
  systems: 'Aircraft systems',
  fms: 'Flight computer',
  map: 'Navigation map',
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
    this.content.addEventListener('change', (e) => this.change(e.target));
    this.content.addEventListener('click', (e) => this.click(e.target.closest('button')));
  }
  close() {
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
  open(name) {
    const g = this.g,
      c = g.cfg,
      s = g.s;
    const live = ['systems', 'fms', 'map'].includes(name);
    if (this.modal.open && this.modal.classList.contains('live') !== live) this.modal.close();
    this.name = name;
    g.paused = !live && g.playing;
    g.input.clear();
    this.modal.classList.toggle('live', live);
    $('modalTitle').textContent = titles[name];
    this.modal.scrollTop = 0;
    let html = '';
    if (name === 'airport')
      html =
        '<div class="data">EGLL  /  LHR    ·    United Kingdom<br>London Heathrow Airport    ·    Elevation 82 ft</div><p>Depart from a stand or either parallel runway. London lies to the east. Heathrow is the only departure airport in this edition.</p>' +
        runways
          .map(
            (r) =>
              '<div class="row"><b>Runway ' +
              r.id +
              '</b>' +
              r.length.toLocaleString() +
              ' m · ' +
              heading(r.heading) +
              '<button class="minor" data-strip="' +
              r.id +
              '">Select</button></div>',
          )
          .join('');
    if (name === 'flight' || name === 'settings') {
      if (name === 'flight')
        html +=
          num('fuelPct', 'Fuel load (%)', c.fuelPct, 1, 100) +
          num('payloadPct', 'Payload (%)', c.payloadPct, 0, 100) +
          '<div class="data" id="mass"></div>';
      else
        html +=
          select(
            'quality',
            'Graphics quality',
            [
              [0, 'Performance'],
              [1, 'Balanced'],
              [2, 'High'],
            ],
            c.quality,
          ) +
          check('hud', 'Flight data overlay', c.hud) +
          check('assist', 'Stabilisation assist', c.assist) +
          check('mouse', 'Mouse steering', c.mouse);
      html +=
        check('unlimited', 'Unlimited fuel', c.unlimited) +
        check('random', 'Random failures', c.random) +
        '<h3>Atmosphere</h3>' +
        select(
          'weather',
          'Conditions',
          [...$('weather').options].map((o) => [o.value, o.text]),
          c.weather,
        ) +
        select(
          'hour',
          'Local start time',
          [...$('hour').options].map((o) => [o.value, o.text]),
          c.hour,
        ) +
        num('wind', 'Wind from (°)', c.wind, 0, 359) +
        num('windSpeed', 'Wind speed (kt)', c.windSpeed, 0, 90) +
        num('gust', 'Gusts (kt)', c.gust, 0, 50) +
        num('turbulence', 'Turbulence (0–1)', c.turbulence, 0, 1, 0.005) +
        num('temp', 'Sea-level temperature (°C)', c.temp, -40, 50) +
        num('pressure', 'Sea-level pressure (hPa)', c.pressure, 900, 1080) +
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
        avg = times.reduce((a, b) => a + b, 0) / times.length;
      html =
        (name === 'crash'
          ? '<p>' + s.warning + '</p>'
          : '<button id="done" class="primary">Resume flight</button>') +
        '<div class="switches"><button id="restart">Restart</button><button id="menuBtn">Main menu</button>' +
        (name === 'pause' ? open('settings', 'Settings') + open('controls', 'Controls') : '') +
        '</div><div class="data">' +
        (g.jet ? 'Airbus A380-800' : 'Cessna 172S') +
        '   ·   ' +
        s.lat.toFixed(4) +
        '°, ' +
        s.lon.toFixed(4) +
        '°<br>Elapsed ' +
        Math.floor(g.flight.time / 60) +
        ' min   ·   ' +
        rnd(1000 / avg || 0) +
        ' FPS   ·   ' +
        rnd(avg || 0) +
        ' ms/frame</div><p>Use this simulator for entertainment only. Its instruments, scenery and systems are approximations.</p>';
    }
    if (name === 'systems') {
      const toggles = [
        ['battery', 'Battery'],
        ['alternator', g.jet ? 'Generators' : 'Alternator'],
        ['avionics', 'Avionics'],
        ['lights', 'Lights'],
        ['fuel', 'Fuel valve'],
        ['pump', 'Fuel pump'],
        ...(g.jet
          ? [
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
        ...(g.jet
          ? [
              ['gear', 'Gear'],
              ['autobrake', 'Autobrake'],
              ['antiIce', 'Anti-ice'],
              ['spoiler', 'Spoilers'],
              ['reverse', 'Reverse'],
            ]
          : []),
      ];
      const buttons = (items) =>
        '<div class="switches">' + items.map(([a, b]) => cmd(a, b)).join('') + '</div>';
      html =
        '<div class="data" id="telemetry"></div><h3>Power and engines</h3>' +
        buttons(toggles) +
        buttons([
          ['ready', 'Auto start'],
          ['shutdown', 'Shut down'],
        ]) +
        '<h3>Flight controls</h3>' +
        buttons(ctrl) +
        open('fms', 'Autopilot & navigation') +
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
        '</div><p id="faultHelp"></p><button class="minor" id="repair">Clear failures</button>';
    }
    if (name === 'fms') {
      html =
        '<div class="data" id="navInfo"></div><div class="switches">' +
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
        '<h3>Route</h3><small>Optional speed and altitude apply on entry to the next programmed leg in NAV mode.</small>' +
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
        '<button class="minor" id="addPoint">Add coordinates</button>' +
        row('Airport code', '<input type="text" placeholder="ICAO, e.g. LFPG" maxlength="8" id="icao">') +
        '<div class="switches"><button id="addAir">Add airport</button><button id="destAir">Set destination</button></div><small id="routeError"></small><div id="routeList"></div><h3>Approach</h3>' +
        select(
          'dest',
          'Runway',
          [
            ...runways.map((r) => [r.id, 'EGLL ' + r.id]),
            ...(g.nav.dest.airport ? [[g.nav.dest.airport, g.nav.dest.id]] : []),
          ],
          g.nav.dest.airport || g.nav.dest.id,
        ) +
        '<p>Engage AP in flight, then select NAV to follow the route. Intercept the selected runway from the approach side before arming APP. The simulated glide path is 3°.</p>' +
        open('map', 'View map');
    }
    if (name === 'map')
      html =
        '<canvas width="720" height="610" id="navmap"></canvas><div class="switches"><button id="near">Zoom in</button><button id="far">Zoom out</button>' +
        open('fms', 'Flight plan') +
        '</div><div class="data" id="navInfo"></div>';
    this.content.innerHTML = html;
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
    this.refresh();
    this.modal.scrollTop = 0;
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
    if (k === 'dest') g.nav.setApproach(v);
    else if (k.startsWith('target')) g.s[k] = v;
    else if (k === 'weather' || k === 'hour') {
      $(k).value = v;
      $(k).onchange();
      this.open(this.name);
    } else g.cfg[k] = k === 'quality' ? Number(v) : v;
    if (k === 'quality') {
      g.view.frame.quality = +v;
      g.view.resize();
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
    if (el.dataset.strip) {
      $('start').value = el.dataset.strip === '09R' ? 'runway' : el.dataset.strip;
      this.close();
      return;
    }
    if (el.dataset.fail) g.flight.fail(el.dataset.fail);
    switch (el.id) {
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
      case 'addAir':
      case 'destAir': {
        const code = $('icao').value.trim().toUpperCase(),
          a = code === 'EGLL' ? { ...runways[0], id: 'EGLL' } : g.nav.airports.get(code);
        $('routeError').textContent = a ? '' : 'No supported runway found. Use an ICAO code.';
        if (a && el.id === 'addAir') add(a);
        else if (a) {
          g.nav.setApproach(code === 'EGLL' ? '09L' : code);
          this.open('fms');
        }
        break;
      }
      case 'skip':
        route.shift();
        break;
      case 'clear':
        route.length = 0;
        break;
      case 'repair':
        g.s.failures = {};
        g.s.ice = 0;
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
        !!(k === 'fuel' ? s.fuelOn : k.startsWith('start') ? s.engineRunning[+k.slice(-1) - 1] : s[k]),
      );
    }
    if ($('telemetry')) {
      $('telemetry').textContent =
        'Engine ' +
        s.engines.map((n) => rnd(n * 100) + '%').join('  /  ') +
        (g.jet ? '   APU ' + rnd(s.apuRpm * 100) + '%' : '') +
        '\nBattery ' +
        rnd(s.batteryCharge * 100) +
        '%   ·   ' +
        (g.jet
          ? 'Hyd G ' +
            rnd((s.greenPressure ?? s.hydraulicPressure) * 100) +
            '% / Y ' +
            rnd((s.yellowPressure ?? s.hydraulicPressure) * 100) +
            '%  ·  Cabin ' +
            rnd(s.cabinAltitude || 0) +
            ' ft'
          : 'Mixture ' + rnd(s.mixture * 100) + '% · Tank ' + (s.tank || 'BOTH')) +
        '\nTanks L / R  ' +
        g.flight.tanks.map((n) => n.toFixed(1)).join(' / ') +
        ' kg\nFlow ' +
        rnd(s.fuelFlow) +
        ' kg/h   ·   ' +
        rnd(s.mass) +
        ' kg   ·   ' +
        s.gLoad.toFixed(2) +
        ' g' +
        (s.damage ? '   ·   Damage ' + rnd(100 * s.damage) + '%' : '');
      for (const b of this.content.querySelectorAll('[data-fail]'))
        b.classList.toggle('fault', !!s.failures[b.dataset.fail]);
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
      $('navInfo').textContent =
        info.name +
        '  ·  ' +
        heading(info.heading) +
        '  ·  ' +
        (info.distance / NM).toFixed(1) +
        ' nm   ·   GS ' +
        rnd(s.groundSpeed) +
        ' kt\n' +
        info.target +
        '   LOC ' +
        rnd(info.cross) +
        ' m   ·   G/S ' +
        rnd((s.alt - info.glide) / 0.3048) +
        ' ft\n' +
        s.lat.toFixed(4) +
        '°, ' +
        s.lon.toFixed(4) +
        '°';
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
    const ctx = $('navmap').getContext('2d'),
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
        bitmap = tile.material?.map?.image;
      if (!bitmap || !bitmap.width) continue;
      const n = 2 ** tile.z,
        [cx, cy] = tileXY(s.lat, s.lon, tile.z);
      const width = (((40030173.6 * Math.cos(s.lat * DEG)) / n) * 280) / (this.zoom * NM);
      const dx = tile.x - cx - Math.round((tile.x - cx) / n) * n;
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
    for (const p of [...cities, ...nav.visible.map((i) => i.r), ...runways, ...nav.route, nav.dest]) {
      const [x, y] = xy(p);
      if (Math.abs(x) > 355 || Math.abs(y) > 305) continue;
      if (p.length) {
        ctx.save();
        ctx.translate(x, y);
        ctx.rotate(p.heading * DEG);
        ctx.fillRect(-3, 0, 6, -Math.max(8, (p.length * 280) / (this.zoom * NM)));
        ctx.restore();
      }
      if (p.length && this.zoom > 15 && p !== nav.dest) continue;
      ctx.fillText(p.id, x + 6, y - 6);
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
