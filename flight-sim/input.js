import { clamp } from './navigation.js';
export const actions = {
  KeyB: 'brake',
  KeyG: 'gear',
  KeyF: 'flapsDown',
  KeyV: 'flapsUp',
  KeyR: 'reverse',
  KeyX: 'spoiler',
  KeyT: 'autothrottle',
  KeyP: 'ap',
  KeyL: 'lights',
  KeyE: 'start',
  KeyZ: 'trimDown',
  KeyH: 'guide',
  KeyC: 'camera',
  KeyM: 'map',
  KeyI: 'systems',
  KeyN: 'fms',
  KeyU: 'hud',
  KeyK: 'trimUp',
  Escape: 'pause',
  Digit1: 'cockpit',
  Digit2: 'chase',
  Digit3: 'wing',
  Digit4: 'flyby',
  Digit5: 'orbit',
};
const used = new Set([
  ...Object.keys(actions),
  'ArrowUp',
  'ArrowDown',
  'ArrowLeft',
  'ArrowRight',
  'KeyW',
  'KeyA',
  'KeyS',
  'KeyD',
  'KeyQ',
  'Space',
  'ShiftLeft',
  'ControlLeft',
  'PageUp',
  'PageDown',
  'Minus',
  'Equal',
]);
export class Input {
  constructor(game) {
    this.g = game;
    this.keys = new Set();
    this.prev = {};
    this.throttle = 0;
    this.mouse = false;
    this.pitch = 0;
    this.roll = 0;
    this.analog = { pitch: 0, roll: 0, yaw: 0 };
    this.mapping = { roll: [0, 0, 1, 0], pitch: [0, 1, 1, 0], yaw: [0, 2, 1, 0], throttle: [-1, 3, -1, 0] };
    try {
      Object.assign(this.mapping, JSON.parse(localStorage.getItem('altitudeAxes') || '{}'));
    } catch {}
    const c = game.view.canvas;
    window.addEventListener('keydown', (e) => {
      if (e.code === 'Escape' && game.modal.open && game.modal.classList.contains('live')) {
        e.preventDefault();
        game.panels.close();
        return;
      }
      if (
        e.metaKey ||
        e.altKey ||
        e.ctrlKey ||
        e.target.matches('select,input,textarea') ||
        (game.modal.open && !game.modal.classList.contains('live'))
      )
        return;
      if (!game.playing) {
        if (['ArrowLeft', 'ArrowRight'].includes(e.code)) game.choose();
        return;
      }
      if (!used.has(e.code)) return;
      e.preventDefault();
      this.keys.add(e.code);
      if (!e.repeat && actions[e.code]) game.dispatch(actions[e.code]);
    });
    window.addEventListener('keyup', (e) => this.keys.delete(e.code));
    window.addEventListener('blur', () => this.clear());
    c.addEventListener('pointerdown', (e) => {
      this.drag = [e.clientX, e.clientY, game.view.yaw, game.view.tilt, game.view.showcase, e.button];
      c.setPointerCapture(e.pointerId);
    });
    c.addEventListener('contextmenu', (e) => e.preventDefault());
    c.addEventListener('pointermove', (e) => {
      const v = game.view;
      if (!this.drag) {
        c.style.cursor = game.playing ? (v.pick(e.clientX, e.clientY) ? 'pointer' : 'grab') : 'grab';
        return;
      }
      const [x, y, yaw, tilt, a, b] = this.drag,
        dx = e.clientX - x,
        dy = e.clientY - y;
      if (!game.playing) v.showcase = a + dx * 0.008;
      else if (game.cfg.mouse && b === 0) {
        this.roll = clamp(dx / 130, -1, 1);
        this.pitch = clamp(dy / 120, -1, 1);
      } else {
        v.yaw = yaw + dx * 0.006;
        v.tilt = clamp(tilt + dy * 0.005, -1.2, 1.2);
      }
      c.style.cursor = 'grabbing';
    });
    const end = (e) => {
      if (
        this.drag &&
        e.type === 'pointerup' &&
        game.playing &&
        Math.hypot(e.clientX - this.drag[0], e.clientY - this.drag[1]) < 6
      ) {
        const a = game.view.pick(e.clientX, e.clientY);
        if (a) game.dispatch(a);
      }
      this.drag = null;
      this.pitch = this.roll = 0;
      c.style.cursor = 'grab';
    };
    c.onpointerup = end;
    c.onpointercancel = end;
    c.ondblclick = () => game.view.switchView(game.view.index);
    c.onwheel = (e) => {
      if (game.playing) game.view.zoom = clamp(game.view.zoom + e.deltaY * 0.001, 0.55, 1.45);
    };
  }
  clear() {
    this.keys.clear();
    this.pitch = this.roll = 0;
    this.drag = null;
    this.analog = { pitch: 0, roll: 0, yaw: 0 };
  }
  pauseControl() {
    const on = !!this.devices().find((p) => p.mapping === 'standard')?.buttons[9]?.pressed;
    if (on && !this.prev[9] && (!this.g.modal.open || this.g.panels.name === 'pause')) this.g.dispatch('pause');
    this.prev[9] = on;
  }
  devices() {
    return Array.from(navigator.getGamepads?.() || []).filter(Boolean);
  }
  calibrate() {
    for (const [axis, entry] of Object.entries(this.mapping)) {
      const [index, i] = entry;
      entry[3] = axis === 'throttle' ? 0 : navigator.getGamepads()[index]?.axes[i] || 0;
    }
    this.save();
  }
  save() {
    try {
      localStorage.setItem('altitudeAxes', JSON.stringify(this.mapping));
    } catch {}
  }
  read(dt) {
    const k = (code) => +this.keys.has(code),
      d = this.devices(),
      cfg = this.g.cfg;
    const axis = (name) => {
      const [idx, n, sign, zero] = this.mapping[name],
        v = d.find((p) => p.index === idx)?.axes[n];
      if (v === undefined) return 0;
      if (name === 'throttle') {
        this.throttle = (v * sign + 1) / 2;
        return 0;
      }
      const y = (v - zero) * sign;
      return Math.sign(y) * clamp((Math.abs(y) - cfg.dead) / (1 - cfg.dead), 0, 1);
    };
    axis('throttle');
    const auto = {
      pitch: k('ArrowDown') - k('ArrowUp') + this.pitch,
      roll: k('ArrowRight') - k('ArrowLeft') + this.roll,
      yaw: k('KeyD') - k('KeyA'),
    };
    for (const name in auto) {
      const dest = clamp((auto[name] + axis(name)) * cfg.sens, -1, 1);
      this.analog[name] += (dest - this.analog[name]) * (1 - Math.exp(-dt * 6));
    }
    const pad = d.find((p) => p.mapping === 'standard'),
      btn = (i) => pad?.buttons[i]?.value || 0;
    for (const [index, act] of [
      [0, 'gear'],
      [1, 'brake'],
      [2, 'flapsDown'],
      [3, 'camera'],
      [4, 'flapsUp'],
      [5, 'ap'],
    ]) {
      const active = btn(index) > 0.6;
      if (active && !this.prev[index]) this.g.dispatch(act);
      this.prev[index] = active;
    }
    this.throttle = clamp(
      this.throttle +
        (k('KeyW') + k('Equal') + k('PageUp') - k('KeyS') - k('Minus') - k('PageDown') + btn(7) - btn(6)) *
          dt *
          0.4,
      0,
      1,
    );
    return {
      ...this.analog,
      throttle: this.throttle,
      brake: Math.max(k('Space'), btn(10)),
      assist: cfg.assist,
    };
  }
}
export class Sound {
  constructor() {
    this.on = true;
  }
  unlock() {
    if (this.ctx) {
      this.ctx.resume();
      return;
    }
    if (!window.AudioContext) return;
    const c = (this.ctx = new AudioContext()),
      dest = (this.master = c.createGain());
    dest.gain.value = 0;
    dest.connect(c.destination);
    this.tones = [1, 2, 3, 5].map((v, i) => {
      const o = c.createOscillator(),
        g = c.createGain();
      o.type = i === 1 ? 'triangle' : 'sine';
      g.gain.value = 0.22 / (i + 1);
      o.connect(g);
      g.connect(dest);
      o.start();
      return o;
    });
    const b = c.createBuffer(1, c.sampleRate * 3, c.sampleRate),
      f = b.getChannelData(0);
    for (let i = 0; i < f.length; i++) f[i] = Math.random() * 2 - 1;
    const n = c.createBufferSource();
    n.buffer = b;
    n.loop = true;
    const fl = (this.filter = c.createBiquadFilter());
    fl.type = 'lowpass';
    n.connect(fl);
    fl.connect(dest);
    n.start();
  }
  update(s, jet, enabled) {
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    this.master.gain.setTargetAtTime(
      enabled && this.on ? 0.04 * s.rpm + 0.06 * Math.min(s.ias / 160, 1) : 0,
      t,
      0.14,
    );
    this.filter.frequency.setTargetAtTime(120 + s.ias * 4 + s.rpm * 1200, t, 0.15);
    this.tones.forEach((o, i) =>
      o.frequency.setTargetAtTime(
        (jet ? [49, 112, 310, 890] : [39, 78, 117, 156])[i] * (0.24 + s.rpm * 0.9),
        t,
        0.12,
      ),
    );
  }
}
