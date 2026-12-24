import { PLANES } from './kinds.js';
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
  KeyJ: 'wipers',
  KeyO: 'windowHeat',
  KeyK: 'trimUp',
  Period: 'warpUp',
  Comma: 'warpDown',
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
    this.fingers = new Map(); // touches on the picture, for pinching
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
        const step = { ArrowLeft: -1, ArrowRight: 1 }[e.code],
          types = Object.keys(PLANES);
        if (step) game.choose(types[(types.indexOf(game.type) + step + types.length) % types.length]);
        return;
      }
      if (!used.has(e.code)) return;
      e.preventDefault();
      this.keys.add(e.code);
      if (!game.touch.coarse.matches) game.touch.active = false;
      if (!e.repeat && actions[e.code]) game.dispatch(actions[e.code]);
    });
    window.addEventListener('keyup', (e) => this.keys.delete(e.code));
    window.addEventListener('blur', () => this.clear());
    const hand = game.mouse;
    c.addEventListener('pointerdown', (e) => {
      if (e.pointerType === 'touch') {
        this.fingers.set(e.pointerId, [e.clientX, e.clientY]);
        if (this.fingers.size > 1) {
          // A second finger zooms. It must not turn the view or work a switch.
          hand.up({ type: 'pointercancel' });
          hand.leave();
          this.drag = null;
          this.pitch = this.roll = 0;
          this.pinch = this.fingers.size === 2 ? { span: this.span(), zoom: game.view.zoom } : null;
          return;
        }
      }
      if (hand.down(e)) {
        c.setPointerCapture(e.pointerId);
        return;
      }
      this.drag = [e.clientX, e.clientY, game.view.yaw, game.view.tilt, game.view.showcase, e.button];
      c.setPointerCapture(e.pointerId);
    });
    c.addEventListener('contextmenu', (e) => e.preventDefault());
    c.addEventListener('pointermove', (e) => {
      const v = game.view;
      if (this.fingers.has(e.pointerId)) {
        this.fingers.set(e.pointerId, [e.clientX, e.clientY]);
        if (this.pinch) {
          if (game.playing) v.zoom = clamp((this.pinch.zoom * this.pinch.span) / Math.max(20, this.span()), 0.55, 1.45);
          return;
        }
      }
      if (hand.move(e)) return;
      if (!this.drag) {
        if (e.pointerType !== 'touch') hand.hover(e.clientX, e.clientY);
        if (!hand.live) c.style.cursor = 'grab';
        return;
      }
      const [x, y, yaw, tilt, a, b] = this.drag,
        dx = e.clientX - x,
        dy = e.clientY - y;
      if (!game.playing) v.showcase = a + dx * 0.008;
      else if (game.cfg.mouse && b === 0 && e.pointerType !== 'touch') {
        this.roll = clamp(dx / 130, -1, 1);
        this.pitch = clamp(dy / 120, -1, 1);
      } else {
        v.yaw = yaw + dx * 0.006;
        v.tilt = clamp(tilt + dy * 0.005, -1.2, 1.2);
      }
      hand.leave();
      c.style.cursor = 'grabbing';
    });
    c.addEventListener('pointerleave', () => hand.leave());
    const end = (e) => {
      this.fingers.delete(e.pointerId);
      if (this.pinch) {
        if (!this.fingers.size) this.pinch = null;
        return;
      }
      if (hand.up(e)) return;
      if (
        this.drag &&
        e.type === 'pointerup' &&
        game.playing &&
        Math.hypot(e.clientX - this.drag[0], e.clientY - this.drag[1]) < 6
      ) {
        if (this.drag[5] === 0) hand.click(e.clientX, e.clientY, e.pointerType === 'touch');
      }
      this.drag = null;
      this.pitch = this.roll = 0;
      c.style.cursor = 'grab';
    };
    c.onpointerup = end;
    c.onpointercancel = end;
    // Two quick presses of a switch must not reset the view.
    c.ondblclick = (e) => hand.find(e.clientX, e.clientY) || game.view.switchView(game.view.index);
    c.onwheel = (e) => {
      if (hand.wheel(e)) return;
      if (game.playing) game.view.zoom = clamp(game.view.zoom + e.deltaY * 0.001, 0.55, 1.45);
    };
  }
  // Distance between two fingers, in pixels.
  span() {
    const [a, b] = [...this.fingers.values()];
    return Math.hypot(a[0] - b[0], a[1] - b[1]);
  }
  clear() {
    this.keys.clear();
    this.pitch = this.roll = 0;
    this.pinch = null;
    this.g.touch.clear();
    this.fingers.clear();
    this.drag = this.g.mouse.grab = null;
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
    const hands = this.g.touch.read(this.g.s);
    const auto = {
      pitch: k('ArrowDown') - k('ArrowUp') + this.pitch + hands.pitch,
      roll: k('ArrowRight') - k('ArrowLeft') + this.roll + hands.roll,
      yaw: k('KeyD') - k('KeyA') + hands.yaw,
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
    const lever =
      k('KeyW') + k('Equal') + k('PageUp') - k('KeyS') - k('Minus') - k('PageDown') + btn(7) - btn(6);
    const s = this.g.s;
    if (s.autothrottle && !s.grounded) {
      // The lever follows the autothrottle, so taking over never jumps. Moving it disconnects.
      if (Math.abs(lever) > 0.2) {
        s.autothrottle = false;
        this.g.tell('Autothrottle off');
      }
      this.throttle = s.throttle;
    }
    this.throttle = clamp(
      this.throttle +
        lever *
          dt *
          0.4,
      0,
      1,
    );
    return {
      ...this.analog,
      throttle: this.throttle,
      brake: Math.max(k('Space'), btn(10), hands.brake),
      assist: cfg.assist,
    };
  }
}
