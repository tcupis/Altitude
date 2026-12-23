// Works out the soft light of a flight deck (see deck-light.js). Run it again after
// changing the shape or colours of the room, with a380 (the default) or c172 at the end:
//   start any static server on the repository (launch.py does), then
//   node flight-sim/tools/bake-deck.cjs http://127.0.0.1:8000 c172
const { Worker, isMainThread, parentPort, workerData } = require('node:worker_threads');
const path = require('node:path');

const BOUNCES = 2, TYPE = process.argv[3] || 'a380';
// Surfaces that shine: a box from the pilot's eye, a brightness, and whether only light
// that goes up can meet it (the floodlights under the glareshield).
const LAMPS = {
  a380: [[0.25, 0.85, 0.72, 9, 0.6, 9, 7], [-0.35, 1.45, -0.42, -0.22, -0.84, -0.69, 5, true]],
  c172: [[0.12, 0.32, 0.1, 9, -0.08, 0.5, 9], [-0.2, 0.64, -0.2, -0.05, -0.75, -0.56, 5, true]],
}[TYPE];

function trace({ rays: RAYS, tris, screens, windows, lamps, open, field, from, to, step, pass, last }) {
  // tris: 9 numbers and an albedo each. A simple box tree over them.
  const count = tris.length / 10, order = new Uint32Array(count).map((_, i) => i), nodes = [];
  const centre = (i, a) => tris[i * 10 + a] + tris[i * 10 + 3 + a] + tris[i * 10 + 6 + a];
  const build = (a, b) => {
    const lo = [9, 9, 9], hi = [-9, -9, -9];
    for (let k = a; k < b; k++) for (let v = 0; v < 9; v++) {
      const x = tris[order[k] * 10 + v];
      if (x < lo[v % 3]) lo[v % 3] = x;
      if (x > hi[v % 3]) hi[v % 3] = x;
    }
    const node = { lo, hi, a, b, l: null, r: null };
    if (b - a > 6) {
      const size = hi.map((h, i) => h - lo[i]), axis = size.indexOf(Math.max(...size));
      order.subarray(a, b).sort((p, q) => centre(p, axis) - centre(q, axis));
      const m = (a + b) >> 1;
      node.l = build(a, m);
      node.r = build(m, b);
    }
    nodes.push(node);
    return node;
  };
  const root = build(0, count);
  let best, hit, front;
  const triangle = (i, o, d) => {
    const t = i * 10, ax = tris[t], ay = tris[t + 1], az = tris[t + 2], e1x = tris[t + 3] - ax, e1y = tris[t + 4] - ay, e1z = tris[t + 5] - az,
      e2x = tris[t + 6] - ax, e2y = tris[t + 7] - ay, e2z = tris[t + 8] - az,
      px = d[1] * e2z - d[2] * e2y, py = d[2] * e2x - d[0] * e2z, pz = d[0] * e2y - d[1] * e2x, det = e1x * px + e1y * py + e1z * pz;
    if (Math.abs(det) < 1e-12) return;
    const sx = o[0] - ax, sy = o[1] - ay, sz = o[2] - az, u = (sx * px + sy * py + sz * pz) / det;
    if (u < 0 || u > 1) return;
    const qx = sy * e1z - sz * e1y, qy = sz * e1x - sx * e1z, qz = sx * e1y - sy * e1x, v = (d[0] * qx + d[1] * qy + d[2] * qz) / det;
    if (v < 0 || u + v > 1) return;
    const k = (e2x * qx + e2y * qy + e2z * qz) / det;
    if (k > 1e-5 && k < best) [best, hit, front] = [k, i, det > 0];
  };
  const meets = (list, i, o, d) => {
    const q = list.subarray(i, i + 9), e1 = [q[3] - q[0], q[4] - q[1], q[5] - q[2]], e2 = [q[6] - q[0], q[7] - q[1], q[8] - q[2]];
    const p = [d[1] * e2[2] - d[2] * e2[1], d[2] * e2[0] - d[0] * e2[2], d[0] * e2[1] - d[1] * e2[0]], det = e1[0] * p[0] + e1[1] * p[1] + e1[2] * p[2];
    if (Math.abs(det) < 1e-12) return false;
    const s = [o[0] - q[0], o[1] - q[1], o[2] - q[2]], u = (s[0] * p[0] + s[1] * p[1] + s[2] * p[2]) / det;
    const r = [s[1] * e1[2] - s[2] * e1[1], s[2] * e1[0] - s[0] * e1[2], s[0] * e1[1] - s[1] * e1[0]], v = (d[0] * r[0] + d[1] * r[1] + d[2] * r[2]) / det;
    return u >= 0 && v >= 0 && u + v <= 1 && (e2[0] * r[0] + e2[1] * r[1] + e2[2] * r[2]) / det > 0;
  };
  const walk = (n, o, inv, d) => {
    let near = 0, far = best;
    for (let a = 0; a < 3; a++) {
      const p = (n.lo[a] - o[a]) * inv[a], q = (n.hi[a] - o[a]) * inv[a];
      near = Math.max(near, Math.min(p, q));
      far = Math.min(far, Math.max(p, q));
    }
    if (near > far) return;
    if (n.l) {
      walk(n.l, o, inv, d);
      walk(n.r, o, inv, d);
    } else for (let k = n.a; k < n.b; k++) triangle(order[k], o, d);
  };
  const [w, h, dd] = field.size, cells = w * h * dd;
  const out = new Float32Array((to - from) * 7);
  const dirs = Array.from({ length: RAYS }, (_, i) => {
    const y = 1 - (2 * i + 1) / RAYS, r = Math.sqrt(1 - y * y), a = i * 2.39996323;
    return [Math.cos(a) * r, y, Math.sin(a) * r];
  });
  const sample = (p) => {
    const at = p.map((v, a) => Math.max(0, Math.min(field.size[a] - 1, Math.round(((v - field.low[a]) / field.span[a]) * field.size[a] - 0.5))));
    return (at[0] + w * (at[1] + h * at[2])) * 7;
  };
  const inField = (p) => p.every((v, a) => v > field.low[a] && v < field.low[a] + field.span[a]);
  for (let c = from; c < to; c++) {
    const o = [c % w, Math.floor(c / w) % h, Math.floor(c / w / h)].map((v, a) => field.low[a] + ((v + 0.5) / field.size[a]) * field.span[a]);
    let lost = 0, behind = 0, day = 0, night = 0, screen = 0, dx = 0, dy = 0, dz = 0;
    for (const d of dirs) {
      best = 1e9;
      hit = -1;
      walk(root, o, d.map((v) => 1 / (v || 1e-9)), d);
      const wall = best;
      if (hit >= 0 && !front) behind++;
      let sky = 0, panel = 0, lamp = 0;
      let t = wall, seen = '';
      for (const [list, name] of open ? [[screens, 's']] : [[windows, 'w'], [screens, 's']]) {
        for (let i = 0; i < list.length; i += 9) {
          const q = list.subarray(i, i + 9), e1 = [q[3] - q[0], q[4] - q[1], q[5] - q[2]], e2 = [q[6] - q[0], q[7] - q[1], q[8] - q[2]];
          const px = d[1] * e2[2] - d[2] * e2[1], py = d[2] * e2[0] - d[0] * e2[2], pz = d[0] * e2[1] - d[1] * e2[0], det = e1[0] * px + e1[1] * py + e1[2] * pz;
          if (Math.abs(det) < 1e-12) continue;
          const s = [o[0] - q[0], o[1] - q[1], o[2] - q[2]], u = (s[0] * px + s[1] * py + s[2] * pz) / det;
          if (u < 0 || u > 1) continue;
          const r = [s[1] * e1[2] - s[2] * e1[1], s[2] * e1[0] - s[0] * e1[2], s[0] * e1[1] - s[1] * e1[0]], v = (d[0] * r[0] + d[1] * r[1] + d[2] * r[2]) / det;
          if (v < 0 || u + v > 1) continue;
          const k = (e2[0] * r[0] + e2[1] * r[1] + e2[2] * r[2]) / det;
          if (k > 0 && k < t + (name === 's' ? 0.03 : 0)) [t, seen] = [k, name];
        }
      }
      if (seen === 'w') sky = d[1] > 0 ? 1 : 0.34; // sky above, ground below
      else if (seen === 's') panel = 1;
      else if (hit < 0) {
        // The Cessna's windows are simply open: whatever meets nothing is sky or ground.
        if (open) sky = d[1] > 0 ? 1 : 0.34;
        else lost++;
      } else {
        const p = d.map((v, a) => o[a] + v * (wall - 0.05)), albedo = tris[hit * 10 + 9];
        // Ceiling lamps, and the floodlights under the glareshield.
        const x = o[0] + d[0] * wall, y = o[1] + d[1] * wall, z = o[2] + d[2] * wall;
        for (const [x0, x1, y0, y1, z0, z1, power, up] of lamps)
          if (x > x0 && x < x1 && y > y0 && y < y1 && z > z0 && z < z1 && (!up || d[1] > 0)) {
            lamp = power;
            break;
          }
        // The wings and the nose, out in the daylight.
        if (open && !inField(p)) sky = albedo * (d[1] > 0 ? 0.4 : 0.8);
        else if (pass) {
          const at = sample(p);
          sky = albedo * last[at];
          panel = albedo * last[at + 5];
          lamp += albedo * last[at + 4];
        }
      }
      day += sky;
      night += lamp;
      screen += panel;
      dx += d[0] * sky;
      dy += d[1] * sky;
      dz += d[2] * sky;
    }
    if (open) {
      // Points in a cushion or behind the lining see the backs of things.
      if (behind > RAYS * 0.3) lost = RAYS;
      // In the cabin there is something above, below and to both sides, be it only glass.
      for (const d of [[0, 1, 0], [0, -1, 0], [1, 0, 0], [-1, 0, 0]]) {
        best = 1e9;
        hit = -1;
        walk(root, o, d.map((v) => 1 / (v || 1e-9)), d);
        for (let i = 0; i < windows.length && hit < 0; i += 9) if (meets(windows, i, o, d)) hit = i;
        if (hit < 0) lost = RAYS;
      }
    }
    out.set([day / RAYS, dx / RAYS, dy / RAYS, dz / RAYS, night / RAYS, screen / RAYS, lost / RAYS], (c - from) * 7);
  }
  return out;
}

if (!isMainThread) {
  parentPort.on('message', (job) => {
    const out = trace({ ...workerData, ...job });
    parentPort.postMessage({ from: job.from, out });
  });
} else
  (async () => {
    const fs = require('node:fs'), zlib = require('node:zlib'), { chromium } = require('playwright');
    const browser = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'] }), page = await browser.newPage({ viewport: { width: 320, height: 200 } });
    await page.goto(process.argv[2] + '/flight_simulator.html?test');
    await page.waitForFunction(() => window.sim?.view.active?.cockpit);
    if (TYPE === 'c172') {
      await page.evaluate(() => sim.choose('c172'));
      await page.waitForFunction(() => sim.view.type === 'c172' && sim.view.active.fitted, null, { timeout: 120000 });
    }
    const got = await page.evaluate(async (small) => {
      const { FIELD, CABIN } = await import('./flight-sim/deck-light.js');
      const root = sim.view.active.cockpit, tris = [], screens = [], windows = [];
      root.updateMatrixWorld(true);
      const back = root.matrixWorld.clone().invert();
      const V = sim.view.camera.position.constructor;
      // The average colour of each texture, in 64 by 64 squares.
      const pictures = new Map(), straight = (v) => (v / 255) ** 2.2;
      const picture = (map) => {
        if (!pictures.has(map)) {
          const c = new OffscreenCanvas(64, 64).getContext('2d');
          c.drawImage(map.image, 0, 0, 64, 64);
          pictures.set(map, c.getImageData(0, 0, 64, 64).data);
        }
        return pictures.get(map);
      };
      if (small) root.traverse((o) => {
        const m = o.material, g = o.geometry, { width, height, radius } = g?.parameters ?? {};
        if (!o.isMesh || !o.visible || /Static_TXT|fittings|inner skin|propeller/.test(o.name) || !m.colorWrite) return;
        // Dials and displays: a square of each will do.
        const size = width ? [width / 2, height / 2] : [radius * 0.85, radius * 0.85];
        if (m.isMeshBasicMaterial) {
          if (m.map && size[0] > 0.012 && !m.transparent)
            for (const [x, y] of [[-1, -1], [1, -1], [1, 1], [-1, -1], [1, 1], [-1, 1]]) screens.push(...new V(x * size[0], y * size[1], 0).applyMatrix4(o.matrixWorld).applyMatrix4(back));
          return;
        }
        if (!m.isMeshStandardMaterial || (m.transparent && m.name !== 'Glass_MAT') || (!m.name && !width)) return;
        const into = m.transparent ? windows : tris, p = g.attributes.position, uv = g.attributes.uv, idx = g.index, n = idx ? idx.count : p.count;
        const data = m.map?.image instanceof ImageBitmap && !m.transparent && uv ? picture(m.map) : null, tint = 0.3 * m.color.r + 0.6 * m.color.g + 0.1 * m.color.b;
        for (let i = 0; i < n; i += 3) {
          const ids = [0, 1, 2].map((k) => (idx ? idx.getX(i + k) : i + k)), [a, b, c] = ids.map((k) => new V().fromBufferAttribute(p, k)), N = new V().fromBufferAttribute(g.attributes.normal, ids[0]);
          // Wind every triangle to face the way its normals do.
          if (b.sub(a).cross(c.sub(a)).dot(N) < 0) ids.reverse();
          for (const k of ids) into.push(...new V().fromBufferAttribute(p, k).applyMatrix4(o.matrixWorld).applyMatrix4(back));
          if (into !== tris) continue;
          let albedo = tint;
          if (m.name === 'Body_MAT') albedo = 0.6;
          else if (m.map && !data) albedo = 0.05; // a painted placard
          else if (data) {
            const [u, v] = ['getX', 'getY'].map((get) => Math.floor((((ids.reduce((a, k) => a + uv[get](k), 0) / 3) % 1) + 1) * 64) % 64), at = (u + 64 * v) * 4;
            albedo = tint * (0.3 * straight(data[at]) + 0.6 * straight(data[at + 1]) + 0.1 * straight(data[at + 2]));
          }
          into.push(Math.min(0.8, albedo));
        }
      });
      else root.traverse((o) => {
        if (!o.isMesh || !o.geometry.attributes.position) return;
        const m = o.material, screen = o.name && m.isMeshBasicMaterial && /display/i.test(m.customProgramCacheKey());
        const into = m.userData.window ? windows : screen ? screens : o.name === 'flight deck structure' && !m.transparent ? tris : null;
        if (!into) return;
        const p = o.geometry.attributes.position, idx = o.geometry.index, n = idx ? idx.count : p.count;
        const albedo = m.map ? 0.2 : m.color ? 0.3 * m.color.r + 0.6 * m.color.g + 0.1 * m.color.b : 0.2;
        for (let i = 0; i < n; i++) {
          const v = new V().fromBufferAttribute(p, idx ? idx.getX(i) : i).applyMatrix4(o.matrixWorld).applyMatrix4(back);
          into.push(v.x, v.y, v.z);
          if (into === tris && i % 3 === 2) into.push(albedo);
        }
      });
      return { tris, screens, windows, field: small ? CABIN : FIELD };
    }, TYPE === 'c172');
    await browser.close();
    const data = { tris: new Float32Array(got.tris), screens: new Float32Array(got.screens), windows: new Float32Array(got.windows), field: got.field, lamps: LAMPS, open: TYPE === 'c172' };
    console.log(`${data.tris.length / 10} triangles, ${data.screens.length / 9} of displays, ${data.windows.length / 9} of windows`);
    const [w, h, d] = data.field.size, cells = w * h * d, crew = Array.from({ length: 4 }, () => new Worker(__filename, { workerData: data }));
    let last = null, room = null;
    for (let pass = 0; pass <= BOUNCES; pass++) {
      const next = new Float32Array(cells * 7), block = 1200;
      let at = 0;
      await Promise.all(crew.map((worker) => new Promise((done, fail) => {
        const give = () => {
          if (at >= cells) return done(worker.removeAllListeners('message'));
          const from = at;
          at = Math.min(cells, at + block);
          worker.postMessage({ from, to: at, pass, last, rays: pass ? 72 : 160 });
        };
        worker.on('error', fail);
        worker.on('message', ({ from, out }) => {
          next.set(out, from * 7);
          give();
        });
        give();
      })));
      // Cells outside the room, or inside a wall, take the light of their neighbours in the room.
      let good = new Uint8Array(cells);
      // Light leaks into the Cessna's cushions with each bounce, so its first pass decides.
      if (data.open && room) good = room.slice();
      else for (let c = 0; c < cells; c++) good[c] = next[c * 7 + 6] < 0.12 && next[c * 7] + next[c * 7 + 4] > (data.open ? 0.004 : 0.0004) ? 1 : 0;
      room ??= good.slice();
      for (let round = 0; round < 6; round++) {
        const now = good.slice();
        for (let c = 0; c < cells; c++) {
          if (now[c]) continue;
          const x = c % w, y = Math.floor(c / w) % h, z = Math.floor(c / w / h), sum = new Float64Array(6);
          let n = 0;
          for (const [a, b, e] of [[-1, 0, 0], [1, 0, 0], [0, -1, 0], [0, 1, 0], [0, 0, -1], [0, 0, 1]]) {
            const X = x + a, Y = y + b, Z = z + e, k = X + w * (Y + h * Z);
            if (X < 0 || Y < 0 || Z < 0 || X >= w || Y >= h || Z >= d || !now[k]) continue;
            n++;
            for (let i = 0; i < 6; i++) sum[i] += next[k * 7 + i];
          }
          if (!n) continue;
          for (let i = 0; i < 6; i++) next[c * 7 + i] = sum[i] / n;
          good[c] = 1;
        }
      }
      last = next;
      console.log('pass', pass, 'in the room', (good.reduce((a, b) => a + b) / cells).toFixed(2));
    }
    crew.forEach((worker) => worker.terminate());
    // The smaller cabin shows the grain of so few rays: spread each point over its neighbours.
    if (data.open) for (let round = 0; round < 3; round++) {
      const from = last.slice();
      for (let c = 0; c < cells; c++) {
        if (!room[c]) continue;
        const at = [c % w, Math.floor(c / w) % h, Math.floor(c / w / h)], sum = Array.from({ length: 6 }, (_, i) => 2 * from[c * 7 + i]);
        let n = 2;
        for (const [axis, step] of [[0, 1], [1, w], [2, w * h]]) for (const s of [-1, 1]) {
          const k = c + s * step;
          if (at[axis] + s < 0 || at[axis] + s >= [w, h, d][axis] || !room[k]) continue;
          n++;
          for (let i = 0; i < 6; i++) sum[i] += from[k * 7 + i];
        }
        for (let i = 0; i < 6; i++) last[c * 7 + i] = sum[i] / n;
      }
      // The points inside walls follow.
      const now = room.slice();
      for (let ring = 0; ring < 4; ring++) {
        const known = now.slice();
        for (let c = 0; c < cells; c++) {
          if (known[c]) continue;
          const at = [c % w, Math.floor(c / w) % h, Math.floor(c / w / h)], sum = [0, 0, 0, 0, 0, 0];
          let n = 0;
          for (const [axis, step] of [[0, 1], [1, w], [2, w * h]]) for (const s of [-1, 1]) {
            const k = c + s * step;
            if (at[axis] + s < 0 || at[axis] + s >= [w, h, d][axis] || !known[k]) continue;
            n++;
            for (let i = 0; i < 6; i++) sum[i] += last[k * 7 + i];
          }
          if (!n) continue;
          for (let i = 0; i < 6; i++) last[c * 7 + i] = sum[i] / n;
          now[c] = 1;
        }
      }
    }
    const out = Buffer.alloc(cells * 8), byte = (v) => Math.max(0, Math.min(255, Math.round(v * 255)));
    for (let c = 0; c < cells; c++) {
      const [day, x, y, z, night, screen] = last.subarray(c * 7);
      out.set([byte(Math.sqrt(day)), ...[x, y, z].map((v) => byte(0.5 + (0.5 * v) / Math.max(day, 1e-5)))], c * 4);
      out.set([byte(Math.sqrt(night / 2)), byte(Math.sqrt(screen)), 0, 255], (cells + c) * 4);
    }
    const file = path.join(__dirname, `../models/${TYPE}-deck.light`);
    fs.writeFileSync(file, zlib.gzipSync(out, { level: 9 }));
    console.log(file, fs.statSync(file).size, 'bytes');
  })().catch((e) => {
    console.error(e);
    process.exit(1);
  });
