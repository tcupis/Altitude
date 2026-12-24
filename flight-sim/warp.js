// Time warp for long stretches on autopilot. Physics keeps its small fixed steps and simply
// takes more of them per frame, so the aircraft flies exactly as it would at normal speed.
//
// Normal speed returns by itself, and stays, when something needs the pilot: a warning, a
// failure, bad weather, the start of the descent or the approach. For a turn at a waypoint
// time slows down only until the aircraft is on its new course.
const KT = 0.514444;
export const RATES = [1, 2, 4, 8, 16];

// Why time cannot run faster just now, or an empty text.
export function obstacle({ s, nav, light, height, wx, staging }) {
  if (staging) return 'Wait until the scenery has loaded.';
  if (s.grounded || !s.ap) return 'Time can run faster while the autopilot flies.';
  if (s.wreck || s.crashed) return 'Time cannot run faster now.';
  if (s.warning) return 'Warning: ' + s.warning.toLowerCase().replace(/^./, (c) => c.toUpperCase()) + '.';
  if (s.windShear) return 'Windshear ahead.';
  if (height < (light ? 200 : 500)) return 'Too low for time warp.';
  if (s.approach && (nav.phase === 'LOC' || nav.phase === 'GA' || nav.togo < (light ? 7000 : 28000))) return 'The approach is flown at normal speed.';
  if (wx) {
    if (wx.turbulence > 0.5) return 'Heavy turbulence.';
    if (wx.storm > 0.5) return 'Inside a thunderstorm.';
    const angle = (s.track * Math.PI) / 180,
      ahead = [Math.sin(angle), -Math.cos(angle)],
      reach = Math.max(6000, s.groundSpeed * KT * 60);
    for (const cell of wx.cells ?? []) {
      if (!(cell.storm > 0.45) || cell.top < s.alt - 600) continue;
      const along = cell.x * ahead[0] + cell.z * ahead[1],
        across = Math.abs(cell.x * ahead[1] - cell.z * ahead[0]);
      if (along > -cell.radius && along - cell.radius < reach && across < cell.radius * 1.3) return 'Thunderstorm ahead.';
    }
  }
  return '';
}

export class Warp {
  constructor() {
    this.reset();
  }
  reset() {
    this.rate = 1; // what the pilot chose
    this.easing = 0; // seconds of flight left at normal speed around a turn
    this.last = null;
  }
  // How many seconds of flight pass in one second.
  get factor() {
    return this.easing > 0 ? 1 : this.rate;
  }
  // step: 1 faster, -1 slower, 0 round again from the fastest to normal. Returns a text if refused.
  change(step, state) {
    const at = RATES.indexOf(this.rate),
      to = step ? Math.max(0, Math.min(RATES.length - 1, at + step)) : (at + 1) % RATES.length;
    const why = RATES[to] > this.rate ? obstacle(state) : '';
    if (why) return why;
    this.rate = RATES[to];
    if (this.rate === 1) this.easing = 0;
    this.last = this.look(state);
    return '';
  }
  look({ s, nav }) {
    return {
      failures: Object.keys(s.failures).filter((k) => s.failures[k]).length,
      descending: s.apVert === 'DES' && (s.nav || s.approach),
      approach: s.approach,
      name: nav.name,
    };
  }
  // Once per frame, before the steps. dt: seconds of real time. Returns a text when time has
  // gone back to normal by itself.
  update(state, dt) {
    const { s, nav } = state;
    this.easing = Math.max(0, this.easing - dt);
    if (this.rate === 1) return '';
    const was = this.last,
      now = (this.last = this.look(state));
    const why = !s.ap
      ? 'Autopilot off'
      : now.failures > was.failures
        ? 'Something has failed'
        : now.approach && !was.approach
          ? 'Starting the approach'
          : now.descending && !was.descending
            ? 'Starting the descent'
            : obstacle(state);
    if (why) {
      this.rate = 1;
      this.easing = 0;
      return why.replace(/\.$/, '') + '. Time runs normally again.';
    }
    // Turns are flown at normal speed: from some seconds before the waypoint until level again.
    const speed = Math.max(20, s.groundSpeed * KT);
    if (state.waypoint && nav.distance < speed * 25) this.easing = Math.max(this.easing, 1);
    else if (now.name !== was.name) this.easing = Math.max(this.easing, 4);
    if (Math.abs(s.roll) > (this.easing > 0 ? 3 : 7)) this.easing = Math.max(this.easing, 1.5);
    return '';
  }
}
