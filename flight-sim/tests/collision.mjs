// Collision shapes and the rigid-body solver, without a browser.
import assert from 'node:assert/strict';
import { SolidList, Soup, nearPrisms, insidePrism, hitPrism, carry } from '../geo/solids.js';
import { tileSpace } from '../geo/geodesy.js';
import { buildBuildings } from '../geo/buildings.js';
import { Hull } from '../collision.js';
import { HULL, PARTS } from '../hull.js';
import { Flight } from '../physics.js';

const near = (a, b, e, m) => assert.ok(Math.abs(a - b) <= e, `${m ?? ''} ${a} is not within ${e} of ${b}`);
const square = (x, z, w, d = w) => [[x - w / 2, z - d / 2], [x + w / 2, z - d / 2], [x + w / 2, z + d / 2], [x - w / 2, z + d / 2]];

// The hull has both wings, every engine and wheels on the ground.
for (const [type, span, wheels] of [['a380', 79.8, 9.5], ['c172', 11, 1.35]]) {
  const h = HULL[type];
  let left = 0,
    right = 0,
    low = 0;
  for (let i = 0; i < h.length; i += 4) {
    left = Math.min(left, h[i + 1]);
    right = Math.max(right, h[i + 1]);
    low = Math.max(low, h[i + 2]);
  }
  near(right - left, span, 0.3, type + ' span');
  near(low, wheels, 0.1, type + ' wheels');
  assert.equal(h.length % 4, 0);
}
assert.ok(new Set(HULL.a380.filter((_, i) => i % 4 === 3)).size === PARTS.length);

// Prisms: courtyard, pitched roof and the grid.
{
  const list = new SolidList();
  list.prism([square(0, 0, 40), square(0, 0, 20)], 0, 12, { standing: true });
  list.prism([square(100, 0, 10)], 0, 6, { roof: { x: 100, z: 0, ax: 1, az: 0, half: 5, rise: 3 }, standing: true });
  list.prism([square(0, 200, 30, 8)], 20, 22);
  const s = list.pack();
  const found = (x, z, r) => {
    const out = [];
    nearPrisms(s, x, z, r, (i) => out.push(i));
    return out.sort();
  };
  assert.deepEqual(found(0, 0, 30), [0]);
  assert.deepEqual(found(50, 0, 60), [0, 1]);
  assert.deepEqual(found(50, 100, 5), []);
  assert.deepEqual(found(0, 100, 900), [0, 1, 2]);
  assert.ok(insidePrism(s, 0, 15, 5, 0) && !insidePrism(s, 0, 0, 5, 0) && !insidePrism(s, 0, 15, 13, 0));
  assert.ok(insidePrism(s, 1, 100, 8, 0) && !insidePrism(s, 1, 104.5, 8, 0));
  assert.ok(!insidePrism(s, 2, 0, 10, 200) && insidePrism(s, 2, 0, 21, 200));
  const out = {};
  assert.ok(hitPrism(s, 0, -21, 5, 1, -19.5, 5, 1, out));
  near(out.nx, -1, 1e-6);
  near(out.depth, 0.5, 1e-6);
  assert.ok(hitPrism(s, 0, 15, 12.4, 0, 15.5, 11.8, 0, out));
  near(out.ny, 1, 1e-6);
  assert.ok(hitPrism(s, 0, 9, 5, 0, 10.5, 5, 0, out), 'courtyard wall');
  near(out.nx, -1, 1e-6);
  assert.ok(hitPrism(s, 2, 0, 19, 200, 0, 20.5, 200, out), 'underside of a bridge');
  near(out.ny, -1, 1e-6);
}

// Carrying a point between frames agrees with the tile's own projection.
for (const [z, x, y] of [[14, 8188, 5448], [14, 15073, 9830]]) {
  const t = tileSpace(z, x, y),
    [lat, lon] = t.geo(0.1, 0.85),
    p = carry(t.lat, t.lon, lat, lon)(...t.point(0.1, 0.85, 60));
  near(p[0], 0, 0.01);
  near(p[1], 60, 0.01);
  near(p[2], 0, 0.01);
  const q = carry(t.lat, t.lon, lat, lon)(...t.point(0.1, 0.84, 60));
  assert.ok(q[2] < -10 && Math.abs(q[0]) < 0.5, 'south is +z');
}

// The shapes made beside a tile's building mesh match it: same plan, same roof.
{
  const space = tileSpace(14, 8188, 5448),
    house = (u, v, w, d, properties) => ({ type: 3, properties, paths: [[[u, v], [u + w, v], [u + w, v + d], [u, v + d]]] });
  const features = [house(0.2, 0.3, 0.03, 0.02, { render_height: 90 }), house(0.9, 0.9, 0.007, 0.005, { render_height: 8 }), house(0.5, 0.1, 0.02, 0.02, { render_height: 30, render_min_height: 12 })];
  const make = (solid) => buildBuildings({ z: 14, space, layers: { building: features }, height: () => 20, blocked: () => false, classAt: () => 1, lidar: () => 0, random: () => 0.5, solid });
  assert.equal(make(false).solids, undefined);
  const { solids } = make(true),
    inside = (i, u, v, h) => insidePrism(solids, i, ...space.point(u, v, h));
  assert.equal(solids.items.length / 14, 3);
  assert.ok(inside(0, 0.215, 0.31, 100) && !inside(0, 0.215, 0.31, 112) && !inside(0, 0.19, 0.31, 60));
  assert.ok(solids.items[14 + 13] > 1, 'small houses have pitched roofs');
  assert.ok(inside(2, 0.51, 0.11, 40) && !inside(2, 0.51, 0.11, 25), 'open underneath');
}

// Triangles are hit from either side.
{
  const soup = new Soup(new Float32Array([0, 0, -20, 0, 40, 0, 0, 0, 20]));
  const out = {};
  assert.ok(soup.hit(-1, 10, 0, 0.5, 10, 0, out));
  near(out.nx, -1, 1e-6);
  near(out.depth, 0.5, 1e-6);
  assert.ok(soup.hit(1, 10, 0, -0.5, 10, 0, out) && out.nx > 0.99);
  assert.ok(!soup.hit(-1, 39, 10, 1, 39, 10, out));
}

// Flying nose first into a wall: it stops, nothing ends up inside and no
// energy is created. North is -z; the aircraft starts level, heading north.
const level = [1, 0, 0, 0];
const flatten = (pack, index = 0) => ({ pack, index, x: 0, y: 0, z: 0, state: { active: true } });
for (const type of ['a380', 'c172']) {
  const jet = type === 'a380',
    hull = new Hull(type),
    list = new SolidList();
  list.prism([square(0, -160, 300, 40)], 0, 400, { standing: true });
  const surroundings = { items: [flatten(list.pack())], stamp: 1 };
  const dt = 1 / 120;
  let pose = { x: jet ? 12 : 1, y: 100, z: -60, rotation: level };
  const v = [0, 0, -90],
    w = [0, 0, 0],
    energy = () => dot(v) / 2 + dot(w.map((a, i) => a * hull.gyration[i])) / 2,
    dot = (a) => a[0] ** 2 + a[1] ** 2 + a[2] ** 2;
  const start = energy();
  let first = 0;
  for (let i = 0; i < 240; i++) {
    const to = { ...pose, x: pose.x + v[0] * dt, y: pose.y + v[1] * dt, z: pose.z + v[2] * dt };
    const hit = hull.move({ near: surroundings, from: pose, to, velocity: v, spin: w });
    if (hit && !first) first = hit.speed;
    pose = to;
    const P = hull.spread(pose, 0, hull.after);
    for (let k = 0; k < P.length; k += 3) assert.ok(!insidePrism(surroundings.items[0].pack, 0, P[k], P[k + 1], P[k + 2]), `${type} went through the wall at step ${i}`);
  }
  near(first, 90, 0.01, type + ' impact speed');
  assert.ok(v[2] > -1 && Math.hypot(...v) < 30, `${type} stopped: ${v}`);
  assert.ok(energy() < start, `${type} gained energy`);
}

// A wingtip against a tower turns the aircraft towards that side.
{
  const hull = new Hull('a380'),
    list = new SolidList();
  list.prism([square(36, -60, 6)], 0, 300, { standing: true });
  const surroundings = { items: [flatten(list.pack())], stamp: 1 },
    v = [0, 0, -80],
    w = [0, 0, 0];
  let pose = { x: 0, y: 100, z: 0, rotation: level },
    hit;
  for (let i = 0; i < 200 && !hit; i++) {
    const to = { ...pose, z: pose.z + v[2] / 120 };
    hit = hull.move({ near: surroundings, from: pose, to, velocity: v, spin: w });
    pose = to;
  }
  assert.equal(hit?.part, 'wingRight');
  assert.ok(w[1] < -0.2, 'yaws right (clockwise from above) ' + w);
  assert.ok(v[2] < -40, 'and keeps much of its speed');
}

// Something that appears around the aircraft is ignored until it is clear.
{
  const hull = new Hull('c172'),
    list = new SolidList();
  list.prism([square(0, 0, 8)], 0, 10, { standing: true });
  const item = { ...flatten(list.pack()), state: {} },
    go = (z, stamp) => {
      const v = [0, 0, -10];
      return hull.move({ near: { items: [item], stamp }, from: { x: 0, y: 3, z, rotation: level }, to: { x: 0, y: 3, z: z - 0.1, rotation: level }, velocity: v, spin: [0, 0, 0] });
    };
  assert.equal(go(0, 1), null);
  assert.equal(go(-5, 2), null);
  go(-40, 3);
  assert.ok(item.state.active);
}

// Cost of a check among a street of houses.
{
  const hull = new Hull('a380'),
    list = new SolidList();
  for (let i = -8; i <= 8; i++) for (let j = -8; j <= 8; j++) if (j) list.prism([square(i * 12, j * 60, 9)], 0, 8, { standing: true });
  const pack = list.pack(),
    items = [];
  nearPrisms(pack, 0, 0, 90, (i) => items.push(flatten(pack, i)));
  const started = performance.now(),
    n = 4000;
  for (let i = 0; i < n; i++) hull.move({ near: { items, stamp: 1 }, from: { x: 0, y: 12, z: 0, rotation: level }, to: { x: 0.5, y: 12, z: 0, rotation: level }, velocity: [60, 0, 0], spin: [0, 0, 0] });
  console.log(`${items.length} buildings within reach: ${((performance.now() - started) / n).toFixed(4)} ms a step`);
}
// Whole flights. The world is flat at sea level with one block to the north.
const M = 1 / 111194.93;
function world(shape) {
  const list = new SolidList();
  if (shape) list.prism([square(0, shape.z, shape.w, shape.d)], 0, shape.h, { standing: true });
  const item = flatten(list.pack());
  let stamp = 0;
  return () => ({ lat: 0, lon: 0, items: shape ? [item] : [], stamp: ++stamp, height: () => 0 });
}
function fly(flight, gather, seconds, controls = {}, rate = 120) {
  const log = { wreck: null, steps: 0 };
  for (let i = 0; i < seconds * rate && !flight.s.crashed; i++) {
    flight.step(1 / rate, { assist: true, throttle: 0.6, ...controls }, { wind: 0, windSpeed: 0, turbulence: 0, temp: 15, pressure: 1013.25, ground: 0, near: gather() });
    if (flight.s.wreck && !log.wreck) log.wreck = { time: flight.time, ...flight.s.impact, warning: flight.s.warning };
    for (const k of ['lat', 'lon', 'alt', 'pitch', 'roll', 'gLoad', 'ias']) assert.ok(Number.isFinite(flight.s[k]), k);
  }
  return log;
}
for (const type of ['a380', 'c172']) {
  const jet = type === 'a380',
    cg = jet ? 9.5 : 1.35,
    flying = (o) => new Flight(type, { lat: 0, lon: 0, heading: 0, airborne: true, fuelPct: 30, gear: false, ias: jet ? 220 : 100, ...o });
  // Into the side of a tower, and down to the ground.
  const block = { z: -700, w: 200, d: 60, h: 400 };
  const runs = [30, 120].map((rate) => {
    const f = flying({ alt: 120 }),
      log = fly(f, world(block), 30, {}, rate);
    return { f, log };
  });
  for (const { f, log } of runs) {
    assert.equal(log.wreck?.warning, 'BUILDING IMPACT', type);
    assert.ok(log.wreck.speed > (jet ? 100 : 45), type + ' speed ' + log.wreck.speed);
    assert.ok(f.s.crashed && f.s.alt < 40, `${type} falls to the ground: ${f.s.alt}`);
    assert.ok(f.s.lat / M < 670, type + ' stays outside the wall');
  }
  near(runs[0].f.s.lat / M, runs[1].f.s.lat / M, 0.01, type + ' 30 and 120 Hz agree');
  // Above the roof nothing happens.
  const over = flying({ alt: 480 });
  assert.equal(fly(over, world(block), 15).wreck, null);
  assert.equal(over.s.damage, 0);
  // Wheels up (or a heavy landing on fixed wheels): it slides instead of stopping dead.
  const belly = flying({ alt: cg + 3, ias: jet ? 150 : 60, flaps: 0 });
  belly.velocity[2] = 1.5;
  if (!jet) belly.velocity[2] = 9;
  const slide = fly(belly, world(null), 60, { throttle: 0, pitch: jet ? -0.25 : 0 });
  assert.ok(slide.wreck, type + ' belly landing');
  assert.ok(belly.s.crashed && Math.abs(belly.s.roll) < 25, `${type} stays upright: ${belly.s.roll}`);
  // Taxiing into a wall at walking pace stops it; at speed it is wrecked.
  for (const [speed, wrecked] of [[3, false], [25, true]]) {
    const f = new Flight(type, { lat: 0, lon: 0, heading: 0, fuelPct: 30 });
    f.s.brake = false;
    f.velocity = [speed, 0, 0];
    const log = fly(f, world({ z: -80, w: 200, d: 40, h: 30 }), 40, { throttle: wrecked ? 0.5 : 0.12 });
    assert.equal(Boolean(log.wreck), wrecked, `${type} taxi at ${speed} m/s: ${JSON.stringify(log.wreck)} at ${f.s.lat / M}`);
    if (!wrecked) assert.ok(f.s.damage > 0 && f.s.groundSpeed < 1 && f.s.alt < cg + 0.1, type + ' bump');
  }
  console.log(type, 'wall at', runs[1].log.wreck.speed.toFixed(0), 'm/s, rest after', (runs[1].f.time - runs[1].log.wreck.time).toFixed(1), 's; belly slide', (belly.s.lat / M).toFixed(0), 'm');
}
console.log('Hull points, solids, contacts and impacts passed.');
