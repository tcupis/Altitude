// Which tiles stay in memory once they are out of sight, and how far detailed scenery reaches.
// The browser does not say how much memory a graphics card has, and takes the graphics away
// when it runs out. So scenery keeps within a share that the graphics settings give it.
const USUAL = 156; // tiles that are kept for a return, if there is room
const LEAST = 0.4; // of the usual distance, for detailed scenery

// world: see world.js. room: the share of the memory meant for scenery that is left; below 0
// more is taken than there should be.
export function forget(world, room, now = performance.now()) {
  const { tiles, visible, wanted, retiring, blending, tick, thrift } = world,
    short = room < 0,
    limit = short ? 0 : Math.max(USUAL, wanted.size + 16),
    over = tiles.size - limit;
  if (tick % 15 && (short || over <= 32)) return;
  let stale = [];
  if (over > 0) {
    const sampled = new Set([...blending.values()].flat());
    stale = [...tiles.values()]
      .filter((t) => !visible.has(t.key) && !wanted.has(t.key) && !retiring.has(t) && !sampled.has(t) && !t.pending)
      .sort((a, b) => a.lastUsed - b.lastUsed);
    for (const tile of stale.slice(0, Math.min(over, 8))) world.disposeTile(tile);
  }
  // With nothing left to give back, detail draws nearer until it fits.
  const waited = now - world.thriftTime;
  if (short && !stale.length && waited > 2500) world.thrift = Math.max(LEAST, thrift * 0.88);
  else if (room > 0.25 && waited > 12000) world.thrift = Math.min(1, thrift * 1.07);
  if (world.thrift === thrift) return;
  world.thriftTime = now;
  world.selectionTime = -Infinity;
}
