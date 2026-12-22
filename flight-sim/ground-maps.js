import * as T from 'three';

// Close-up patterns for the ground: grass, soil, rock, snow and tarmac, one layer each.
// R height, G and B the slope along x and z, A lightness. They repeat without a seam.
const SIZE = 256;
export const GROUND = { grass: 0, soil: 1, rock: 2, snow: 3, tarmac: 4 };

function maker(seed) {
  const random = () => (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296;
  const wrap = SIZE - 1;
  // Smooth noise with a whole number of cells per side.
  const noise = (cells) => {
    const grid = Float32Array.from({ length: cells * cells }, random), out = new Float32Array(SIZE * SIZE), step = cells / SIZE;
    for (let y = 0; y < SIZE; y++) {
      const v = y * step, j = Math.floor(v), fy = v - j, sy = fy * fy * (3 - 2 * fy), a = j * cells, b = ((j + 1) % cells) * cells;
      for (let x = 0; x < SIZE; x++) {
        const u = x * step, i = Math.floor(u), fx = u - i, sx = fx * fx * (3 - 2 * fx), n = (i + 1) % cells;
        const top = grid[a + i] + (grid[a + n] - grid[a + i]) * sx, low = grid[b + i] + (grid[b + n] - grid[b + i]) * sx;
        out[y * SIZE + x] = top + (low - top) * sy;
      }
    }
    return out;
  };
  const sum = (...parts) => {
    const out = new Float32Array(SIZE * SIZE);
    for (const [cells, weight, shape] of parts) {
      const n = noise(cells);
      for (let i = 0; i < out.length; i++) out[i] += weight * (shape ? shape(n[i]) : n[i]);
    }
    return out;
  };
  // Distance to the closest of scattered points, and to the second closest.
  const cells = (count) => {
    const px = Float32Array.from({ length: count * count }, random), py = Float32Array.from({ length: count * count }, random), tone = Float32Array.from({ length: count * count }, random);
    const near = new Float32Array(SIZE * SIZE), edge = new Float32Array(SIZE * SIZE), shade = new Float32Array(SIZE * SIZE);
    for (let y = 0; y < SIZE; y++) for (let x = 0; x < SIZE; x++) {
      const u = (x / SIZE) * count, v = (y / SIZE) * count, cu = Math.floor(u), cv = Math.floor(v);
      let a = 9, b = 9, t = 0;
      for (let j = -1; j < 2; j++) for (let i = -1; i < 2; i++) {
        const c = ((cv + j + count) % count) * count + ((cu + i + count) % count), d = Math.hypot(cu + i + px[c] - u, cv + j + py[c] - v);
        if (d < a) {
          b = a;
          a = d;
          t = tone[c];
        } else if (d < b) b = d;
      }
      near[y * SIZE + x] = a;
      edge[y * SIZE + x] = b - a;
      shade[y * SIZE + x] = t;
    }
    return { near, edge, shade };
  };
  return { random, wrap, sum, cells };
}

const clamp = (v) => Math.max(0, Math.min(1, v));
const patterns = [
  // Blades: short curved strokes over and under each other.
  ({ random, wrap, sum }) => {
    const height = sum([8, 0.22], [24, 0.18]), tone = sum([6, 0.35], [40, 0.25]);
    for (let n = 0; n < 5200; n++) {
      let x = random() * SIZE, y = random() * SIZE, a = random() * 6.283;
      const length = 7 + random() * 15, bend = (random() - 0.5) * 0.16, high = 0.35 + random() * 0.65, own = 0.25 + random() * 0.75;
      for (let k = 0; k < length; k++) {
        const i = (Math.floor(y) & wrap) * SIZE + (Math.floor(x) & wrap), h = high * (0.35 + (0.65 * k) / length);
        if (h > height[i]) {
          height[i] = h;
          tone[i] = own * (0.55 + (0.45 * k) / length);
        }
        x += Math.cos(a);
        y += Math.sin(a);
        a += bend;
      }
    }
    return { height, tone, relief: 5 };
  },
  // Clods and stones.
  ({ sum, cells }) => {
    const base = sum([6, 0.3], [14, 0.25], [36, 0.25], [90, 0.2]), stones = cells(22);
    const height = base.map((v, i) => v * 0.7 + (stones.shade[i] > 0.72 ? clamp(0.75 - stones.near[i] * 1.7) * 0.6 : 0));
    return { height, tone: base.map((v, i) => 0.15 + v * 0.65 + (stones.shade[i] > 0.72 && stones.near[i] < 0.42 ? 0.25 : 0)), relief: 4 };
  },
  // Broken faces with cracks between them.
  ({ sum, cells }) => {
    const ridge = (v) => 1 - Math.abs(v * 2 - 1), rough = sum([5, 0.4, ridge], [11, 0.28, ridge], [27, 0.18, ridge], [70, 0.14]), blocks = cells(7), chips = cells(19);
    const height = rough.map((v, i) => v * 0.6 + blocks.shade[i] * 0.28 + chips.shade[i] * 0.12 - 0.35 * clamp(1 - blocks.edge[i] * 9));
    return { height, tone: rough.map((v, i) => clamp(0.12 + v * 0.55 + blocks.shade[i] * 0.3 - 0.4 * clamp(1 - blocks.edge[i] * 11))), relief: 7 };
  },
  // Wind-packed snow.
  ({ sum }) => {
    const height = sum([4, 0.45], [9, 0.3], [21, 0.15], [100, 0.1]);
    return { height, tone: sum([5, 0.4], [30, 0.2], [128, 0.4]), relief: 2.2 };
  },
  // Stones in bitumen, with a few hairline cracks and patches.
  ({ sum, cells }) => {
    const stones = cells(64), broad = sum([5, 0.5], [17, 0.3], [50, 0.2]), plates = cells(3);
    const crack = plates.edge.map((v, i) => clamp(1 - Math.abs(v - 0.02 + (broad[i] - 0.5) * 0.05) * 90));
    return { height: stones.near.map((v, i) => 0.5 + 0.5 * clamp(1 - v * 1.5) - crack[i] * 0.4), tone: stones.shade.map((v, i) => clamp(0.18 + v * 0.38 + broad[i] * 0.4 - crack[i] * 0.4)), relief: 1.6 };
  },
];

// Takes out most of what is wider than a sixth of the pattern. Broad light and dark patches
// are what gives away from a distance that a pattern repeats.
function level(field, share) {
  let wide = field;
  const reach = SIZE / 12;
  for (let turn = 0; turn < 4; turn++) {
    const next = new Float32Array(field.length), step = turn % 2 ? SIZE : 1, across = turn % 2 ? 1 : SIZE;
    for (let line = 0; line < SIZE; line++) {
      const at = (i) => wide[line * across + ((i + SIZE) % SIZE) * step];
      let sum = 0;
      for (let i = -reach | 0; i < reach; i++) sum += at(i);
      const count = Math.ceil(reach) - (-reach | 0);
      for (let i = 0; i < SIZE; i++) {
        next[line * across + i * step] = sum / count;
        sum += at(i + Math.ceil(reach)) - at(i + (-reach | 0));
      }
    }
    wide = next;
  }
  let mean = 0;
  for (const v of wide) mean += v / wide.length;
  for (let i = 0; i < field.length; i++) field[i] += (mean - wide[i]) * share;
}

export function groundMaps() {
  const layer = SIZE * SIZE * 4, data = new Uint8Array(layer * patterns.length);
  patterns.forEach((pattern, k) => {
    const { height, tone, relief } = pattern(maker(5000 + k * 77));
    level(height, 0.85);
    level(tone, 0.9);
    let mean = 0;
    for (const v of tone) mean += v / tone.length;
    for (let y = 0; y < SIZE; y++) for (let x = 0; x < SIZE; x++) {
      const i = y * SIZE + x, o = k * layer + i * 4, at = (u, v) => height[((v + SIZE) % SIZE) * SIZE + ((u + SIZE) % SIZE)];
      data[o] = clamp(height[i]) * 255;
      data[o + 1] = clamp(0.5 + (at(x + 1, y) - at(x - 1, y)) * relief * 0.1) * 255;
      data[o + 2] = clamp(0.5 + (at(x, y + 1) - at(x, y - 1)) * relief * 0.1) * 255;
      data[o + 3] = clamp(0.5 + tone[i] - mean) * 255; // half is the average everywhere
    }
  });
  const t = new T.DataArrayTexture(data, SIZE, SIZE, patterns.length);
  t.format = T.RGBAFormat;
  t.wrapS = t.wrapT = T.RepeatWrapping;
  t.magFilter = T.LinearFilter;
  t.minFilter = T.LinearMipmapLinearFilter;
  t.generateMipmaps = true;
  t.anisotropy = 8;
  t.needsUpdate = true;
  return t;
}
