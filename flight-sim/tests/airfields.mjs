// Airfields from map data: runway matching, level ground, surfaces, stands and taxi routes.
// Uses a small made-up airport, so it needs neither a browser nor a network.
import assert from 'node:assert/strict';
import { airfieldGround, localFrame, matchRunway } from '../geo/airfield-ground.js';
import { buildAirfield, PARKED } from '../geo/airfield.js';
import { tileXY, tileSpace } from '../geo/geodesy.js';
import { routesTo, roundCorners } from '../route.js';
import { Guidance } from '../guidance.js';

const Z = 14,
  lat = 48,
  lon = 7,
  here = localFrame(lat, lon, 0),
  geo = (x, y) => here.from(x, y),
  near = (a, b, d) => assert.ok(Math.hypot(a[0] - b[0], a[1] - b[1]) < d, `${a} is not near ${b}`);

// The local frame is exact in both directions.
for (const p of [[0, 0], [3100, -2400], [-900, 4200]]) near(localFrame(lat, lon, 77).to(...localFrame(lat, lon, 77).from(...p)), p, 1e-5);

// An unsurveyed runway, 200 m and 8 degrees out, snaps to the mapped one, cut in two by a tile edge.
const real = { lat: geo(0, 0)[0], lon: geo(0, 0)[1], la: geo(0, 2400)[0], lo: geo(0, 2400)[1] };
const [a, b] = [geo(-140, 130), geo(195, 2500)];
const rough = { lat: a[0], lon: a[1], la: b[0], lo: b[1], width: 45, size: 2, paved: 1, approx: 1 };
const lines = [
  { type: 2, paths: [[geo(0, 0), geo(0, 1300)]] },
  { type: 2, paths: [[geo(0, 2400), geo(0, 1290)]] },
  { type: 2, paths: [[geo(-900, 600), geo(900, 620)]] },
];
const found = matchRunway(rough, lines);
near(here.to(found.lat, found.lon), [0, 0], 1);
near(here.to(found.la, found.lo), [0, 2400], 1);
assert.equal(matchRunway(rough, lines.slice(2)), null, 'a crossing runway is not a match');
assert.equal(matchRunway(rough, []), null);

// A bumpy hillside: the ground under the runway becomes smooth, distant ground is untouched.
const grid = new Float32Array(257 * 257);
for (let i = 0; i < grid.length; i++) grid[i] = 200 + 4 * Math.sin(i * 12.9898) + (i % 257) * 0.05;
const ground = airfieldGround({ getDEM: async () => ({ heights: grid, size: 257 }), vectorTile: async () => ({}) });
const row = { ...real, width: 45, size: 2, paved: 1, lit: 1, approx: 0, name: '36', other: '18' };
const level = await ground.shaper([row], 33, [geo(-900, -900), geo(900, 3000)]);
let rough1 = 0;
for (let s = 0; s < 2400; s += 40) {
  rough1 = Math.max(rough1, Math.abs(level(...geo(0, s), 250) - level(...geo(0, s + 40), 190)));
  assert.ok(Math.abs(level(...geo(20, s), 260) - level(...geo(-20, s), 140)) < 0.01, 'no cross slope from the raw ground');
}
assert.ok(rough1 < 0.6, 'gentle gradient, worst step ' + rough1);
assert.equal(level(...geo(3000, 1200), 321), 321);
assert.equal(level(...geo(160, 1200), 0), 0, 'the sea stays level');

// The airport: a parallel taxiway, three links, an apron with three gates and a terminal.
const line = (cls, ref, ...p) => ({ type: 2, properties: { class: cls, ref }, shape: [p] });
const area = (cls, x0, y0, x1, y1, more = {}) => ({ type: 3, properties: { class: cls, ...more }, shape: [[[x0, y0], [x1, y0], [x1, y1], [x0, y1]]] });
const aeroway = [
  line('taxiway', 'A', [190, 20], [190, 2380]),
  line('taxiway', 'B', [0, 25], [190, 25]),
  line('taxiway', 'C', [0, 1200], [190, 1200]),
  line('taxiway', 'D', [0, 2375], [190, 2375]),
  area('apron', 205, 900, 420, 1500),
  area('aerodrome', -400, -300, 700, 2700),
  ...[1000, 1100, 1200].map((y, i) => ({ type: 1, properties: { class: 'gate', ref: String(i + 1) }, shape: [[[395, y]]] })),
];
const building = [area('', 400, 950, 480, 1300)];
const keys = new Set();
for (let x = -1300; x <= 1300; x += 300) for (let y = -1300; y <= 3700; y += 300) keys.add(tileXY(...geo(x, y), Z).map(Math.floor).join('/'));
const tiles = [...keys].map((k) => {
  const [x, y] = k.split('/').map(Number),
    local = ([px, py]) => {
      const [u, v] = tileXY(...geo(px, py), Z);
      return [u - x, v - y];
    },
    place = (list) => list.map((f) => ({ ...f, paths: f.shape.map((p) => p.map(local)) }));
  return { z: Z, x, y, space: tileSpace(Z, x, y), size: 49, heights: new Float32Array(2401).fill(50), layers: { aeroway: place(aeroway), building: place(building) } };
});
const runways = [await ground.prepare(row)];
const field = buildAirfield({ lat, lon, heading: 0, size: 2, runways, tiles });

// Paving lies just above the ground, faces up and covers the apron once.
const { position, kind } = field.pavement;
let concrete = 0;
for (let i = 0; i < position.length; i += 9) {
  const t = position.subarray(i, i + 9),
    up = (t[5] - t[2]) * (t[6] - t[0]) - (t[3] - t[0]) * (t[8] - t[2]);
  assert.ok(up > 0, 'every face is drawn from above');
  if (kind[i / 3] === 1) concrete += up / 2;
}
for (let i = 0; i < position.length; i += 3) {
  const h = position[i + 1] + (position[i] ** 2 + position[i + 2] ** 2) / (2 * 6371000) - 50;
  assert.ok(h > 0.03 && h < 0.06, 'paving height ' + h);
}
assert.ok(Math.abs(concrete / (215 * 600) - 1) < 0.01, 'apron area ' + concrete);

// Aircraft stand on the apron, nose towards the terminal, clear of each other.
const jets = field.stands.filter((s) => s.type !== 'light');
assert.equal(jets.length, 3);
for (const s of jets) {
  assert.ok(s.p[0] > 205 && s.p[0] < 400 && s.d[0] > 0.9, 'parked nose in');
  for (const o of jets) if (o !== s) assert.ok(Math.abs(o.p[1] - s.p[1]) > (PARKED[o.type].span + PARKED[s.type].span) / 2);
}
// Three links to the runway, each with one holding point 90 m from the centreline.
assert.equal(field.holds.length, 3);
for (const h of field.holds) {
  assert.ok(Math.abs(h.p[0] - 90) < 1, 'holding point at ' + h.p[0]);
  // Facing west, the threshold of 36 is on the left.
  assert.equal(h.runway, '36-18');
}

// Every stand has a route to both ends, by taxiway rather than along the runway.
for (const [end, y] of [[0, 25], [1, 2375]]) {
  const goal = field.nodes.findIndex((p) => Math.hypot(p[0], p[1] - y) < 1.5);
  const routes = routesTo(field, goal);
  assert.ok(goal >= 0, 'a node where the link meets the runway');
  for (const s of jets) {
    const path = routes.path(s.node);
    near(path.at(-1), [0, y], 1.5);
    assert.ok(routes.cost(s.node) < 2200, 'route cost ' + routes.cost(s.node) + ' to end ' + end);
    for (const p of path.slice(0, -1)) assert.ok(p[0] > 1, 'the route keeps off the runway');
    const round = roundCorners(path, 48);
    for (let i = 2; i < round.length; i++) {
      const h = (p, q) => Math.atan2(q[0] - p[0], q[1] - p[1]);
      const turn = Math.abs(((h(round[i - 1], round[i]) - h(round[i - 2], round[i - 1])) * 57.2958 + 540) % 360 - 180);
      assert.ok(turn < 35, 'corner of ' + turn);
    }
  }
}

// A displaced threshold moves the touchdown point.
const g = new Guidance('a380');
assert.equal(g.aim({ length: 3000, displaced: 400 }) - g.aim({ length: 3000 }), 400);
console.log('Airfield positions, ground, surfaces, stands and taxi routes passed.');
