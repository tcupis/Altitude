// The public elevation tiles contain bad patches, mostly on coasts, where
// neighbouring samples swing by hundreds of metres. Replace them with the
// median of their surroundings. spacing is the distance between samples.
export function despike(h, size, spacing) {
  const limit = Math.max(170, spacing * 5.5);
  let cleared = 0;
  // Clearing the worst samples can uncover others beside them.
  for (let pass = 0; pass < 3; pass++) {
    const changed = clean(h, size, limit);
    cleared += changed;
    if (!changed) break;
  }
  return cleared;
}

function clean(h, size, limit) {
  const source = h.slice(),
    seeds = [],
    list = [];
  const gather = (x, y, r, rim) => {
    list.length = 0;
    for (let j = Math.max(0, y - r); j <= Math.min(size - 1, y + r); j++)
      for (let i = Math.max(0, x - r); i <= Math.min(size - 1, x + r); i++)
        if (!rim || Math.max(Math.abs(i - x), Math.abs(j - y)) === r) list.push(source[j * size + i]);
    return list.sort((a, b) => a - b);
  };
  // A bad sample stands alone, above or below nearly everything around it.
  // A cliff edge has neighbours at its own height.
  const alone = (x, y) => {
    const v = source[y * size + x],
      rim = gather(x, y, 3, true),
      n = rim.length;
    return v > rim[n - 4] + limit || v < rim[3] - limit;
  };
  const checked = new Set();
  for (let y = 0; y < size; y++)
    for (let x = 0; x < size; x++) {
      const i = y * size + x,
        right = Math.min(size - 1, x + 1),
        below = Math.min(size - 1, y + 1);
      // Cheap test first: only steep steps to a neighbour are worth a closer look.
      if (Math.abs(source[i] - source[y * size + right]) < limit * 0.4 && Math.abs(source[i] - source[below * size + x]) < limit * 0.4) continue;
      for (const [px, py] of [[x, y], [right, y], [x, below]]) {
        const k = py * size + px;
        if (checked.has(k)) continue;
        checked.add(k);
        if (alone(px, py)) seeds.push(k);
      }
    }
  // Clear the weaker ringing around each bad sample as well.
  const done = new Set();
  let changed = 0;
  for (const seed of seeds) {
    const sx = seed % size,
      sy = (seed / size) | 0;
    for (let y = Math.max(0, sy - 4); y <= Math.min(size - 1, sy + 4); y++)
      for (let x = Math.max(0, sx - 4); x <= Math.min(size - 1, sx + 4); x++) {
        const i = y * size + x;
        if (done.has(i)) continue;
        done.add(i);
        const around = gather(x, y, 4),
          m = around[around.length >> 1];
        if (Math.abs(source[i] - m) > limit * 0.14) {
          h[i] = m;
          changed++;
        }
      }
  }
  return changed;
}
