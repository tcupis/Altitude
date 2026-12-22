// Block compression (BC1, also called DXT1) for the ground pictures. The graphics card
// reads these as they are, at an eighth of the memory, and the smaller mip levels come
// ready made. Runs in the scenery workers.

const to565 = (r, g, b) => (((r * 31) / 255 + 0.5) << 11) | (((g * 63) / 255 + 0.5) << 5) | ((b * 31) / 255 + 0.5);
const clip = (v) => (v < 0 ? 0 : v > 255 ? 255 : v);

// One picture level: rgba bytes to eight bytes per block of 4 x 4 pixels.
export function encodeLevel(rgba, width, height) {
  const across = Math.max(1, (width + 3) >> 2),
    down = Math.max(1, (height + 3) >> 2),
    out = new Uint8Array(across * down * 8),
    words = new Uint16Array(out.buffer),
    block = new Float32Array(48),
    along = new Float32Array(16);
  for (let by = 0; by < down; by++) {
    for (let bx = 0; bx < across; bx++) {
      let mr = 0, mg = 0, mb = 0;
      for (let i = 0; i < 16; i++) {
        const x = Math.min(width - 1, bx * 4 + (i & 3)),
          y = Math.min(height - 1, by * 4 + (i >> 2)),
          s = (y * width + x) * 4;
        mr += block[i * 3] = rgba[s];
        mg += block[i * 3 + 1] = rgba[s + 1];
        mb += block[i * 3 + 2] = rgba[s + 2];
      }
      mr /= 16;
      mg /= 16;
      mb /= 16;
      // The line through colour space that the block's colours lie along.
      let rr = 0, rg = 0, rb = 0, gg = 0, gb = 0, bb = 0;
      for (let i = 0; i < 48; i += 3) {
        const r = block[i] - mr, g = block[i + 1] - mg, b = block[i + 2] - mb;
        rr += r * r;
        rg += r * g;
        rb += r * b;
        gg += g * g;
        gb += g * b;
        bb += b * b;
      }
      let ax = 0.3, ay = 0.6, az = 0.2;
      for (let k = 0; k < 4; k++) {
        const x = rr * ax + rg * ay + rb * az,
          y = rg * ax + gg * ay + gb * az,
          z = rb * ax + gb * ay + bb * az,
          m = Math.max(Math.abs(x), Math.abs(y), Math.abs(z));
        if (m < 1e-6) break;
        ax = x / m;
        ay = y / m;
        az = z / m;
      }
      const l = 1 / Math.sqrt(ax * ax + ay * ay + az * az);
      ax *= l;
      ay *= l;
      az *= l;
      let lo = Infinity, hi = -Infinity;
      for (let i = 0; i < 16; i++) {
        const t = (block[i * 3] - mr) * ax + (block[i * 3 + 1] - mg) * ay + (block[i * 3 + 2] - mb) * az;
        along[i] = t;
        if (t < lo) lo = t;
        if (t > hi) hi = t;
      }
      // Slightly inside the extremes, which lowers the error of everything between.
      const inset = (hi - lo) / 24;
      lo += inset;
      hi -= inset;
      let a = to565(clip(mr + ax * hi), clip(mg + ay * hi), clip(mb + az * hi)),
        b = to565(clip(mr + ax * lo), clip(mg + ay * lo), clip(mb + az * lo)),
        flip = false;
      if (a < b) {
        [a, b] = [b, a];
        flip = true;
      }
      const at = (by * across + bx) * 4;
      words[at] = a;
      words[at + 1] = b;
      if (a === b || hi <= lo) {
        words[at + 1] = words[at];
        continue; // index 0 everywhere
      }
      // Along the line from the first colour: codes 0, 2, 3, 1.
      let low = 0, high = 0;
      const scale = 3 / (hi - lo);
      for (let i = 0; i < 16; i++) {
        let step = Math.round((hi - along[i]) * scale);
        step = step < 0 ? 0 : step > 3 ? 3 : step;
        if (flip) step = 3 - step;
        const code = step === 0 ? 0 : step === 3 ? 1 : step + 1;
        if (i < 8) low |= code << (i * 2);
        else high |= code << ((i - 8) * 2);
      }
      words[at + 2] = low;
      words[at + 3] = high;
    }
  }
  return out;
}

const LINEAR = Float32Array.from({ length: 256 }, (_, i) => (i / 255) ** 2.2);

// Half the size, averaged as light rather than as stored values.
function halve(rgba, width, height) {
  const w = Math.max(1, width >> 1),
    h = Math.max(1, height >> 1),
    out = new Uint8ClampedArray(w * h * 4);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const a = (y * 2 * width + x * 2) * 4,
        right = width > 1 ? 4 : 0,
        below = height > 1 ? width * 4 : 0,
        o = (y * w + x) * 4;
      for (let k = 0; k < 3; k++)
        out[o + k] = 255 * ((LINEAR[rgba[a + k]] + LINEAR[rgba[a + right + k]] + LINEAR[rgba[a + below + k]] + LINEAR[rgba[a + right + below + k]]) / 4) ** (1 / 2.2);
      out[o + 3] = 255;
    }
  }
  return out;
}

// All levels down to a single pixel: [{ data, width, height }...].
export function compressPicture(rgba, width, height) {
  const levels = [];
  for (;;) {
    levels.push({ data: encodeLevel(rgba, width, height), width, height });
    if (width === 1 && height === 1) return levels;
    rgba = halve(rgba, width, height);
    width = Math.max(1, width >> 1);
    height = Math.max(1, height >> 1);
  }
}

// Back to pixels, for the map panel, which draws on a plain canvas.
export function decodeLevel({ data, width, height }) {
  const out = new Uint8ClampedArray(width * height * 4),
    words = new Uint16Array(data.buffer, data.byteOffset, data.byteLength >> 1),
    across = Math.max(1, (width + 3) >> 2);
  const colour = (v) => [((v >> 11) * 255) / 31, (((v >> 5) & 63) * 255) / 63, ((v & 31) * 255) / 31];
  for (let i = 0; i < words.length; i += 4) {
    const a = colour(words[i]),
      b = colour(words[i + 1]),
      four = words[i] > words[i + 1],
      mix = (t) => a.map((v, k) => v + (b[k] - v) * t),
      table = [a, b, mix(four ? 1 / 3 : 0.5), four ? mix(2 / 3) : [0, 0, 0]],
      bx = ((i / 4) % across) * 4,
      by = Math.floor(i / 4 / across) * 4;
    for (let p = 0; p < 16; p++) {
      const x = bx + (p & 3),
        y = by + (p >> 2);
      if (x >= width || y >= height) continue;
      const c = table[(words[i + (p < 8 ? 2 : 3)] >> ((p & 7) * 2)) & 3];
      out.set([c[0], c[1], c[2], 255], (y * width + x) * 4);
    }
  }
  return out;
}
