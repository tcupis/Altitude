// Keep the original storage IDs for Performance, Balanced and High.
// quality is the terrain and shader tier. The slider also controls GPU budgets.
// ratio and pixels bound the finished picture. The world is drawn at `render` of its width
// and height, and temporal.js rebuilds the rest from earlier frames. clouds is their size
// as a share of the world picture; a quarter of those pixels are marched in each frame.
// memory is what aircraft and scenery together may take of the graphics card, in megabytes.
// The pictures drawn on it come on top; their size follows from the other numbers.
export const profiles = [
  { id: 'minimum', label: 'Minimum', quality: 0, ratio: .8, pixels: 900000, render: .6, clouds: .4, steps: 20, shadow: 0, memory: 180 },
  { id: '0', label: 'Performance', quality: 0, ratio: 1, pixels: 1800000, render: .65, clouds: .44, steps: 32, shadow: 0, memory: 240 },
  { id: '1', label: 'Balanced', quality: 1, ratio: 1.25, pixels: 2800000, render: .7, clouds: .5, steps: 44, shadow: 1024, memory: 320 },
  { id: 'detail', label: 'Detailed', quality: 1, ratio: 1.5, pixels: 4600000, render: .77, clouds: .54, steps: 56, msaa: true, shadow: 2048, memory: 400 },
  { id: '2', label: 'High', quality: 2, ratio: 2, pixels: 8300000, render: .85, clouds: .6, steps: 96, msaa: true, shadow: 4096, memory: 520 },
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

// What the browser says about the graphics hardware. Names are a hint at most: Safari and
// Firefox hide them, and new hardware is on nobody's list.
export function graphicsInfo(gl, device = navigator) {
  const debug = gl.getExtension('WEBGL_debug_renderer_info');
  return {
    name: String((debug && gl.getParameter(debug.UNMASKED_RENDERER_WEBGL)) || gl.getParameter(gl.RENDERER) || ''),
    maxTexture: gl.getParameter(gl.MAX_TEXTURE_SIZE),
    memory: device.deviceMemory,
    // An iPad calls itself a Macintosh, but no Mac has a touch screen.
    touch: (device.maxTouchPoints || 0) > 1 && /android|iphone|ipad|mobile|macintosh/i.test(device.userAgent || ''),
  };
}

const SOFTWARE = /swiftshader|llvmpipe|softpipe|software|warp|basic render/i;
const FAST = /geforce (?:rtx|gtx)|\brtx\b|radeon rx|\barc\b.*[ab]\d{3}|apple m\d+ (?:pro|max|ultra)/i;
// Billions of benchmark steps a second from which each profile is offered.
export const LIMITS = [0, 1.2, 6, 20, 55];

// speed: billions of steps a second from measureGraphics(), or null when it could not be
// measured, in which case the middle profile leaves the rest to the frame-rate guard.
export function chooseProfile(info, speed) {
  if (SOFTWARE.test(info.name)) return profiles[0];
  let level = 2;
  if (speed) for (let i = 0; i < LIMITS.length; i++) if (speed >= LIMITS[i]) level = i;
  // A card known to be fast may have been asleep or busy while it was measured.
  if (FAST.test(info.name)) level = Math.max(level, 3);
  if (info.maxTexture < 8192 || info.memory <= 4 || info.touch) level = Math.min(level, 1);
  else if (info.maxTexture < 16384) level = Math.min(level, 3);
  return profiles[level];
}

const BENCH = `#version 300 es
precision highp float; precision highp sampler3D;
uniform sampler3D noise; uniform float turn; out vec4 colour;
void main(){
  vec3 p=vec3(gl_FragCoord.xy*.0037,turn),d=normalize(vec3(p.xy-.5,1.))*.031;
  vec4 sum=vec4(0.);
  for(int i=0;i<64;i++){
    vec4 n=textureLod(noise,p,0.);
    float h=clamp(n.r*.7+dot(n.gba,vec3(.2,.07,.03)),0.,1.);
    float k=exp(-h*1.7)*(1.-smoothstep(.2,.9,n.g)),m=1.+.36-1.2*dot(d,p);
    sum=sum*.985+vec4(n.rgb*k,h)/(m*sqrt(abs(m)+.1));
    p+=d*(1.+.3*n.b)+.01*sin(p.zxy*3.);
  }
  colour=sum*.05;
}`;

// Times the kind of work that costs most here, a march through a noise volume. The batch
// grows until it takes long enough to trust, so a slow card is not held up either.
// About 50 ms in all. Returns billions of steps a second, or null.
export function measureGraphics(gl, now = () => performance.now()) {
  const SIZE = 512, STEPS = 64;
  const made = [];
  const keep = (kind, object) => (made.push([kind, object]), object);
  try {
    const program = keep('Program', gl.createProgram());
    for (const [type, code] of [[gl.VERTEX_SHADER, '#version 300 es\nvoid main(){gl_Position=vec4(vec2(gl_VertexID==1?3.:-1.,gl_VertexID==2?3.:-1.),0.,1.);}'], [gl.FRAGMENT_SHADER, BENCH]]) {
      const shader = keep('Shader', gl.createShader(type));
      gl.shaderSource(shader, code);
      gl.compileShader(shader);
      gl.attachShader(program, shader);
    }
    gl.linkProgram(program);
    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) return null;
    const noise = keep('Texture', gl.createTexture()), data = new Uint8Array(32 ** 3 * 4);
    for (let i = 0, seed = 77; i < data.length; i++) data[i] = (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) >>> 24;
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_3D, noise);
    gl.texImage3D(gl.TEXTURE_3D, 0, gl.RGBA8, 32, 32, 32, 0, gl.RGBA, gl.UNSIGNED_BYTE, data);
    for (const k of [gl.TEXTURE_MIN_FILTER, gl.TEXTURE_MAG_FILTER]) gl.texParameteri(gl.TEXTURE_3D, k, gl.LINEAR);
    const colour = keep('Renderbuffer', gl.createRenderbuffer()), target = keep('Framebuffer', gl.createFramebuffer());
    gl.bindRenderbuffer(gl.RENDERBUFFER, colour);
    gl.renderbufferStorage(gl.RENDERBUFFER, gl.RGBA8, SIZE, SIZE);
    gl.bindFramebuffer(gl.FRAMEBUFFER, target);
    gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.RENDERBUFFER, colour);
    gl.viewport(0, 0, SIZE, SIZE);
    gl.useProgram(program);
    const turn = gl.getUniformLocation(program, 'turn'), pixel = new Uint8Array(4);
    gl.enable(gl.SCISSOR_TEST);
    // Reading a pixel back waits for the drawing to finish.
    const run = (rows, times) => {
      gl.scissor(0, 0, SIZE, rows);
      const t = now();
      for (let i = 0; i < times; i++) {
        gl.uniform1f(turn, i * .13);
        gl.drawArrays(gl.TRIANGLES, 0, 3);
      }
      gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, pixel);
      return now() - t;
    };
    run(4, 1); // the first use pays for compiling
    const idle = Math.min(run(1, 1), run(1, 1), run(1, 1));
    let rows = 16, times = 1, ms = 0;
    for (const start = now(); now() - start < 60;) {
      ms = run(rows, times) - idle;
      if (ms > 9) break;
      if (rows < SIZE) rows *= 4;
      else times *= 2;
      if (times > 512) break;
      rows = Math.min(rows, SIZE);
    }
    return ms > 1 ? (rows * SIZE * STEPS * times) / ms / 1e6 : null;
  } catch {
    return null;
  } finally {
    gl.disable(gl.SCISSOR_TEST);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.bindRenderbuffer(gl.RENDERBUFFER, null);
    gl.bindTexture(gl.TEXTURE_3D, null);
    gl.useProgram(null);
    for (const [kind, object] of made) gl['delete' + kind](object);
  }
}

const verdictKey = 'altitudeGraphics.measured';

// The profile for Automatic. What earlier flights showed on the same hardware counts for
// more than a new measurement. Pass a fresh context: this leaves its state as it was.
export function detectGraphicsQuality(gl, device = navigator) {
  const info = graphicsInfo(gl, device);
  try {
    const stored = JSON.parse(localStorage.getItem(verdictKey));
    const known = stored?.name === info.name && profiles.find((p) => p.id === stored.id);
    if (known) return known;
  } catch {
    // Measure instead.
  }
  if (SOFTWARE.test(info.name)) return profiles[0];
  const speed = measureGraphics(gl);
  const profile = chooseProfile(info, speed);
  console.info(`Altitude: ${profile.label} graphics for ${info.name || 'unnamed hardware'}` + (speed ? ` (${speed.toFixed(1)} G steps/s)` : ''));
  return profile;
}

// Automatic starts the next visit one profile higher or lower than this one.
// info: what graphicsInfo said while the context worked.
export function rememberProfile(info, current, change) {
  const next = profiles[profiles.indexOf(current) + change];
  if (!next || SOFTWARE.test(info.name)) return null;
  // Weak hardware may move down, but only up to what its limits allow.
  if (change > 0 && profiles.indexOf(next) > profiles.indexOf(chooseProfile(info, Infinity))) return null;
  try {
    localStorage.setItem(verdictKey, JSON.stringify({ name: info.name, id: next.id }));
  } catch {
    return null;
  }
  return next;
}
