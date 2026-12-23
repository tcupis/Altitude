// What keeps the browser from taking the graphics away, and what happens when it does: the
// count of graphics memory, the gate for new shaders, the history of losses, asking for the
// graphics back, and letting go of scenery.
import assert from 'node:assert/strict';
import { GpuMemory } from '../gpu-memory.js';
import { Gate } from '../gate.js';
import { Losses } from '../losses.js';
import { Recovery, clock } from '../recovery.js';
import { profiles } from '../graphics.js';
import { forget } from '../geo/keep.js';
import { compressFine, decodeFine } from '../geo/compress-fine.js';

const MB = 2 ** 20;

// --- Memory ------------------------------------------------------------------
// A stand-in for WebGL that remembers what is bound and hands out names for the constants.
function fakeGl() {
  const bound = {}, names = {};
  let next = 1;
  const calls = {
    canvas: { width: 100, height: 100 },
    getParameter: (name) => bound[name] ?? null,
    bindTexture: (target, t) => (bound[gl['TEXTURE_BINDING_' + names[target].slice(8)]] = t),
    bindBuffer: (target, b) => (bound[gl[names[target] + '_BINDING']] = b),
    bindRenderbuffer: (_, b) => (bound[gl.RENDERBUFFER_BINDING] = b),
  };
  for (const f of ['texImage2D', 'texImage3D', 'texStorage2D', 'texStorage3D', 'compressedTexImage2D', 'generateMipmap', 'renderbufferStorage',
    'renderbufferStorageMultisample', 'bufferData', 'deleteTexture', 'deleteBuffer', 'deleteRenderbuffer']) calls[f] = () => {};
  const gl = new Proxy(calls, {
    get(o, key) {
      if (typeof key === 'string' && !(key in o) && /^[A-Z]/.test(key)) names[(o[key] = next++)] = key;
      return o[key];
    },
  });
  return gl;
}
{
  const gl = fakeGl(), m = new GpuMemory(gl), picture = {}, target = {}, shape = {};
  gl.bindTexture(gl.TEXTURE_2D, picture);
  gl.texStorage2D(gl.TEXTURE_2D, 1, gl.RGBA8, 1024, 1024);
  assert.equal(m.textures, 4 * MB);
  gl.bindRenderbuffer(gl.RENDERBUFFER, target);
  gl.renderbufferStorageMultisample(gl.RENDERBUFFER, 4, gl.RGBA16F, 1024, 1024);
  assert.equal(m.targets, 32 * MB, 'four samples of eight bytes');
  gl.renderbufferStorageMultisample(gl.RENDERBUFFER, 2, gl.RGBA16F, 1024, 1024);
  assert.equal(m.targets, 16 * MB, 'new storage takes the place of the old');
  gl.bindBuffer(gl.ARRAY_BUFFER, shape);
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(MB / 4), gl.STATIC_DRAW);
  assert.equal(m.buffers, MB);
  assert.equal(m.uploaded, 5 * MB, 'what is drawn on the card is not uploaded');
  assert.equal(m.total, 21 * MB);
  assert.equal(m.peak, 36 * MB);
  gl.deleteTexture(picture);
  gl.deleteRenderbuffer(target);
  assert.equal(m.total, MB);
  m.lost();
  assert.equal(m.total, 0);
  assert.equal(m.before.buffers, 1, 'the report still knows');
  gl.deleteBuffer(shape);
  assert.equal(m.total, 0, 'nothing is given back twice');
}

// --- Gate --------------------------------------------------------------------
{
  let clock = 0;
  const memory = { uploaded: 0 }, pictures = new Map();
  const renderer = (parallel) => ({
    extensions: { has: () => parallel }, info: { programs: [] }, compile: () => 'compiled',
    properties: { get: (t) => pictures.get(t) ?? {} },
  });
  const program = (ready = true, ms = 0) => ({ isReady: () => ready, getUniforms: () => (clock += ms) });
  const r = renderer(true), gate = new Gate(r, memory, () => clock);
  // Three new programs a frame, and none before the browser says that it is ready.
  const many = Array.from({ length: 5 }, () => program()), materials = many.map(() => ({}));
  gate.begin();
  assert.deepEqual(many.map((p, i) => r.admit(p, materials[i])), [true, true, true, false, false]);
  assert.equal(gate.refused, 2);
  assert.equal(gate.missing, 0, 'nothing that has been on show');
  assert.equal(r.admit(program(false), {}), false);
  gate.begin();
  assert.deepEqual(many.map((p, i) => r.admit(p, materials[i])), [true, true, true, true, true]);
  assert.ok(many.every((p) => r.admit(p, {})), 'other materials may share a program at once');
  // A slow one ends the frame's turn.
  gate.begin();
  assert.equal(r.admit(program(true, 40), {}), true);
  assert.equal(r.admit(program(), {}), false);
  // Something on show that needs another program is missed, unlike shared shadow materials.
  gate.begin();
  assert.equal(r.admit(program(false), materials[0]), false);
  assert.equal(gate.missing, 1);
  const shade = { isMeshDepthMaterial: true };
  gate.shown.add(shade);
  assert.equal(r.admit(program(false), shade), false);
  assert.equal(gate.missing, 1);
  // Uploads: after 24 MB in one frame new pictures wait, other new things do not.
  gate.begin();
  const map = { isTexture: true, version: 2 };
  memory.uploaded += 25 * MB;
  assert.equal(r.admit(many[0], { map }), false);
  assert.equal(r.admit(many[0], {}), true);
  pictures.set(map, { __version: 2 });
  assert.equal(r.admit(many[0], { map }), true, 'already on the card');
  // Some things are worth nothing in part.
  gate.begin();
  assert.equal(gate.freely(() => r.admit(program(false), {})), true);
  assert.equal(r.admit(program(false), {}), false, 'closed again');
  assert.throws(() => gate.freely(() => { throw new Error('x'); }));
  assert.equal(gate.open, 0);
  assert.equal(r.compile(), 'compiled');
  // With parallel compiling everything may start at once. Elsewhere it takes turns.
  assert.ok(r.mayCompile({}, 'a'));
  const plain = renderer(false), other = new Gate(plain, memory, () => clock);
  plain.info.programs.push({ cacheKey: 'known' });
  assert.deepEqual(['a', 'b', 'c', 'd', 'known'].map((key) => plain.mayCompile({}, key)), [true, true, true, false, true]);
  assert.equal(other.refused, 1);
  // A new context has shown nothing yet.
  gate.restored();
  gate.begin();
  assert.equal(r.admit(program(false), materials[0]), false);
  assert.equal(gate.missing, 0);
}

// --- History of losses -------------------------------------------------------
{
  const store = new Map();
  globalThis.localStorage = { getItem: (k) => store.get(k) ?? null, setItem: (k, v) => store.set(k, String(v)) };
  let now = Date.UTC(2026, 0, 1);
  const what = { card: 'Some card', aircraft: 'a380', view: 'Cockpit', profile: 'High', mode: 'auto', size: [2560, 1440], world: [2176, 1224], scale: 1,
    memory: { targets: 500, textures: 100, buffers: 40, canvas: 42, total: 682, peak: 700 }, programs: 61, latest: 400, frame: 16.7, longest: 48, gpu: 11, up: 312, idle: 900, hidden: false };
  const high = profiles.at(-1), below = profiles.at(-2);
  let l = new Losses(() => now);
  assert.equal(l.since, Infinity);
  assert.equal(l.relief(profiles, high), null, 'nothing has happened');
  l.add(what);
  assert.deepEqual(l.relief(profiles, high), { profile: below, keep: false });
  assert.equal(l.relief(profiles, profiles[0]).profile, profiles[0], 'there is nothing below the lowest');
  l.amend({ back: 1.1, lowered: below.label });
  now += 90e3;
  l = new Losses(() => now);
  assert.equal(l.since, 90, 'known after a reload');
  l.add({ ...what, idle: 31000 }); // the graphics card hung until the browser gave up on it
  assert.deepEqual(l.relief(profiles, high), { profile: below, keep: true }, 'the second time it is remembered');
  l.add({ ...what, hidden: true });
  assert.equal(l.relief(profiles, high), null, 'a page in the background is not to blame');
  l.add({ ...what, idle: 3600e3 });
  assert.equal(l.relief(profiles, high), null, 'nor is a computer that slept');
  l.add({ ...what, awake: 3000 });
  assert.equal(l.relief(profiles, high), null, 'or has just woken up');
  assert.equal(l.own, 2);
  const text = l.report('Test browser');
  for (const part of ['Some card', 'Test browser', '2560×1440', '682 MB', '61 shader programs', '0.4 s before', 'longest 48 ms', 'High (automatic)', 'Back after 1.1 s', 'Quality lowered to Detailed', 'Not back', 'in the background', 'after a long pause'])
    assert.ok(text.includes(part), part);
  assert.ok(text.indexOf('5. ') < text.indexOf('1. '), 'the latest first');
  for (let i = 0; i < 9; i++) l.add(what);
  assert.equal(new Losses(() => now).list.length, 6);
  now += 15 * 86400e3;
  assert.equal(new Losses(() => now).list.length, 0, 'forgotten after two weeks');
  store.set('altitudeGraphics.losses', '{"at":1}');
  assert.equal(new Losses(() => now).list.length, 0);
  globalThis.localStorage = { getItem() { throw new Error('blocked'); }, setItem() { throw new Error('blocked'); } };
  l = new Losses(() => now);
  l.add(what);
  assert.equal(l.list.length, 1, 'works without storage');
}

// --- Asking for the graphics back ---------------------------------------------
{
  let now = 0, asked = 0, words = null;
  const gl = { getExtension: (name) => (name === 'WEBGL_lose_context' ? { restoreContext: () => asked++ } : null) };
  const r = new Recovery(gl, () => now, () => words);
  r.lost();
  for (now = 1000; now < 4000; now += 1000) r.tick();
  assert.equal(asked, 0, 'browsers get a few seconds to do it themselves');
  words = 'WebGL 2 is on the blocklist';
  r.tick();
  assert.equal(r.refused, false, 'another reason, which does not end by itself');
  words = 'Web page caused context loss and was blocked';
  for (; now <= 60000; now += 1000) r.tick();
  assert.ok(asked >= 10 && asked <= 13, `every five seconds: ${asked}`);
  assert.equal(r.refused, true);
  assert.ok(r.wait > 55 && r.wait < 65);
  words = null;
  for (; now <= 70000; now += 1000) r.tick();
  assert.equal(r.refused, false);
  assert.equal(r.blocked, true, 'the report should tell');
  r.back();
  assert.equal(r.took, 71);
  now = 300000;
  assert.equal(r.wait, 0);
  assert.deepEqual([119.2, 60, 9].map(clock), ['2:00', '1:00', '0:09']);
  const without = new Recovery({ getExtension: () => null }, () => now, () => words); // a browser that lacks the extension
  without.lost();
  now += 9000;
  without.tick();
  assert.equal(without.refused, false);
}

// --- Scenery -------------------------------------------------------------------
{
  const tile = (key, lastUsed, more) => ({ key, lastUsed, ...more });
  const world = (tiles, more) => ({
    tiles: new Map(tiles.map((t) => [t.key, t])), visible: new Set(), wanted: new Set(), retiring: new Set(), blending: new Map(),
    tick: 15, thrift: 1, thriftTime: -1e9, disposeTile(t) { this.tiles.delete(t.key); }, ...more,
  });
  const names = (n) => Array.from({ length: n }, (_, i) => tile('t' + i, i));
  // With room to spare, places that were left stay for a return.
  let w = world(names(100));
  forget(w, 0.5);
  assert.equal(w.tiles.size, 100);
  w = world(names(170));
  forget(w, 0.5);
  assert.equal(w.tiles.size, 162, 'above the usual number a few go at a time');
  assert.ok(!w.tiles.has('t0') && w.tiles.has('t169'), 'the oldest first');
  // Without it they go, but nothing that is in sight, wanted or on its way.
  w = world([...names(5), tile('seen', 0), tile('wanted', 0), tile('coming', 0, { pending: true })]);
  w.visible.add('seen');
  w.wanted.add('wanted');
  forget(w, -0.01);
  assert.deepEqual([...w.tiles.keys()].sort(), ['coming', 'seen', 'wanted']);
  assert.equal(w.thrift, 1);
  // Then detail draws nearer, step by step and not without end, and returns when there is room.
  forget(w, -0.01);
  assert.ok(w.thrift < 1);
  assert.equal(w.selectionTime, -Infinity, 'the selection is made again');
  for (let i = 0; i < 50; i++) forget(Object.assign(w, { thriftTime: -1e9 }), -0.01);
  assert.equal(w.thrift, 0.4);
  forget(w, -0.01);
  forget(Object.assign(w, { thriftTime: -1e9 }), 0.1);
  assert.equal(w.thrift, 0.4, 'a little room is no reason to change again');
  for (let i = 0; i < 50; i++) forget(Object.assign(w, { thriftTime: -1e9 }), 0.5);
  assert.equal(w.thrift, 1);
}

// --- Compressed pictures ---------------------------------------------------------
{
  const n = 64, picture = new Uint8ClampedArray(n * n * 4);
  for (let i = 0; i < n * n; i++) {
    const x = i % n, y = Math.floor(i / n), ink = (x >> 3) % 2 && (y >> 2) % 2;
    picture.set(ink ? [230, 226, 215, 255] : [40 + x, 60 + y, 90, 255 - x * 2], i * 4);
  }
  const levels = compressFine(picture, n, n), back = decodeFine(levels[0]);
  assert.deepEqual(levels.map((l) => l.width), [64, 32, 16, 8, 4, 2, 1]);
  assert.equal(levels[0].data.length, n * n, 'one byte a pixel');
  let error = 0;
  for (let i = 0; i < back.length; i++) error += (back[i] - picture[i]) ** 2;
  assert.ok(Math.sqrt(error / back.length) < 3, `compression error ${Math.sqrt(error / back.length)}`);
}
console.log('Graphics memory, gate, recovery and scenery limits hold.');
