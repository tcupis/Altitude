// The life behind the A380's windows. Every window has a passenger with their own
// habits: some like the blind open, some shut it at once, some read through the
// night. What each of them does is in cabin-people.js. Cabin crew set the lighting and the rules for each part of the flight.
import { CabinPeople, FlightCrew } from './cabin-people.js';

const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const mix = (a, b, k) => a + (b - a) * k;
const approach = (a, b, step) => (a < b ? Math.min(b, a + step) : Math.max(b, a - step));

export const COLUMNS = 64;
// Colours are linear light: boarding white, warm service light, night blue,
// the amber of a dimmed cabin, and sunrise before the descent.
const MOODS = {
  off: [0, 0, 0],
  bright: [1.0, 0.86, 0.66],
  day: [0.62, 0.55, 0.45],
  service: [0.9, 0.62, 0.34],
  dim: [0.30, 0.17, 0.075],
  sleep: [0.010, 0.016, 0.042],
  dawn: [0.85, 0.40, 0.20],
};

/** Local solar time, 0 to 24 h. */
export const solarHour = (utc, lon) => (((utc + lon / 15) % 24) + 24) % 24;

/** Crew rules: which lighting the cabin has and what happens to the blinds. */
export function cabinPhase({ grounded, engines, agl, vs, gear, approach: final, dark, hour, aloft }) {
  if (grounded) return engines ? 'taxi' : 'boarding';
  // Lights go down for take-off and landing at night, so eyes adjust, and blinds must be up.
  if (agl < 900 || (gear && agl < 1300)) return 'critical';
  if (final || (agl < 3100 && vs < -1)) return 'arrival';
  if (agl < 3100) return 'departure';
  if (!dark) return 'cruise';
  // After a late departure there is a meal, then the lights go out.
  if (vs < -4 && agl < 7500) return 'waking';
  if (aloft < 420 && hour > 16 && hour < 23.5) return 'service';
  return hour >= 21.5 || hour < 5.5 ? 'sleep' : hour < 7.5 ? 'waking' : 'service';
}
const LIGHT = {
  boarding: 'bright', taxi: 'bright', critical: 'dim', arrival: 'service', departure: 'service',
  cruise: 'day', service: 'service', sleep: 'sleep', waking: 'dawn',
};

export class Cabin {
  // places: where each window is along its deck, in metres from the front, for both decks.
  constructor(places = [53, 44].map((n) => Array.from({ length: n }, (_, i) => i * 0.65)), random = Math.random) {
    const counts = places.map((p) => p.length);
    this.random = random;
    this.windows = [];
    for (let row = 0; row < 4; row++)
      for (let i = 0; i < counts[row % 2]; i++) {
        // Seats come in blocks: a couple often share two windows and a habit.
        const share = i % 2 && random() < 0.45 ? this.windows[this.windows.length - 1] : null;
        this.windows.push({
          row, i,
          deck: row % 2,
          side: row < 2 ? 1 : 0, // the paint's upper half is the starboard side
          zone: Math.floor((i / counts[row % 2]) * 4),
          likesView: share ? share.likesView : random(),
          likesDark: share ? share.likesDark : random(),
          pair: null,
          owl: random(), // how late they stay up
          empty: random() < 0.14,
          head: (random() - 0.5) * 0.9,
          blind: 0, goal: 0, wait: 0, whim: 60 + random() * 400, lamp: 0, lampGoal: 0, screen: 0, screenGoal: 0,
          flicker: random() * 100,
          tone: 0.7 + 0.45 * random(), // nearness to a ceiling lamp
        });
        if (share) [share.pair, this.windows[this.windows.length - 1].pair] = [this.windows[this.windows.length - 1], share];
      }
    this.zones = Array.from({ length: 4 }, () => [0, 0, 0]);
    this.lights = new Uint8Array(COLUMNS * 4 * 4);
    this.glow = new Uint8Array(COLUMNS * 4 * 4);
    this.people = new CabinPeople(this.windows, places, COLUMNS, random);
    this.crew = new FlightCrew(random);
    this.reset();
  }
  reset() {
    this.phase = '';
    this.aloft = 0;
    this.settled = false;
    this.clock = 0;
    this.people.reset();
    this.crew.reset();
  }
  /** Where this passenger wants the blind, 0 open to 1 shut. */
  choose(w, phase, see) {
    const r = this.random();
    if (w.empty) return phase === 'sleep' ? 1 : phase === 'cruise' ? (w.likesDark > 0.6 ? 1 : 0) : 0;
    // Up for take-off and landing. One or two are always forgotten or half open.
    if (phase === 'critical' || phase === 'taxi') return r < 0.015 ? 0.35 : 0;
    if (phase === 'boarding') return r < 0.08 ? 0.4 + 0.6 * this.random() : 0;
    const side = w.side ? see.right : see.left,
      glare = w.side ? see.glareRight : see.glareLeft;
    let open = 0.25 + w.likesView * 0.75;
    if (phase === 'arrival' || phase === 'departure') open += 0.45;
    if (phase === 'sleep') open = w.likesView * 0.34 + (w.owl > 0.9 ? 0.3 : 0);
    if (phase === 'waking') open += 0.1;
    if (phase === 'service') open -= 0.12;
    open += side * 0.75; // a city below is worth waking up for
    open -= glare * (0.35 + 0.55 * w.likesDark);
    if (open > 0.62) return 0;
    if (open < 0.36) return 1;
    return Math.round((1 - (open - 0.36) / 0.26) * 5) / 6; // partly drawn
  }
  update(s, env, dt) {
    const { agl = 0, sunSide = 0, sunHeight = 1, daylight = 1, hour = 12, city = null } = env;
    this.clock += dt;
    this.aloft = s.grounded ? 0 : this.aloft + dt;
    const phase = cabinPhase({
      grounded: s.grounded, engines: s.engines.some((e) => e > 0.1), agl, vs: s.vs || 0, gear: s.gear > 0.5,
      approach: s.approach && agl < 4000, dark: daylight < 0.35, hour, aloft: this.settled ? this.aloft : 1e4,
    });
    const low = clamp(sunHeight * 4, 0, 1) * clamp((0.8 - sunHeight) * 2.5, 0, 1);
    const see = {
      glareRight: low * clamp(sunSide, 0, 1), glareLeft: low * clamp(-sunSide, 0, 1),
      right: city ? city.near * (city.side > -0.25 ? 1 : 0.15) : 0,
      left: city ? city.near * (city.side < 0.25 ? 1 : 0.15) : 0,
    };
    const cityNow = (city?.near || 0) > 0.35;
    const called = phase !== this.phase || cityNow !== this.cityNow;
    const urgent = phase === 'critical' || phase === 'taxi';
    const first = !this.settled;
    this.phase = phase;
    this.cityNow = cityNow;
    const quiet = phase === 'sleep';
    for (const w of this.windows) {
      w.whim -= dt;
      if (called || w.whim < 0) {
        const next = this.choose(w, phase, see);
        // People answer the crew over a minute or so, and their own mood any time.
        if (called || this.random() < 0.6) {
          w.next = next;
          w.wait = first ? 0 : 0.5 + this.random() ** 2 * (urgent ? 28 : 75);
        }
        w.whim = 120 + this.random() * 620;
        const dim = daylight < 0.35 && phase !== 'boarding';
        w.lampGoal = !w.empty && dim && this.random() < (quiet ? (w.owl > 0.82 ? 0.75 : 0.03) : 0.22) ? 1 : 0;
        w.screenGoal = !w.empty && !s.grounded && this.random() < (quiet ? (w.owl > 0.55 ? 0.6 : 0.08) : 0.6) ? 1 : 0;
      }
      if (w.wait >= 0) {
        w.wait -= dt;
        if (w.wait <= 0) {
          w.goal = w.next ?? 0;
          w.wait = -1;
        }
      }
      if (first) {
        w.blind = w.goal;
        w.lamp = w.lampGoal;
        w.screen = w.screenGoal;
      }
      w.blind = approach(w.blind, w.goal, dt * 0.9);
      w.lamp = approach(w.lamp, w.lampGoal, dt * 5);
      w.screen = approach(w.screen, w.screenGoal, dt * 2);
    }
    // Crew fade the lights zone by zone.
    const cabinOn = s.electrical && s.cabinLights;
    const mood = MOODS[cabinOn ? LIGHT[phase] : 'off'];
    this.zones.forEach((zone, z) => {
      const goal = quiet && cabinOn && z === 1 ? MOODS.dim.map((v) => v * 0.45) : mood; // galley left on low
      const k = first ? 1 : 1 - Math.exp(-dt / (2.5 + z * 1.6));
      for (let c = 0; c < 3; c++) zone[c] = mix(zone[c], goal[c], s.electrical || first ? k : 1);
    });
    this.settled = true;
    this.see = see;
    this.daylight = daylight;
    this.agl = agl;
    this.paint(s.electrical);
  }
  /** Movement, which has to be smooth: call it for every picture. */
  move(s, dt) {
    const { phase, daylight, agl } = this, see = this.see;
    if (!see) return;
    this.people.update(dt, {
      phase, aloft: this.aloft, light: daylight > 0.3, right: see.right, left: see.left,
      // The ground is worth a look when it is close, most of all while it is rushing by.
      near: s.grounded ? (phase === 'boarding' ? 0.35 : 0.7) : clamp(1.25 - agl / 1500, 0, 1),
      bank: agl < 6000 ? (Number(s.roll) || 0) / 25 : 0,
      awake: phase === 'sleep' ? 0.15 : 1, speed: (Number(s.groundSpeed) || 0) * 0.51444,
    });
    this.crew.update(dt, s, phase);
  }
  // Light in the window and how far the blind is down.
  paint(power) {
    const out = this.lights, glow = this.glow;
    const byte = (v) => Math.round(255 * clamp(v, 0, 1));
    for (const w of this.windows) {
      const at = (w.row * COLUMNS + w.i) * 4,
        zone = this.zones[w.zone];
      const t = this.clock * 1.7 + w.flicker;
      const scene = 0.45 + 0.3 * Math.sin(Math.floor(t * 0.9) * 12.7 + w.flicker) + 0.1 * Math.sin(t * 3.1);
      const watching = w.guest?.doing === 'film' ? 1 : w.screen * 0.5;
      const film = power ? watching * scene * 0.05 : 0;
      const lamp = power ? w.lamp * 0.3 : 0;
      // Square root keeps dim night levels from banding in 8 bits.
      out[at] = byte(Math.sqrt(zone[0] * w.tone * 0.85 + lamp * 0.5 + film * 0.3));
      out[at + 1] = byte(Math.sqrt(zone[1] * w.tone * 0.85 + lamp * 0.36 + film * 0.42));
      out[at + 2] = byte(Math.sqrt(zone[2] * w.tone * 0.85 + lamp * 0.2 + film * 0.8));
      // What falls on the face alone: the reading lamp and the film.
      glow[at] = byte(lamp + film * 1.3);
      glow[at + 1] = byte(lamp * 0.72 + film * 1.9);
      glow[at + 2] = byte(lamp * 0.4 + film * 3);
      out[at + 3] = byte(w.blind);
    }
  }
}
