// Compresses finished pictures away from the page's own thread. See pictures.js.
import { compressFine } from './geo/compress-fine.js';

self.onmessage = ({ data: { id, bitmap, pixels, width, height, flip, colour, smaller } }) => {
  try {
    if (bitmap) {
      ({ width, height } = bitmap);
      const ctx = new OffscreenCanvas(width, height).getContext('2d', { willReadFrequently: true });
      ctx.drawImage(bitmap, 0, 0);
      bitmap.close();
      pixels = ctx.getImageData(0, 0, width, height).data;
    }
    if (flip) {
      // Compressed pictures cannot be turned over while they are uploaded.
      const row = width * 4, turned = new Uint8Array(pixels.length);
      for (let y = 0; y < height; y++) turned.set(pixels.subarray(y * row, (y + 1) * row), (height - 1 - y) * row);
      pixels = turned;
    }
    const levels = compressFine(pixels, width, height, { colour, smaller });
    self.postMessage({ id, levels }, levels.map((l) => l.data.buffer));
  } catch (error) {
    self.postMessage({ id, error: String(error?.message ?? error) });
  }
};
