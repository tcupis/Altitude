// The text drawn over a flight: data strip, status line, guide card and touchdown summary.
import { views } from './view.js';
import { phases, guideStep, phase as phaseOf } from './guide.js';
const $ = (id) => document.getElementById(id);
const rnd = Math.round;

export function hud(game) {
  const s = game.s;
  const live = game.cfg.weather === 'live';
  const state = game.weather.status;
  $('wxLabel').textContent = live ? (state === 'Live' ? 'Live WX' : state === 'Connecting' ? 'WX…' :
    state === 'Updating' ? 'Updating' : game.weather.report ? 'Last WX' : 'Offline') : 'Weather';
  $('wxButton').classList.toggle('active',live);
  $('camera').lastElementChild.textContent = views[game.view.index];
  $('coach').classList.toggle('active', game.guide);
  const text = (game.staging ? 'LOADING SCENERY' : '') || s.warning || (s.windShear ? 'WINDSHEAR AHEAD' : '') || (s.brake ? 'PARKING BRAKE' : s.stall ? 'STALL' : '');
  $('status').textContent = text;
  $('hud').classList.toggle('compact', game.view.index === 1);
  $('hud').classList.toggle('low', !game.jet);
  // Looking up or down, the strip gets out of the way of the switches.
  $('hud').classList.toggle('aside', game.view.tilt > 0.2 || game.view.tilt < -0.5);
  $('hud').style.display = game.cfg.hud ? 'flex' : 'none';
  const phase = phaseOf(game);
  game.phaseIdx = phase;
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
    game.jet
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
  $('hints').hidden = !game.guide;
  s.guideAction = null;
  if (game.guide) {
    const [title, desc, a, label] = guideStep(game);
    // Mark the control only when the step asks for it. Opening the flight computer and
    // switching off a working autopilot are offers, not instructions.
    const ask = a === 'landingAssist' ? (s.ap ? 'approach' : 'ap') : a === 'fms' || a === 'ap' ? null : a,
      point = Boolean(ask) && game.mouse.has(ask);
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
      (game.cfg.assist ? 'on' : 'off') +
      '</button>';
    if (markup !== game.hintMarkup) {
      $('hints').innerHTML = markup;
      game.hintMarkup = markup;
    }
    s.guideAction = point ? ask : null;
  }
  game.panels.refresh();
}

// Touchdown summary. Shown once per landing; click to dismiss.
export function landingCard(game) {
  const s = game.s,
    fpm = rnd(s.lastLandingVs * 196.85),
    info = game.nav.info,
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
  clearTimeout(game.landingTimer);
  game.landingTimer = setTimeout(() => ($('landing').hidden = true), 12000);
}
