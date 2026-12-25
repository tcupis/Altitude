// Airfields near the aircraft: loads each one from a worker, draws it, keeps it in
// place and answers questions about stands and taxi routes.
import { by } from './kinds.js';
import * as T from 'three';
import { DEG, R, leg, offset } from './guidance.js';
import { PARKED } from './geo/airfield.js';
import { localFrame } from './geo/airfield-ground.js';
import { pavement, fenceMaterial } from './airfield-surfaces.js';
import { fieldLamps } from './airfield-lights.js';
import { instances, signs } from './airfield-props.js';
import { ParkedJets, livery } from './parked-jets.js';
import { routesTo, roundCorners } from './route.js';

const LOAD = 9000,
  KEEP = 15000;
// Where a jet bridge meets each airliner: height, and distance from the centreline.
const DOOR = { jumbo: [6.2, 3.1], wide: [4.7, 2.7], narrow: [3.6, 1.6], regional: [3.2, 1.3] };
// Runway rows as the workers want them.
export const rowOf = (r) => {
  const [a, b] = r.ends;
  return { lat: a.lat, lon: a.lon, la: b.lat, lo: b.lon, width: r.width, size: r.size, paved: r.paved, lit: r.lit, approx: r.approx, name: a.end, other: b.end };
};

export class Airfields {
  constructor(scene) {
    this.scene = scene;
    this.fields = new Map(); // code: { state, data, group }
    this.jobs = new Map();
    this.id = 0;
    this.fence = fenceMaterial();
  }
  ask(message) {
    if (!this.worker) {
      this.worker = new Worker(new URL('./geo/tile-worker.js', import.meta.url), { type: 'module', name: 'Airfields' });
      this.worker.onmessage = ({ data }) => {
        const job = this.jobs.get(data.id);
        this.jobs.delete(data.id);
        if (data.error) job?.reject(new Error(data.error));
        else job?.resolve(data);
      };
      this.worker.onerror = (e) => {
        for (const job of this.jobs.values()) job.reject(new Error(e.message));
        this.jobs.clear();
        // The next request starts a new worker.
        this.worker.onerror = null;
        this.worker.terminate();
        this.worker = null;
      };
    }
    const id = ++this.id;
    return new Promise((resolve, reject) => {
      this.jobs.set(id, { resolve, reject });
      this.worker.postMessage({ ...message, id });
    });
  }
  // Runways of one airport, as strips from navigation.js.
  load(code, strips, around = strips) {
    let f = this.fields.get(code);
    if (f && (f.state !== 'failed' || performance.now() < f.retry)) return f;
    const size = strips[0].size || 0;
    f = { code, state: 'loading', strips };
    this.fields.set(code, f);
    this.ask({ type: 'airfield', rows: strips.map(rowOf), around: around.map(rowOf), reach: [500, 900, 1300][size], z: this.level || 14 })
      .then(({ field }) => {
        if (this.fields.get(code) !== f) return;
        f.data = field;
        f.frame = localFrame(field.lat, field.lon, field.heading);
        f.state = 'ready';
        this.build(f);
        this.changed = true;
      })
      .catch((error) => {
        console.warn('Airfield unavailable', code, error.message);
        f.state = 'failed';
        f.retry = performance.now() + 20000;
      });
    return f;
  }
  build(f) {
    const d = f.data,
      group = (f.group = new T.Group());
    group.name = 'Airfield ' + f.code;
    for (const [name, s] of [['Pavement', d.pavement], ['Markings', d.paint]]) {
      if (!s.position.length) continue;
      const g = new T.BufferGeometry();
      g.setAttribute('position', new T.BufferAttribute(s.position, 3));
      g.setAttribute('kind', new T.BufferAttribute(s.kind, 1));
      g.setAttribute('glow', new T.BufferAttribute(s.glow, 1));
      g.setAttribute('run', new T.BufferAttribute(new Float32Array(s.kind.length * 2), 2));
      // Level enough that one normal shades it without seams.
      const up = new Float32Array(s.position.length);
      for (let i = 1; i < up.length; i += 3) up[i] = 1;
      g.setAttribute('normal', new T.BufferAttribute(up, 3));
      const m = new T.Mesh(g, pavement);
      m.receiveShadow = true;
      m.name = 'Airfield ' + name;
      group.add(m);
    }
    if (d.fence.position.length) {
      const g = new T.BufferGeometry();
      g.setAttribute('position', new T.BufferAttribute(d.fence.position, 3));
      g.setAttribute('uv', new T.BufferAttribute(d.fence.uv, 2));
      g.computeVertexNormals();
      f.web = new T.Mesh(g, this.fence);
      group.add(f.web);
    }
    const put = (p, y, turn, scale = [1, 1, 1]) =>
      new T.Matrix4().compose(new T.Vector3(p[0], y, -p[1]), new T.Quaternion().setFromAxisAngle(new T.Vector3(0, 1, 0), turn), new T.Vector3(...scale));
    const add = (name, items) => {
      if (items.length) group.add(...instances(name, items));
    };
    if (d.vehicles.length)
      for (const type of new Set(d.vehicles.map((v) => v.type)))
        add(type, d.vehicles.filter((v) => v.type === type).map((v) => ({ matrix: put([v.p[0], -v.p[2]], v.p[1], -v.turn) })));
    add('mast', d.masts.map((m) => ({ matrix: put([m[0], -m[2]], m[1], 0) })));
    if (d.tower) {
      const k = d.tower;
      const [shaft, cab] = instances('tower', [{ matrix: put(k.p, k.y, 0, [1, k.h, 1]) }]);
      cab.setMatrixAt(0, put(k.p, k.y + k.h, 0.3));
      if (!k.mapped) group.add(shaft);
      group.add(cab);
    }
    const boards = signs(d.holds);
    if (boards) group.add((f.boards = boards));
    const lamps = fieldLamps(d);
    if (lamps) f.lamps = lamps;
    this.park(f);
    this.scene.add(group);
    if (f.lamps) this.lampScene?.add(f.lamps);
  }
  // Parked aircraft and jet bridges. `clear` says which stands to leave empty.
  park(f, clear) {
    const d = f.data;
    f.parked?.forEach((m) => {
      f.group.remove(m);
      m.dispose();
    });
    f.parked = [];
    const add = (name, items) => {
      if (!items.length) return;
      const list = instances(name, items);
      f.parked.push(...list);
      f.group.add(...list);
    };
    const at = (p, y, d, scale) =>
      new T.Matrix4().compose(new T.Vector3(p[0], y, -p[1]), new T.Quaternion().setFromAxisAngle(new T.Vector3(0, 1, 0), -Math.atan2(d[0], d[1])), new T.Vector3(...(scale || [1, 1, 1])));
    const taken = d.stands.filter((s) => s.used && !clear?.(s));
    const place = (s, i) => ({ type: s.type, matrix: at(s.p, s.y, s.d), colour: livery(i * 7 + (s.ref.charCodeAt(0) || 3) + (i >> 2)) });
    add('light', taken.filter((s) => s.type === 'light').map(place));
    f.jets?.dispose();
    f.jets = new ParkedJets(taken.filter((s) => s.type !== 'light').map(place), () => (this.changed = true));
    f.group.add(f.jets.group);
    // A bridge from the gate to the front left door.
    const bridges = [],
      posts = [];
    for (const s of taken) {
      if (!s.gate || s.type === 'light') continue;
      const k = PARKED[s.type],
        [h, side] = DOOR[s.type],
        door = [s.p[0] + s.d[0] * k.length * 0.4 - s.d[1] * side, s.p[1] + s.d[1] * k.length * 0.4 + s.d[0] * side],
        dx = door[0] - s.gate[0],
        dy = door[1] - s.gate[1],
        l = Math.hypot(dx, dy);
      if (l < 5 || l > 65) continue;
      bridges.push({ matrix: at([(door[0] + s.gate[0]) / 2, (door[1] + s.gate[1]) / 2], Math.max(s.y, s.gateY) + h, [dx / l, dy / l], [2.6, 2.7, l]) });
      posts.push({ matrix: at([s.gate[0] + dx * 0.78, s.gate[1] + dy * 0.78], s.y, [0, 1], [1.6, h - 1, 1.6]) });
    }
    add('bridge', bridges);
    add('post', posts);
    this.changed = true;
  }
  drop(f) {
    f.jets?.dispose();
    f.group?.traverse((m) => {
      if (m.isInstancedMesh) m.dispose();
      else if (m.isMesh) m.geometry.dispose();
    });
    if (f.boards) {
      f.boards.material.map.dispose();
      f.boards.material.dispose();
    }
    if (f.group) this.scene.remove(f.group);
    if (f.lamps) {
      f.lamps.removeFromParent();
      f.lamps.geometry.dispose();
    }
    this.fields.delete(f.code);
  }
  // strips: runways within range, nearest airports first in `near`.
  update(frame, strips) {
    const level = frame.quality === 0 ? 13 : 14;
    if (level !== this.level) {
      for (const f of [...this.fields.values()]) this.drop(f);
      this.level = level;
    }
    const now = performance.now();
    if (now - (this.checked || 0) > 1000) {
      this.checked = now;
      const airports = new Map();
      for (const r of strips) {
        if (r.airport === 'EGLL') continue;
        const a = airports.get(r.airport) || { distance: Infinity };
        a.distance = Math.min(a.distance, leg(frame, r).distance - r.length);
        airports.set(r.airport, a);
      }
      const near = [...airports].filter(([, a]) => a.distance < LOAD && frame.alt < 9000).sort((a, b) => a[1].distance - b[1].distance);
      for (const [code] of near.slice(0, 4)) {
        const own = strips.filter((r) => r.airport === code);
        // Neighbouring airfields shape the same ground.
        this.load(code, own, strips.filter((r) => leg(r, own[0]).distance < 12000));
      }
      const order = near.map(([code]) => code);
      for (const f of [...this.fields.values()]) {
        if (f.state === 'loading') continue;
        const distance = leg(frame, f.strips[0]).distance - f.strips[0].length;
        if (distance > KEEP || (order.indexOf(f.code) > 5 && f.group)) this.drop(f);
      }
    }
    for (const f of this.fields.values()) {
      if (!f.group) continue;
      this.place(f, frame);
      const distance = leg(frame, f.data).distance;
      if (f.jets) {
        const [x, along] = f.frame.to(frame.lat, frame.lon);
        f.jets.update(x, frame.alt - f.data.base, -along);
      }
      if (f.web) f.web.visible = distance < 5000;
      if (f.boards) f.boards.material.emissiveIntensity = 0.05 + 0.5 * (1 - Math.min(1, frame.sun ?? 1));
    }
  }
  place(f, frame) {
    const d = f.data,
      far = offset(d, d.heading, 1000);
    this.v ??= [0, 1, 2, 3].map(() => new T.Vector3());
    this.m ??= new T.Matrix4();
    const [a, b, up, right] = this.v;
    frame.project(d.lat, d.lon, 0, a);
    frame.project(far.lat, far.lon, 0, b);
    up.copy(a);
    up.y += R;
    up.normalize();
    b.sub(a).addScaledVector(up, -b.dot(up)).normalize().negate();
    right.crossVectors(up, b);
    // Distances grow a little with height above sea level.
    const k = 1 + d.base / R;
    for (const g of [f.group, f.lamps]) {
      if (!g) continue;
      g.quaternion.setFromRotationMatrix(this.m.makeBasis(right, up, b));
      g.position.copy(a);
      g.scale.set(k, 1, k);
    }
  }
  // Where to begin and the way to a runway, or null when the map has no route.
  // Returns { lat, lon, heading, path, name }, path in local metres.
  departure(f, end, type) {
    const jet = type === 'a380';
    const d = f.data;
    const runway = d.runways.find((r) => r.name === end.end || r.other === end.end);
    if (!runway) return null;
    // Distances along the runway from the end in use, 30 m beyond which is its entry node.
    const which = runway.name === end.end ? 0 : 1,
      first = d.nodes[runway.entry[which]],
      last = d.nodes[runway.entry[1 - which]],
      span = Math.hypot(last[0] - first[0], last[1] - first[1]),
      way = [(last[0] - first[0]) / span, (last[1] - first[1]) / span],
      on = (s, x = 0) => [first[0] + way[0] * (s - 30) + way[1] * x, first[1] + way[1] * (s - 30) - way[0] * x];
    // Join at the taxiway nearest the end. If that leaves too little, backtrack.
    const joins = new Set(d.edges.filter((e) => !e[2]).flatMap((e) => [e[0], e[1]]));
    let goal = -1,
      start = Infinity;
    for (const k of joins) {
      const [x, y] = [d.nodes[k][0] - first[0], d.nodes[k][1] - first[1]],
        s = x * way[0] + y * way[1] + 30;
      if (Math.abs(x * way[1] - y * way[0]) < 1.5 && s > -5 && s < start) {
        start = s;
        goal = k;
      }
    }
    const back = goal < 0 || (span + 60 - start < by(type, 2300, 550, 1500) && start > 80);
    if (back) {
      if (jet) return null;
      goal = runway.entry[which];
    }
    const routes = routesTo(d, goal),
      size = { jumbo: 0, wide: 0, narrow: 60, regional: 400, light: 5000 };
    const score = (s) => routes.cost(s.node) + (jet ? size[s.type] * 4 : s.type === 'light' ? 0 : 3000);
    const stands = d.stands.filter((s) => s.node !== undefined && routes.cost(s.node) < 3900 * 3).sort((a, b) => score(a) - score(b));
    const stand = jet ? stands.find((s) => s.type !== 'light') : stands[0];
    if (!stand) return null;
    let trail = routes.path(stand.node);
    const small = !jet && stand.type === 'light';
    // Light aircraft leave their parking place. Airliners start after pushback, on the taxi line.
    if (small) trail = [stand.p, ...trail];
    if (back) {
      // Turn round within the width of the runway.
      const r = Math.min(9, end.width / 2 - 2.5);
      trail.pop();
      trail.push(on(70), on(44, -r), on(30, -r * 0.7), on(24), on(30, r * 0.7), on(44, r), on(70, r * 0.5), on(100), on(150));
    } else trail.push(on(start + (jet ? 170 : 60)));
    const path = roundCorners(trail, by(type, 48, 13, 15));
    if (path.length < 2) return null;
    const half = by(type, 42, 8, 9);
    const gap = (p) => {
      let best = Infinity;
      for (let i = 1; i < path.length; i++) {
        const [a, b] = [path[i - 1], path[i]],
          x = b[0] - a[0],
          y = b[1] - a[1],
          t = Math.max(0, Math.min(1, ((p[0] - a[0]) * x + (p[1] - a[1]) * y) / (x * x + y * y || 1)));
        best = Math.min(best, Math.hypot(p[0] - a[0] - x * t, p[1] - a[1] - y * t));
      }
      return best;
    };
    this.park(f, (s) => s === stand || gap(s.p) < half + PARKED[s.type].span * 0.5);
    // Face along the route, not along a short first piece of it.
    const ahead = path.find((p) => Math.hypot(p[0] - path[0][0], p[1] - path[0][1]) > (jet ? 35 : 8)) || path.at(-1),
      [lat, lon] = f.frame.from(...path[0]),
      heading = (d.heading + Math.atan2(ahead[0] - path[0][0], ahead[1] - path[0][1]) / DEG + 360) % 360;
    return { lat, lon, heading, path, name: stand.ref ? 'Stand ' + stand.ref : 'the apron' };
  }
}
