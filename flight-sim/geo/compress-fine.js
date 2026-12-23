// Block compression for the pictures the game paints or brings along: printed panels, signs,
// the aircraft's own paint. BC7, of which only mode 6 is used: each block of 4 x 4 pixels has
// two end colours, transparency included, and sixteen steps between them. That takes a
// quarter of the memory and keeps white paint white and small print sharp, which the
// coarser kind in compress.js does not. Runs in picture-worker.js.

const WEIGHTS = [0, 4, 9, 13, 17, 21, 26, 30, 34, 38, 43, 47, 51, 55, 60, 64];

// One picture level: rgba bytes to sixteen bytes per block.
export function encodeFine(rgba, width, height) {
  const across = Math.max(1, (width + 3) >> 2),
    down = Math.max(1, (height + 3) >> 2),
    out = new Uint8Array(across * down * 16),
    words = new Uint32Array(out.buffer),
    pixels = new Uint32Array(rgba.buffer, rgba.byteOffset, width * height),
    block = new Float32Array(64),
    along = new Float32Array(16),
    e = new Int32Array(8), // both ends as stored: seven bits a channel
    p = new Int32Array(2), // and the lowest bit, which the channels of an end share
    index = new Int32Array(16);
  // The nearest colour to v that an end can have.
  const settle = (end, r, g, b, a) => {
    let best = Infinity;
    for (let low = 0; low < 2; low++) {
      const seven = (v) => { const n = Math.round((v - low) / 2); return n < 0 ? 0 : n > 127 ? 127 : n; };
      const qr = seven(r), qg = seven(g), qb = seven(b), qa = seven(a),
        dr = qr * 2 + low - r, dg = qg * 2 + low - g, db = qb * 2 + low - b, da = qa * 2 + low - a,
        miss = dr * dr + dg * dg + db * db + da * da;
      if (miss >= best) continue;
      best = miss;
      p[end] = low;
      e[end * 4] = qr;
      e[end * 4 + 1] = qg;
      e[end * 4 + 2] = qb;
      e[end * 4 + 3] = qa;
    }
  };
  for (let by = 0; by < down; by++) {
    for (let bx = 0; bx < across; bx++) {
      const first = pixels[by * 4 * width + bx * 4];
      let flat = true, seen = 0, mr = 0, mg = 0, mb = 0, ma = 0;
      for (let i = 0; i < 16; i++) {
        const x = Math.min(width - 1, bx * 4 + (i & 3)),
          y = Math.min(height - 1, by * 4 + (i >> 2)),
          v = pixels[y * width + x],
          a = v >>> 24;
        if (v !== first) flat = false;
        ma += block[i * 4 + 3] = a;
        if (!a) continue;
        mr += block[i * 4] = v & 255;
        mg += block[i * 4 + 1] = (v >> 8) & 255;
        mb += block[i * 4 + 2] = (v >> 16) & 255;
        seen++;
      }
      if (seen) {
        mr /= seen;
        mg /= seen;
        mb /= seen;
      }
      ma /= 16;
      if (flat) {
        settle(0, mr, mg, mb, ma);
        settle(1, mr, mg, mb, ma);
        index.fill(0);
      } else {
        // Clear pixels have no colour of their own to keep. They take that of the others,
        // so that none of their black shows along an edge.
        for (let i = 0; i < 64; i += 4) {
          if (block[i + 3]) continue;
          block[i] = mr;
          block[i + 1] = mg;
          block[i + 2] = mb;
        }
        // The line through colour space that the block's colours lie along.
        let rr = 0, rg = 0, rb = 0, ra = 0, gg = 0, gb = 0, ga = 0, bb = 0, ba = 0, aa = 0;
        for (let i = 0; i < 64; i += 4) {
          const r = (block[i] -= mr), g = (block[i + 1] -= mg), b = (block[i + 2] -= mb), a = (block[i + 3] -= ma);
          rr += r * r;
          rg += r * g;
          rb += r * b;
          ra += r * a;
          gg += g * g;
          gb += g * b;
          ga += g * a;
          bb += b * b;
          ba += b * a;
          aa += a * a;
        }
        let x = rr + 0.3, y = rg + 0.01 * gg + 0.6, z = rb + 0.2, w = ra + aa;
        for (let k = 0; k < 5; k++) {
          const nx = rr * x + rg * y + rb * z + ra * w,
            ny = rg * x + gg * y + gb * z + ga * w,
            nz = rb * x + gb * y + bb * z + ba * w,
            nw = ra * x + ga * y + ba * z + aa * w,
            m = Math.max(Math.abs(nx), Math.abs(ny), Math.abs(nz), Math.abs(nw));
          if (m < 1e-6) break;
          x = nx / m;
          y = ny / m;
          z = nz / m;
          w = nw / m;
        }
        const l = 1 / Math.sqrt(x * x + y * y + z * z + w * w);
        x *= l;
        y *= l;
        z *= l;
        w *= l;
        let lo = Infinity, hi = -Infinity;
        for (let i = 0; i < 16; i++) {
          const t = block[i * 4] * x + block[i * 4 + 1] * y + block[i * 4 + 2] * z + block[i * 4 + 3] * w;
          along[i] = t;
          if (t < lo) lo = t;
          if (t > hi) hi = t;
        }
        settle(0, mr + x * lo, mg + y * lo, mb + z * lo, ma + w * lo);
        settle(1, mr + x * hi, mg + y * hi, mb + z * hi, ma + w * hi);
        // Where each pixel lies between the ends as they came out.
        const sr = e[0] * 2 + p[0] - mr, sg = e[1] * 2 + p[0] - mg, sb = e[2] * 2 + p[0] - mb, sa = e[3] * 2 + p[0] - ma,
          dr = e[4] * 2 + p[1] - mr - sr, dg = e[5] * 2 + p[1] - mg - sg, db = e[6] * 2 + p[1] - mb - sb, da = e[7] * 2 + p[1] - ma - sa,
          span = dr * dr + dg * dg + db * db + da * da,
          scale = span > 0 ? 64 / span : 0;
        for (let i = 0; i < 16; i++) {
          const t = ((block[i * 4] - sr) * dr + (block[i * 4 + 1] - sg) * dg + (block[i * 4 + 2] - sb) * db + (block[i * 4 + 3] - sa) * da) * scale;
          let n = Math.round((t * 15) / 64);
          n = n < 0 ? 0 : n > 15 ? 15 : n;
          if (n > 0 && Math.abs(WEIGHTS[n - 1] - t) < Math.abs(WEIGHTS[n] - t)) n--;
          else if (n < 15 && Math.abs(WEIGHTS[n + 1] - t) < Math.abs(WEIGHTS[n] - t)) n++;
          index[i] = n;
        }
        // The top bit of the first step is not stored and has to be zero: turn the line round.
        if (index[0] > 7) {
          for (let k = 0; k < 4; k++) [e[k], e[k + 4]] = [e[k + 4], e[k]];
          [p[0], p[1]] = [p[1], p[0]];
          for (let i = 0; i < 16; i++) index[i] = 15 - index[i];
        }
      }
      // The mode, then both ends of red, green, blue and alpha, their lowest bits, the steps.
      const at = (by * across + bx) * 4;
      words[at] = 64 | (e[0] << 7) | (e[4] << 14) | (e[1] << 21) | (e[5] << 28);
      words[at + 1] = (e[5] >> 4) | (e[2] << 3) | (e[6] << 10) | (e[3] << 17) | (e[7] << 24) | (p[0] << 31);
      words[at + 2] = p[1] | (index[0] << 1);
      for (let i = 1; i < 8; i++) words[at + 2] |= index[i] << (i * 4);
      for (let i = 8; i < 16; i++) words[at + 3] |= index[i] << ((i - 8) * 4);
    }
  }
  return out;
}

const LINEAR = Float32Array.from({ length: 256 }, (_, i) => (i / 255) ** 2.2);
const STORED = Uint8Array.from({ length: 4097 }, (_, i) => Math.round(255 * (i / 4096) ** (1 / 2.2)));

// Half the size. Colours are averaged as light, and count for as much as they cover.
export function halve(rgba, width, height, colour = true) {
  const w = Math.max(1, width >> 1),
    h = Math.max(1, height >> 1),
    out = new Uint8Array(w * h * 4),
    right = width > 1 ? 4 : 0,
    below = height > 1 ? width * 4 : 0;
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const a = (y * 2 * width + x * 2) * 4, b = a + right, c = a + below, d = c + right,
        o = (y * w + x) * 4,
        wa = rgba[a + 3], wb = rgba[b + 3], wc = rgba[c + 3], wd = rgba[d + 3],
        sum = wa + wb + wc + wd;
      out[o + 3] = (sum + 2) >> 2;
      if (!sum) continue;
      for (let k = 0; k < 3; k++)
        out[o + k] = colour
          ? STORED[Math.round((4096 * (LINEAR[rgba[a + k]] * wa + LINEAR[rgba[b + k]] * wb + LINEAR[rgba[c + k]] * wc + LINEAR[rgba[d + k]] * wd)) / sum)]
          : (rgba[a + k] * wa + rgba[b + k] * wb + rgba[c + k] * wc + rgba[d + k] * wd) / sum + 0.5;
    }
  }
  return out;
}

// All levels down to a single pixel, or just the first: [{ data, width, height }...].
export function compressFine(rgba, width, height, { colour = true, smaller = true } = {}) {
  const levels = [];
  for (;;) {
    levels.push({ data: encodeFine(rgba, width, height), width, height });
    if (!smaller || (width === 1 && height === 1)) return levels;
    rgba = halve(rgba, width, height, colour);
    width = Math.max(1, width >> 1);
    height = Math.max(1, height >> 1);
  }
}

// Back to pixels, for the checks.
export function decodeFine({ data, width, height }) {
  const out = new Uint8ClampedArray(width * height * 4),
    words = new Uint32Array(data.buffer, data.byteOffset, data.byteLength >> 2),
    across = Math.max(1, (width + 3) >> 2);
  for (let i = 0; i < words.length; i += 4) {
    const bits = (at, count) => {
      let v = 0;
      for (let k = 0; k < count; k++) v |= ((words[i + ((at + k) >> 5)] >>> ((at + k) & 31)) & 1) << k;
      return v;
    };
    if (bits(0, 7) !== 64) throw new Error('Not a block of this kind');
    const low = [bits(63, 1), bits(64, 1)],
      ends = [0, 1, 2, 3].map((c) => low.map((bit, k) => bits(7 + c * 14 + k * 7, 7) * 2 + bit)),
      bx = ((i / 4) % across) * 4,
      by = Math.floor(i / 4 / across) * 4;
    for (let k = 0; k < 16; k++) {
      const w = WEIGHTS[k ? bits(64 + k * 4, 4) : bits(65, 3)],
        x = bx + (k & 3),
        y = by + (k >> 2);
      if (x >= width || y >= height) continue;
      for (let c = 0; c < 4; c++) out[(y * width + x) * 4 + c] = ((64 - w) * ends[c][0] + w * ends[c][1] + 32) >> 6;
    }
  }
  return out;
}
