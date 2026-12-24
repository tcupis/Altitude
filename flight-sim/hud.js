// The text drawn over a flight: readouts, status line, guide card and touchdown summary.
import { views } from './view.js';
import { phases, guideStep, phase as phaseOf } from './guide.js';
const $ = (id) => document.getElementById(id);
const rnd = Math.round;

const READOUTS = [
  ['ias', 'Speed', 'kt'],
  ['alt', 'Altitude', 'ft'],
  ['hdg', 'Heading', ''],
  ['vs', 'Climb', 'ft/min'],
  ['fuel', 'Fuel', 'kg'],
];
let cells;
// Change only what is different, so the page is not laid out again ten times a second.
const put = (el, text) => el.textContent !== text && (el.textContent = text);

export function hud(game) {
  const s = game.s;
  const live = game.cfg.weather === 'live';
  const state = game.weather.status;
  put($('wxLabel'), live ? (state === 'Live' ? 'Live' : state === 'Connecting' || state === 'Updating' ? 'Updating' :
    game.weather.report ? 'Last' : 'Offline') : 'Weather');
  put($('camera').lastElementChild, views[game.view.index]);
  $('coach').setAttribute('aria-pressed', game.guide);
  for (const b of $('tools').querySelectorAll('[data-open]')) b.setAttribute('aria-expanded', game.modal.open && game.panels.name === b.dataset.open);
  const alarm = s.warning || (s.windShear ? 'Windshear ahead' : '') || (s.stall ? 'Stall. Lower the nose' : '');
  put($('status'), game.staging ? 'Loading scenery' : alarm);
  $('status').classList.toggle('info', Boolean(game.staging));
  $('play').classList.toggle('cockpit', game.view.index === 1);
  $('play').classList.toggle('bare', !game.cfg.hud);
  const phase = phaseOf(game);
  game.phaseIdx = phase;
  put($('phase'), phases[phase] + (game.warp.factor > 1 ? ' · ' + game.warp.factor + '×' : ''));
  const fpm = rnd(s.vs * 196.85),
    pad = (n) => String(n).padStart(3, '0');
  if (!cells) {
    $('hud').innerHTML = READOUTS.map(([, name, unit]) => '<div><small>' + name + (unit ? ' <i>' + unit + '</i>' : '') + '</small><b></b><em></em></div>').join('');
    cells = Object.fromEntries(READOUTS.map(([id], i) => [id, $('hud').children[i]]));
  }
  const show = (id, value, level = '', target = '') => {
    const el = cells[id];
    put(el.children[1], value);
    put(el.children[2], target);
    if (el.className !== level) el.className = level;
  };
  show('ias', String(rnd(s.ias)), s.stall ? 'bad' : '', s.autothrottle ? '→ ' + rnd(s.targetSpeed) : '');
  show('alt', rnd(s.alt / 0.3048).toLocaleString('en-US'), '',
    s.ap && s.apVert !== 'G/S' && s.apVert !== 'FLARE' && !s.approach ? '→ ' + rnd(s.targetAlt).toLocaleString('en-US') : '');
  show('hdg', pad(rnd(s.heading) % 360) + '°', '', s.ap && s.apLat === 'HDG' ? '→ ' + pad(rnd(s.targetHdg)) + '°' : '');
  show('vs', (fpm > 50 ? '+' : fpm < -50 ? '−' : '') + Math.abs(fpm).toLocaleString('en-US'), fpm < -1500 && !s.grounded ? 'warn' : '');
  // Fuel appears when it starts to matter.
  const share = s.fuel / game.flight.spec.maxFuel;
  cells.fuel.hidden = share > 0.12 || game.cfg.unlimited;
  show('fuel', rnd(s.fuel).toLocaleString('en-US'), share < 0.06 ? 'bad' : 'warn');
  game.touch.update();
  $('hints').hidden = !game.guide;
  s.guideAction = null;
  if (game.guide) {
    const [title, desc, a, label] = guideStep(game);
    // Mark the control only when the step asks for it. Opening the flight computer and
    // switching off a working autopilot are offers, not instructions.
    const ask = a === 'landingAssist' ? (s.ap ? 'approach' : 'ap') : a === 'fms' || a === 'ap' ? null : a,
      point = Boolean(ask) && game.mouse.has(ask);
    const markup =
      '<div class="steps" role="img" aria-label="Phase ' + (phase + 1) + ' of ' + phases.length + ': ' + phases[phase] + '">' +
      phases.map((_, i) => '<i class="' + (i < phase ? 'done' : i === phase ? 'now' : '') + '"></i>').join('') +
      '</div><h3>' +
      title +
      '</h3><p>' +
      desc +
      '</p>' +
      (a || point
        ? '<div class="acts">' +
          (a ? '<button data-do="' + a + '">' + label + '</button>' : '') +
          (a === 'taxi' ? '<button data-do="taxied">Lined up</button>' : '') +
          (point ? '<button class="quiet" data-do="showMe">Show me</button>' : '') +
          '</div>'
        : '');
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
  const grade = fpm < 120 ? ['Butter-smooth', 'good'] : fpm < 250 ? ['Smooth', 'good'] : fpm < 450 ? ['Firm', 'warn'] : ['Hard', 'bad'];
  const tile = (a, b) => '<div><small>' + a + '</small><b>' + b + '</b></div>';
  $('landing').innerHTML =
    '<h3 class="' +
    grade[1] +
    '">' +
    grade[0] +
    ' landing</h3><div class="tiles">' +
    tile('Sink rate', fpm + ' <u>fpm</u>') +
    tile('Speed', rnd(s.ias) + ' <u>kt</u>') +
    (onRunway ? tile('Off centreline', rnd(Math.abs(info.cross)) + ' <u>m</u>') : tile('Ground speed', rnd(s.groundSpeed) + ' <u>kt</u>')) +
    '</div>';
  $('landing').hidden = false;
  clearTimeout(game.landingTimer);
  game.landingTimer = setTimeout(() => ($('landing').hidden = true), 12000);
}
