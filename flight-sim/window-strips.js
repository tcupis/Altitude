// The parts of the picture that show the world when seen from a flight deck. Half of it or
// more is panel, wall and roof, and drawing ground, sky and clouds behind those costs as much
// as in the windows. The picture is cut into upright strips, and each keeps the height from
// the lowest to the highest point of glass in it.
//
// open: a shape for full-screen passes that covers the windows only.
// shut: a scene that marks the rest as something right in front of the eye, so that the
// graphics card skips whatever lies behind it.
import * as T from 'three';

export const STRIPS = 24;
const WIDTH = 2 / STRIPS;
const MARGIN = 0.06; // of the picture's half-height; also hides that filters read beyond the edge
const NEAREST = 0.02; // metres from the eye

// Fills low and high, by strip, in clip coordinates. edges: pairs of points, six numbers each;
// m: elements of the matrix from them to the camera; sx, sy: its projection. Without glass in
// a strip low stays above high.
export function windowStrips(edges, m, sx, sy, low, high) {
  low.fill(2);
  high.fill(-2);
  for (let i = 0; i < edges.length; i += 6) {
    const px = edges[i], py = edges[i + 1], pz = edges[i + 2], qx = edges[i + 3], qy = edges[i + 4], qz = edges[i + 5];
    let az = -(m[2] * px + m[6] * py + m[10] * pz + m[14]),
      bz = -(m[2] * qx + m[6] * qy + m[10] * qz + m[14]);
    if (az < NEAREST && bz < NEAREST) continue;
    let ax = m[0] * px + m[4] * py + m[8] * pz + m[12],
      ay = m[1] * px + m[5] * py + m[9] * pz + m[13],
      bx = m[0] * qx + m[4] * qy + m[8] * qz + m[12],
      by = m[1] * qx + m[5] * qy + m[9] * qz + m[13];
    if (az < NEAREST || bz < NEAREST) {
      // Cut the edge where it passes the eye.
      const t = (NEAREST - az) / (bz - az), cx = ax + (bx - ax) * t, cy = ay + (by - ay) * t;
      if (az < NEAREST) (ax = cx), (ay = cy), (az = NEAREST);
      else (bx = cx), (by = cy), (bz = NEAREST);
    }
    ax *= sx / az;
    ay *= sy / az;
    bx *= sx / bz;
    by *= sy / bz;
    if (ax > bx) ([ax, bx] = [bx, ax]), ([ay, by] = [by, ay]);
    if (bx < -1 || ax > 1) continue;
    const first = Math.max(0, Math.floor((ax + 1) / WIDTH)), last = Math.min(STRIPS - 1, Math.floor((bx + 1) / WIDTH)),
      rise = bx - ax > 1e-9 ? (by - ay) / (bx - ax) : 0;
    for (let k = first; k <= last; k++) {
      const x0 = Math.max(ax, k * WIDTH - 1), x1 = Math.min(bx, (k + 1) * WIDTH - 1),
        y0 = rise || bx - ax > 1e-9 ? ay + (x0 - ax) * rise : ay,
        y1 = rise || bx - ax > 1e-9 ? ay + (x1 - ax) * rise : by;
      low[k] = Math.min(low[k], y0, y1);
      high[k] = Math.max(high[k], y0, y1);
    }
  }
}

function strips(count) {
  const g = new T.BufferGeometry(), index = [];
  for (let i = 0; i < count; i++) index.push(i * 4, i * 4 + 1, i * 4 + 2, i * 4 + 2, i * 4 + 1, i * 4 + 3);
  for (const [name, size] of [['position', 3], ['uv', 2]])
    g.setAttribute(name, new T.BufferAttribute(new Float32Array(count * 4 * size), size).setUsage(T.DynamicDrawUsage));
  g.setIndex(index);
  g.boundingSphere = new T.Sphere(new T.Vector3(), 2);
  return g;
}
function put(g, i, x0, x1, y0, y1) {
  const { position, uv } = g.attributes;
  [[x0, y0], [x1, y0], [x0, y1], [x1, y1]].forEach(([x, y], k) => {
    position.setXYZ(i * 4 + k, x, y, 0);
    uv.setXY(i * 4 + k, x * 0.5 + 0.5, y * 0.5 + 0.5);
  });
}

export class WindowStrips {
  constructor() {
    this.low = new Float32Array(STRIPS);
    this.high = new Float32Array(STRIPS);
    this.open = strips(STRIPS);
    this.rest = strips(STRIPS * 2);
    this.shut = new T.Mesh(this.rest, new T.ShaderMaterial({
      vertexShader: `void main(){
#ifdef USE_REVERSEDEPTHBUF
 gl_Position=vec4(position.xy,1.,1.);
#else
 gl_Position=vec4(position.xy,-1.,1.);
#endif
}`,
      fragmentShader: 'void main(){gl_FragColor=vec4(0.);}',
      depthFunc: T.AlwaysDepth,
      colorWrite: false,
      side: T.DoubleSide,
    }));
    this.shut.frustumCulled = false;
  }
  update(edges, toView, projection) {
    const { low, high } = this;
    windowStrips(edges, toView.elements, projection.elements[0], projection.elements[5], low, high);
    let share = 0;
    for (let k = 0; k < STRIPS; k++) {
      // The strips on either side count too, which gives the windows a margin sideways.
      const l = Math.min(low[k], low[Math.max(0, k - 1)], low[Math.min(STRIPS - 1, k + 1)]),
        h = Math.max(high[k], high[Math.max(0, k - 1)], high[Math.min(STRIPS - 1, k + 1)]),
        none = l > h,
        y0 = none ? -1 : Math.max(-1, Math.min(1, l - MARGIN)),
        y1 = none ? -1 : Math.max(-1, Math.min(1, h + MARGIN)),
        x0 = k * WIDTH - 1, x1 = x0 + WIDTH;
      put(this.open, k, x0, x1, y0, y1);
      put(this.rest, k * 2, x0, x1, -1, y0);
      put(this.rest, k * 2 + 1, x0, x1, y1, 1);
      share += (y1 - y0) / 2 / STRIPS;
    }
    this.share = share; // of the picture
    for (const g of [this.open, this.rest]) for (const a of Object.values(g.attributes)) a.needsUpdate = true;
    return this;
  }
}
