// Rigid-body contact between the aircraft's hull points and the solids and
// ground around it. World axes are metres east (x), up (y) and south (z) from
// an anchor near the aircraft; body axes are forward, right and down.
import { HULL, PARTS } from './hull.js';
import { STRIDE, insidePrism, hitPrism } from './geo/solids.js';
import { wingOffset } from './structure.js';

const GEAR = PARTS.indexOf('gear'),
  SLOP = 0.015; // left between the hull and a solid it touched

// Radii of gyration (m) in roll, pitch and yaw, from Raymer's statistics for
// the span and length of each type.
const BODY = {
  a380: { gyration: [10.0, 13.3, 17.7] },
  c172: { gyration: [1.33, 1.6, 1.94] },
  f16: { gyration: [1.0, 2.55, 2.75] },
};

const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];

// North/east/down to world axes and back.
export const toWorld = ([n, e, d]) => [e, -d, -n];
export const toNed = ([x, y, z]) => [-z, x, -y];

// Columns are the body axes in world coordinates.
function basis([w, x, y, z]) {
  return [
    toWorld([1 - 2 * (y * y + z * z), 2 * (x * y + w * z), 2 * (x * z - w * y)]),
    toWorld([2 * (x * y - w * z), 1 - 2 * (x * x + z * z), 2 * (y * z + w * x)]),
    toWorld([2 * (x * z + w * y), 2 * (y * z - w * x), 1 - 2 * (x * x + y * y)]),
  ];
}

export class Hull {
  constructor(type) {
    this.points = HULL[type];
    this.count = this.points.length / 4;
    this.type = type;
    this.lost = new Uint8Array(this.count); // points on parts that have come off
    this.crumpled = new Uint8Array(this.count); // folded flat against a wall, so no longer held by it
    this.gyration = BODY[type].gyration;
    this.reach = 0;
    for (let i = 0; i < this.points.length; i += 4) this.reach = Math.max(this.reach, Math.hypot(this.points[i], this.points[i + 1], this.points[i + 2]));
    this.before = new Float64Array(this.count * 3);
    this.after = new Float64Array(this.count * 3);
    this.out = { nx: 0, ny: 0, nz: 0, depth: 0 };
  }

  // Leaves out the points for which gone(forward, right, down, gear) is true.
  trim(gone) {
    const H = this.points;
    if (!gone) this.crumpled.fill(0);
    for (let i = 0; i < this.count; i++) this.lost[i] = gone?.(H[i * 4], H[i * 4 + 1], H[i * 4 + 2], H[i * 4 + 3] === GEAR) ? 1 : 0;
  }

  // Whether a point of the airframe, [forward, right, down], meets a solid on
  // the way between two poses.
  probe(near, from, to, flex, p) {
    const place = (pose) => {
      const [f, r, d] = basis(pose.rotation),
        c = p[2] - (flex ? wingOffset(this.type, flex, p[1], -p[0]) : 0);
      return [pose.x, pose.y, pose.z].map((v, i) => v + f[i] * p[0] + r[i] * p[1] + d[i] * c);
    };
    const a = place(from),
      b = place(to),
      out = { nx: 0, ny: 0, nz: 0, depth: 0 };
    for (const item of near?.items || []) {
      if (item.soup) {
        const { soup, c, s } = item,
          turn = (q) => [(q[0] - item.x) * c + (q[2] - item.z) * s, q[1] - item.y, -(q[0] - item.x) * s + (q[2] - item.z) * c];
        if (soup.hit(...turn(a), ...turn(b), out)) return true;
      } else if (item.state.active && hitPrism(item.pack, item.index, a[0] - item.x, a[1] - item.y, a[2] - item.z, b[0] - item.x, b[1] - item.y, b[2] - item.z, out)) return true;
    }
    return false;
  }
  // Where the edge of an obstacle crosses a wing or tail surface: the distance
  // from the fuselage (or up the fin) of the innermost point that it touches.
  // hits: blows on that part; axis: 1 across, 2 up; member: which points are its own.
  edge(near, from, to, flex, hits, axis, member) {
    const out = (p) => (axis === 1 ? Math.abs(p[1]) : -p[2]);
    const inner = hits.reduce((a, b) => (out(b.at) < out(a.at) ? b : a)).at;
    // The next point of the same surface towards the root that stays clear.
    const H = this.points;
    let clear = null;
    for (let i = 0; i < this.count; i++) {
      const p = [H[i * 4], H[i * 4 + 1], H[i * 4 + 2]];
      if (this.lost[i] || out(p) >= out(inner) - 0.01 || !member(p) || hits.some((h) => h.at[0] === p[0] && h.at[1] === p[1])) continue;
      // Along the leading edge, so prefer points well forward.
      const score = out(p) + 0.35 * p[0];
      if (!clear || score > clear.score) clear = { p, score };
    }
    if (!clear) return out(inner);
    let a = clear.p,
      b = inner;
    for (let i = 0; i < 7; i++) {
      const m = a.map((v, k) => (v + b[k]) / 2);
      if (this.probe(near, from, to, flex, m)) b = m;
      else a = m;
    }
    return out(b);
  }

  // World positions of every point. `flex` is the state of the wings, which bend
  // as the drawn model does (structure.js), or null.
  spread(pose, flex, target) {
    const [f, r, d] = basis(pose.rotation),
      H = this.points;
    for (let i = 0, k = 0; i < H.length; i += 4, k += 3) {
      const a = H[i],
        b = H[i + 1],
        bend = flex ? wingOffset(this.type, flex, b, -a) : 0,
        c = H[i + 2] - bend;
      target[k] = pose.x + f[0] * a + r[0] * b + d[0] * c;
      target[k + 1] = pose.y + f[1] * a + r[1] * b + d[1] * c;
      target[k + 2] = pose.z + f[2] * a + r[2] * b + d[2] * c;
    }
    return target;
  }

  // Solids that already overlap the aircraft when they appear (a tile that has
  // just loaded, or a stand drawn too close) are ignored until it is clear.
  admit(near, pose, flex) {
    let P = null;
    for (const item of near.items) {
      if (item.soup || item.checked === near.stamp) continue;
      item.checked = near.stamp;
      if (item.state.active) continue;
      P ??= this.spread(pose, flex, this.before);
      item.state.active = true;
      for (let k = 0; k < P.length && item.state.active; k += 3)
        if (!this.lost[k / 3] && insidePrism(item.pack, item.index, P[k] - item.x, P[k + 1] - item.y, P[k + 2] - item.z)) item.state.active = false;
    }
  }

  // Contacts made by moving from the points in `before` to those in `after`.
  // ground: { height(x, z), slack } or null. gear: whether the wheels are down.
  // wheels: points that roll on the ground, when the legs are not modelled.
  touch(near, pose, ground, gear, contacts, wheels = null) {
    const P = this.before,
      Q = this.after,
      H = this.points,
      R = this.reach,
      out = this.out;
    contacts.length = 0;
    const add = (k, solid) =>
      contacts.push({ i: k / 3, at: [H[(k / 3) * 4], H[(k / 3) * 4 + 1], H[(k / 3) * 4 + 2]], r: [Q[k] - pose.x, Q[k + 1] - pose.y, Q[k + 2] - pose.z], n: [out.nx, out.ny, out.nz], depth: out.depth, part: PARTS[H[(k / 3) * 4 + 3]], solid, jn: 0 });
    for (const item of near?.items || []) {
      if (item.soup) {
        const { soup, c, s } = item,
          dx = pose.x - item.x,
          dy = pose.y - item.y,
          dz = pose.z - item.z,
          lx = dx * c + dz * s,
          lz = -dx * s + dz * c;
        if (lx + R < soup.lo[0] || lx - R > soup.hi[0] || dy + R < soup.lo[1] || dy - R > soup.hi[1] || lz + R < soup.lo[2] || lz - R > soup.hi[2]) continue;
        for (let k = 0; k < Q.length; k += 3) {
          if (this.lost[k / 3] || this.crumpled[k / 3] || (!gear && H[(k / 3) * 4 + 3] === GEAR)) continue;
          const ax = P[k] - item.x,
            az = P[k + 2] - item.z,
            bx = Q[k] - item.x,
            bz = Q[k + 2] - item.z;
          if (!soup.hit(ax * c + az * s, P[k + 1] - item.y, -ax * s + az * c, bx * c + bz * s, Q[k + 1] - item.y, -bx * s + bz * c, out)) continue;
          const nx = out.nx;
          out.nx = nx * c - out.nz * s;
          out.nz = nx * s + out.nz * c;
          add(k, true);
        }
        continue;
      }
      if (!item.state.active) continue;
      const I = item.pack.items,
        j = item.index * STRIDE,
        x = pose.x - item.x,
        y = pose.y - item.y,
        z = pose.z - item.z;
      if (x + R < I[j + 4] || x - R > I[j + 6] || z + R < I[j + 5] || z - R > I[j + 7] || y - R > I[j + 3] + I[j + 13] || y + R < I[j + 2]) continue;
      for (let k = 0; k < Q.length; k += 3) {
        if (this.lost[k / 3] || this.crumpled[k / 3] || (!gear && H[(k / 3) * 4 + 3] === GEAR)) continue;
        if (hitPrism(item.pack, item.index, P[k] - item.x, P[k + 1] - item.y, P[k + 2] - item.z, Q[k] - item.x, Q[k + 1] - item.y, Q[k + 2] - item.z, out)) add(k, true);
      }
    }
    if (ground)
      for (let k = 0; k < Q.length; k += 3) {
        if (this.lost[k / 3] || H[(k / 3) * 4 + 3] === GEAR) continue;
        const depth = ground.height(Q[k], Q[k + 2]) - Q[k + 1];
        if (depth <= ground.slack) continue;
        const e = 2,
          gx = (ground.height(Q[k] + e, Q[k + 2]) - ground.height(Q[k] - e, Q[k + 2])) / (2 * e),
          gz = (ground.height(Q[k], Q[k + 2] + e) - ground.height(Q[k], Q[k + 2] - e)) / (2 * e),
          l = Math.hypot(gx, 1, gz);
        out.nx = -gx / l;
        out.ny = 1 / l;
        out.nz = -gz / l;
        out.depth = depth / l;
        add(k, false);
      }
    if (ground && wheels?.length) {
      const [f, r, d] = basis(pose.rotation);
      for (const [a, b, c] of wheels) {
        const at = [0, 1, 2].map((i) => f[i] * a + r[i] * b + d[i] * c),
          depth = ground.height(pose.x + at[0], pose.z + at[2]) - pose.y - at[1];
        if (depth > 0) contacts.push({ at: [a, b, c], r: at, n: [0, 1, 0], depth, part: 'gear', solid: false, wheel: f, jn: 0 });
      }
    }
    return contacts;
  }

  // Applies contact impulses to velocity and angular velocity (world axes,
  // changed in place). Returns the fastest approach speed before the impulses.
  bounce(contacts, pose, velocity, spin, { solidFriction = 0.35, groundFriction = 0.45, restitution = 0.06 } = {}) {
    const axes = basis(pose.rotation),
      inverse = this.gyration.map((g) => 1 / (g * g));
    // Inverse inertia per unit mass, turned into world axes.
    const turn = (v) => {
      const out = [0, 0, 0];
      for (let k = 0; k < 3; k++) {
        const a = dot(axes[k], v) * inverse[k];
        for (let i = 0; i < 3; i++) out[i] += axes[k][i] * a;
      }
      return out;
    };
    const at = (r) => {
      const w = cross(spin, r);
      return [velocity[0] + w[0], velocity[1] + w[1], velocity[2] + w[2]];
    };
    const push = (c, d, j) => {
      const w = turn(cross(c.r, d));
      for (let i = 0; i < 3; i++) {
        velocity[i] += d[i] * j;
        spin[i] += w[i] * j;
      }
    };
    const give = (c, d) => 1 + dot(cross(turn(cross(c.r, d)), c.r), d);
    let worst = 0,
      hardest = null;
    for (const c of contacts) {
      const approach = -dot(at(c.r), c.n);
      c.jn = c.jt = 0;
      c.speed = Math.max(0, approach);
      c.give = give(c, c.n);
      c.target = approach > 1.5 ? approach * restitution : 0;
      if (approach > worst) {
        worst = approach;
        hardest = c;
      }
    }
    for (let pass = 0; pass < 10; pass++)
      for (const c of contacts) {
        const vn = dot(at(c.r), c.n),
          total = Math.max(0, c.jn + (c.target - vn) / c.give),
          j = total - c.jn;
        c.jn = total;
        if (j) push(c, c.n, j);
        const v = at(c.r),
          along = dot(v, c.n),
          slide = v.map((a, i) => a - c.n[i] * along);
        // A wheel rolls freely ahead and drags sideways.
        if (c.wheel) {
          const roll = dot(slide, c.wheel) * 0.94;
          for (let i = 0; i < 3; i++) slide[i] -= c.wheel[i] * roll;
        }
        const speed = Math.hypot(...slide);
        if (speed < 1e-5 || !c.jn) continue;
        const d = slide.map((a) => -a / speed);
        // Friction over all passes never exceeds its share of the normal force.
        const most = Math.max(0, (c.solid ? solidFriction : groundFriction) * c.jn - c.jt),
          drag = Math.min(speed / give(c, d), most);
        c.jt += drag;
        push(c, d, drag);
      }
    // An airframe crumples in a hard hit, so little of it comes back as a bounce.
    if (worst > 3) {
      const away = dot(velocity, hardest.n),
        most = 0.4 + worst * 0.03,
        keep = 1 - Math.min(0.4, worst / 60);
      for (let i = 0; i < 3; i++) {
        if (away > most) velocity[i] -= hardest.n[i] * (away - most);
        spin[i] *= keep;
      }
    }
    return { speed: worst, contact: hardest };
  }

  // A single blow: momentum per unit mass along `n` at the lever `r` (world axes).
  kick(pose, velocity, spin, r, n, j) {
    const axes = basis(pose.rotation),
      w = cross(r, n);
    for (let k = 0; k < 3; k++) {
      const a = (dot(axes[k], w) / this.gyration[k] ** 2) * j;
      for (let i = 0; i < 3; i++) spin[i] += axes[k][i] * a;
    }
    for (let i = 0; i < 3; i++) velocity[i] += n[i] * j;
  }

  // Moves the aircraft from `from` to `to` (poses, `to` is changed), stopping it
  // at whatever it meets. Returns null, or the hardest contact and its speed.
  move({ near = null, from, to, velocity, spin, ground = null, gear = true, flex = null, friction, wheels = null, yields = false }) {
    const contacts = (this.contacts ??= []);
    if (near) this.admit(near, from, flex);
    if (!near?.items.length && !ground) return null;
    this.spread(from, flex, this.before);
    this.spread(to, flex, this.after);
    if (!this.touch(near, to, ground, gear, contacts, wheels).length) return null;
    const hit = this.bounce(contacts, to, velocity, spin, friction);
    const result = { speed: hit.speed, part: (hit.contact || contacts[0]).part, normal: (hit.contact || contacts[0]).n, solid: contacts.some((c) => c.solid), count: contacts.length };
    // Every blow in the aircraft's own axes, for the damage it does.
    const axes = basis(to.rotation);
    result.hits = contacts.map((c) => ({ at: c.at, push: axes.map((a) => dot(a, c.n)), speed: c.speed, give: c.give, part: c.part, r: c.r, n: c.n, solid: c.solid, wheel: !!c.wheel }));
    // Put the hull back outside: first the deepest point, then whatever is left.
    for (let pass = 0; pass < 6; pass++) {
      const deepest = contacts.reduce((a, b) => (b.depth > a.depth ? b : a));
      const shift = deepest.depth + (deepest.solid ? SLOP : 1e-5);
      to.x += deepest.n[0] * shift;
      to.y += deepest.n[1] * shift;
      to.z += deepest.n[2] * shift;
      this.spread(to, flex, this.after);
      if (!this.touch(near, to, ground, gear, contacts, wheels).length) return result;
    }
    // Wedged. The last pose was clear of solids, so go back to it. A wreck gives way
    // where it is caught and comes free.
    if (yields) for (const c of contacts) if (c.solid) this.crumpled[c.i] = 1;
    if (contacts.some((c) => c.solid)) Object.assign(to, { x: from.x, y: from.y, z: from.z, rotation: from.rotation });
    return result;
  }
}
