// Keep the original storage IDs for Performance, Balanced and High.
// quality is the terrain and shader tier. The slider also controls GPU budgets.
export const profiles = [
  { id: 'minimum', label: 'Minimum', quality: 0, ratio: .62, pixels: 600000, clouds: .21, steps: 20, shadow: 0 },
  { id: '0', label: 'Performance', quality: 0, ratio: .85, pixels: 1200000, clouds: .28, steps: 32, shadow: 0 },
  { id: '1', label: 'Balanced', quality: 1, ratio: 1, pixels: 2100000, clouds: .35, steps: 44, shadow: 1024 },
  { id: 'detail', label: 'Detailed', quality: 1, ratio: 1.25, pixels: 3700000, clouds: .42, steps: 56, msaa: true, shadow: 2048 },
  { id: '2', label: 'High', quality: 2, ratio: 1.7, pixels: 8300000, clouds: .54, steps: 96, msaa: true, shadow: 4096 },
];

const defaults = {
  resolution: 100, shadows: true, bloom: true, multisampling: true,
  temporal: true, adaptiveExposure: true, reflections: true, imagery: 'enhanced',
};
const storageKey = 'altitudeGraphicsQuality';

export function readGraphics() {
  const cfg = { ...defaults, graphicsMode: 'auto' };
  try {
    const mode = localStorage.getItem(storageKey);
    if (profiles.some(p => p.id === mode)) cfg.graphicsMode = mode;
    for (const key of Object.keys(defaults)) {
      const value = localStorage.getItem('altitudeGraphics.' + key);
      if (key === 'resolution') {
        if ([50, 65, 80, 100].includes(Number(value))) cfg[key] = Number(value);
      } else if (key === 'imagery') {
        if (value === 'classic') cfg[key] = value;
      } else if (value === 'false') cfg[key] = false;
    }
  } catch {
    // Storage may be blocked.
  }
  return cfg;
}

export function saveGraphics(key, value) {
  if (key !== 'graphicsMode' && !Object.hasOwn(defaults, key)) return;
  try {
    localStorage.setItem(key === 'graphicsMode' ? storageKey : 'altitudeGraphics.' + key, value);
  } catch {
    // The current session still uses the selected settings.
  }
}

export function detectGraphicsQuality(gl, device = navigator) {
  const debug = gl.getExtension('WEBGL_debug_renderer_info');
  const renderer = debug ? gl.getParameter(debug.UNMASKED_RENDERER_WEBGL) : '';
  const maxTexture = gl.getParameter(gl.MAX_TEXTURE_SIZE);
  const { deviceMemory: memory, hardwareConcurrency: cores } = device;
  if (/swiftshader|llvmpipe|softpipe|software|warp|basic render|intel.*(UHD|HD Graphics|Iris)|vega|radeon.*(graphics|\d{3}M)|mali|adreno/i.test(renderer) ||
      maxTexture < 8192 || (memory && memory <= 4) || (cores && cores <= 4)) return profiles[0];
  if (maxTexture >= 16384 && cores >= 8 && (!memory || memory >= 8) &&
      /geforce (?:rtx|gtx)|radeon rx|intel\(r\) arc/i.test(renderer)) return profiles[4];
  return profiles[1];
}
