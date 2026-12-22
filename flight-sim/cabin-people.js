// The people inside the A380, seen from outside. Every passenger has a temperament and
// drifts between things to do: lying back, dozing, watching a film, talking, looking out,
// going to the toilet. The crew walk the aisles, and two pilots fly. Nothing here loops:
// each decision depends on the person, the moment, and chance.
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const between = (random, a, b) => a + (b - a) * random();

/** Moves a body part towards its goal with weight: no jerks, no straight lines. */
class Ease {
  constructor(at, pace) {
    this.at = this.goal = at;
    this.v = 0;
    this.pace = pace;
  }
  step(dt) {
    // The exact path of a critically damped spring, so any time step is safe.
    const w = this.pace, d = this.at - this.goal, e = Math.exp(-w * dt), c = this.v + w * d;
    this.at = this.goal + (d + c * dt) * e;
    this.v = (this.v - w * c * dt) * e;
    return this.at;
  }
  jump() {
    this.at = this.goal;
    this.v = 0;
  }
}
/** Picks from { name: weight }. */
export function pick(weights, random) {
  let total = 0;
  for (const k in weights) total += Math.max(0, weights[k]);
  let r = random() * total;
  for (const k in weights) if ((r -= Math.max(0, weights[k])) < 0) return k;
  return Object.keys(weights)[0];
}

const BELTED = new Set(['critical', 'taxi', 'arrival']);
const LAST = { rest: [35, 150], doze: [70, 400], film: [40, 220], read: [30, 160], talk: [6, 35], look: [5, 26], glance: [1.6, 4.5], stretch: [3, 7] };

// Distances in metres: x towards the nose, y up, both from the middle of the window.
export class Passenger {
  constructor(w, random) {
    this.w = w;
    this.random = random;
    this.child = random() < 0.09;
    this.restless = 0.6 + random() * 0.9;
    this.seed = random();
    this.home = { x: w.head * 0.17 - 0.03, y: (this.child ? -0.10 : 0.0) + (random() - 0.5) * 0.09 };
    this.size = (this.child ? 0.82 : 0.96) + random() * 0.12;
    const pace = 1.6 + random() * 1.2;
    this.x = new Ease(this.home.x, pace);
    this.y = new Ease(this.home.y, pace);
    this.depth = new Ease(0.36, pace);
    this.turn = new Ease(0, 2.6 + random() * 2.4);
    this.tilt = new Ease(0, 1.4 + random());
    this.hand = new Ease(0, 2.5 + random());
    this.doing = 'rest';
    this.left = random() * 60;
    this.shift = 0;
    this.away = null;
    this.breath = random() * 9;
  }
  choose(ctx) {
    const { phase, near, bank, light, awake } = ctx, w = this.w;
    const belted = BELTED.has(phase), quiet = phase === 'sleep';
    const eager = (w.likesView * 0.75 + (this.child ? 0.55 : 0)) * (w.blind < 0.4 ? 1 : 0);
    const seen = near * (light ? 1 : 0.55) + (w.side ? ctx.right : ctx.left) + clamp(w.side ? bank : -bank, 0, 1) * 0.8;
    const partner = w.pair?.guest;
    return pick({
      rest: 6,
      doze: quiet ? 10 * (1.2 - w.owl) : phase === 'cruise' ? 1.3 * w.likesDark : phase === 'boarding' ? 0.1 : belted ? 0.5 * w.likesDark : 0.5,
      film: phase === 'boarding' || belted ? 0.5 : quiet ? 2.4 * w.owl : 3,
      read: 1.6 * awake,
      talk: (partner ? 2.6 : 1) * awake * (partner?.doing === 'talk' ? 2 : 1),
      look: 15 * eager * clamp(seen, 0, 1.6) * (partner?.doing === 'look' ? 2.2 : 1) + 0.7 * eager,
      glance: 5 * eager * (0.08 + seen),
      stretch: 0.5 * this.restless,
      leave: belted || phase === 'boarding' || !ctx.free ? 0 : quiet ? 0.09 : 0.17,
    }, this.random);
  }
  begin(what, ctx) {
    const r = this.random, h = this.home;
    this.doing = what;
    const [a, b] = LAST[what] ?? [3, 4];
    this.left = between(r, a, b) / (ctx.phase === 'critical' ? 2 : 1) / this.restless;
    this.shift = 0;
    this.depth.goal = 0.36;
    this.hand.goal = 0;
    this.x.goal = h.x + (r() - 0.5) * 0.03;
    this.y.goal = h.y + (r() - 0.5) * 0.02;
    this.tilt.goal = -0.16 + (r() - 0.5) * 0.12; // reclined: chin a little up
    this.turn.goal = (r() - 0.5) * 0.3;
    if (what === 'doze') {
      // The head rolls against the wall, to a neighbour, or drops forward.
      const way = r();
      this.y.goal = h.y - 0.05;
      if (way < 0.45) [this.depth.goal, this.turn.goal, this.tilt.goal] = [0.2, 0.35 + r() * 0.3, -0.3];
      else if (way < 0.75) [this.turn.goal, this.tilt.goal] = [-0.45, -0.28];
      else [this.x.goal, this.tilt.goal] = [h.x + 0.07, 0.42];
    } else if (what === 'read') {
      [this.x.goal, this.tilt.goal, this.hand.goal] = [h.x + 0.05, 0.36, 0.55];
    } else if (what === 'talk') {
      [this.turn.goal, this.tilt.goal] = [-0.5 - r() * 0.3, 0];
    } else if (what === 'look' || what === 'glance') {
      const full = what === 'look';
      this.depth.goal = full ? 0.13 + r() * 0.09 : 0.3;
      this.x.goal = h.x * (full ? 0.4 : 1) + (full ? 0.03 + r() * 0.05 : 0.02);
      this.y.goal = h.y + (full ? 0.02 : 0);
      this.turn.goal = full ? 0.75 + r() * 0.3 : 0.55 + r() * 0.3;
      this.tilt.goal = 0.05;
      if (full && r() < 0.22) this.hand.goal = 1; // points, or a phone up for a picture
    } else if (what === 'stretch') {
      [this.y.goal, this.tilt.goal, this.hand.goal] = [h.y + 0.08, -0.35, 0.8];
    }
  }
  /** Small movements within what they are doing. */
  fidget() {
    const r = this.random, k = this.doing === 'doze' ? 0.25 : 1;
    this.shift = between(r, 1.2, 9) / this.restless / k;
    this.x.goal = clamp(this.x.goal + (r() - 0.5) * 0.028 * k, this.home.x - 0.05, this.home.x + 0.11);
    this.tilt.goal += (r() - 0.5) * 0.09 * k;
    if (this.doing === 'look') {
      // Eyes follow something, then find something new.
      this.turn.goal = 0.65 + r() * 0.5;
      this.y.goal = this.home.y + (r() - 0.4) * 0.06;
      if (this.hand.goal && r() < 0.35) this.hand.goal = 0;
    } else if (this.doing === 'talk') this.turn.goal = r() < 0.3 ? -0.1 : -0.45 - r() * 0.4;
    else if (this.doing === 'read' && r() < 0.3) this.hand.goal = 0.5 + r() * 0.15;
  }
  update(dt, ctx) {
    this.breath += dt;
    this.left -= dt;
    this.shift -= dt;
    if (this.away) {
      if (this.away === 'up' && this.left < 0) {
        this.away = 'gone';
        ctx.walk(this);
      } else if (this.away === 'down' && this.left < 0) this.away = null;
    } else if (this.left < 0) {
      const what = this.choose(ctx);
      if (what === 'leave') {
        this.away = 'up';
        this.doing = 'away';
        this.left = 2.6;
        [this.x.goal, this.y.goal, this.depth.goal, this.turn.goal, this.tilt.goal, this.hand.goal] = [this.home.x + 0.12, 0.75, 0.85, -0.6, 0.15, 0];
      } else this.begin(what, ctx);
    } else if (this.shift < 0) this.fidget();
    for (const part of [this.x, this.y, this.depth, this.turn, this.tilt, this.hand]) part.step(dt);
  }
  /** Back from the aisle. */
  sit(ctx) {
    this.away = 'down';
    this.begin('rest', ctx);
    this.left = 5;
  }
  settle(ctx) {
    this.away = null;
    do this.doing = this.choose(ctx); while (this.doing === 'leave');
    this.begin(this.doing, ctx);
    this.left *= this.random();
    for (const part of [this.x, this.y, this.depth, this.turn, this.tilt, this.hand]) part.jump();
  }
}

const KIND = { passenger: 1, crew: 2, trolley: 3 };

/** Everyone in the seats and aisles. Rows are the four window rows of the texture. */
export class CabinPeople {
  constructor(windows, places, columns, random) {
    this.random = random;
    this.columns = columns;
    this.guests = windows.filter((w) => !w.empty).map((w) => (w.guest = new Passenger(w, random)));
    windows.forEach((w) => (w.at = places[w.deck][w.i]));
    this.windows = windows;
    this.lanes = [0, 1, 2, 3].map((row) => {
      const list = places[row % 2], from = list[0], to = list[list.length - 1];
      return { row, from, to, walkers: [], next: random() * 30, meal: 0, toilets: [0, 0.33, 0.67, 1].map((k) => from + (to - from) * k) };
    });
    // Per window: where the head is; what it does; who passes behind.
    this.poses = new Float32Array(columns * 12 * 4);
    this.reset();
  }
  reset() {
    this.settled = false;
    this.speed = null;
    this.push = 0;
    for (const lane of this.lanes) lane.walkers.length = 0;
  }
  update(dt, ctx) {
    const { random } = this;
    ctx.free = this.guests.filter((g) => g.away).length < 9;
    ctx.walk = (guest) => {
      const lane = this.lanes[guest.w.row], from = guest.w.at;
      const to = lane.toilets.reduce((a, b) => (Math.abs(b - from) < Math.abs(a - from) ? b : a));
      lane.walkers.push({ kind: 'passenger', guest, at: from, from, to, pace: between(random, 0.55, 0.95), seed: guest.seed, stop: 0.8, stride: 0 });
    };
    if (!this.settled) {
      for (const g of this.guests) g.settle(ctx);
      this.settled = true;
    }
    // Everybody nods together when the brakes bite, and sinks back when the engines push.
    const force = this.speed === null || dt <= 0 ? 0 : clamp((ctx.speed - this.speed) / dt, -5, 5);
    this.speed = ctx.speed;
    this.push += (force - this.push) * (1 - Math.exp(-dt * 2.2));
    for (const g of this.guests) g.update(dt, ctx);
    for (const lane of this.lanes) this.aisle(lane, dt, ctx);
    this.paint();
  }
  aisle(lane, dt, ctx) {
    const { random } = this, { phase } = ctx, belted = BELTED.has(phase);
    lane.next -= dt;
    if (lane.next < 0) {
      const boarding = phase === 'boarding', serving = (phase === 'cruise' || phase === 'service') && lane.meal < 2 && ctx.aloft > 90;
      lane.next = boarding ? between(random, 3, 22) : phase === 'sleep' ? between(random, 90, 320) : between(random, 25, 130);
      if (!belted && lane.walkers.length < 4) {
        const forward = random() < 0.5, trolley = serving && random() < 0.4 && !lane.walkers.some((w) => w.kind === 'trolley');
        if (trolley) lane.meal++;
        const from = forward ? lane.to : lane.from, to = boarding ? between(random, lane.from, lane.to) : forward ? lane.from : lane.to;
        lane.walkers.push({ kind: trolley ? 'trolley' : boarding && random() < 0.85 ? 'passenger' : 'crew', at: from, from, to, pace: between(random, 0.6, 1.05), seed: random(), stop: 0, stride: 0 });
      }
    }
    if (phase === 'boarding' || phase === 'taxi') lane.meal = 0;
    for (const w of lane.walkers) {
      if (w.stop > 0) {
        w.stop -= dt;
        continue;
      }
      if (w.hidden) {
        // The door opens again; the seat is where it was.
        w.hidden = false;
        [w.from, w.to] = [w.to, w.guest.w.at];
      }
      const way = Math.sign(w.to - w.at), hurry = belted ? 1.5 : 1;
      const pace = w.pace * hurry * (w.kind === 'trolley' ? (belted ? 1 : 0.45) : 1) * Math.min(1, 0.3 + Math.abs(w.to - w.at));
      w.at += way * Math.min(Math.abs(w.to - w.at), pace * dt);
      w.stride += pace * dt;
      const there = Math.abs(w.to - w.at) < 0.02;
      if (there && w.guest && !w.back) {
        w.back = w.hidden = true;
        w.stop = belted ? 4 : between(random, 45, 240);
      } else if (there) {
        w.done = true;
        w.guest?.sit(ctx);
      } else if (!belted && w.kind !== 'passenger' && random() < dt * (w.kind === 'trolley' ? 0.3 : 0.05)) {
        // Stops at a row to serve or to listen; the people there turn round.
        w.stop = between(random, 5, w.kind === 'trolley' ? 17 : 11);
        for (const g of this.guests)
          if (g.w.row === lane.row && !g.away && g.doing !== 'doze' && Math.abs(g.w.at - w.at) < 0.9) {
            g.begin('talk', ctx);
            g.left = w.stop * between(random, 0.5, 1);
          }
      } else if (!belted && w.kind === 'passenger' && random() < dt * 0.05) w.stop = between(random, 0.6, 3);
    }
    lane.walkers = lane.walkers.filter((w) => !w.done);
  }
  paint() {
    const out = this.poses, width = this.columns * 4;
    out.fill(0);
    for (const w of this.windows) {
      const at = w.row * width + w.i * 4, b = at + width * 4, c = b + width * 4, g = w.guest;
      if (g) {
        const nod = -this.push * (g.doing === 'doze' ? 0.016 : 0.009);
        out[at] = g.x.at + nod;
        out[at + 1] = g.y.at + 0.0035 * Math.sin(g.breath * (g.doing === 'doze' ? 1.25 : 1.7));
        out[at + 2] = g.depth.at;
        out[at + 3] = g.away === 'gone' ? 0 : g.size;
        out[b] = g.turn.at;
        out[b + 1] = g.tilt.at + nod * 3;
        out[b + 2] = g.hand.at;
        // Eyes shut while dozing, and now and then for a blink.
        out[b + 3] = g.doing === 'doze' || (g.breath * 0.29 + g.seed * 7) % 1 < 0.035 ? 1 : 0;
      }
      out[c] = g ? g.seed : (w.flicker % 1);
      out[c + 1] = 9;
      let nearest = 3;
      for (const p of this.lanes[w.row].walkers) {
        const d = w.at - p.at; // positive: ahead of this window, towards the nose
        if (p.hidden || Math.abs(d) >= nearest) continue;
        nearest = Math.abs(d);
        out[c + 1] = d;
        out[c + 2] = KIND[p.kind] + p.seed * 0.99;
        out[c + 3] = p.stride;
      }
    }
  }
}

// Where hands and eyes go on the flight deck, for the starboard seat; x is mirrored for the captain.
const REACH = {
  lap: [0.52, -2.92, -32.62], levers: [0.16, -2.93, -32.86], stick: [1.02, -2.93, -32.72], arm: [0.9, -2.9, -32.45],
  overhead: [0.3, -1.98, -32.5], panel: [0.36, -2.8, -33.12], pedestal: [0.22, -2.96, -32.55], mouth: [0.6, -2.31, -32.44], glare: [0.4, -2.75, -33.12],
};
class Pilot {
  constructor(side, random) {
    this.side = side;
    this.random = random;
    this.seed = random();
    this.head = [new Ease(0.66, 2), new Ease(-2.18, 2), new Ease(-32.2, 2)];
    this.yaw = new Ease(0, 4.5);
    this.pitch = new Ease(0, 4);
    this.inner = REACH.lap.map((v) => new Ease(v, 3));
    this.outer = REACH.arm.map((v) => new Ease(v, 3));
    this.cup = 0;
    this.doing = 'scan';
    this.left = this.glance = 0;
    this.away = 0;
  }
  hand(which, where, dx = 0, dy = 0) {
    REACH[where].forEach((v, i) => (this[which][i].goal = v + (i === 0 ? dx : i === 1 ? dy : 0)));
  }
  begin(what, ctx) {
    const r = this.random;
    this.doing = what;
    this.left = { scan: between(r, 6, 26), talk: between(r, 4, 14), over: between(r, 2, 6), touch: between(r, 1.5, 4.5), pedestal: between(r, 3, 12), drink: between(r, 3, 6), read: between(r, 8, 40), stretch: between(r, 3, 6), leave: between(r, 110, 260) }[what];
    this.glance = 0;
    this.cup = what === 'drink' ? 1 : 0;
    this.head[0].goal = 0.66;
    this.head[1].goal = -2.18;
    this.head[2].goal = -32.2;
    this.hand('outer', 'arm');
    this.hand('inner', 'lap');
    if (what === 'over') this.hand('inner', 'overhead', (r() - 0.5) * 0.3);
    if (what === 'touch') {
      this.hand('inner', r() < 0.5 ? 'panel' : 'glare', (r() - 0.5) * 0.2);
      this.head[2].goal = -32.33;
    }
    if (what === 'pedestal') {
      this.hand('inner', 'pedestal', (r() - 0.5) * 0.1);
      this.head[0].goal = 0.56;
    }
    if (what === 'drink') this.hand('inner', 'mouth');
    if (what === 'stretch') this.head[1].goal = -2.13;
    if (what === 'leave') {
      this.head[0].goal = 0.3;
      this.head[1].goal = -1.95;
      this.head[2].goal = -31.7;
    }
  }
  update(dt, ctx, mate) {
    const r = this.random, { busy, taxi, cruise } = ctx, flies = this.side < 0;
    this.left -= dt;
    this.glance -= dt;
    this.away += clamp((this.doing === 'leave' ? 1 : 0) - this.away, -dt / 2.2, dt / 2.2);
    if (this.left < 0 || (busy && this.doing !== 'scan' && this.doing !== 'touch'))
      this.begin(busy ? (r() < 0.12 && !flies ? 'touch' : 'scan') : pick({
        scan: 6, talk: 1.6, over: ctx.start ? 2.5 : 0.5, touch: 1.3, pedestal: ctx.parked ? 1.6 : 0.8,
        drink: cruise || ctx.parked ? 0.45 : 0, read: taxi ? 0.2 : 1.1, stretch: cruise ? 0.25 : 0.03,
        leave: cruise && !flies && mate.doing !== 'leave' ? 0.10 : 0,
      }, r), ctx);
    if (this.glance < 0) {
      // Eyes flick between the view, the displays, the side windows and the other pilot.
      this.glance = between(r, 0.7, busy ? 2.6 : 5);
      const where = this.doing === 'scan'
        ? pick({ ahead: busy ? 7 : 3, dials: busy ? 4 : 3, side: taxi ? 3 : 0.7, across: taxi ? 1.5 : 0.3 }, r)
        : { talk: r() < 0.7 ? 'across' : 'ahead', over: 'up', touch: 'dials', pedestal: 'down', drink: 'ahead', read: r() < 0.85 ? 'lap' : 'dials', stretch: 'up', leave: 'across' }[this.doing];
      const [yaw, pitch] = { ahead: [0, 0], dials: [-0.12, -0.42], side: [1.1, -0.05], across: [-1.15, 0], up: [-0.3, 0.75], down: [-0.55, -0.6], lap: [0, -0.65] }[where];
      this.yaw.goal = yaw + (r() - 0.5) * 0.3;
      this.pitch.goal = pitch + (r() - 0.5) * 0.12;
    }
    if (this.doing === 'scan' && (busy || taxi)) {
      // Hands where they belong, following the controls.
      if (flies) {
        this.hand('inner', 'levers');
        this.inner[2].goal += 0.1 - ctx.throttle * 0.2;
        this.hand('outer', 'stick', ctx.roll * -0.05);
        this.outer[2].goal += -ctx.pull * 0.06;
      } else this.hand('inner', 'lap');
    }
    for (const part of [...this.head, this.yaw, this.pitch, ...this.inner, ...this.outer]) part.step(dt);
  }
  write(out, at, clock) {
    const s = this.side;
    out.set([this.head[0].at * s, this.head[1].at + 0.004 * Math.sin(clock * 1.5 + s), this.head[2].at, this.yaw.at * s,
      this.pitch.at, this.seed, 1 - this.away, this.cup,
      this.inner[0].at * s, this.inner[1].at, this.inner[2].at, 0,
      this.outer[0].at * s, this.outer[1].at, this.outer[2].at, 0], at);
  }
}

export class FlightCrew {
  constructor(random = Math.random) {
    this.random = random;
    this.pilots = [new Pilot(-1, random), new Pilot(1, random)];
    this.out = new Float32Array(36);
    this.reset();
  }
  reset() {
    this.clock = 0;
    this.visit = this.random() * 200;
    this.door = new Ease(0, 1.8);
    this.guest = new Ease(0, 1.1);
    for (const p of this.pilots) {
      p.left = p.away = 0;
      p.doing = 'scan';
    }
  }
  update(dt, s, phase) {
    this.clock += dt;
    const ctx = {
      busy: phase === 'critical', taxi: phase === 'taxi', parked: phase === 'boarding', start: phase === 'boarding' || phase === 'departure',
      cruise: phase === 'cruise' || phase === 'sleep' || phase === 'service', throttle: clamp(Number(s.throttle) || 0, 0, 1),
      roll: clamp(Number(s.aileron) || 0, -1, 1), pull: clamp(Number(s.elevator) || 0, -1, 1),
    };
    const [captain, mate] = this.pilots;
    captain.update(dt, ctx, mate);
    mate.update(dt, ctx, captain);
    // Someone from the cabin looks in, and stays while a seat is empty, as the rules ask.
    this.visit -= dt;
    if (this.visit < -between(this.random, 20, 60)) this.visit = between(this.random, 150, 600);
    const alone = mate.doing === 'leave', inside = alone || (this.visit < 0 && (ctx.cruise || ctx.parked));
    this.guest.goal = inside ? 1 : 0;
    this.guest.step(dt);
    const passing = (alone && (mate.away < 1 || mate.left < 3)) || Math.abs(this.guest.goal - this.guest.at) > 0.12;
    this.door.goal = passing || (ctx.parked && this.guest.at > 0.1) ? 1 : 0;
    this.door.step(dt);
    captain.write(this.out, 0, this.clock);
    mate.write(this.out, 16, this.clock);
    this.out.set([this.guest.at, clamp(this.door.at, 0, 1), 0.06 * Math.sin(this.clock * 0.31) * Math.sin(this.clock * 0.17), 0], 32);
    return this.out;
  }
}

// One window: aisle, seat, passenger. q is metres from its middle (x towards the nose, y up),
// lean how far the line of sight shifts per metre of depth.
export const CABIN_PEOPLE = `
float bodyHash(float n){return fract(sin(n*91.7)*4375.85);}
vec3 skinTone(float n){return mix(vec3(.62,.40,.28),vec3(.11,.055,.033),pow(bodyHash(n+.13),1.6));}
vec3 hairTone(float n){float k=bodyHash(n+.37);return k<.62?vec3(.018,.013,.011):k<.8?vec3(.10,.052,.025):k<.9?vec3(.34,.22,.10):vec3(.36,.35,.34);}
vec3 clothTone(float n){float k=bodyHash(n+.71),g=.08+.45*bodyHash(n+.5);return mix(vec3(g),.5+.5*cos(6.283*(k+vec3(0.,.33,.67))),.32)*(.35+.65*g);}
float disc(vec2 p,vec2 r,float px){float d=length(p/r);return 1.-smoothstep(-px,px,(d-1.)*min(r.x,r.y));}
float bar(vec2 p,vec2 r,float soft,float px){vec2 d=abs(p)-r+soft;return 1.-smoothstep(-px,px,length(max(d,0.))+min(max(d.x,d.y),0.)-soft);}
// Returns the light leaving the scene; inside is lamp light, day what comes in through the glass.
vec3 seatedGuest(vec2 q,vec2 lean,vec4 at,vec4 act,vec4 more,vec3 inside,vec3 glow,float day,float px){
 vec2 far=q+lean*1.9;
 float up=clamp(far.y*.55+.5,0.,1.);
 // Middle seats, the far wall, and the lockers with the lights along them.
 vec3 back=mix(vec3(.34,.33,.31),vec3(.62,.61,.58),up);
 back=mix(back,vec3(.13,.15,.20),bar(vec2(mod(far.x+.2,.82)-.41,far.y+.62),vec2(.25,.62),.12,px)*.85);
 back*=1.-.35*bar(vec2(far.y-.62,0.),vec2(.012,1.),.001,px+.01)-.7*bar(vec2(far.y-.84,0.),vec2(.07,1.),.05,px+.05);
 vec3 seen=back*(inside*.9+vec3(.075,.08,.085)*day);
 // Someone in the aisle.
 if(more.g<3.){
  vec2 p=q+lean*1.25-vec2(more.g,0.);
  float kind=floor(more.b),n=fract(more.b),step2=sin(more.a*8.6);
  p-=vec2(.012*step2,.018*abs(step2));
  vec3 cloth=kind>1.5?mix(vec3(.05,.07,.16),vec3(.22,.05,.09),step(.6,n)):clothTone(n);
  vec3 lit=inside*1.5+vec3(.05)*day;
  float torso=max(bar(p-vec2(0.,-.25),vec2(.15,.62),.1,px),bar(p-vec2(0.,.27),vec2(.17,.11),.1,px));
  seen=mix(seen,cloth*lit*(.75+.25*smoothstep(-.17,.1,p.x)),torso);
  seen=mix(seen,cloth*.6*lit,bar(p-vec2(.05*step2,-.02),vec2(.045,.27),.04,px));
  vec2 h=p-vec2(.02,.53);
  seen=mix(seen,hairTone(n)*lit,disc(h,vec2(.098,.12),px));
  seen=mix(seen,skinTone(n)*lit,disc(h-vec2(.03,-.02),vec2(.07,.09),px));
  if(kind>2.5){
   vec2 c=q+lean*1.2-vec2(more.g+.42,-.42);
   seen=mix(seen,vec3(.42,.43,.45)*lit*(.8+.2*step(.0,sin(c.y*50.))),bar(c,vec2(.2,.45),.015,px));
   for(int i=0;i<3;i++)seen=mix(seen,vec3(.3+.2*float(i),.35,.3)*lit,bar(c-vec2(-.12+.11*float(i),.52),vec2(.028,.08-.015*float(i)),.012,px));
  }
 }
 vec3 lit=inside*1.7+vec3(.95,.98,1.)*day*.085;
 // The seat.
 vec2 s=q+lean*.42-vec2(at.a>0.?-.20:-.17,-.32);
 s.x+=s.y*.12;
 float seat=bar(s,vec2(.07,.50),.05,px);
 seen=mix(seen,mix(vec3(.05,.07,.13),vec3(.16,.13,.11),step(.38,s.y)*.6)*lit*(.7+.3*smoothstep(-.07,.07,s.x)),seat);
 if(at.a<=0.)return seen;
 float n=more.r,turn=act.r,near=clamp(at.b,.05,1.);
 vec3 skin=skinTone(n),hair=hairTone(n),cloth=clothTone(n);
 lit=inside*1.7+vec3(.95,.98,1.)*day*(.030/(near*near+.09)+.02);
 vec3 beam=lit+glow*1.4;
 vec2 p=(q+lean*near-at.xy)/at.a;
 float w=px/at.a;
 vec2 chest=p-vec2(-.035,-.33);
 float body=max(disc(chest,vec2(.17,.21),w),bar(chest-vec2(0.,-.2),vec2(.16,.22),.08,w));
 seen=mix(seen,cloth*lit*(.5+.55*smoothstep(-.2,.2,chest.y))*(1.1-.4*smoothstep(.08,.18,abs(chest.x))),body);
 seen=mix(seen,skin*.75*lit,bar(p-vec2(-.012,-.12),vec2(.042,.06),.03,w));
 // The head turns about its neck: 0 looks at the nose, 1 out of the window, below 0 away.
 float c=cos(act.g),z=sin(act.g);
 vec2 h=p-vec2(0.,-.09);h=vec2(c*h.x-z*h.y,z*h.x+c*h.y)-vec2(0.,.09);
 float look=clamp(turn,0.,1.),off=clamp(-turn,0.,1.);
 bool longer=bodyHash(n+.9)>.5;
 float mane=disc(h-vec2(-.014*(1.-look),.012),vec2(.094,.117),w);
 if(longer)mane=max(mane,bar(h-vec2(-.05*(1.-look),-.08),vec2(mix(.045,.088,look),.09),.04,w));
 seen=mix(seen,hair*lit*(.55+.75*smoothstep(-.1,.12,h.y))*(1.15-.5*smoothstep(.4,1.,length(h/vec2(.1,.125)))),mane);
 // Face: an oval that slides round as the head turns, with a nose in profile.
 float round=mix(.040,0.,look)+off*.05;
 float face=disc(h-vec2(round,-.018),vec2(mix(.056,.072,look)*(1.-.65*off),.092),w);
 face=max(face,disc(h-vec2(mix(.095,.0,look),-.022),vec2(.016,.02),w)*(1.-off));
 face*=1.-smoothstep(.046,.058,h.y+.35*abs(h.x-round));
 float shape=(.66+.30*smoothstep(-.10,.05,h.y)+.14*smoothstep(-.05,.07,h.x))*(1.1-.45*smoothstep(.45,1.05,length((h-vec2(round,-.018))/vec2(.08,.1))));
 seen=mix(seen,skin*beam*shape,face);
 if(w<.012){
  float fine=1.-smoothstep(.005,.012,w);
  float mid=mix(.078,0.,look),gap=mix(.0,.029,look);
  vec2 eye=vec2(.0085,mix(.0062,.0015,act.a));
  float eyes=max(disc(h-vec2(mid-gap,-.004),eye,w),disc(h-vec2(mid+gap,-.004),eye,w))*(1.-step(.35,off));
  seen=mix(seen,vec3(.012)*lit,eyes*fine);
  float brow=max(bar(h-vec2(mid-gap,.013),vec2(.014,.0025),.002,w),bar(h-vec2(mid+gap,.013),vec2(.014,.0025),.002,w))*(1.-step(.35,off));
  seen=mix(seen,hair*lit,brow*.7*fine);
  seen=mix(seen,skin*vec3(.55,.32,.3)*lit,bar(h-vec2(mid*.95,-.062),vec2(.019,.003),.002,w)*fine*(1.-step(.35,off)));
  seen=mix(seen,skin*.7*lit,disc(h-vec2(-.012,-.018),vec2(.012,.02),w)*(1.-look)*fine);
 }
 // A hand: a book in the lap, a phone or a pointing finger at the glass.
 if(act.b>.05){
  vec2 k=q+lean*mix(near+.02,.07,step(.7,act.b))-vec2(at.x+.14,mix(-.42,at.y-.05,smoothstep(0.,1.,act.b)));
  seen=mix(seen,cloth*lit*.8,bar(k-vec2(-.02,-.17),vec2(.035,.14),.03,px));
  seen=mix(seen,skin*lit,disc(k,vec2(.04,.05),px));
  seen=mix(seen,(bodyHash(n+.2)>.5?vec3(.5,.49,.45):vec3(.02))*beam,bar(k-vec2(.01,.055),vec2(.045,.065),.008,px));
 }
 return seen;
}`;
