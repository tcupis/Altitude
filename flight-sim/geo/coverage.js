import { tileKey } from './geodesy.js';

// Index only ancestors that could actually replace these leaves. Distant
// terrain can change resolution all the way down to the world root at z=3.
function descendants(keys, candidates, tiles) {
  const groups = new Map();
  if (!candidates.size) return groups;
  for (const key of keys) {
    if (candidates.has(key)) continue;
    const tile = tiles.get(key);
    for (let z = tile.z - 1; z >= 3; z--) {
      const shift = tile.z - z;
      const parent = tileKey(z, tile.x >> shift, tile.y >> shift);
      if (!candidates.has(parent)) continue;
      if (!groups.has(parent)) groups.set(parent, []);
      groups.get(parent).push(key);
      break; // Each selection is a set of non-overlapping leaves.
    }
  }
  return groups;
}

// The tiles to show: the wanted ones, or what is on show in their place until they have loaded.
// most: how many finer tiles may stay for want of a wider one. Loading can fall behind the
// aircraft, and then the farthest go although there is no picture to follow them.
export function readyCoverage(wanted, visible, tiles, imagery, most = Infinity) {
  const display = new Set(wanted);
  const incoming = descendants(wanted, visible, tiles);
  const outgoing = descendants(visible, wanted, tiles);
  // Hold the mapped parent until every requested child can replace it.
  for (const [key, finer] of incoming) {
    if (!tiles.get(key).vector || finer.every(k => tiles.get(k).vector)) continue;
    for (const k of finer) display.delete(k);
    display.add(key);
  }
  for (const [key, finer] of [...outgoing].sort(([a], [b]) => tiles.get(a).distance - tiles.get(b).distance)) {
    const parent = tiles.get(key);
    if (parent.vector || !finer.some(k => tiles.get(k).vector)) continue;
    // At the edge of the old view only part of a parent may have been
    // selected. Never remove its fallback mesh for an incomplete footprint.
    let area = 0;
    for (const k of finer) area += 4 ** (parent.z - tiles.get(k).z);
    if (area !== 1 || finer.length > most) continue;
    most -= finer.length;
    display.delete(key);
    for (const k of finer) display.add(k);
  }
  // On returning to a region, reuse a cached map for a whole empty
  // sibling group. Once visible, the split rule above keeps it stable.
  for (const key of wanted) {
    const tile = tiles.get(key);
    if (tile.vector || tile.z <= 3 || (tile.x & 1) || (tile.y & 1) || !display.has(key)) continue;
    const parent = tileKey(tile.z - 1, tile.x >> 1, tile.y >> 1);
    const cached = tiles.get(parent);
    if (!cached?.vector || cached.imagery !== imagery) continue;
    const siblings = [key, tileKey(tile.z, tile.x+1, tile.y),
      tileKey(tile.z, tile.x, tile.y+1), tileKey(tile.z, tile.x+1, tile.y+1)];
    if (!siblings.every(k => wanted.has(k) && display.has(k) && !tiles.get(k).vector)) continue;
    for (const k of siblings) display.delete(k);
    display.add(parent);
  }
  return display;
}
