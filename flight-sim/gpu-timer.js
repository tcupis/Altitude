// How long the graphics card takes over each part of a frame, where the browser says.
// A frame is cut into consecutive sections, because timer queries cannot overlap. Only
// one frame in several is timed, and results arrive a few frames later.
const EVERY = 6;
const KEEP = 15; // timed frames per reading

export class GpuTimer {
  constructor(gl) {
    this.gl = gl;
    this.restored();
    this.free = [];
    this.waiting = [];
    this.frames = 0;
    this.readings = [];
    this.current = null;
  }
  // The graphics context came back empty, and so did its queries and extensions.
  restored() {
    this.ext = this.gl.getExtension('EXT_disjoint_timer_query_webgl2');
    this.free = [];
    this.waiting = [];
    this.current = null;
    this.open = false;
  }
  begin() {
    if (!this.ext) return;
    this.poll();
    this.end();
    if (this.frames++ % EVERY || this.waiting.length > 3) return;
    this.current = [];
  }
  // Everything drawn from here until the next mark or the end belongs to name.
  mark(name) {
    if (!this.current) return;
    const { gl, ext } = this;
    if (this.open) gl.endQuery(ext.TIME_ELAPSED_EXT);
    const query = this.free.pop() ?? gl.createQuery();
    gl.beginQuery(ext.TIME_ELAPSED_EXT, query);
    this.open = true;
    this.current.push({ name, query });
  }
  end() {
    if (!this.current) return;
    if (this.open) this.gl.endQuery(this.ext.TIME_ELAPSED_EXT);
    this.open = false;
    if (this.current.length) this.waiting.push(this.current);
    this.current = null;
  }
  poll() {
    const { gl, ext } = this;
    while (this.waiting.length) {
      const parts = this.waiting[0];
      if (!gl.getQueryParameter(parts.at(-1).query, gl.QUERY_RESULT_AVAILABLE)) return;
      this.waiting.shift();
      // A change of clock speed or a sleep in between makes the numbers meaningless.
      const broken = gl.getParameter(ext.GPU_DISJOINT_EXT);
      const reading = { total: 0 };
      for (const { name, query } of parts) {
        const ms = gl.getQueryParameter(query, gl.QUERY_RESULT) / 1e6;
        reading[name] = (reading[name] || 0) + ms;
        reading.total += ms;
        this.free.push(query);
      }
      if (broken) continue;
      this.readings.push(reading);
      if (this.readings.length > KEEP) this.readings.shift();
    }
  }
  // Median milliseconds per section and in total, or null while too little is known.
  get reading() {
    if (this.readings.length < 5) return null;
    const out = {};
    for (const name of new Set(this.readings.flatMap(Object.keys))) {
      const all = this.readings.map((r) => r[name] || 0).sort((a, b) => a - b);
      out[name] = all[all.length >> 1];
    }
    return out;
  }
  clear() {
    this.readings.length = 0;
  }
}
