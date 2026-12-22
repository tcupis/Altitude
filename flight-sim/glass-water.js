// Rain on the cockpit glass as separate drops of water. Each one sticks until what pulls
// at it is stronger than its grip: gravity, the aircraft's own movement (a drop is thrown
// sideways in a skid, forwards under braking) and the air streaming over the pane. Then it
// runs, swallows the drops in its way, leaves smaller ones behind, and stops again.
//
// Lengths in metres, deck axes: +X starboard, +Y up, -Z nose. No graphics here.
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const unit = (a) => {
  const l = Math.hypot(...a) || 1;
  return a.map((v) => v / l);
};
/** The flight model's body axes (ahead, right, down) in deck axes. */
export const toDeck = ([ahead, right, down]) => [right, -down, -ahead];

const GRIP = 3e-5, // holds a drop of radius r against GRIP / r^2, m/s2
  DRAG = 5e-5, // the air pulls at it with DRAG * density * speed^2 / r, m/s2
  FASTEST = 2.6, // m/s along the glass
  BIG = 0.0052, // a drop larger than this breaks up
  FALL = 8.5; // m/s, rain in still air
const CELL = 0.011,
  BUCKETS = 4096;

/**
 * A flat pane: its outward normal, and level (u) and rising (v) directions along it.
 * low and high bound it in those coordinates, measured from the deck's origin.
 */
export function pane(normal, points) {
  const n = unit(normal),
    level = unit(cross([0, 1, 0], n)),
    // Front panes count to starboard, side panes aft.
    u = (Math.abs(level[0]) > Math.abs(level[2]) ? level[0] : level[2]) < 0 ? level.map((v) => -v) : level,
    up = cross(n, u),
    v = up[1] < 0 ? up.map((k) => -k) : up,
    low = [Infinity, Infinity],
    high = [-Infinity, -Infinity];
  for (const p of points)
    [dot(p, u), dot(p, v)].forEach((k, i) => {
      low[i] = Math.min(low[i], k);
      high[i] = Math.max(high[i], k);
    });
  return { n, u, v, low, high, area: (high[0] - low[0]) * (high[1] - low[1]), rain: 0, wet: 0, pull: [0, 0], air: [0, 0], run: [0, 0] };
}

export class GlassWater {
  constructor(panes, { most = 1800, random = Math.random } = {}) {
    this.panes = panes;
    this.most = most;
    this.random = random;
    this.count = 0;
    const field = () => new Float32Array(most);
    this.x = field();
    this.y = field();
    this.vx = field();
    this.vy = field();
    this.r = field();
    this.seed = field();
    this.since = field(); // distance run since it last left some water behind
    this.of = new Uint8Array(most);
    this.heads = new Int32Array(BUCKETS).fill(-1);
    this.next = new Int32Array(most);
    this.owed = panes.map(() => 0);
    this.spare = 0;
  }
  clear() {
    this.count = 0;
  }
  add(k, x, y, r, vx = 0, vy = 0) {
    const { low, high } = this.panes[k];
    if (x < low[0] || x > high[0] || y < low[1] || y > high[1]) return -1;
    let i = this.count;
    // With no room left, a drop somewhere makes way.
    if (i >= this.most) {
      i = this.spare = (this.spare + 1 + Math.floor(this.random() * 7)) % this.most;
      if (this.r[i] > r * 1.3 && Math.hypot(this.vx[i], this.vy[i]) > 0.01) return -1;
    } else this.count++;
    this.of[i] = k;
    this.x[i] = x;
    this.y[i] = y;
    this.r[i] = r;
    this.vx[i] = vx;
    this.vy[i] = vy;
    this.seed[i] = this.random();
    this.since[i] = 0;
    return i;
  }
  /** Rain strikes: it joins a drop already there, or makes a new one. */
  land(k, x, y, r) {
    const a = Math.floor(x / CELL),
      b = Math.floor(y / CELL);
    for (let da = -1; da <= 1; da++)
      for (let db = -1; db <= 1; db++)
        for (let j = this.heads[this.bucket(k, a + da, b + db)]; j >= 0; j = this.next[j]) {
          if (j >= this.count || this.of[j] !== k) continue;
          const reach = (this.r[j] + r) * 0.95;
          if ((this.x[j] - x) ** 2 + (this.y[j] - y) ** 2 > reach * reach) continue;
          this.r[j] = Math.min(BIG, Math.cbrt(this.r[j] ** 3 + r ** 3));
          return;
        }
    this.add(k, x, y, r);
  }
  remove(i) {
    const last = --this.count;
    if (i === last) return;
    for (const f of [this.x, this.y, this.vx, this.vy, this.r, this.seed, this.since, this.of]) f[i] = f[last];
  }
  /** How hard rain drives against each pane, as a share of what falls on level ground. */
  static exposure(pane, air, down) {
    const drops = [0, 1, 2].map((i) => air[i] + down[i] * FALL);
    return Math.max(0, -dot(drops, pane.n)) / FALL;
  }
  /**
   * felt: gravity less the aircraft's acceleration, m/s2. air: the wind over the aircraft,
   * m/s. Both in deck axes. Each pane's `rain` (0-1) says how hard it is raining on it.
   */
  step(dt, { felt, air, density = 1.2, warmth = 0, wiper = null }) {
    const { panes, random } = this;
    panes.forEach((p, k) => {
      const facing = dot(air, p.n);
      p.pull = [dot(felt, p.u), dot(felt, p.v)];
      // Air that meets the pane head on spreads along it; in the lee it only trickles.
      const lee = facing > 0 ? 0.55 : 1;
      p.air = [dot(air, p.u) * lee, dot(air, p.v) * lee];
      const speed = Math.hypot(...p.air);
      // The film of water between the drops goes the same way, for the shader's ripples.
      const film = Math.min(1.6, speed * speed * 0.0011);
      for (const i of [0, 1]) p.run[i] = (p.run[i] + dt * (p.pull[i] * 0.011 + (p.air[i] / (speed || 1)) * film)) % 500;
      this.owed[k] += dt * p.area * 240 * p.rain * (0.25 + p.rain);
      // Fast air shatters the drops as they strike.
      const shatter = 1 / (1 + speed / 130);
      for (; this.owed[k] >= 1; this.owed[k]--) {
        const x = p.low[0] + random() * (p.high[0] - p.low[0]),
          y = p.low[1] + random() * (p.high[1] - p.low[1]),
          b = random(),
          r = (0.0008 + 0.0021 * b * b * b * (0.5 + p.rain) + 0.0004 * random()) * shatter;
        this.land(k, x, y, r);
        // A big one splashes: beads thrown along the airflow.
        if (r > 0.0014 * shatter)
          for (let i = 0; i < 2; i++) this.add(k, x + (random() - 0.5) * 0.012 + p.air[0] * 1.5e-4, y + (random() - 0.5) * 0.012 + p.air[1] * 1.5e-4, r * 0.3);
      }
    });
    if (wiper) this.wipe(wiper);
    this.sort();
    const { x, y, vx, vy, r, of, since } = this;
    for (let i = this.count - 1; i >= 0; i--) {
      const p = panes[of[i]],
        wind = Math.hypot(p.air[0], p.air[1]);
      // Dries: slowly by itself, faster in the airflow and on heated glass.
      r[i] -= dt * (6e-6 + 1.6e-6 * wind + 1.4e-5 * warmth);
      if (r[i] < 0.00022) {
        this.remove(i);
        continue;
      }
      const size = r[i],
        drag = (DRAG * density * wind) / size;
      let fx = p.pull[0] + drag * p.air[0],
        fy = p.pull[1] + drag * p.air[1];
      const force = Math.hypot(fx, fy),
        speed = Math.hypot(vx[i], vy[i]);
      // Glass is never evenly clean, so a drop halts here and slips there.
      const spot = Math.sin(x[i] * 611 + of[i]) * Math.sin(y[i] * 533 + 1.7) + 0.5 * Math.sin(x[i] * 1490) * Math.sin(y[i] * 1310);
      const grip = (GRIP / (size * size)) * (1 + 0.38 * spot) * (speed > 0.004 ? 0.62 : 1);
      if (force <= grip) {
        vx[i] = vy[i] = 0;
        continue;
      }
      const along = Math.min(FASTEST, (force - grip) * 0.034 * (size / 0.0025) ** 1.4 + 0.012);
      // It wanders from side to side as it feels its way over the glass.
      const veer = 0.34 * Math.sin((x[i] * fy - y[i] * fx) / force * 90 + this.seed[i] * 40 + (x[i] * fx + y[i] * fy) / force * 70) / (1 + wind / 18);
      [fx, fy] = [(fx - fy * veer) / force, (fy + fx * veer) / force];
      const k = 1 - Math.exp(-dt / 0.045);
      vx[i] += (fx * along - vx[i]) * k;
      vy[i] += (fy * along - vy[i]) * k;
      const dx = vx[i] * dt,
        dy = vy[i] * dt;
      x[i] += dx;
      y[i] += dy;
      if (x[i] < p.low[0] || x[i] > p.high[0] || y[i] < p.low[1] || y[i] > p.high[1]) {
        this.remove(i);
        continue;
      }
      since[i] += Math.hypot(dx, dy);
      if (size > 0.0011 && since[i] > size * (3.2 + 5 * this.seed[i]) * (1 + wind / 14)) {
        // Water left behind on the path it came.
        since[i] = 0;
        const b = size * (0.2 + 0.2 * random());
        if (this.add(of[i], x[i] - fx * size * 1.7 + (random() - 0.5) * size * 0.5, y[i] - fy * size * 1.7 + (random() - 0.5) * size * 0.5, b) >= 0) r[i] = Math.cbrt(size ** 3 - b ** 3);
      }
      this.swallow(i);
    }
  }
  sort() {
    this.heads.fill(-1);
    for (let i = 0; i < this.count; i++) {
      const h = this.bucket(this.of[i], Math.floor(this.x[i] / CELL), Math.floor(this.y[i] / CELL));
      this.next[i] = this.heads[h];
      this.heads[h] = i;
    }
    this.sorted = this.count;
  }
  bucket(k, a, b) {
    return ((a * 73856093) ^ (b * 19349663) ^ (k * 83492791)) & (BUCKETS - 1);
  }
  /** A running drop takes in those it touches. They are only marked here, and dry up on the next step. */
  swallow(i) {
    const { x, y, vx, vy, r, of } = this,
      a = Math.floor(x[i] / CELL),
      b = Math.floor(y[i] / CELL);
    for (let da = -1; da <= 1; da++)
      for (let db = -1; db <= 1; db++)
        for (let j = this.heads[this.bucket(of[i], a + da, b + db)]; j >= 0; j = this.next[j]) {
          if (j === i || j >= this.count || of[j] !== of[i] || r[j] <= 0 || r[j] > r[i]) continue;
          const reach = (r[i] + r[j]) * 0.92,
            dx = x[j] - x[i],
            dy = y[j] - y[i];
          if (dx * dx + dy * dy > reach * reach) continue;
          const [mi, mj] = [r[i] ** 3, r[j] ** 3],
            m = mi + mj;
          vx[i] = (vx[i] * mi + vx[j] * mj) / m;
          vy[i] = (vy[i] * mi + vy[j] * mj) / m;
          r[i] = Math.min(BIG, Math.cbrt(m));
          r[j] = 0;
        }
  }
  /**
   * The blades carry off what they cross and let it go where they turn round.
   * blades: [{ of, x, y }] pivots; angles are from the pane's rising direction.
   */
  wipe({ blades, inner, outer, from, to, turned }) {
    const [a, b] = from < to ? [from, to] : [to, from];
    if (b - a > 1e-6)
      for (let i = this.count - 1; i >= 0; i--) {
        const blade = blades.find((w) => w.of === this.of[i]);
        if (!blade) continue;
        const dx = this.x[i] - blade.x,
          dy = this.y[i] - blade.y,
          d = Math.hypot(dx, dy);
        if (d < inner || d > outer) continue;
        const angle = Math.atan2(dx, dy);
        if (angle < a - 0.004 || angle > b + 0.004) continue;
        blade.load = Math.min(6e-7, (blade.load || 0) + this.r[i] ** 3);
        this.remove(i);
      }
    if (!turned) return;
    for (const w of blades) {
      // What the rubber gathered runs down from the edge of the sweep.
      const n = Math.min(9, Math.floor((w.load || 0) / 6e-9)),
        way = Math.sign(turned.way),
        edge = turned.angle + way * 0.02;
      for (let i = 0; i < n; i++) {
        const d = inner + (outer - inner) * (0.15 + 0.85 * this.random());
        this.add(w.of, w.x + Math.sin(edge) * d, w.y + Math.cos(edge) * d, 0.0013 + 0.0014 * this.random());
      }
      w.load = 0;
    }
  }
}
