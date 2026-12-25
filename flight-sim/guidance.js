// Autopilot guidance: where to fly. physics.js holds the control laws that fly it.
// Runway ends are { id, lat, lon, course, length, elev } with elev in metres MSL.
import { by } from './kinds.js';

export const DEG = Math.PI / 180,
  R = 6371000,
  NM = 1852;
const FT = 0.3048,
  KT = 0.514444,
  G = 9.80665;
export const clamp = (a, min, max) => Math.max(min, Math.min(max, a));
export const wrap = (a) => ((a % 360) + 360) % 360;
export const angle = (a) => wrap(a + 180) - 180;
export function leg(s, t) {
  const d = (t.lon - s.lon) * DEG,
    a = s.lat * DEG,
    b = t.lat * DEG;
  const x = Math.cos(b) * Math.sin(d),
    y = Math.cos(a) * Math.sin(b) - Math.sin(a) * Math.cos(b) * Math.cos(d);
  return {
    heading: wrap(Math.atan2(x, y) / DEG),
    distance:
      R * Math.atan2(Math.hypot(x, y), Math.sin(a) * Math.sin(b) + Math.cos(a) * Math.cos(b) * Math.cos(d)),
  };
}
export function offset(p, heading, m) {
  const d = m / R,
    h = heading * DEG,
    l = p.lat * DEG;
  const a = Math.asin(Math.sin(l) * Math.cos(d) + Math.cos(l) * Math.sin(d) * Math.cos(h));
  return {
    lat: a / DEG,
    lon: angle(
      p.lon +
        Math.atan2(Math.sin(h) * Math.sin(d) * Math.cos(l), Math.cos(d) - Math.sin(l) * Math.sin(a)) / DEG,
    ),
  };
}

const SLOPE = Math.tan(3 * DEG);
const PROFILE = {
  a380: {
    cg: 9.5,
    big: true, // needs room: wider safety margins
    minFinal: 14000, // shortest final to turn on to, metres
    capture: 4500,
    minRadius: 3600,
    look: 17, // localiser look-ahead, seconds
    goAround: 750,
    auto: 60000, // NAV starts the approach this far from the destination
    maxSlope: Math.tan(5.2 * DEG),
    finals: [14000, 10000, 7500, 5500], // lengths of clear final to look for, longest first
    aim: 300,
    // [track miles to run in metres, flaps, gear, speed or null for approach speed]
    config: [
      [11000, 30, 1, null],
      [14500, 20, 1, 165],
      [21000, 15, 0, 185],
      [32000, 8, 0, 210],
    ],
  },
  c172: {
    cg: 1.35,
    minFinal: 4200,
    capture: 1300,
    minRadius: 700,
    look: 11,
    goAround: 300,
    auto: 15000,
    maxSlope: Math.tan(6.8 * DEG),
    finals: [6000, 4000, 2800, 2000],
    aim: 110,
    config: [
      [2600, 30, 1, null],
      [4200, 20, 1, 75],
      [6500, 10, 1, 85],
    ],
  },
  f16: {
    cg: 2,
    big: true,
    minFinal: 9500,
    capture: 3400,
    minRadius: 2700,
    look: 14,
    goAround: 550,
    auto: 50000,
    maxSlope: Math.tan(6 * DEG),
    finals: [10000, 7500, 5500, 4000],
    aim: 230,
    config: [
      [8000, 20, 1, null],
      [12000, 20, 1, 175],
      [20000, 0, 0, 220],
      [34000, 0, 0, 260],
    ],
  },
};

// Find an approach angle that clears the ground. heightAt(d) is the terrain d metres
// before the runway. Sets slope, clear (length of final that is clear) and steep.
export function clearApproach(end, guidance, heightAt) {
  const { finals, maxSlope } = guidance.p,
    aim = guidance.aim(end),
    jet = guidance.p.big;
  const need = (length) => {
    let slope = SLOPE;
    for (let d = 450; d <= length; d += 250)
      slope = Math.max(slope, (heightAt(d) + Math.min(jet ? 60 : 40, 8 + d * 0.012) - end.elev) / (d + aim));
    return slope;
  };
  let slope, length;
  for (length of finals) {
    slope = need(length);
    if (slope <= maxSlope) break;
  }
  end.steep = slope > maxSlope;
  end.required = slope;
  end.slope = Math.min(slope, maxSlope);
  end.clear = length;
  return end;
}

export class Guidance {
  constructor(type) {
    this.p = PROFILE[type] || PROFILE.a380;
    this.reset();
  }
  reset() {
    this.phase = null; // VEC, LOC, GA or ROLL
    this.glide = false;
    this.misses = 0;
    this.active = null;
  }
  // Position relative to the runway end: along = metres to run, left = metres left of the centreline.
  fix(s, end) {
    const out = leg(end, s),
      rel = angle(out.heading - end.course - 180) * DEG;
    return {
      distance: out.distance,
      along: out.distance * Math.cos(rel),
      left: out.distance * Math.sin(rel),
      // Meridians converge, so the runway course reads differently at a distant aircraft.
      turn: out.distance < 1 ? 0 : angle(leg(s, end).heading + 180 - out.heading),
    };
  }
  aim(end) {
    const moved = end.displaced || 0;
    return moved + clamp((end.length - moved) * 0.13, 30, this.p.aim);
  }
  // Glide path height for the aircraft centre of gravity, metres MSL.
  path(end, along) {
    return end.elev + this.p.cg + (end.slope || SLOPE) * Math.max(0, along + this.aim(end));
  }
  // Fly to a turning circle that rolls out on the centreline `final` metres from the runway.
  arc(f, final) {
    const { side, radius } = this,
      x = -f.along + final,
      y = f.left - side * radius,
      d = Math.hypot(x, y),
      phi = Math.atan2(y, x) / DEG;
    const psi =
      d > radius
        ? phi + 180 - (side * Math.asin(radius / d)) / DEG
        : phi + 90 * side - side * 60 * clamp((radius - d) / radius, 0, 1);
    let turn = wrap(-side * psi);
    if (turn > 300 && Math.hypot(f.along - final, f.left) < radius) turn = 0;
    const straight = Math.sqrt(Math.max(0, d * d - radius * radius));
    return { psi, turn, straight, d, total: straight + radius * turn * DEG + final };
  }
  begin(s, f) {
    const p = this.p,
      v = Math.max(s.groundSpeed * KT, 30);
    this.phase = 'VEC';
    this.glide = false;
    this.side = f.left >= 0 ? 1 : -1;
    this.radius = Math.max(p.minRadius, (v * v) / (G * Math.tan(17 * DEG)));
    this.final = Math.max(p.minFinal, this.radius * 1.4);
    this.hold = s.alt;
  }
  // `terrain` is the lowest safe altitude ahead in metres, or null when unknown.
  approach(s, end, terrain) {
    const p = this.p,
      f = this.fix(s, end);
    if (this.active !== end.id) {
      this.reset();
      this.active = end.id;
    }
    const base = end.course + f.turn,
      v = Math.max(s.groundSpeed * KT, 15),
      look = Math.max(p.look * v, 350),
      slope = end.slope || SLOPE,
      err = s.alt - this.path(end, f.along),
      off = angle(base - (s.track ?? s.heading));
    const out = { ...f, err, course: base, slope, bankFF: 0, togo: f.along, lateral: 'LOC', vertical: 'ALT' };
    if (s.grounded) {
      this.phase = 'ROLL';
      return { ...out, lateral: 'ROLL', vertical: 'ROLL', track: base };
    }
    if (!this.phase || this.phase === 'ROLL') this.begin(s, f);
    const localiser = base + Math.atan(f.left / look) / DEG;
    const height = s.alt - p.cg - end.elev;

    if (this.phase === 'GA') {
      if (height > p.goAround * 0.75) this.begin(s, f);
      else
        return {
          ...out,
          lateral: 'GA',
          vertical: 'GA',
          track: base + clamp(Math.atan(f.left / look) / DEG, -20, 20),
          alt: Math.max(end.elev + p.goAround, terrain ?? -Infinity),
          togo: Infinity,
        };
    }
    if (this.phase === 'VEC') {
      // Join the localiser as soon as the geometry and the height both allow it.
      const lead = Math.abs(f.left) < Math.max(80, look * 0.75);
      const recoverable = err < Math.max(60, (f.along - p.capture) * 0.035);
      if (lead && f.along > p.capture && Math.abs(off) < 60 && recoverable) this.phase = 'LOC';
      else {
        let a = this.arc(f, this.final);
        // Make the path long enough to lose the height at about three degrees.
        const need = (s.alt - end.elev) / (slope * 0.88) + p.capture;
        if (a.d > this.radius * 1.05 || a.turn > 120)
          while (a.total < need && this.final < 70000) {
            this.final += 500;
            a = this.arc(f, this.final);
          }
        const join = this.path(end, this.final) - 30,
          target = Math.max(join, Math.min(this.hold, this.path(end, a.total)), terrain ?? -Infinity);
        return {
          ...out,
          lateral: 'VEC',
          track: base - a.psi,
          bankFF:
            (-this.side * clamp((1.08 * this.radius - a.d) / (0.08 * this.radius), 0, 1) *
              Math.atan((v * v) / (G * this.radius))) /
            DEG,
          alt: target,
          vertical: target < this.hold - 1 ? 'DES' : 'ALT',
          togo: a.total,
        };
      }
    }
    // Localiser, then glide slope.
    // Where hills lie under the early part of the path, stay above them until it is clear.
    const blocked = terrain != null && f.along > (end.clear ?? Infinity) && this.path(end, f.along) < terrain;
    if (blocked) this.glide = false;
    else if (!this.glide && err > -12) this.glide = true;
    const low = height < p.cg + 170 && height > 25;
    const missed =
      (low && (Math.abs(f.left) > 45 + Math.max(0, f.along) * 0.06 || Math.abs(err) > 45)) ||
      (f.along < -this.aim(end) && height > 35) ||
      Math.abs(f.left) > look * 2.5;
    if (missed) {
      this.phase = height < p.goAround * 0.75 ? 'GA' : null;
      this.glide = false;
      this.misses++;
      return this.approach(s, end, terrain);
    }
    return {
      ...out,
      track: f.along < 0 ? base + clamp(f.left * 0.08, -6, 6) : base + clamp(localiser - base, -35, 35),
      alt: this.glide ? this.path(end, f.along) : Math.max(blocked ? 0 : this.hold, terrain ?? -Infinity),
      vertical: this.glide ? 'G/S' : 'ALT',
      hold: this.hold,
    };
  }
  // Track to a waypoint. `rest` is the distance still to fly after it.
  direct(s, target, end, rest) {
    const l = leg(s, target);
    return {
      lateral: 'NAV',
      vertical: 'ALT',
      track: l.heading,
      bankFF: 0,
      togo: l.distance + rest,
      ceiling: end ? end.elev + Math.max(this.p.goAround * 1.2, (l.distance + rest - this.p.auto * 0.5) * SLOPE) : null,
    };
  }
  // Flaps, gear and speed for the distance still to run.
  config(togo) {
    let best = null;
    for (const c of this.p.config)
      if (togo < c[0]) {
        best = c;
        break;
      }
    return best && { flaps: best[1], gear: best[2], speed: best[3] };
  }
}

// Best landing direction: long enough first, then into wind.
export function bestEnd(ends, type, wind = 0, windSpeed = 0) {
  const enough = by(type, 2400, 450, 1900);
  const score = (e) =>
    Math.min(e.length, enough * 1.4) / enough + (Math.cos((wind - e.course) * DEG) * Math.min(windSpeed, 25)) / 25 + (e.paved ? 0.15 : 0);
  return ends.reduce((a, b) => (score(b) > score(a) ? b : a));
}
export const feet = (m) => m / FT;

// Route, destination and guidance for one flight. Navigation adds scenery to this.
export class Navigator {
  constructor() {
    this.route = [];
    this.dest = null;
    this.guidance = new Guidance('a380');
    this.terrain = null; // lowest safe altitude ahead, metres MSL
    this.info = null;
  }
  begin(type) {
    this.guidance = new Guidance(type);
    this.route = [];
    this.activeLeg = null;
    this.terrain = null;
  }
  setDestination(end) {
    if (!end || end === this.dest) return;
    this.dest = end;
    this.guidance.reset();
  }
  // Called every physics step. Returns the environment fields the autopilot uses.
  solve(s) {
    const { guidance, dest, route } = this;
    if (route.length && !s.approach) {
      // Start the turn early enough to roll out on the next leg.
      const here = leg(s, route[0]),
        next = leg(route[0], route[1] || dest);
      const v = s.groundSpeed * KT,
        turn = Math.min(120, Math.abs(angle(next.heading - here.heading)));
      const lead = ((v * v) / (G * Math.tan(20 * DEG))) * Math.tan((turn / 2) * DEG);
      if (here.distance < clamp(lead, Math.max(300, v * 3), 9000)) route.shift();
    }
    const target = route[0] || dest;
    let rest = 0;
    for (let i = 0; i < route.length; i++) rest += leg(route[i], route[i + 1] || dest).distance;
    if (s.ap && s.nav && !s.approach) {
      if (target !== this.activeLeg) {
        this.activeLeg = target;
        if (target.level) s.targetAlt = target.level;
        if (target.speed) {
          s.targetSpeed = target.speed;
          s.speedManaged = false;
          s.autothrottle = true;
        }
      }
      // The last leg turns into the approach without further input.
      if (!route.length && leg(s, dest).distance < guidance.p.auto) {
        s.nav = s.hdgHold = false;
        s.approach = s.autothrottle = s.speedManaged = true;
      }
    } else this.activeLeg = null;
    if (!s.approach && !s.grounded) guidance.phase = null;

    const fix = guidance.fix(s, dest),
      to = s.approach ? dest : target,
      l = leg(s, to);
    let guide = null;
    if (s.approach && s.ap) {
      guide = guidance.approach(s, dest, this.terrain);
      guide.config = guide.vertical === 'GA' ? null : guidance.config(guide.togo);
      guide.length = dest.length;
      guide.grade = dest.grade || 0;
    } else if (s.nav) guide = guidance.direct(s, target, dest, rest);
    this.info = {
      heading: l.heading,
      distance: l.distance,
      name: to.id,
      along: fix.along,
      cross: fix.left,
      target: dest.id,
      glide: guidance.path(dest, fix.along),
      slope: dest.slope || SLOPE,
      togo: guide?.togo ?? l.distance + (s.approach ? 0 : rest),
      phase: s.approach ? guidance.phase : null,
      misses: guidance.misses,
      blocked: Boolean(dest.steep),
    };
    // On the localiser the glide path itself is the protection.
    return { guide, terrain: s.approach ? null : this.terrain };
  }
}
