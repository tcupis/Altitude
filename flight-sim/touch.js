// Flying without a keyboard: tilt or thumb stick, rudder, power and the control buttons
// along the bottom of the picture. The buttons and the power lever also serve the mouse.
import { icon } from './icons.js';
const $ = (id) => document.getElementById(id);
const RAD = Math.PI / 180;
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));

// Where "up" lies on the screen (right, top, out of the glass), from the angles of a
// deviceorientation event. Unlike the angles themselves it has no jumps in any grip.
export function screenUp(beta, gamma, turn = 0) {
  const x = -Math.cos(beta * RAD) * Math.sin(gamma * RAD),
    y = Math.sin(beta * RAD),
    c = Math.cos(turn * RAD),
    s = Math.sin(turn * RAD);
  return [x * c - y * s, x * s + y * c, Math.cos(beta * RAD) * Math.cos(gamma * RAD)];
}
// Grip in degrees. lean: 0 upright, 90 flat on a table. bank: right side down is positive.
export const grip = ([x, y, z]) => ({ lean: Math.atan2(z, y) / RAD, bank: -Math.asin(clamp(x, -1, 1)) / RAD });
const curve = (degrees, full) => {
  const v = clamp((Math.abs(degrees) - 2) / (full - 2), 0, 1);
  return Math.sign(degrees) * (0.6 * v + 0.4 * v * v);
};
// Stick position for a grip, compared with the one that counts as level.
// Tipping the top edge towards you raises the nose.
export function tiltStick(now, level) {
  const lean = ((level.lean - now.lean + 540) % 360) - 180;
  return { pitch: curve(lean, 24), roll: curve(now.bank - level.bank, 32) };
}

const lever = (id, name, key, extra = '') =>
  '<button data-lever="' + id + '" ' + (extra || 'data-do="' + id + '"') + '><small>' + name + '<kbd>' + key + '</kbd></small><b></b></button>';

export class TouchControls {
  constructor(game) {
    this.g = game;
    this.coarse = matchMedia('(pointer: coarse)');
    this.level = { lean: null, bank: 0 };
    this.clear();
    this.active = this.coarse.matches;
    window.addEventListener('pointerdown', (e) => {
      if (e.pointerType === 'touch') this.active = true;
      else if (!this.coarse.matches) this.active = false;
    }, true);
    this.onTilt = (e) => {
      if (e.beta == null || e.gamma == null) return;
      const turn = screen.orientation?.angle ?? window.orientation ?? 0;
      // Turning the screen round changes the grip, so the level one is taken again.
      if (turn !== this.turn) this.level.lean = null;
      this.turn = turn;
      this.now = grip(screenUp(e.beta, e.gamma, turn));
    };
    const { cfg } = game,
      hold = (el, move, end) => {
        el.onpointerdown = (e) => {
          if (e.button) return;
          e.preventDefault();
          el.setPointerCapture(e.pointerId);
          el.held = e.pointerId;
          move(e, el.getBoundingClientRect(), true);
        };
        el.onpointermove = (e) => el.held === e.pointerId && move(e, el.getBoundingClientRect(), false);
        el.onpointerup = el.onpointercancel = el.onlostpointercapture = (e) => {
          if (el.held !== e.pointerId) return;
          el.held = null;
          end?.();
        };
      };
    hold($('stick'), (e, r, first) => {
      if (this.tilting) {
        if (first) this.recentre();
        return;
      }
      const reach = r.width * 0.36;
      const x = (e.clientX - r.x - r.width / 2) / reach,
        y = (e.clientY - r.y - r.height / 2) / reach;
      const far = Math.max(1, Math.hypot(x, y));
      this.roll = x / far;
      this.pitch = (y / far) * (cfg.invert ? -1 : 1);
      this.knob(x / far, y / far);
    }, () => {
      this.pitch = this.roll = 0;
      this.knob(0, 0);
    });
    hold($('rudder'), (e, r) => {
      this.yaw = clamp((e.clientX - r.x - r.width / 2) / (r.width * 0.4), -1, 1);
      $('rudder').style.setProperty('--x', this.yaw);
    }, () => {
      this.yaw = 0;
      $('rudder').style.setProperty('--x', 0);
    });
    hold($('power'), (e, r) => {
      const v = r.height > r.width ? (r.bottom - e.clientY) / r.height : (e.clientX - r.x) / r.width;
      game.mouse.throttle((v - 0.06) / 0.88);
      this.update();
    });
    $('levers').addEventListener('pointerdown', (e) => {
      const b = e.target.closest('[data-hold]');
      if (!b) return;
      e.preventDefault();
      b.setPointerCapture(e.pointerId);
      this.brake = 1;
      const off = () => (this.brake = 0);
      b.addEventListener('pointerup', off, { once: true });
      b.addEventListener('pointercancel', off, { once: true });
    });
    // A long press must not open the browser's menu over the flight.
    $('play').addEventListener('contextmenu', (e) => e.preventDefault());
    document.addEventListener('visibilitychange', () => !document.hidden && game.playing && this.stayAwake());
  }
  get active() {
    return this.on;
  }
  set active(on) {
    if (on === this.on) return;
    this.on = on;
    document.body.classList.toggle('touch', on);
  }
  // Tilt is used once the sensor has really answered. Until then there is the stick.
  get tilting() {
    return this.on && this.coarse.matches && this.g.cfg.steer === 'tilt' && Boolean(this.now);
  }
  clear() {
    this.pitch = this.roll = this.yaw = this.brake = 0;
  }
  knob(x, y) {
    $('knob').style.transform = `translate(${x * 130}%,${y * 130}%)`;
  }
  recentre() {
    if (!this.now) return;
    this.level = { ...this.now };
    this.g.tell('This grip is now level');
  }
  // Called from the tap that starts a flight, because iPhones only ask for motion access then.
  async begin() {
    this.level = { lean: null, bank: 0 };
    if (!this.on || !this.coarse.matches) return;
    let allowed = true;
    if (this.g.cfg.steer === 'tilt') {
      const Sensor = window.DeviceOrientationEvent;
      const asked = Sensor?.requestPermission?.().catch(() => 'denied');
      this.fill();
      // Browsers word the answer differently, so listen in any case: refused means silence.
      window.addEventListener('deviceorientation', this.onTilt);
      allowed = (await asked) !== 'denied';
      clearTimeout(this.check);
      this.check = setTimeout(() => {
        if (this.now || !this.g.playing || this.g.cfg.steer !== 'tilt') return;
        this.g.tell(allowed ? 'No motion sensor found. Steer with the stick.' : 'Motion access is off. Steer with the stick.');
      }, 2500);
    } else this.fill();
    this.ready();
  }
  async fill() {
    try {
      if (!document.fullscreenElement) await document.documentElement.requestFullscreen?.({ navigationUI: 'hide' });
    } catch {
      // The flight works in a window too.
    }
    if (!this.g.paused) this.ready();
  }
  // Flying again: banking the phone must not turn the picture round, and the grip may have changed.
  ready() {
    this.level.lean = null;
    if (!this.on || !this.coarse.matches || !this.g.playing) return;
    this.stayAwake();
    if (this.g.cfg.steer === 'tilt') screen.orientation?.lock?.(screen.orientation.type).catch(() => {});
  }
  // Paused: the phone may be turned.
  rest() {
    try {
      screen.orientation?.unlock?.();
    } catch {
      // Not locked.
    }
  }
  async stayAwake() {
    if (!this.on || (this.lamp && !this.lamp.released)) return;
    try {
      this.lamp = await navigator.wakeLock?.request('screen');
    } catch {
      // Low battery, for one.
    }
  }
  // Stick, rudder and brake for this frame.
  read(s) {
    const { g } = this,
      out = { pitch: this.pitch, roll: this.roll, yaw: this.yaw, brake: this.brake };
    if (!this.on) return { ...out, pitch: 0, roll: 0, yaw: 0 };
    if (this.tilting) {
      // A tilted phone must not take the controls from the autopilot or Assist taxi.
      if (s.ap || (g.gate && g.taxi?.auto)) this.level.lean = null;
      else {
        this.level.lean ??= this.now.lean;
        const stick = tiltStick(this.now, this.level);
        out.pitch = stick.pitch * (g.cfg.invert ? -1 : 1);
        out.roll = stick.roll;
      }
      this.knob(out.roll, out.pitch * (g.cfg.invert ? -1 : 1));
    }
    // On the ground the same movement steers the nosewheel.
    if (s.grounded) out.yaw = clamp(out.yaw + out.roll * 0.8, -1, 1);
    return out;
  }
  // The buttons along the bottom. Only values that changed touch the page.
  update() {
    const { g } = this,
      { s, jet, airliner, fighter } = g;
    if (this.built !== g.type) {
      this.built = g.type;
      $('levers').innerHTML =
        '<button data-lever="ready" data-do="ready"><small>Engines</small><b></b></button>' +
        lever('hold', 'Wheel brake', 'Space', 'data-hold="brake"') +
        lever('brake', 'Parking brake', 'B') +
        (fighter ? '' : '<div data-lever="flaps"><button data-do="flapsUp" aria-label="Retract flaps" title="Retract flaps (V)">' + icon('minus') + '</button><span><small>Flaps</small><b></b></span><button data-do="flapsDown" aria-label="Extend flaps" title="Extend flaps (F)">' + icon('plus') + '</button></div>') +
        (jet ? lever('gear', 'Landing gear', 'G') + lever('spoiler', 'Speedbrake', 'X') : '') + (airliner ? lever('reverse', 'Reverse', 'R') : '') +
        lever('ap', 'Autopilot', 'P') + lever('warp', 'Time', '.');
      this.levers = Object.fromEntries([...$('levers').children].map((el) => [el.dataset.lever, { el, text: el.querySelector('b') }]));
    }
    const running = s.engineRunning.every(Boolean);
    const set = (id, show, text, on) => {
      const l = this.levers[id];
      if (!l) return;
      if (l.el.hidden === Boolean(show)) l.el.hidden = !show;
      if (l.text.textContent !== text) l.text.textContent = text;
      if (id !== 'flaps' && l.on !== on) l.el.setAttribute('aria-pressed', Boolean((l.on = on)));
    };
    const deg = (v) => Math.round(v) + '°';
    set('ready', s.grounded && !running, s.engineStarting.some(Boolean) ? 'Starting' : 'Auto start', false);
    set('hold', s.grounded && running, 'Hold', this.brake > 0);
    set('brake', s.grounded, s.brake ? 'On' : 'Off', s.brake);
    set('flaps', true, Math.abs(s.flaps - s.flapTarget) > 0.5 ? deg(s.flaps) + ' → ' + deg(s.flapTarget) : deg(s.flaps));
    set('gear', !s.grounded, s.gear > 0.99 ? 'Down' : s.gear < 0.01 ? 'Up' : 'Moving', s.gearTarget > 0.5);
    set('spoiler', !s.grounded || s.groundSpeed > 15, s.spoiler ? 'Out' : 'In', s.spoiler);
    set('reverse', s.grounded && s.groundSpeed > 15, s.reverse ? 'On' : 'Off', s.reverse);
    set('ap', !s.grounded, s.ap ? s.mode : 'Off', s.ap);
    set('warp', !s.grounded && s.ap, g.warp.rate + '×' + (g.warp.easing > 0 ? ' after turn' : ''), g.warp.rate > 1);
    const power = Math.round(g.input.throttle * 100);
    if (power !== this.power) {
      this.power = power;
      $('power').style.setProperty('--f', power / 100);
      $('power').setAttribute('aria-valuenow', power);
      $('power').querySelector('b').textContent = power + '%';
    }
    const steer = this.tilting ? (s.ap ? 'Autopilot flying' : 'Tap to level') : '';
    if ($('stickText').textContent !== steer) $('stickText').textContent = steer;
    $('stick').classList.toggle('tilt', this.tilting);
  }
}
