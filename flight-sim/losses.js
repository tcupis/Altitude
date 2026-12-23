// The times the browser took the graphics away. Kept in this browser only, to choose a quality
// that is easier on the graphics card, and for a report that the player can copy.
const KEY = 'altitudeGraphics.losses';
const KEEP = 6;
const RECENT = 14 * 86400e3;
const HANG = 45000; // browsers give a graphics card that hangs up to 30 seconds
export const PAUSE = 60000; // longer than that without a picture, the computer slept or the page was away
const WAKING = 20000; // so long after it a loss still comes from that
// Whether the game may have brought it about: with too much memory, or too much work at once.
const own = (l) => !l.hidden && l.idle < HANG && !(l.awake < WAKING);

export class Losses {
  constructor(now = () => Date.now()) {
    this.now = now;
    this.list = [];
    try {
      const saved = JSON.parse(localStorage.getItem(KEY));
      if (Array.isArray(saved)) this.list = saved.filter((l) => Number.isFinite(l?.at));
    } catch {
      // Storage may be blocked or damaged. The list then starts empty.
    }
    this.trim();
  }
  trim() {
    const now = this.now();
    this.list = this.list.filter((l) => Math.abs(now - l.at) < RECENT).slice(-KEEP);
  }
  save() {
    try {
      localStorage.setItem(KEY, JSON.stringify(this.list));
    } catch {
      // It still counts for this visit.
    }
  }
  // what: see figures() in view.js.
  add(what) {
    this.list.push({ at: this.now(), ...what });
    this.trim();
    this.save();
  }
  // Something about the latest that became known later.
  amend(more) {
    if (!this.list.length) return;
    Object.assign(this.list.at(-1), more);
    this.save();
  }
  // Seconds since the last one, for judging how long a browser goes on refusing.
  get since() {
    return this.list.length ? (this.now() - this.list.at(-1).at) / 1000 : Infinity;
  }
  // How many of them the game may have brought about.
  get own() {
    return this.list.filter(own).length;
  }
  // What to go on with after a loss: null for no change, or a profile, and whether to keep it
  // on later visits. One profile less costs little, and another loss within two minutes would
  // have the browser refuse graphics altogether. The first time in a fortnight is for this
  // visit only.
  relief(profiles, current) {
    const last = this.list.at(-1);
    if (!last || !own(last)) return null;
    return { profile: profiles[Math.max(0, profiles.indexOf(current) - 1)], keep: this.own > 1 };
  }
  report(browser = navigator.userAgent) {
    const line = (l, i) => {
      const m = l.memory ?? {}, when = new Date(l.at).toISOString().replace('T', ' ').slice(0, 16);
      return [
        `${i + 1}. ${when} UTC, ${Math.round(l.up)} s after opening the page`,
        `${l.aircraft} · ${l.view} · ${l.profile}${l.mode === 'auto' ? ' (automatic)' : ''} · ${l.size?.join('×')}, world ${l.world?.join('×')}, scale ${l.scale}`,
        `Memory asked for: ${m.total} MB (pictures ${m.targets}, textures ${m.textures}, shapes ${m.buffers}, canvas ${m.canvas}), most ${m.peak} MB`,
        `${l.programs} shader programs, the latest new one ${((l.latest ?? 0) / 1000).toFixed(1)} s before`,
        [l.frame && `Frame ${l.frame} ms, longest ${l.longest} ms`, l.gpu && `graphics card ${l.gpu} ms`, `last picture ${Math.round(l.idle / 1000)} s before`,
          l.loading && 'the next one was being prepared', l.hidden && 'page in the background', l.awake < WAKING && 'just after a long pause'].filter(Boolean).join(', '),
        l.tiles ? `Scenery: ${l.tiles} tiles, reach ${Math.round((l.reach ?? 1) * 100)}%` : '',
        l.back ? `Back after ${l.back} s${l.refused ? ', refused by the browser meanwhile' : ''}` : 'Not back when this was written',
        l.lowered ? `Quality lowered to ${l.lowered}` : '',
      ].filter(Boolean).join('\n   ');
    };
    const cards = [...new Set(this.list.map((l) => l.card))].join(' / ');
    return ['Altitude graphics report', 'Graphics: ' + cards, 'Browser: ' + browser, ...this.list.map(line).reverse()].join('\n');
  }
}
