// Keeps count of the graphics memory the game has asked for.
//
// The browser says neither how much memory the graphics card has nor how much is taken, and
// in most browsers a single request too many takes the whole WebGL context away. So the game
// keeps its own books and stays within a budget (see graphics.js and world.js).
//
// Only the calls that make, resize or delete storage are watched. They are rare, and asking
// which texture is bound costs nothing: browsers remember that themselves.

// Bytes per pixel. Three-channel formats are stored as four, and depth takes four at least.
const BYTES = {
  R8: 1, R8UI: 1, RG8: 2, RGB8: 4, SRGB8: 4, RGBA8: 4, SRGB8_ALPHA8: 4, RGB565: 2, RGBA4: 2, RGB5_A1: 2,
  R16F: 2, RG16F: 4, RGB16F: 8, RGBA16F: 8, R32F: 4, RG32F: 8, RGB32F: 16, RGBA32F: 16,
  R11F_G11F_B10F: 4, RGB9_E5: 4, RGB10_A2: 4, R16UI: 2, R32UI: 4, RGBA32UI: 16, RGBA16UI: 8,
  DEPTH_COMPONENT16: 4, DEPTH_COMPONENT24: 4, DEPTH_COMPONENT32F: 4, DEPTH24_STENCIL8: 4, DEPTH32F_STENCIL8: 8,
  RGBA: 4, RGB: 4, ALPHA: 1, LUMINANCE: 1, LUMINANCE_ALPHA: 2,
};
// Block compression by number, because the names belong to extensions: BC1, then BC7.
const BLOCKS = { 0x83f0: 0.5, 0x83f1: 0.5, 0x8c4c: 0.5, 0x8c4d: 0.5, 0x8e8c: 1, 0x8e8d: 1 };
const KINDS = ['targets', 'textures', 'buffers'];

export class GpuMemory {
  constructor(gl) {
    this.gl = gl;
    this.bytes = {};
    for (const [name, size] of Object.entries(BYTES)) this.bytes[gl[name]] = size;
    Object.assign(this.bytes, BLOCKS);
    this.depths = new Set(Object.keys(BYTES).filter((name) => name.startsWith('DEPTH')).map((name) => gl[name]));
    this.bindings = {
      [gl.TEXTURE_2D]: gl.TEXTURE_BINDING_2D,
      [gl.TEXTURE_3D]: gl.TEXTURE_BINDING_3D,
      [gl.TEXTURE_2D_ARRAY]: gl.TEXTURE_BINDING_2D_ARRAY,
      [gl.TEXTURE_CUBE_MAP]: gl.TEXTURE_BINDING_CUBE_MAP,
      [gl.ARRAY_BUFFER]: gl.ARRAY_BUFFER_BINDING,
      [gl.ELEMENT_ARRAY_BUFFER]: gl.ELEMENT_ARRAY_BUFFER_BINDING,
      [gl.UNIFORM_BUFFER]: gl.UNIFORM_BUFFER_BINDING,
      [gl.COPY_READ_BUFFER]: gl.COPY_READ_BUFFER_BINDING,
      [gl.COPY_WRITE_BUFFER]: gl.COPY_WRITE_BUFFER_BINDING,
      [gl.PIXEL_PACK_BUFFER]: gl.PIXEL_PACK_BUFFER_BINDING,
      [gl.PIXEL_UNPACK_BUFFER]: gl.PIXEL_UNPACK_BUFFER_BINDING,
      [gl.TRANSFORM_FEEDBACK_BUFFER]: gl.TRANSFORM_FEEDBACK_BUFFER_BINDING,
    };
    this.peak = 0;
    this.uploaded = 0; // pictures and shapes sent to the card since the start
    this.forget();
    this.watch();
  }
  forget() {
    this.sizes = new WeakMap();
    for (const kind of KINDS) this[kind] = 0;
  }
  // A lost context takes everything with it. What is deleted afterwards no longer counts.
  lost() {
    this.before = this.megabytes();
    this.forget();
  }
  megabytes() {
    const { targets, textures, buffers, canvas, total, peak } = this;
    return Object.fromEntries(Object.entries({ targets, textures, buffers, canvas, total: total + canvas, peak: peak + canvas }).map(([k, v]) => [k, Math.round(v / 2 ** 20)]));
  }
  get total() {
    return this.targets + this.textures + this.buffers;
  }
  // The finished picture itself: the one being drawn, the one on show and one in between.
  get canvas() {
    return this.gl.canvas.width * this.gl.canvas.height * 4 * 3;
  }
  // object: a WebGL object; bytes: what it takes from now on.
  set(object, kind, bytes) {
    if (!object) return;
    if (kind !== 'targets') this.uploaded += Math.max(0, bytes - (this.sizes.get(object)?.bytes ?? 0));
    this.drop(object);
    this.sizes.set(object, { kind, bytes });
    this[kind] += bytes;
    if (this.total > this.peak) this.peak = this.total;
  }
  drop(object) {
    const was = object && this.sizes.get(object);
    if (!was) return;
    this[was.kind] -= was.bytes;
    this.sizes.delete(object);
  }
  // Cube faces are bound as a whole.
  bound(target) {
    const { gl } = this;
    const whole = target >= gl.TEXTURE_CUBE_MAP_POSITIVE_X && target <= gl.TEXTURE_CUBE_MAP_NEGATIVE_Z ? gl.TEXTURE_CUBE_MAP : target;
    return gl.getParameter(this.bindings[whole]);
  }
  watch() {
    const { gl } = this;
    const after = (name, note) => {
      const real = gl[name];
      if (!real) return;
      gl[name] = function (...args) {
        const out = real.apply(gl, args);
        note(...args);
        return out;
      };
    };
    const per = (format) => this.bytes[format] ?? 4;
    // All levels of a chain. Volumes also halve in depth, arrays do not.
    const chain = (levels, w, h, d, volume) => {
      let texels = 0;
      for (let i = 0; i < levels; i++) texels += Math.max(1, w >> i) * Math.max(1, h >> i) * (volume ? Math.max(1, d >> i) : d);
      return texels;
    };
    after('texStorage2D', (target, levels, format, w, h) =>
      this.set(this.bound(target), this.depths.has(format) ? 'targets' : 'textures', chain(levels, w, h, target === gl.TEXTURE_CUBE_MAP ? 6 : 1) * per(format)));
    after('texStorage3D', (target, levels, format, w, h, d) =>
      this.set(this.bound(target), 'textures', chain(levels, w, h, d, target === gl.TEXTURE_3D) * per(format)));
    // Older style: one level at a time. With no pixels given, something will be drawn into it.
    const level = (target, at, bytes, kind) => {
      const texture = this.bound(target), was = texture && this.sizes.get(texture);
      const face = target === gl.TEXTURE_2D || target === gl.TEXTURE_3D || target === gl.TEXTURE_2D_ARRAY ? 0 : target;
      const parts = was?.parts ?? {};
      parts[face + ':' + at] = bytes;
      this.set(texture, kind, Object.values(parts).reduce((a, b) => a + b, 0));
      if (texture) this.sizes.get(texture).parts = parts;
    };
    after('texImage2D', (target, at, format, ...rest) => {
      const pixels = rest.at(-1), sized = rest.length > 3;
      const w = sized ? rest[0] : (pixels?.width ?? 0), h = sized ? rest[1] : (pixels?.height ?? 0);
      level(target, at, w * h * per(format), sized && pixels === null ? 'targets' : 'textures');
    });
    after('texImage3D', (target, at, format, w, h, d, border, f, type, pixels) =>
      level(target, at, w * h * d * per(format), pixels === null ? 'targets' : 'textures'));
    after('compressedTexImage2D', (target, at, format, w, h, border, data) => level(target, at, data?.byteLength ?? (w * h) / 2, 'textures'));
    after('compressedTexImage3D', (target, at, format, w, h, d, border, data) => level(target, at, data?.byteLength ?? (w * h * d) / 2, 'textures'));
    after('generateMipmap', (target) => {
      const texture = this.bound(target), was = texture && this.sizes.get(texture);
      if (was?.parts) this.set(texture, was.kind, was.bytes * (target === gl.TEXTURE_3D ? 8 / 7 : 4 / 3));
    });
    const buffer = (samples, format, w, h) =>
      this.set(gl.getParameter(gl.RENDERBUFFER_BINDING), 'targets', w * h * per(format) * Math.max(1, samples));
    after('renderbufferStorage', (target, format, w, h) => buffer(1, format, w, h));
    after('renderbufferStorageMultisample', (target, samples, format, w, h) => buffer(samples, format, w, h));
    after('bufferData', (target, data, usage, offset, length) =>
      this.set(this.bound(target), 'buffers', typeof data === 'number' ? data : length ? length * (data.BYTES_PER_ELEMENT ?? 1) : (data?.byteLength ?? 0)));
    for (const name of ['deleteTexture', 'deleteBuffer', 'deleteRenderbuffer']) after(name, (object) => this.drop(object));
  }
}
