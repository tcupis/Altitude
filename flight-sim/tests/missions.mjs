// Every mission can start, goes wrong as announced, can be flown to a good end by following its
// steps, and is judged fairly.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { AIRPORT_FILES, unpackAirports } from '../airport-data.js';
import { Flight, AIRCRAFT } from '../physics.js';
import { by } from '../kinds.js';
import { Navigator, offset, leg, angle } from '../guidance.js';
import { presets, middleCover } from '../weather.js';
import { CHALLENGES, EMERGENCIES, missionsFor, missionFor, Mission, conditions, scoreLanding, readScores, medal } from '../missions.js';

const verbose = process.argv.includes('-v');
const kept = new Map();
globalThis.localStorage = { getItem: (k) => kept.get(k) ?? null, setItem: (k, v) => kept.set(k, v) };

// Runway ends of every airport in the files, as navigation.js makes them.
const ends = new Map();
for (const f of AIRPORT_FILES)
  for (const a of unpackAirports(JSON.parse(readFileSync(new URL('../' + f, import.meta.url)))))
    for (const [code, x, y, lat, lon, la, lo, width, , e1, e2, , , d1 = 0, d2 = 0] of a.runways) {
      const go = leg({ lat, lon }, { lat: la, lon: lo }), back = leg({ lat: la, lon: lo }, { lat, lon }), strip = { width, length: go.distance, lat, lon, heading: go.heading };
      const grade = (e2 - e1) / go.distance;
      ends.set(code + ' ' + x, { id: code + ' ' + x, airport: code, end: x, lat, lon, course: go.heading, length: go.distance, elev: e1, grade, displaced: d1, strip });
      ends.set(code + ' ' + y, { id: code + ' ' + y, airport: code, end: y, lat: la, lon: lo, course: back.heading, length: go.distance, elev: e2, grade: -grade, displaced: d2, strip });
    }
ends.set('EGLL 27L', { id: 'EGLL 27L', airport: 'EGLL', end: '27L', lat: 51.46495, lon: -0.43411, course: 269.7, length: 3658, elev: 24, grade: 0 });
ends.set('EGLL 09R', { id: 'EGLL 09R', airport: 'EGLL', end: '09R', lat: 51.46477, lon: -0.48678, course: 89.7, length: 3658, elev: 24, grade: 0 });

// The parts of the game that a mission touches.
function begin(type, id) {
  const def = missionFor(type, id), end = ends.get(def.end), said = [];
  const cfg = conditions(def, end.course, presets[def.sky.weather], middleCover(def.sky.weather));
  const air = def.kind !== 'runway', run = def.from ? 0 : by(type, 9300, 6000, 8000);
  const at = def.from ? offset(end, end.course + 180 + def.from.side, def.from.dist) : offset(end, end.course, air ? -run : 60);
  const spec = AIRCRAFT[type];
  const flight = new Flight(type, {
    ...cfg, ...at, seed: 7, airborne: air, gear: !def.from, flaps: def.from ? 0 : air ? by(type, 30, 20, 20) : by(type, 15, 0, 20),
    heading: def.from ? leg(at, end).heading + def.from.turn : end.course, ias: !air ? undefined : def.from ? def.from.ias : by(type, 148, 65, 145),
    alt: def.from ? end.elev + def.from.height : air ? end.elev + run * 0.0524 + 15 : end.elev + spec.cgHeight,
  });
  def.setup?.(flight);
  const nav = new Navigator();
  nav.begin(type);
  nav.setDestination(end);
  const game = { type, flight, nav, cfg, input: { throttle: flight.s.throttle }, tell: (t) => said.push(t), get s() { return this.flight.s; } };
  game.mission = new Mission(game, def, end);
  nav.solve(flight.s);
  return { game, def, end, said, s: flight.s, f: flight, m: game.mission };
}
const ground = (g) => {
  const fix = g.game.nav.guidance.fix(g.s, g.end), d = -fix.along;
  return g.end.elev + (d > 0 && d < g.end.length ? d * g.end.grade : 0);
};
// pilot(g) returns the controls and may press buttons. Runs until the verdict.
function fly(g, pilot, minutes = 30) {
  const { game, f } = g, dt = 1 / 30;
  for (let t = 0; t < minutes * 60; t += dt) {
    const c = pilot(g, t) ?? {};
    if (c.throttle != null) game.input.throttle = c.throttle;
    for (let k = 0; k < 4; k++)
      f.step(1 / 120, { assist: true, ...c, throttle: game.input.throttle },
        { temp: 12, pressure: 1013, wind: game.cfg.wind, windSpeed: game.cfg.windSpeed, gust: game.cfg.gust, turbulence: game.cfg.turbulence, ground: ground(g), ...game.nav.solve(f.s) });
    if (game.mission.update(dt)) break;
  }
  const r = game.mission.result;
  if (verbose) console.log(g.m.key, r ? r.score + ' ' + r.title : 'NO END', '|', r?.parts.map((p) => p.name + ': ' + p.text).join('; '), '|', Math.round(g.m.clock) + ' s', g.s.warning, 'alt', Math.round(g.s.alt), 'ias', Math.round(g.s.ias));
  return r;
}
const wrapped = (v) => ((v % 360) + 540) % 360 - 180;
const lim = (v, a, b) => Math.min(b, Math.max(a, v));
// A plain hand pilot: holds a speed with the nose, and a heading.
const hold = (g, { ias, heading, pitch }) => {
  const { s } = g, want = pitch ?? lim((s.ias - ias) * 0.7 + (g.q = lim((g.q ?? 0) + (s.ias - ias) * 0.004, -8, 8)), -14, 14);
  const bank = lim(wrapped(heading - s.heading) * 1.1, -22, 22);
  return { pitch: lim((want - s.pitch) * 0.16, -1, 1), roll: lim((bank - s.roll) * 0.05, -1, 1) };
};

// The lists.
assert.equal(CHALLENGES.length, 6);
const only = process.argv.find((a) => ['a380', 'c172', 'f16'].includes(a));
for (const type of ['a380', 'c172', 'f16']) {
  const list = missionsFor(type);
  assert.equal(new Set(list.map((m) => m.id)).size, list.length);
  assert.ok(list.filter((m) => m.group === 'challenge').length >= 5 && list.filter((m) => m.group === 'emergency').length >= 5, type);
  for (const m of list) {
    const end = ends.get(m.end);
    assert.ok(end, m.id + ': runway ' + m.end);
    assert.ok(presets[m.sky.weather], m.id);
    const cfg = conditions(m, end.course, presets[m.sky.weather], 0);
    assert.ok(cfg.wind >= 0 && cfg.wind < 360 && cfg.hour === m.sky.hour);
    if (m.group === 'emergency') {
      assert.ok(m.steps.filter((x) => x.outcome).length === 1, m.id + ' has one outcome');
      for (const step of m.steps) assert.ok(step.title && step.text && (step.done || step.keep), m.id);
    }
  }
}

// Points: better is more, and each part counts.
{
  const good = { sink: 0.6, cross: 0.5, past: 410, aim: 400, ias: 135, target: 135, width: 60 };
  assert.equal(scoreLanding(good, 'a380', true).score, 100);
  for (const worse of [{ sink: 2.5 }, { cross: 14 }, { past: 900 }, { past: 100 }, { ias: 155 }]) {
    const { score } = scoreLanding({ ...good, ...worse }, 'a380', true);
    assert.ok(score < 96 && score > 40, JSON.stringify(worse) + score);
  }
  assert.ok(scoreLanding({ ...good, past: -50 }, 'a380', true).score <= 30, 'short of the runway');
  assert.ok(scoreLanding({ ...good, cross: 40 }, 'a380', true).score <= 30, 'beside the runway');
  assert.deepEqual([95, 75, 55, 20].map(medal), [3, 2, 1, 0]);
}

// Challenges: the autopilot can land in each, so the conditions are within reach, but its
// landing is not kept.
for (const type of ['a380', 'c172', 'f16'].filter((x) => !only || x === only))
  for (const c of missionsFor(type).filter((m) => m.group === 'challenge')) {
    const g = begin(type, c.id);
    const r = fly(g, () => { if (!g.s.ap && !g.m.touch && g.f.time > 0.2) { g.f.action('ap'); if (!g.s.approach) g.f.action('approach'); } return { throttle: 0 }; }, 15);
    assert.ok(r?.whole && r.score >= 60, g.m.key + ' ' + r?.score);
    assert.match(r.note, /autopilot/);
    assert.equal(readScores()[g.m.key], undefined);
  }

// Emergencies: follow the guide's buttons, and fly by hand where the autopilot is out.
const press = (g) => {
  const step = g.m.guide(), act = step?.[2];
  if (!act || g.early && act === 'gear' || g.f.time < (g.wait ?? 0) || ['fms', 'landingAssist'].includes(act)) return;
  g.wait = g.f.time + 2;
  if (act === 'full' || act === 'idle') g.game.input.throttle = act === 'full' ? 1 : 0;
  else if (/^fire\d$/.test(act)) g.f.extinguish(+act[4]);
  else g.f.action(act);
};
const auto = (g) => {
  if (!g.s.ap && !g.m.touch && !g.s.grounded) g.f.action('ap');
  if (g.s.ap && !g.s.approach) g.f.action('approach');
};
const stop = (g) => ({ throttle: 0, brake: g.s.grounded ? 1 : 0, yaw: lim(wrapped(g.end.course - g.s.heading) * 0.05, -1, 1) });
// Glide straight on, flare and stop.
const down = (g, ias) => {
  if (g.s.grounded) return stop(g);
  const h = g.m.height, sink = -g.s.vs;
  if (h < 22) return { ...hold(g, { heading: g.m.heading ?? g.s.heading, pitch: lim(-4 + (22 - h) * 0.45 + (sink - 1.2) * 1.4, -8, 12) }), throttle: 0 };
  return hold(g, { ias, heading: g.m.heading ?? g.s.heading });
};
const pilots = {
  'takeoff/c172': (g) => {
    press(g);
    const { s, m } = g;
    if (!m.struck) { s.brake = false; return { ...(s.grounded && s.ias < 57 ? {} : hold(g, { ias: 75, heading: g.end.course })), throttle: 1 }; }
    return down(g, 66);
  },
  'takeoff/a380': (g) => {
    press(g);
    const { s, m } = g;
    if (m.touch) return stop(g);
    if (m.did[2] == null) { s.brake = false; return s.grounded && s.ias < 152 ? { throttle: 1, yaw: lim(wrapped(g.end.course - s.heading) * 0.2, -1, 1) } : { ...hold(g, { heading: g.end.course, pitch: lim(10 + (s.ias - 170) * 0.3, 4, 13) }), throttle: 1 }; }
    auto(g);
    return { throttle: 0 };
  },
  'tank/c172': (g) => { press(g); return hold(g, { ias: g.s.engineRunning[0] && g.m.struck ? 78 : g.m.struck ? 68 : 100, heading: 230 }); },
  'fire/c172': (g) => { press(g); return down(g, g.m.struck ? 68 : 95); },
  'fire/a380': (g) => { if (g.m.did[1] == null) { press(g); return hold(g, { heading: 250, pitch: 2 }); } auto(g); return { throttle: 0 }; },
  'ash/a380': (g) => {
    if (g.m.did[4] == null) { press(g); return { ...hold(g, { ias: 235, heading: leg(g.s, g.end).heading }) }; }
    auto(g);
    return { throttle: 0 };
  },
  'cabin/a380': (g) => {
    press(g);
    const { s } = g;
    if (s.alt < 3400) { if (s.spoiler) g.f.action('spoiler'); return { ...hold(g, { heading: s.heading, pitch: lim((3050 - s.alt) * 0.03 - s.vs * 0.5, -6, 8) }), throttle: 0.5 }; }
    return hold(g, { heading: s.heading, ...(g.m.struck ? { pitch: lim(-9 + (s.ias - 300) * 0.3, -11, 4) } : { pitch: 2.5 }) });
  },
  'icing/c172': (g) => { if (!g.m.cleared) { press(g); return { ...hold(g, { ias: 95, heading: g.end.course }), throttle: g.m.struck ? 0.35 : 0.6 }; } auto(g); return { throttle: 0 }; },
  'electrical/c172': (g) => final(g, 72),
  'pitot/c172': (g) => final(g, 72),
  'pitot/a380': (g) => final(g, 150),
  'flaps/a380': (g) => final(g, 195),
  'flameout/f16': (g) => {
    if (!g.m.did[2]) press(g);
    const { s, m, end } = g;
    if (m.touch || s.grounded) return stop(g);
    const fix = g.game.nav.guidance.fix(s, end), track = end.course + lim(Math.atan(fix.left / 900) * 57.3, -30, 30), to = fix.along + 250;
    if (!m.struck) return { ...hold(g, { heading: track, pitch: 1 }), throttle: 0.5 };
    // High enough to reach the runway with the gear down: lower it, and lose the rest with the brake.
    const reach = (m.height + (s.ias ** 2 - 190 ** 2) * 0.0135) / Math.max(1, to), down = s.gearTarget > 0.5;
    g.early = !down && reach < 1 / 5.3;
    if (down && s.spoiler !== (reach > 1 / 5.0 && m.height > 120)) g.f.action('spoiler');
    if (m.height < 75) return { ...hold(g, { heading: track, pitch: lim(s.pitch + (-s.vs - 1 - m.height * 0.17) * 1.1, -8, 12) }), throttle: 0 };
    return { ...hold(g, { heading: track, ias: down ? 200 : 245 }), throttle: 0 };
  },
  'fuel/f16': (g) => { if (g.m.clock < 26) return { ...hold(g, { heading: g.end.course, pitch: 2 }), throttle: 0.42 }; auto(g); return { throttle: 0 }; },
  'cabin/f16': (g) => {
    press(g);
    const { s } = g;
    if (s.alt < 3900) { if (s.spoiler) g.f.action('spoiler'); return { ...hold(g, { heading: s.heading, pitch: lim((3050 - s.alt) * 0.012 - s.vs * 0.12, -12, 10) }), throttle: 0.5 }; }
    return hold(g, { heading: s.heading, pitch: g.m.struck ? -20 : 2.5 });
  },
  'electrical/f16': (g) => fighterFinal(g),
  'pitot/f16': (g) => fighterFinal(g),
};
// The same in the fighter: the path is what its pilot sees and steers.
function fighterFinal(g) {
  const { s, m, end } = g, fix = g.game.nav.guidance.fix(s, end);
  if (m.touch || s.grounded) return stop(g);
  const track = end.course + lim(Math.atan(fix.left / 1100) * 57.3, -30, 30);
  if (!m.did[0]) return { ...hold(g, { heading: track, pitch: 3 + lim(-s.vs * 0.5, -4, 4) }), throttle: 0.42 };
  if (m.struck && s.gearTarget < 0.5 && fix.along < 12000 && s.tas < 280) g.f.action('gear');
  const path = end.elev + g.f.spec.cgHeight + 0.0524 * Math.max(0, fix.along + 200), above = s.alt - path,
    want = above < -4 && fix.along > 3000 ? 0 : lim(-3 - above * 0.05, -6, 0.5), gamma = Math.atan2(s.vs, Math.max(20, s.groundSpeed * 0.514)) * 57.3;
  g.nose = lim((g.nose ?? s.pitch) + (want - gamma) * 0.012, -5, 13);
  const flare = m.height < 14, pitch = flare ? s.pitch + lim((-s.vs - 1.1) * 1.3, -0.5, 2.5) : g.nose + (want - gamma) * 0.8;
  const speed = fix.along < 12500 ? 150 : 210;
  g.power = lim((g.power ?? 0.35) + (speed - s.tas) * 0.0003, 0, 0.8);
  return { ...hold(g, { heading: track, pitch: Math.min(pitch, 13) }), throttle: flare && m.height < 4 ? 0 : lim(g.power + (speed - s.tas) * 0.02, 0, 0.8) };
}
// A hand-flown final: height with the nose, true speed with the power, the centreline with bank.
function final(g, goal) {
  const { s, m, end } = g, fix = g.game.nav.guidance.fix(s, end), jet = g.game.type === 'a380';
  if (m.touch || s.grounded) { if (jet && !s.reverse && s.groundSpeed > 60) g.f.action('reverse'); return stop(g); }
  const clean = s.failures.flaps || s.failures.electrical, track = end.course + lim(Math.atan(fix.left / (jet ? 1800 : 500)) * 57.3, -30, 30);
  // Level first, with a steady power setting, which is the first thing the guide asks for.
  if (!m.did[0] && m.def.steps[0].done) return { ...hold(g, { heading: track, pitch: jet ? 2.4 : 1 }), throttle: jet ? 0.42 : 0.62 };
  const low = fix.along < (jet ? 17000 : 6000), path = end.elev + g.f.spec.cgHeight + 0.0524 * Math.max(0, fix.along + (jet ? 300 : 90)), above = s.alt - path;
  if (g.f.time > (g.wait ?? 0) && m.struck) {
    g.wait = g.f.time + 3;
    if (!clean && s.flapTarget < (jet ? 30 : 20) && s.tas < (jet ? 225 : 100) - s.flapTarget * (jet ? 1.6 : 0.4)) g.f.action('flapsDown');
    else if (jet && s.gearTarget < 0.5 && (low || clean) && s.tas < 230) g.f.action('gear');
    else if (jet && !s.autobrake) g.f.action('autobrake');
  }
  const want = above < -4 && fix.along > 3000 ? 0 : lim(-3 - above * (jet ? 0.03 : 0.08), -6, 0.5);
  const gamma = Math.atan2(s.vs, Math.max(20, s.groundSpeed * 0.514)) * 57.3;
  g.nose = lim((g.nose ?? s.pitch) + (want - gamma) * 0.012, -5, jet ? 11 : 9);
  const flare = m.height < (jet ? 16 : 5), pitch = flare ? s.pitch + lim((-s.vs - 0.9) * 1.4, -0.5, 2.5) : g.nose + (want - gamma) * 0.8;
  const speed = goal + (low ? 0 : jet ? 20 : 12);
  g.power = lim((g.power ?? 0.35) + (speed - s.tas) * 0.0003, 0, 0.8);
  return { ...hold(g, { heading: track, pitch }), throttle: flare ? 0 : lim(g.power + (speed - s.tas) * 0.02, 0, 1) };
}
for (const type of ['a380', 'c172', 'f16'].filter((x) => !only || x === only))
  for (const e of missionsFor(type).filter((m) => m.group === 'emergency')) {
    const g = begin(type, e.id), pilot = pilots[g.m.key];
    assert.ok(pilot, g.m.key + ' is not flown by this test');
    assert.ok(g.m.guide()?.[0], 'something to read before it begins');
    const r = fly(g, pilot, 45);
    assert.ok(g.m.struck, g.m.key + ' never went wrong');
    assert.ok(r?.whole && r.score >= 80, g.m.key + ': ' + JSON.stringify(r));
    assert.equal(readScores()[g.m.key], r.score, 'kept');
  }

// Doing nothing is not enough, a repaired fault does not count, and a worse result changes nothing.
if (!only || only === 'c172') {
  kept.clear();
  fly(begin('c172', 'takeoff'), pilots['takeoff/c172']);
  const g = begin('c172', 'takeoff'), r = fly(g, (x) => { x.s.brake = false; return x.m.struck ? { pitch: 0.6 } : pilots['takeoff/c172'](x); });
  assert.ok(r.score < 70, 'stalled into the ground: ' + r.score);
  assert.equal(readScores()['takeoff/c172'] >= 80, true);
  const h = begin('a380', 'cabin');
  kept.clear();
  h.m.void('Repaired');
  const v = fly(h, pilots['cabin/a380']);
  assert.ok(v.score > 80 && v.note === 'Repaired');
  assert.equal(readScores()['cabin/a380'], undefined);
}
console.log('Missions passed.');
