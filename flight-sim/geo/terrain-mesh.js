// Terrain tile mesh arrays, shared by the tile worker and the main-thread
// fallback. heightAt(u, v) must also answer just outside [0, 1] so edge
// normals match the neighbouring tile.
import { clamp } from './geodesy.js';

// [x, y, z, radius] around a position array, from its bounding box.
export function boundingSphere(positions, count = positions.length / 3) {
  const lo = [Infinity, Infinity, Infinity],
    hi = [-Infinity, -Infinity, -Infinity];
  for (let i = 0; i < count * 3; i += 3) {
    for (let k = 0; k < 3; k++) {
      const value = positions[i + k];
      if (value < lo[k]) lo[k] = value;
      if (value > hi[k]) hi[k] = value;
    }
  }
  if (!count) return [0, 0, 0, 0];
  const mid = lo.map((value, k) => (value + hi[k]) / 2);
  return [...mid, Math.hypot(hi[0] - lo[0], hi[1] - lo[1], hi[2] - lo[2]) / 2];
}

export function terrainArrays(space, size, heightAt) {
  const side = size - 1,
    step = 1 / side;
  const heights = new Float32Array(size * size);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) heights[y * size + x] = heightAt(x * step, y * step);
  }
  // Each edge vertex has a duplicate dropped below as a skirt that hides LOD cracks.
  const count = size * size + 8 * size;
  const positions = new Float32Array(count * 3),
    normals = new Float32Array(count * 3),
    uv = new Float32Array(count * 2);
  const index = [];
  const grid = (x, y) => {
    const u = x * step,
      v = y * step;
    // Central differences in the tile frame give smooth, seamless DEM normals.
    const e = step,
      h = heights[y * size + x];
    const px0 = space.point(u - e, v, x > 0 ? heights[y * size + x - 1] : heightAt(u - e, v));
    const px1 = space.point(u + e, v, x < side ? heights[y * size + x + 1] : heightAt(u + e, v));
    const pz0 = space.point(u, v - e, y > 0 ? heights[(y - 1) * size + x] : heightAt(u, v - e));
    const pz1 = space.point(u, v + e, y < side ? heights[(y + 1) * size + x] : heightAt(u, v + e));
    const ax = px1[0] - px0[0],
      ay = px1[1] - px0[1],
      az = px1[2] - px0[2];
    const bx = pz1[0] - pz0[0],
      by = pz1[1] - pz0[1],
      bz = pz1[2] - pz0[2];
    // Tile v runs south (+z) and u east (+x): (dv x du) points up.
    let nx = by * az - bz * ay,
      ny = bz * ax - bx * az,
      nz = bx * ay - by * ax;
    const l = Math.hypot(nx, ny, nz) || 1;
    return [space.point(u, v, h), [nx / l, ny / l, nz / l], u, v];
  };
  let n = 0;
  const put = (p, nrm, u, v) => {
    positions.set(p, n * 3);
    normals.set(nrm, n * 3);
    uv[n * 2] = u;
    uv[n * 2 + 1] = v;
    return n++;
  };
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      put(...grid(x, y));
      if (x < side && y < side) {
        const a = y * size + x,
          b = a + 1,
          c = a + size,
          d = c + 1;
        index.push(a, c, b, b, c, d);
      }
    }
  }
  const depth = clamp(space.span * 0.009, 14, 900);
  const edges = [(i) => [i, 0], (i) => [side, i], (i) => [side - i, side], (i) => [0, side - i]];
  for (const edge of edges) {
    let last = -1;
    for (let i = 0; i < size; i++) {
      const [x, y] = edge(i),
        source = y * size + x,
        u = x * step,
        v = y * step;
      const nrm = normals.subarray(source * 3, source * 3 + 3);
      const top = put(space.point(u, v, heights[source]), nrm, u, v);
      put(space.point(u, v, heights[source] - depth), nrm, u, v);
      if (last >= 0) index.push(last, top, last + 1, top, top + 1, last + 1);
      last = top;
    }
  }
  const sphere = boundingSphere(positions);
  return {
    heights,
    size,
    positions,
    normals,
    uv,
    index: count > 65535 ? new Uint32Array(index) : new Uint16Array(index),
    sphere,
  };
}
