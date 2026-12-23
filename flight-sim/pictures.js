// Pictures the game paints itself or brings along, and how they outlive the graphics card.
//
// When the browser's graphics process crashes, the 2D canvases on the page come back empty
// along with the WebGL context, and a texture made from one would be black from then on. So
// a picture that is painted once leaves its canvas: finished() keeps its pixels in ordinary
// memory. Where the card reads compressed pictures it gets one, at a quarter of the memory.
//
// Displays and clocks are painted again and again and keep their canvas. They compare
// `canvases.epoch`, which goes up whenever canvases may have been emptied.
import * as T from 'three';

export const canvases = { epoch: 0, blank: null };
// Has everything that keeps a canvas paint it afresh.
export function repaint() {
  canvases.epoch++;
  canvases.blank?.();
}

// A 2D canvas in main memory, for pictures that end up as textures.
export function easel(width, height) {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  return canvas.getContext('2d', { willReadFrequently: true });
}

// Set once the graphics card is known (view.js): whether it reads BC7.
export const packing = { on: false };
const SMALL = 128 * 128; // not worth the trouble below this many pixels
const lanes = {}; // one worker each for pictures that somebody waits for and for the rest
let count = 0;

async function pack(request, transfer, lane) {
  const at = (lanes[lane] ??= { waiting: new Map() });
  if (!at.worker) {
    at.worker = new Worker(new URL('./picture-worker.js', import.meta.url), { type: 'module', name: 'Pictures' });
    const over = () => {
      at.worker.terminate();
      at.worker = null;
    };
    at.worker.onmessage = ({ data: { id, levels, error } }) => {
      const done = at.waiting.get(id);
      at.waiting.delete(id);
      if (!at.waiting.size) over();
      if (levels) done.resolve(levels);
      else done.reject(new Error(error));
    };
    at.worker.onerror = (e) => {
      e.preventDefault?.();
      over();
      for (const done of at.waiting.values()) done.reject(new Error(e.message || 'The picture worker stopped'));
      at.waiting.clear();
    };
  }
  return new Promise((resolve, reject) => {
    at.waiting.set(++count, { resolve, reject });
    at.worker.postMessage({ id: count, ...request }, transfer);
  });
}
const fits = (w, h) => packing.on && w % 4 === 0 && h % 4 === 0 && w * h >= SMALL;

// The texture goes on as a compressed one. Materials that use it need not know.
function swap(texture, levels) {
  texture.dispose();
  texture.isDataTexture = false;
  texture.isCompressedTexture = true;
  texture.format = T.RGBA_BPTC_Format;
  texture.mipmaps = levels;
  texture.image = { width: levels[0].width, height: levels[0].height };
  texture.flipY = false;
  texture.generateMipmaps = false;
  texture.needsUpdate = true;
}

// Takes a painted texture off its canvas. Nothing can be painted on that afterwards.
export function finished(texture, { packed = true } = {}) {
  const canvas = texture.image,
    { width, height } = canvas,
    { data } = canvas.getContext('2d').getImageData(0, 0, width, height);
  canvas.width = canvas.height = 0;
  texture.image = { data, width, height };
  texture.isDataTexture = true;
  texture.needsUpdate = true;
  if (packed && fits(width, height)) {
    // The pixels stay until the compressed picture is here, in case it is wanted before.
    pack({ pixels: data, width, height, flip: texture.flipY, colour: texture.colorSpace === T.SRGBColorSpace, smaller: texture.generateMipmaps }, [], 'painted')
      .then((levels) => swap(texture, levels))
      .catch((e) => console.warn('Picture not compressed:', e.message));
  }
  return texture;
}

// Compresses pictures that came as files, before their first use. Textures can share one.
export function compressed(textures) {
  const files = new Map();
  for (const t of new Set(textures)) {
    if (!t?.image || t.isCompressedTexture || t.isDataTexture || !fits(t.image.width, t.image.height)) continue;
    if (files.has(t.source)) files.get(t.source).push(t);
    else files.set(t.source, [t]);
  }
  return Promise.all([...files.values()].map(async (group) => {
    const [t] = group;
    try {
      const bitmap = t.image instanceof ImageBitmap ? t.image : await createImageBitmap(t.image, { colorSpaceConversion: 'none', premultiplyAlpha: 'none' });
      const levels = await pack({ bitmap, flip: t.flipY, colour: t.colorSpace === T.SRGBColorSpace, smaller: t.generateMipmaps }, [], 'files');
      for (const one of group) swap(one, levels);
      bitmap.close();
    } catch (e) {
      console.warn('Picture not compressed:', e.message);
    }
  }));
}
