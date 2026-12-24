// A speed test the player can run in flight. The flight stands still while the same view is
// drawn in several ways, one after another. What gets faster shows what costs the time:
// the graphics card, the processor or neither. The result is text to copy, because nobody
// can measure other people's computers from here.
import { OUTPUTS, TRIMS } from './pace.js';

const MEASURE = 2600; // milliseconds per part
const CALM = 24; // frames in a row with nothing left to load before measuring
const PATIENCE = 9000; // milliseconds to wait for those
const LONG = 1000; // longer gaps are interruptions, not frames

const least = OUTPUTS.at(-1);
export const PARTS = [
  { id: 'outside', name: 'Outside view', view: 0 },
  { id: 'world', name: 'Outside, scenery at 60 % size', view: 0, scale: 0.6 },
  { id: 'picture', name: 'Outside, picture at ' + Math.round(least * 100) + ' % size', view: 0, output: least },
  { id: 'clouds', name: 'Outside, simpler clouds', view: 0, clouds: TRIMS },
  { id: 'cockpit', name: 'Cockpit', view: 1 },
  { id: 'deck', name: 'Cockpit, picture at ' + Math.round(least * 100) + ' % size', view: 1, output: least },
];

const middle = (list, share = 0.5) => {
  const sorted = [...list].sort((a, b) => a - b);
  return sorted.length ? sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * share))] : NaN;
};

// What the numbers mean. parts: { id: { frame, cpu, gpu } } in milliseconds.
export function verdict(parts) {
  const base = Math.max(parts.outside.frame, parts.cockpit.frame),
    fps = 1000 / base,
    small = Math.min(parts.world.frame / parts.outside.frame, parts.picture.frame / parts.outside.frame, parts.deck.frame / parts.cockpit.frame),
    busy = Math.max(parts.outside.cpu / parts.outside.frame, parts.cockpit.cpu / parts.cockpit.frame),
    slow = parts.outside.frame > parts.cockpit.frame ? parts.outside : parts.cockpit;
  if (fps >= 57) return { limit: 'none', text: 'This device keeps up well.' };
  if (busy > 0.7) return { limit: 'processor', text: 'The processor sets the pace. A lower graphics quality will help little.' };
  if (small < 0.88 || slow.gpu > base * 0.72)
    return { limit: 'graphics', text: 'The graphics card sets the pace. A lower graphics quality will make it smoother.' };
  return { limit: 'other', text: 'Neither the graphics card nor the processor is fully used. The display, power saving or another program may be holding the frame rate down.' };
}

export class Benchmark {
  constructor(game, done) {
    Object.assign(this, { game, done, results: {}, index: -1 });
    const { view } = game;
    this.before = { index: view.index, yaw: view.yaw, tilt: view.tilt, zoom: view.zoom, scale: view.scale, output: view.output, trims: view.trims, auto: view.autoScale };
    view.autoScale = false;
    this.next();
  }
  get part() {
    return PARTS[this.index];
  }
  get share() {
    return this.index / PARTS.length;
  }
  next() {
    const { view } = this.game;
    if (++this.index >= PARTS.length) return this.finish();
    const { view: index, scale = 1, output = 1, clouds = 0 } = this.part;
    if (view.index !== index) view.switchView(index);
    Object.assign(view, { scale, output, trims: { clouds, reflections: 0, shadows: 0 } });
    view.resize();
    this.calm = 0;
    this.began = null;
    this.frames = [];
    this.work = [];
  }
  // Once per frame: the time since the last one and the script's own work in it, in milliseconds.
  frame(now, elapsed, work) {
    const { view } = this.game;
    this.since ??= now;
    if (this.began === null) {
      this.calm = view.holding || view.r.gate.refused ? 0 : this.calm + 1;
      if (this.calm < CALM && now - this.since < PATIENCE) return;
      this.began = now;
      view.timer.clear();
      return;
    }
    if (elapsed > 0 && elapsed < LONG) {
      this.frames.push(elapsed);
      this.work.push(work);
    }
    if (now - this.began < MEASURE || this.frames.length < 8) return;
    const gpu = view.timer.reading, { calls, triangles } = view.r.info.render;
    this.results[this.part.id] = {
      name: this.part.name, frame: middle(this.frames), worst: middle(this.frames, 0.95), cpu: middle(this.work), gpu: gpu?.total ?? null,
      sections: gpu, calls, triangles, size: [view.canvas.width, view.canvas.height],
    };
    this.since = now;
    this.next();
  }
  stop() {
    this.restore();
    this.done(null);
  }
  restore() {
    const { view } = this.game, b = this.before;
    if (view.index !== b.index) view.switchView(b.index);
    Object.assign(view, { yaw: b.yaw, tilt: b.tilt, zoom: b.zoom, scale: b.scale, output: b.output, trims: b.trims, autoScale: b.auto });
    view.timer.clear();
    view.resize();
  }
  finish() {
    this.restore();
    this.done({ parts: this.results, ...verdict(this.results) });
  }
}

const ms = (v) => (v == null || !Number.isFinite(v) ? '-' : v.toFixed(1));
// The whole result as text. about: what is known of the device and the settings.
export function report({ parts, text }, about) {
  const lines = ['Altitude speed test', ...Object.entries(about).map(([k, v]) => k + ': ' + v), '', 'Milliseconds: middle frame / slowest 5 % / script / graphics card'];
  for (const p of Object.values(parts))
    lines.push(p.name + ': ' + [p.frame, p.worst, p.cpu, p.gpu].map(ms).join(' / ') + ' (' + Math.round(1000 / p.frame) + ' fps, ' + p.calls + ' draws, ' + Math.round(p.triangles / 1000) + 'k triangles)');
  for (const id of ['outside', 'cockpit']) {
    const s = parts[id]?.sections;
    if (s) lines.push('Graphics card, ' + id + ': ' + Object.entries(s).filter(([k]) => k !== 'total').sort((a, b) => b[1] - a[1]).map(([k, v]) => k + ' ' + ms(v)).join(', '));
  }
  return [...lines, '', text].join('\n');
}
