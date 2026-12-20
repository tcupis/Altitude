// A small progressive rank mask inspired by Wolfe et al., Scalar Spatiotemporal
// Blue Noise Masks. Repel samples within a frame and at the same pixel across
// frames, never between unrelated pixels in adjacent frames. Both axes wrap.
export const MASK_SIZE = 32;
export const MASK_FRAMES = 16;

export function cloudMask() {
  const size = MASK_SIZE, area = size * size, count = area * MASK_FRAMES;
  const ranks = new Uint8Array(count);
  const energy = new Float64Array(count);
  const order = new Uint16Array(count);
  let seed = 831;
  for (let i = 0; i < count; i++) {
    // Break ties deterministically without consuming the simulator's RNG.
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    energy[i] = seed * 1e-15;
    order[i] = i;
  }
  const weights = Array.from({length: 6}, (_, i) => Math.exp(-i*i / (2*1.5*1.5)));
  // Place one rank per slice per round to keep every frame uniformly sampled.
  for (let rank = 0; rank < area; rank++) {
    for (let frame = 0; frame < MASK_FRAMES; frame++) {
      const start = frame * area, end = start + area;
      let best = start + rank;
      for (let j = best + 1; j < end; j++) {
        if (energy[order[j]] < energy[order[best]]) best = j;
      }
      const pixel = order[best];
      order[best] = order[start + rank];
      ranks[pixel] = Math.floor(rank * 256 / area);
      for (let dy = -5; dy <= 5; dy++) {
        const row = start + ((pixel + dy * size) & (area - size));
        for (let dx = -5; dx <= 5; dx++) {
          energy[row + ((pixel + dx) & (size - 1))] += weights[Math.abs(dx)] * weights[Math.abs(dy)];
        }
        if (dy) energy[(pixel + dy * area) & (count - 1)] += weights[Math.abs(dy)];
      }
    }
  }
  return ranks;
}
