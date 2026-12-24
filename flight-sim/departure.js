// Puts an aircraft at the start of a flight: a new one from the menu, or a saved one.
import { PLANES } from './kinds.js';
import { Flight, AIRCRAFT } from './physics.js';
import { gates, runways } from './airport.js';
import { sightPoint } from './starts.js';
import { leg, offset } from './navigation.js';
import { TaxiGuide } from './taxi.js';
import { restore } from './saved-flight.js';
import { Mission } from './missions.js';
const $ = (id) => document.getElementById(id);
const rnd = Math.round;

// The flight chosen in the start menu.
export function start(game) {
  if (!game.view.active.imported) return;
  const { kind, place, end, mission } = game.menu.choice(),
    gate = kind === 'gate' || kind === 'stand',
    final = kind === 'final',
    air = final || kind === 'sight' || kind === 'air',
    heathrow = (gate && !end) || end?.airport === 'EGLL',
    strip = heathrow && !gate ? runways.find((r) => r.id === end.end) : null;
  game.setConditions(mission, end);
  prepare(game);
  const run = game.pick(9300, heathrow ? 9300 : 6000, 8000); // metres from the runway for an approach start
  const point = gate && heathrow
    ? gates[game.type]
    : kind === 'air'
      ? airPoint(end, mission.from)
      : kind === 'sight'
      ? sightPoint(place, game.type)
      : { ...offset(end, end.course, final ? -run : strip ? 165 : end.length < 1000 ? 12 : game.pick(90, 55, 60)), heading: end.course };
  game.flight = new Flight(game.type, {
    seed: 1 + Math.floor(Math.random() * 1e9),
    ...game.cfg,
    ...point,
    airborne: air,
    cold: kind === 'gate',
    gear: final,
    alt: final ? end.elev + run * 0.0524 + 15 : (point.alt ?? (end?.elev ?? 25) + AIRCRAFT[game.type].cgHeight),
    flaps: final ? game.pick(30, 20, 20) : game.type === 'f16' && !air ? undefined : kind === 'runway' && game.jet ? 15 : 0,
    ias: final ? game.pick(148, 65, 145) : mission?.from?.ias,
  });
  mission?.setup?.(game.flight);
  game.mission = mission ? new Mission(game, mission, end) : null;
  game.nav.begin(game.type);
  // Away from Heathrow the terrain has to load before the aircraft can be placed on it.
  game.staging = heathrow ? 0 : performance.now();
  game.staged = { kind, end, at: end || point };
  game.zone = heathrow ? 0 : point.lon / 15;
  if (mission?.from) {
    game.nav.setApproach(end.id);
    game.nav.handPicked = true;
  } else if (kind === 'sight') {
    const near = game.nav.nearest(point, game.type, 25);
    game.nav.setApproach((near.find((n) => n.airport.size) || near[0]).airport.code, game.type, game.cfg.wind, game.cfg.windSpeed);
  } else if (strip && !final) game.nav.setApproach(strip.heading === 90 ? 'EGLL 27L' : 'EGLL 09R');
  else if (gate && heathrow) game.nav.setApproach('EGLL 27L');
  else {
    game.nav.setApproach(end.id);
    // Let hills turn the approach round unless this runway was asked for.
    game.nav.handPicked = Boolean(place.end || game.menu.spots['air' + place.id]);
  }
  enter(game, { gate, air, final });
}

// A flight kept by saved-flight.js. Its aircraft model must be loaded already.
export function resume(game, saved) {
  game.setConditions(null);
  game.mission = null;
  prepare(game);
  const { nav } = game;
  game.flight = restore(saved.flight, game.cfg);
  const s = game.s;
  game.view.frame.time = saved.clock || 0;
  nav.begin(game.type);
  nav.setApproach(saved.nav.dest);
  nav.handPicked = Boolean(saved.nav.handPicked);
  nav.route.push(...saved.nav.route);
  game.staging = performance.now();
  game.staged = { kind: 'resume', at: { lat: s.lat, lon: s.lon } };
  game.zone = saved.zone || 0;
  enter(game, { gate: false, air: !s.grounded || saved.wasAir, final: saved.onFinal });
  game.touched = Boolean(saved.touched);
  game.shutdown = Boolean(saved.shutdown);
  game.wasAp = s.ap;
}

// A mission that begins in flight: dist metres out, `side` degrees off the final approach
// course, height metres above the runway, heading for it apart from `turn` degrees.
function airPoint(end, { dist, side, height, turn }) {
  const at = offset(end, end.course + 180 + side, dist);
  return { ...at, heading: (leg(at, end).heading + turn + 360) % 360, alt: end.elev + height };
}

function prepare(game) {
  const { view, nav } = game;
  game.panels.close();
  game.sound.unlock();
  view.initWorld();
  view.unload();
  view.world.clearings = (tile) => nav.clearings(tile);
  view.world.runwaysNear = (tile) => nav.runwaysNear(tile);
  view.frame.time = 0;
  view.frame.drift.set(0, 0, 0);
  if (!game.playing && game.cfg.weather === 'live') {
    // Keep the preview's station report and in-flight request for this departure.
    game.weather.background = null;
    game.weather.settle();
  } else game.weather.reset();
}

// Leave the menu for the flight now in game.flight.
function enter(game, { gate, air, final }) {
  game.wasAp = false;
  game.input.clear();
  game.input.throttle = game.s.throttle;
  game.playing = true;
  game.paused = false;
  game.acc = 0;
  game.ahead = 0;
  game.warp.reset();
  game.guide = $('guide').checked;
  if (game.mission) game.tell(game.mission.def.name);
  game.hintMarkup = null;
  game.gate = gate;
  game.taxi ??= new TaxiGuide(game.view.airport.root);
  game.taxi.begin(game.type);
  game.taxiTo = '09R';
  game.shutdown = false;
  game.wasAir = air;
  game.touched = false;
  $('landing').hidden = true;
  game.onFinal = final;
  game.view.switchView(gate ? 1 : 0);
  game.view.settle(8000);
  game.nextFault = game.flight.time + 120 + Math.random() * 480;
  game.savedAt = performance.now();
  $('menu').hidden = true;
  $('play').hidden = false;
  $('identity').textContent = PLANES[game.type].short;
  game.touch.ready();
  $('launch').blur();
  game.last = performance.now();
  game.nav.solve(game.s);
  game.hud();
}

// Starts away from Heathrow hold until the elevation data is in, so the aircraft can be
// stood on its runway or put on a path that clears the hills.
export function stage(game) {
  const { nav, s, view } = game,
    { kind, end: planned, at } = game.staged,
    waited = performance.now() - game.staging;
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
    const out = field?.state === 'ready' && nav.fields.departure(field, planned, game.type);
    if (out) {
      Object.assign(s, { lat: out.lat, lon: out.lon });
      game.flight.face(out.heading);
      game.taxiTo = planned.end;
      game.taxi.begin(game.type, {
        path: out.path,
        frame: field.frame,
        heading: field.data.heading,
        course: planned.course,
        root: field.group,
        height: (x, along) => view.world.ground(...field.frame.from(x, along)),
      });
      game.tell(planned.airport + ', ' + out.name);
    } else {
      // The runway may have moved to where the map shows it.
      Object.assign(s, offset(planned, planned.course, planned.length < 1000 ? 12 : game.pick(90, 55, 60)));
      game.flight.face(planned.course);
      game.gate = false;
      if (parked) game.tell('No taxi route is mapped here for game aircraft. Starting on runway ' + planned.end + '.');
    }
    s.alt = nav.ground(s, view.world) + game.flight.spec.cgHeight;
  } else if (kind === 'resume') {
    // Stand it on the ground as it is mapped now, or keep it clear of that ground.
    const ground = nav.ground(s, view.world) + game.flight.spec.cgHeight;
    if (s.grounded || s.alt < ground + 15) s.alt = s.grounded ? ground : ground + 15;
  } else if (kind === 'sight' || kind === 'air') {
    let top = -Infinity;
    for (let d = 0; d <= (game.jet ? 6000 : 2500); d += 250) {
      const p = offset(s, s.heading, d);
      top = Math.max(top, view.world.ground(p.lat, p.lon));
    }
    s.alt = Math.max(s.alt, top + (game.jet ? 300 : 150));
    s.targetAlt = rnd(s.alt / 30.48) * 100;
  } else {
    nav.scan(view.frame, view.world);
    const end = nav.dest.airport === planned.airport ? nav.dest : planned,
      run = Math.min(game.pick(9300, 6000, 8000), end.clear || Infinity),
      p = offset(end, end.course + 180, run),
      ground = view.world.ground(p.lat, p.lon);
    Object.assign(s, p, { alt: Math.max(nav.guidance.path(end, run) + 5, ground + 120) });
    game.flight.face(end.course);
    if (end.steep) game.tell('Hills close to ' + end.id + '. This one needs flying by hand.');
  }
  game.staging = 0;
  nav.guidance.reset();
  nav.solve(s);
}
