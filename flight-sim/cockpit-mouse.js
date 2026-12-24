import { PLANES } from './kinds.js';
import * as T from 'three';
import { clamp, wrap } from './guidance.js';

// The mouse in the cockpit. Finds the control under the pointer, with some slack for
// small ones, says what it is and does, and turns dials, moves levers and flies the stick.
// It also points at the control that the flight guide is asking for.
//
// A control is any mesh whose userData has
//   action  what a click dispatches
//   dial    a value turned by scrolling or dragging (see DIALS)
//   lever   something dragged: throttle, flaps, gear, spoiler, trim or stick
//   inert   a knob with nothing behind it in the simulator, named but not usable
const onOff = (key) => (s) => (s[key] ? 'On' : 'Off');
const engine = (i) => (s) => (s.engineRunning?.[i] ? 'Running' : s.engineStarting?.[i] ? 'Starting' : 'Off');
const flaps = (s) => Math.round(s.flapTarget || 0) + '°';
const trim = (s) => (Math.abs(s.trim) < 0.005 ? 'Neutral' : Math.abs(Math.round(s.trim * 100)) + '% nose ' + (s.trim > 0 ? 'up' : 'down'));
// Action: [name, state]
export const CONTROLS = {
  battery: ['Battery', onOff('battery')],
  alternator: ['Alternator', onOff('alternator')],
  avionics: ['Avionics', onOff('avionics')],
  lights: ['Navigation lights', onOff('lights')],
  cabinLights: ['Cabin lights', onOff('cabinLights')],
  landingLights: ['Landing lights', onOff('landingLights')],
  strobes: ['Strobe lights', onOff('strobes')],
  beacon: ['Beacon', onOff('beacon')],
  logoLights: ['Logo lights', onOff('logoLights')],
  wingLights: ['Wing lights', onOff('wingLights')],
  seatBelts: ['Seat belt signs', onOff('seatBelts')],
  windowHeat: ['Windscreen defroster', onOff('windowHeat')],
  antiIce: ['Anti-ice', onOff('antiIce')],
  apu: ['APU', (s) => (!s.apu ? 'Off' : s.apuRpm > 0.85 ? 'Available' : 'Starting')],
  hyd: ['Hydraulic pumps', onOff('hyd')],
  greenPump: ['Green electric pump', onOff('greenPump')],
  yellowPump: ['Yellow electric pump', onOff('yellowPump')],
  pump: ['Fuel pump', onOff('pump')],
  crossfeed: ['Crossfeed', (s) => (s.crossfeed ? 'Open' : 'Closed')],
  transferLeft: ['Fuel transfer left', onOff('transferLeft')],
  transferRight: ['Fuel transfer right', onOff('transferRight')],
  bleed: ['Bleed air', onOff('bleed')],
  fuel: ['Fuel shut-off valve', (s) => (s.fuelOn ? 'Open' : 'Shut')],
  tank: ['Fuel selector', (s) => ({ BOTH: 'Both tanks', LEFT: 'Left tank', RIGHT: 'Right tank' })[s.tank || 'BOTH']],
  mixture: ['Mixture', (s) => (s.mixture > 0 ? 'Rich' : 'Cut off')],
  brake: ['Parking brake', (s) => (s.brake ? 'Set' : 'Released')],
  start: ['Engine start', (s) => (s.engineRunning.every(Boolean) ? 'Running' : s.engineStarting.some(Boolean) ? 'Starting' : 'Off')],
  start1: ['Engine 1 master', engine(0)],
  start2: ['Engine 2 master', engine(1)],
  start3: ['Engine 3 master', engine(2)],
  start4: ['Engine 4 master', engine(3)],
  gear: ['Landing gear', (s) => (s.gearTarget > 0.5 ? 'Down' : 'Up')],
  autobrake: ['Autobrake', onOff('autobrake')],
  flapsUp: ['Flaps up one step', flaps],
  flapsDown: ['Flaps down one step', flaps],
  trimUp: ['Pitch trim, nose up', trim],
  trimDown: ['Pitch trim, nose down', trim],
  spoiler: ['Speedbrake', (s) => (s.spoiler ? 'Extended' : 'Retracted')],
  reverse: ['Reverse thrust', onOff('reverse')],
  wipers: ['Wipers', (s) => ['Automatic', 'Off', 'Slow', 'Fast'][s.wipers || 0]],
  panelLights: ['Panel lighting', (s) => ['Off', 'Dim', 'Medium', 'Bright'][s.panelLights ?? 2]],
  ap: ['Autopilot', onOff('ap')],
  autothrottle: ['Autothrust', onOff('autothrottle')],
  nav: ['Follow the route', onOff('nav')],
  hdgHold: ['Hold heading', onOff('hdgHold')],
  approach: ['Approach', onOff('approach')],
  altHold: ['Hold this altitude', onOff('altHold')],
  managed: ['Managed speed', onOff('speedManaged')],
  fms: ['Flight computer', () => 'Opens the flight plan'],
  systems: ['Systems', () => 'Opens the systems page'],
  map: ['Map', () => 'Opens the map'],
  full: ['Take-off thrust'],
  idle: ['Idle thrust'],
};
const pad = (v) => String(Math.round(v) % 360).padStart(3, '0') + '°';
const RANGES = [10, 20, 40, 80];
// [name, text, one step, fast step, turn(value, amount, type)]
const DIALS = {
  targetSpeed: ['Autopilot speed', (v) => Math.round(v) + ' kt', 1, 5, (v, d, type) => clamp(Math.round(v + d), 35, PLANES[type].top)],
  targetHdg: ['Autopilot heading', pad, 1, 10, (v, d) => wrap(Math.round(v + d))],
  targetAlt: ['Autopilot altitude', (v) => Math.round(v).toLocaleString('en-US') + ' ft', 100, 1000, (v, d, type) => clamp(Math.round((v + d) / 100) * 100, 0, PLANES[type].ceiling)],
  radarRange: ['Map range', (v) => v + ' NM', 1, 1, (v, d) => RANGES[clamp(RANGES.indexOf(v) + Math.sign(d), 0, RANGES.length - 1)] ?? 40],
};
const LEVERS = {
  throttle: ['Throttle', (s, g) => Math.round(g.input.throttle * 100) + '%', 'Drag up or down, or scroll'],
  flaps: ['Flap lever', flaps, 'Click, drag or scroll'],
  gear: ['Landing gear', CONTROLS.gear[1], 'Click or drag'],
  spoiler: ['Speedbrake', CONTROLS.spoiler[1], 'Click or drag'],
  trim: ['Pitch trim', trim, 'Hold, or scroll'],
  stick: ['', null, 'Drag to fly'],
};
const SLACK = 13; // pixels around a small control that still count as a hit
const html = (t) => String(t).replace(/[<&]/g, (c) => ({ '<': '&lt;', '&': '&amp;' })[c]);

export class CockpitMouse {
  constructor(game) {
    this.g = game;
    this.tip = document.getElementById('tip');
    this.mark = document.getElementById('mark');
    this.mark.querySelector('button').onclick = () => this.show();
    this.ray = new T.Raycaster();
    this.point = new T.Vector2();
    this.p = new T.Vector3();
    this.corner = new T.Vector3();
    this.at = null; // pointer position while it is over the picture
    this.grab = null;
    this.over = null;
    this.look = null;
    this.wait = 0;
  }
  get live() {
    return this.g.playing && this.g.view.index === 1;
  }
  // Every control in the present cockpit.
  list() {
    const { cockpit, fitted } = this.g.view.active,
      key = fitted || cockpit;
    if (this.key === key) return this.all;
    this.key = key;
    this.all = [];
    this.goal = this.over = null;
    const add = (o) => {
      if (!o.geometry) return;
      o.geometry.boundingBox || o.geometry.computeBoundingBox();
      this.all.push(o);
    };
    if (fitted?.targets) fitted.targets.forEach(add);
    else cockpit.traverse((o) => (o.userData.action || o.userData.dial || o.userData.lever || o.userData.inert) && add(o));
    this.sticks = this.all.filter((o) => o.userData.lever === 'stick');
    this.parts = this.all.filter((o) => o.userData.lever !== 'stick');
    return this.all;
  }
  // Where a control is on the screen, in pixels, or null when behind the pilot.
  rect(o) {
    const { min, max } = o.geometry.boundingBox,
      c = this.corner,
      cam = this.g.view.deckCam,
      r = { x0: Infinity, y0: Infinity, x1: -Infinity, y1: -Infinity };
    for (let i = 0; i < 8; i++) {
      c.set(i & 1 ? max.x : min.x, i & 2 ? max.y : min.y, i & 4 ? max.z : min.z).applyMatrix4(o.matrixWorld).applyMatrix4(cam.matrixWorldInverse);
      if (c.z > -0.02) return null;
      c.applyMatrix4(cam.projectionMatrix);
      const x = ((c.x + 1) / 2) * innerWidth,
        y = ((1 - c.y) / 2) * innerHeight;
      r.x0 = Math.min(r.x0, x);
      r.x1 = Math.max(r.x1, x);
      r.y0 = Math.min(r.y0, y);
      r.y1 = Math.max(r.y1, y);
    }
    return r;
  }
  middle(o, out = this.p) {
    return o.geometry.boundingBox.getCenter(out).applyMatrix4(o.matrixWorld);
  }
  find(x, y, slack = SLACK) {
    if (!this.live) return null;
    this.list();
    const cam = this.g.view.deckCam;
    this.point.set((x / innerWidth) * 2 - 1, 1 - (y / innerHeight) * 2);
    this.ray.setFromCamera(this.point, cam);
    // What the guide marks wins over anything in front of it.
    const asked = this.goal && this.rect(this.goal);
    if (asked && x > asked.x0 - 6 && x < asked.x1 + 6 && y > asked.y0 - 6 && y < asked.y1 + 6) return this.goal;
    const hits = this.ray.intersectObjects(this.parts, false);
    let best = null,
      least = Infinity;
    // Click areas overlap. Of those at the same depth, take the one aimed at best.
    for (const { object, distance } of hits) {
      if (distance > hits[0].distance + 0.15) break;
      const r = this.rect(object),
        off = r ? Math.hypot((r.x0 + r.x1) / 2 - x, (r.y0 + r.y1) / 2 - y) : 1e6;
      if (off < least - 0.5) {
        least = off;
        best = object;
      }
    }
    if (best) return best;
    least = slack;
    for (const o of this.parts) {
      const r = o.userData.inert ? null : this.rect(o);
      if (!r) continue;
      const d = Math.hypot(Math.max(r.x0 - x, 0, x - r.x1), Math.max(r.y0 - y, 0, y - r.y1));
      // Inside several boxes' corners: take the one with the nearest middle.
      const score = d + Math.hypot((r.x0 + r.x1) / 2 - x, (r.y0 + r.y1) / 2 - y) * 0.02;
      if (d < slack && score < least) {
        least = score;
        best = o;
      }
    }
    return best || this.ray.intersectObjects(this.sticks, false)[0]?.object || null;
  }
  // Name, state and what to do, for the tip.
  about(o) {
    const { action, dial, lever } = o.userData,
      { g } = this,
      s = g.s,
      info = CONTROLS[action],
      use = action && lever !== 'flaps' && lever !== 'trim';
    if (o.userData.inert) return [o.name, null, 'Not simulated'];
    if (dial) {
      const d = DIALS[dial];
      return [o.name || d[0], d[1](this.value(dial)), 'Scroll or drag' + (use ? '. Click: ' + info[0].toLowerCase() : '')];
    }
    if (lever) {
      const l = LEVERS[lever];
      return [o.name || info?.[0] || l[0], l[1]?.(s, g), l[2]];
    }
    return [o.name || info?.[0], info?.[1]?.(s), 'Click'];
  }
  value(dial) {
    return dial === 'radarRange' ? this.g.cfg.radarRange : this.g.s[dial];
  }
  // Turn a dial by whole steps. Spinning quickly takes bigger steps.
  turn(dial, steps, coarse) {
    const { g } = this,
      [, , small, big, next] = DIALS[dial],
      now = performance.now();
    const quick = now - (this.turned || 0) < 45;
    this.turned = now;
    const v = next(this.value(dial), steps * (coarse || quick ? big : small), g.type);
    if (v === this.value(dial)) return;
    if (dial === 'radarRange') g.cfg.radarRange = v;
    else g.flight.select(dial, v);
    g.panels.syncTargets();
    g.sound.click();
  }
  throttle(v) {
    const { g } = this;
    if (g.s.autothrottle && !g.s.grounded) {
      g.s.autothrottle = false;
      g.tell('Autothrottle off');
    }
    g.input.throttle = clamp(v, 0, 1);
  }
  press(action) {
    this.g.sound.click();
    this.g.dispatch(action);
  }
  hover(x, y) {
    this.at = [x, y];
    this.stale = true;
  }
  leave() {
    this.at = null;
    this.stale = true;
  }
  /** True when the press takes hold of something, so the view must not turn. */
  down(e) {
    this.look = null;
    if (!this.live || e.button !== 0) return false;
    const o = this.find(e.clientX, e.clientY, e.pointerType === 'touch' ? 24 : SLACK);
    if (!o) return false;
    const { lever, dial, action } = o.userData,
      { g } = this;
    // Reaching for the stick while the autopilot flies would disconnect it.
    if (lever === 'stick' && g.s.ap) return false;
    if (!lever && !dial) return false;
    this.grab = { o, lever, dial, action, x: e.clientX, y: e.clientY, from: e.clientY, travel: 0, throttle: g.input.throttle, held: 0 };
    if (lever === 'trim') this.press(action);
    this.over = o;
    return true;
  }
  move(e) {
    const h = this.grab;
    if (!h) return false;
    const { g } = this,
      dx = e.clientX - h.x,
      dy = e.clientY - h.y;
    this.at = [e.clientX, e.clientY];
    h.moved ||= Math.hypot(dx, dy) > 5;
    if (h.lever === 'stick') {
      g.input.roll = clamp(dx / 130, -1, 1);
      g.input.pitch = clamp(dy / 120, -1, 1);
    } else if (!h.moved) return true;
    else if (h.lever === 'throttle') this.throttle(h.throttle - dy / 260);
    else if (h.dial) {
      const steps = Math.trunc((dx - dy) / (h.dial === 'radarRange' ? 30 : 7)) - h.travel;
      if (steps) {
        h.travel += steps;
        this.turn(h.dial, steps, e.shiftKey);
      }
    } else if (h.lever === 'flaps') {
      const steps = Math.trunc(dy / 38) - h.travel;
      if (steps) {
        h.travel += steps;
        this.press(steps > 0 ? 'flapsDown' : 'flapsUp');
      }
    } else if (Math.abs(dy) > 22 && (h.lever === 'gear' || h.lever === 'spoiler')) {
      const down = dy > 0,
        is = h.lever === 'gear' ? g.s.gearTarget > 0.5 : Boolean(g.s.spoiler);
      if (down !== is) this.press(h.lever);
      h.y = e.clientY;
    }
    return true;
  }
  up(e) {
    const h = this.grab;
    if (!h) return false;
    this.grab = null;
    this.g.input.pitch = this.g.input.roll = 0;
    if (e.type === 'pointerup' && !h.moved && h.lever !== 'trim' && h.lever !== 'stick') {
      if (h.action) this.press(h.action);
      // A click on the thrust levers does what the guide is asking of them.
      else if (h.lever === 'throttle' && ['full', 'idle'].includes(this.g.s.guideAction)) this.press(this.g.s.guideAction);
    }
    return true;
  }
  /** A click that did not move the view. */
  click(x, y, touch) {
    const o = this.find(x, y, touch ? 24 : SLACK);
    if (!o?.userData.action) return false;
    this.press(o.userData.action);
    this.stale = true;
    return true;
  }
  wheel(e) {
    this.look = null;
    const o = this.find(e.clientX, e.clientY);
    if (!o) return false;
    const { dial, lever } = o.userData;
    if ((!dial && !lever) || lever === 'stick') return false;
    // Trackpads send many small movements, mice one large one.
    this.roll = (Math.sign(this.roll || 0) === Math.sign(e.deltaY) ? this.roll : 0) + (e.deltaMode ? e.deltaY * 33 : e.deltaY);
    const steps = Math.trunc(this.roll / (dial ? 45 : 70));
    if (!steps) return true;
    this.roll = 0;
    const up = -Math.sign(steps);
    if (dial) this.turn(dial, up, e.shiftKey);
    else if (lever === 'throttle') this.throttle(this.g.input.throttle + up * 0.05);
    else if (lever === 'flaps') this.press(up > 0 ? 'flapsUp' : 'flapsDown');
    else if (lever === 'trim') this.press(up > 0 ? 'trimDown' : 'trimUp');
    else if ((up < 0) !== (lever === 'gear' ? this.g.s.gearTarget > 0.5 : Boolean(this.g.s.spoiler))) this.press(lever);
    this.stale = true;
    return true;
  }

  // ---- Flight guide ------------------------------------------------------------
  // The control for a guide action: the largest part of the first one found.
  target(action) {
    if (!action) return null;
    this.list();
    const lever = { full: 'throttle', idle: 'throttle' }[action];
    const all = this.parts.filter((o) => (lever ? o.userData.lever === lever : o.userData.action === action));
    if (!all.length) return null;
    const first = this.middle(all[0], new T.Vector3()),
      size = (o) => {
        const { min, max } = o.geometry.boundingBox;
        return min.distanceTo(max);
      };
    return all.filter((o) => this.middle(o).distanceTo(first) < 0.05).reduce((a, b) => (size(b) > size(a) ? b : a));
  }
  has(action) {
    return Boolean(this.target(action));
  }
  // Turn the head towards the control.
  show(o = this.goal) {
    const v = this.g.view;
    if (!o) return;
    const p = this.middle(o),
      far = p.length(),
      box = o.geometry.boundingBox,
      angle = (2 * Math.atan(box.min.distanceTo(box.max) / 2 / far) * 180) / Math.PI;
    const zoom = clamp(angle / 6, 0.6, 1);
    // A little to the right of the middle, clear of the guide card.
    this.look = { yaw: Math.atan2(p.x, -p.z) - 0.09 * zoom, tilt: clamp(Math.atan2(p.y, Math.hypot(p.x, p.z)), -1.2, 1.2), zoom };
    this.led = true;
    v.yaw = Math.atan2(Math.sin(v.yaw), Math.cos(v.yaw));
  }
  // Asked for by name: go to the cockpit and look at it now.
  showMe() {
    if (this.g.view.index !== 1) this.g.view.switchView(1);
    this.step = null;
    this.force = true;
  }
  ahead() {
    this.look = { yaw: 0, tilt: this.g.pick(-0.22, -0.2, -0.16), zoom: 1 };
    this.led = false;
  }
  guide(dt) {
    const { g, mark } = this,
      s = g.s,
      v = g.view,
      action = this.live && g.guide ? s.guideAction : null;
    const step = this.live ? (g.guide ? action || 'none' : 'off') : null;
    if (step !== this.step || (step && this.key !== (v.active.fitted || v.active.cockpit))) {
      this.step = step;
      this.goal = action ? this.target(action) : null;
      if (this.goal && this.force) this.show();
      else if (step && s.grounded && s.groundSpeed < 3 && !this.grab) {
        // Lead the eyes to it while parked. Never take them off the runway.
        if (this.goal && action !== 'full') this.show();
        else if (this.led && action) this.ahead();
      } else if (this.led && step) this.ahead();
      if (step) this.force = false;
    }
    const r = this.goal ? this.rect(this.goal) : null,
      inside = r && r.x1 > 30 && r.x0 < innerWidth - 30 && r.y1 > 84 && r.y0 < innerHeight - 70;
    mark.hidden = !this.goal;
    if (!this.goal) return;
    const word = { full: 'Drag up: full power', idle: 'Drag down: idle' }[action] || (g.touch.active ? 'Tap: ' : 'Click: ') + (this.goal.name || CONTROLS[action]?.[0] || '');
    if (mark.dataset.text !== word) {
      mark.dataset.text = word;
      mark.querySelector('span').textContent = word;
    }
    mark.classList.toggle('away', !inside);
    if (inside) {
      const w = Math.max(34, r.x1 - r.x0 + 14),
        h = Math.max(34, r.y1 - r.y0 + 14),
        x = (r.x0 + r.x1) / 2,
        y = (r.y0 + r.y1) / 2;
      // Keep the label on the screen when the control is near its edge.
      const half = mark.querySelector('button').offsetWidth / 2 + 8,
        shift = clamp(x, half, Math.max(half, innerWidth - half)) - x;
      mark.style.cssText = `left:${x - w / 2}px;top:${y - h / 2}px;width:${w}px;height:${h}px;--shift:${shift}px`;
      mark.classList.toggle('below', y - h / 2 < 130);
    } else {
      // Point from the middle of the picture towards it.
      const p = this.middle(this.goal).applyMatrix4(v.deckCam.matrixWorldInverse),
        a = Math.atan2(-p.y, p.x),
        x = innerWidth / 2 + Math.cos(a) * innerWidth * 0.3,
        y = innerHeight / 2 + Math.sin(a) * innerHeight * 0.27;
      mark.style.cssText = `left:${x}px;top:${y}px;--turn:${a}rad`;
    }
  }
  frame(dt) {
    const { g, tip } = this,
      v = g.view;
    if (!this.live) this.grab = null;
    const h = this.grab;
    if (h?.lever === 'trim' && (h.held += dt) > 0.45) {
      h.held -= 0.12;
      this.press(h.action);
    }
    if (this.look && this.live) {
      const k = 1 - Math.exp(-dt * 4.5);
      let left = 0;
      for (const key of ['yaw', 'tilt', 'zoom']) {
        const d = this.look[key] - v[key];
        v[key] += d * k;
        left += Math.abs(d);
      }
      if (left < 0.004) this.look = null;
      this.stale = true;
    } else this.look = null;
    this.guide(dt);
    // The picture moves under a still pointer too, so look again a few times a second.
    if ((this.wait -= dt) > 0 && !this.stale) return;
    this.wait = 0.2;
    this.stale = false;
    const o = !this.at || !this.live ? null : h ? h.o : this.find(...this.at);
    this.over = o;
    if (this.live) g.view.canvas.style.cursor = h ? 'grabbing' : !o || o.userData.inert ? 'grab' : o.userData.lever === 'stick' ? 'move' : o.userData.dial ? 'ns-resize' : 'pointer';
    tip.hidden = !o;
    // See through a yoke that hides what the pointer or the guide is on.
    const yokes = v.active.fitted?.yokes;
    if (yokes && this.live) {
      const hides = (t) => {
        if (!t || t.userData.lever === 'stick') return false;
        const p = this.middle(t),
          far = p.length();
        this.ray.set(new T.Vector3(), p.normalize());
        const hit = this.ray.intersectObjects(this.sticks, false)[0];
        return Boolean(hit) && hit.distance < far;
      };
      yokes.clear = hides(o) || hides(this.goal);
    }
    if (!o) return;
    const [name, state, how] = this.about(o),
      text = '<b>' + html(name) + '</b>' + (state ? '<em>' + html(state) + '</em>' : '') + '<small>' + html(how) + '</small>';
    if (text !== this.tipText) tip.innerHTML = this.tipText = text;
    const [x, y] = this.at;
    tip.style.transform = `translate(${Math.min(x + 18, innerWidth - tip.offsetWidth - 10)}px,${y + 26 + tip.offsetHeight > innerHeight ? y - tip.offsetHeight - 14 : y + 22}px)`;
  }
}
