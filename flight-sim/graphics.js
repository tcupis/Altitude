export const graphicsLabels = ['Performance', 'Balanced', 'High'];
const storageKey = 'altitudeGraphicsQuality';
const modes = ['auto', '0', '1', '2'];

export function readGraphicsMode() {
  try {
    const mode = localStorage.getItem(storageKey);
    if (modes.includes(mode)) return mode;
  } catch {
    // Browsers can block storage. Auto still works for this session.
  }
  return 'auto';
}

export function saveGraphicsMode(mode) {
  try {
    localStorage.setItem(storageKey, mode);
  } catch {
    // The current session still uses the selected mode.
  }
}

// Inspect the renderer already in use so detection doesn't create a second context.
export function detectGraphicsQuality(gl, device = navigator) {
  const debug = gl.getExtension('WEBGL_debug_renderer_info');
  const renderer = debug ? gl.getParameter(debug.UNMASKED_RENDERER_WEBGL) : '';
  const maxTexture = gl.getParameter(gl.MAX_TEXTURE_SIZE);
  const { deviceMemory: memory, hardwareConcurrency: cores } = device;
  if (/swiftshader|llvmpipe|softpipe|software|warp|basic render/i.test(renderer) ||
      maxTexture < 8192 || (memory && memory <= 4) || (cores && cores <= 4)) return 0;

  // High is reserved for a recognized discrete GPU with enough CPU capacity.
  if (maxTexture >= 16384 && cores >= 8 && (!memory || memory >= 8) &&
      /geforce (?:rtx|gtx)|radeon rx|intel\(r\) arc/i.test(renderer)) return 2;
  return 1;
}
