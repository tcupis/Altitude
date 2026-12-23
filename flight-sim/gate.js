// Lets new things into the picture a few at a time.
//
// three.js makes a program and uploads pictures at the moment something is first drawn, and
// then waits for both. Twenty new materials in one frame, as on the first look into the flight
// deck, used to hold the browser's graphics process up for seconds. Browsers and drivers take
// that for a crash: they end the process or reset the card, and the WebGL context is lost.
//
// So a program is used only once the browser says that it is ready, a few of them per frame,
// and not much is uploaded at once. Until its turn comes an object is left out of the picture
// (see admit in tools/patch-three.mjs). `refused` counts those, for pictures that are drawn
// once and kept, and `missing` counts the ones that have been on show before: a picture
// without them is better not shown at all (view.js).
const FRESH = 3; // programs put to use per frame
const FRESH_MS = 12; // or as many as fit into this
const UPLOAD = 24 * 2 ** 20; // bytes per frame, after which new pictures wait
const MAPS = ['map', 'normalMap', 'emissiveMap', 'roughnessMap', 'metalnessMap', 'aoMap', 'bumpMap', 'alphaMap', 'lightMap'];

export class Gate {
  // memory: see gpu-memory.js.
  constructor(renderer, memory, now = () => performance.now()) {
    this.r = renderer;
    this.memory = memory;
    this.now = now;
    this.parallel = renderer.extensions.has('KHR_parallel_shader_compile');
    this.open = 0; // while above 0 everything may pass
    this.restored();
    this.begin();
    renderer.admit = (program, material) => this.admit(program, material);
    renderer.mayCompile = (material, key) => this.mayCompile(material, key);
    // Compiling ahead is what makes programs ready. Never hold that up.
    for (const name of ['compile', 'compileAsync']) {
      const real = renderer[name];
      renderer[name] = (...args) => this.freely(() => real.apply(renderer, args));
    }
  }
  // The context came back empty: nothing has been shown with it yet.
  restored() {
    this.shown = new WeakSet();
    this.used = new WeakSet();
  }
  begin() {
    this.fresh = this.made = this.refused = this.missing = this.spent = 0;
    this.uploaded = this.memory.uploaded;
  }
  // Runs job with the gate open. For pictures that are worth nothing with a part left out.
  freely(job) {
    this.open++;
    try {
      return job();
    } finally {
      this.open--;
    }
  }
  // Browsers without parallel compiling do it one after another while everything waits.
  // key: three.js uses one program for all materials with the same.
  mayCompile(material, key) {
    if (this.parallel || this.open || this.r.info.programs.some((p) => p.cacheKey === key)) return true;
    if (this.made >= FRESH || this.spent > FRESH_MS) return this.refuse(material);
    this.made++;
    return true;
  }
  admit(program, material) {
    const used = this.used.has(program);
    if (used && this.shown.has(material)) return true;
    if (!this.open) {
      if (!used && (!program.isReady() || this.fresh >= FRESH || this.spent > FRESH_MS)) return this.refuse(material);
      if (this.memory.uploaded - this.uploaded > UPLOAD && this.bringsPictures(material)) return this.refuse(material);
    }
    if (!used) {
      const start = this.now();
      program.getUniforms(); // three.js checks the program and lists what it takes
      this.spent += this.now() - start;
      this.fresh++;
      this.latest = start; // when the latest new one was used, for the report in losses.js
      this.used.add(program);
    }
    this.shown.add(material);
    return true;
  }
  refuse(material) {
    this.refused++;
    // three.js draws all shadow maps with a few shared materials, so those say nothing.
    if (this.shown.has(material) && !material.isMeshDepthMaterial) this.missing++;
    return false;
  }
  bringsPictures(material) {
    const { properties } = this.r;
    return MAPS.some((name) => {
      const t = material[name];
      return t?.isTexture && t.version > 0 && properties.get(t).__version !== t.version;
    });
  }
}
