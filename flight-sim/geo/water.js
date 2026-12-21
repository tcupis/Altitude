// The blue channel is a shore-distance signal over water, in two disjoint bands.
export const BANK_METRES = 30;
export const COAST_METRES = 180;

const DIAGONAL = Math.SQRT2;

// A two-pass chamfer distance transform. Distances to the union of all water
// shapes avoid introducing banks where rivers enter lakes or polygon pieces meet.
export function shoreDistances(mask, width, height) {
  const distances = new Float32Array(width * height);
  let full = true;
  for (let i = 0; i < distances.length; i++) {
    const water = mask[i * 4] === 255;
    distances[i] = water ? Infinity : 0;
    full &&= water;
  }
  if (full) return distances;
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const i = y * width + x;
      if (!distances[i]) continue;
      let d = distances[i];
      if (x) d = Math.min(d, distances[i - 1] + 1);
      if (y) {
        d = Math.min(d, distances[i - width] + 1);
        if (x) d = Math.min(d, distances[i - width - 1] + DIAGONAL);
        if (x + 1 < width) d = Math.min(d, distances[i - width + 1] + DIAGONAL);
      }
      distances[i] = d;
    }
  }
  for (let y = height - 1; y >= 0; y--) {
    for (let x = width - 1; x >= 0; x--) {
      const i = y * width + x;
      if (!distances[i]) continue;
      let d = distances[i];
      if (x + 1 < width) d = Math.min(d, distances[i + 1] + 1);
      if (y + 1 < height) {
        d = Math.min(d, distances[i + width] + 1);
        if (x) d = Math.min(d, distances[i + width - 1] + DIAGONAL);
        if (x + 1 < width) d = Math.min(d, distances[i + width + 1] + DIAGONAL);
      }
      distances[i] = d;
    }
  }
  return distances;
}

export function waterBlue(ocean, distanceMetres) {
  return Math.round(255 * (ocean
    ? 0.6 + 0.4 * Math.min(1, distanceMetres / COAST_METRES)
    : 0.35 * Math.max(0, 1 - distanceMetres / BANK_METRES)));
}

function river(feature) {
  return feature.type === 2 && feature.properties.brunnel !== 'tunnel' && /river|canal/.test(feature.properties.class);
}

function ocean(feature) {
  return feature.properties.class === 'ocean';
}

function shape(ctx, paths, size, close) {
  ctx.beginPath();
  for (const ring of paths) {
    if (!ring.length) continue;
    ctx.moveTo(ring[0][0] * size, ring[0][1] * size);
    for (let i = 1; i < ring.length; i++) ctx.lineTo(ring[i][0] * size, ring[i][1] * size);
    if (close) ctx.closePath();
  }
}

function paintWater(ctx, layers, size, span) {
  // R records total coverage and G distinguishes ocean. Paint ocean last so
  // centreline waterways inside an estuary cannot change its classification.
  ctx.lineJoin = ctx.lineCap = 'round';
  ctx.strokeStyle = '#f00';
  for (const f of layers.waterway || []) {
    if (!river(f)) continue;
    ctx.lineWidth = Math.max(0.75, (f.properties.class === 'river' ? 8 : 2.5) * size / span);
    shape(ctx, f.paths, size, false);
    ctx.stroke();
  }
  for (const sea of [false, true]) {
    ctx.fillStyle = sea ? '#ff0' : '#f00';
    for (const f of layers.water || []) {
      if (f.type !== 3 || ocean(f) !== sea) continue;
      shape(ctx, f.paths, size, true);
      ctx.fill('evenodd');
    }
  }
}

// Map tiles contain a small geometry buffer (64 of 4096 units). Continue its
// outermost reliable samples through the distance field when no neighbour has
// already arrived. The edge of a vector tile must never count as a bank.
function extend(ctx, canvas, size, pad, buffer) {
  const start = pad - buffer, end = pad + size + buffer;
  if (start <= 0) return;
  const span = end - start;
  ctx.imageSmoothingEnabled = false;
  ctx.drawImage(canvas, start, start, 1, span, 0, start, start, span);
  ctx.drawImage(canvas, end - 1, start, 1, span, end, start, start, span);
  ctx.drawImage(canvas, 0, start, canvas.width, 1, 0, 0, canvas.width, start);
  ctx.drawImage(canvas, 0, end - 1, canvas.width, 1, 0, end, canvas.width, start);
  ctx.imageSmoothingEnabled = true;
}

export function waterMask(size, span, layers, sea, neighbour) {
  const polygons = (layers.water || []).filter((f) => f.type === 3);
  if (!sea && !polygons.length && !(layers.waterway || []).some(river)) return null;
  const metresPerPixel = span / size;
  const reach = sea || polygons.some(ocean) ? COAST_METRES : BANK_METRES;
  const pad = Math.min(size, Math.ceil(reach / metresPerPixel) + 2);
  const width = size + pad * 2;
  const field = new OffscreenCanvas(width, width);
  const ctx = field.getContext('2d', { willReadFrequently: true });
  ctx.fillStyle = '#000';
  ctx.fillRect(0, 0, width, width);
  if (sea) {
    const grid = new OffscreenCanvas(sea.width, sea.height);
    const g = grid.getContext('2d', { willReadFrequently: true });
    for (let i = 0; i < sea.data.length; i += 4) sea.data[i + 1] = sea.data[i];
    g.putImageData(sea, 0, 0);
    ctx.drawImage(grid, pad, pad, size, size);
    extend(ctx, field, size, pad, 0);
  } else {
    ctx.save();
    ctx.translate(pad, pad);
    paintWater(ctx, layers, size, span);
    ctx.restore();
    extend(ctx, field, size, pad, Math.min(pad, Math.max(0, Math.floor(size / 64) - 1)));
    for (let y = -1; y <= 1; y++) {
      for (let x = -1; x <= 1; x++) {
        if (!x && !y) continue;
        const beside = neighbour(x, y);
        if (!beside) continue;
        ctx.save();
        ctx.translate(pad + x * size, pad + y * size);
        ctx.beginPath();
        ctx.rect(0, 0, size, size);
        ctx.clip();
        ctx.fillStyle = '#000';
        ctx.fillRect(0, 0, size, size);
        paintWater(ctx, beside, size, span);
        ctx.restore();
      }
    }
  }

  const mask = ctx.getImageData(0, 0, width, width).data;
  const distances = shoreDistances(mask, width, width);
  const tile = new OffscreenCanvas(size, size);
  const out = tile.getContext('2d', { willReadFrequently: true });
  const pixels = out.createImageData(size, size);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const k = (y + pad) * width + x + pad, i = (y * size + x) * 4;
      const coverage = mask[k * 4];
      if (!coverage) continue;
      // Coverage belongs in R, not in alpha. Opaque wet texels replace the
      // vegetation signal even at an antialiased bank, avoiding ocean values
      // introduced by mixing an inland bank with a high vegetation value.
      pixels.data[i] = coverage;
      pixels.data[i + 2] = waterBlue(mask[k * 4 + 1] >= coverage * 0.5, Math.max(0, distances[k] - 1) * metresPerPixel);
      pixels.data[i + 3] = 255;
    }
  }
  out.putImageData(pixels, 0, 0);
  return tile;
}
