import * as T from 'three';
import { leg, offset } from './guidance.js';

// The fighter's head-up display. Its symbols are strokes of light, as on the real one,
// so they stay sharp at any size and cost one small buffer a frame. The glass is
// focused far away: the flight cockpit camera only ever turns about the pilot's eye, so
// a mark drawn along a direction covers the same thing outside from there. The horizon
// line lies on the horizon and the runway outline on the runway.
const DEG = Math.PI / 180,
  FT = 0.3048,
  NM = 1852,
  MOST = 1100,
  FAR = 0.6, // metres from the eye to the plane it is drawn in
  K = FAR * DEG; // metres in that plane for a degree
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const wrap = (a) => ((((a + 180) % 360) + 360) % 360) - 180;
// Where the glass is, in degrees from straight ahead: middle and half its size.
export const GLASS = { x: 0, y: -3.8, w: 14, h: 10.2, far: FAR };

// Letters as strokes on a grid of 4 by 6: pairs of digits, a space lifts the pen.
const GLYPHS = {
  0: '0040460600', 1: '152620 1030', 2: '064643030040', 3: '06464000 1343', 4: '060343 4640', 5: '460604444000', 6: '460600404303', 7: '064610', 8: '0040460600 0343', 9: '430306464000',
  A: '0004264440 0242', B: '0006364543 0333424000', C: '46060040', D: '00062644422000', E: '46060040 0333', F: '460600 0333', G: '460600404323', H: '0006 4640 0343', I: '2620 1636 1030', J: '46401002', K: '0006 460340', L: '060040',
  M: '0006234640', N: '00064046', O: '0040460600', P: '0006464303', Q: '0040460600 2240', R: '0006464303 2340', S: '460603434000', T: '0646 2620', U: '06004046', V: '062046', W: '0600234046', X: '0046 0640', Y: '062346 2320', Z: '06460040',
  '-': '1333', '+': '0343 2125', '.': '2021', ':': '2122 2425', '/': '0046', '%': '0046 0615 4031', '°': '1636341416', '>': '064300', '<': '460340',
};
const STROKES = Object.fromEntries(Object.entries(GLYPHS).map(([k, v]) => [k, v.split(' ').map((l) => l.match(/../g).map((p) => [+p[0], +p[1]]))]));

const vertexShader = `
attribute vec4 line;
uniform float uWide;
varying vec2 vAt;varying vec4 vLine;
#include <common>
#include <logdepthbuf_pars_vertex>
void main(){
 vec2 d=line.zw-line.xy;float l=length(d);d=l>1e-6?d/l:vec2(1.,0.);
 vec2 at=(position.x<0.?line.xy:line.zw)+(d*position.x+vec2(-d.y,d.x)*position.y)*uWide*2.6;
 vAt=at;vLine=line;
 gl_Position=projectionMatrix*modelViewMatrix*vec4(at,0.,1.);
 #include <logdepthbuf_vertex>
}`;
const fragmentShader = `
uniform float uWide,uLight,uSoft;uniform vec4 uGlass;
varying vec2 vAt;varying vec4 vLine;
#include <logdepthbuf_pars_fragment>
void main(){
 #include <logdepthbuf_fragment>
 vec2 e=vLine.zw-vLine.xy,p=vAt-vLine.xy;
 float d=length(p-e*clamp(dot(p,e)/max(dot(e,e),1e-9),0.,1.));
 vec2 q=pow(abs((vAt-uGlass.xy)/uGlass.zw),vec2(6.));
 // By day the glass is a little darker beside each stroke, so that it shows against white cloud.
 float core=1.-smoothstep(uWide*.5,uWide*.5+uSoft,d),glow=exp(-d*d/(uWide*uWide*2.)),shade=glow*mix(.10,.22,smoothstep(.2,.75,uLight));
 float a=(core+shade*(1.-core))*(1.-smoothstep(.85,1.,q.x+q.y));
 if(a<.01)discard;
 vec3 lit=vec3(.05,1.,.16)*uLight;
 gl_FragColor=vec4(mix(lit*mix(1.,.05,smoothstep(.2,.75,uLight)),lit,core/max(core+shade*(1.-core),1e-4)),a*.96);
}`;

export class HeadUp {
  constructor() {
    const g = new T.InstancedBufferGeometry();
    g.setAttribute('position', new T.Float32BufferAttribute([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0], 3));
    g.setIndex([0, 1, 2, 0, 2, 3]);
    this.lines = new T.InstancedBufferAttribute(new Float32Array(MOST * 4), 4).setUsage(T.DynamicDrawUsage);
    g.setAttribute('line', this.lines);
    this.uniforms = {
      uWide: { value: 0.0006 }, uSoft: { value: 0.0003 }, uLight: { value: 1 },
      uGlass: { value: new T.Vector4(GLASS.x * K, Math.tan(GLASS.y * DEG) * FAR, GLASS.w * K, GLASS.h * K) },
    };
    this.mesh = new T.Mesh(g, new T.ShaderMaterial({ uniforms: this.uniforms, vertexShader, fragmentShader, transparent: true, depthWrite: false, side: T.DoubleSide }));
    this.mesh.name = 'Head-up display';
    this.mesh.position.z = -FAR;
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 9;
    this.size = new T.Vector2();
    // A stroke is one milliradian wide, but never thinner than the screen can show.
    this.mesh.onBeforeRender = (r, _, camera) => {
      const height = r.getRenderTarget()?.height ?? r.getDrawingBufferSize(this.size).y,
        pixel = (2 * FAR) / camera.projectionMatrix.elements[5] / height;
      this.uniforms.uWide.value = Math.max(0.0011 * FAR, pixel * 0.95);
      this.uniforms.uSoft.value = pixel;
      this.mesh.material.uniformsNeedUpdate = true;
    };
    this.turn = new T.Quaternion();
    this.euler = new T.Euler();
    this.v = new T.Vector3();
    this.clock = 0;
    this.path = null;
    this.speed = 0;
  }
  line(x0, y0, x1, y1) {
    if (this.n >= MOST) return;
    this.lines.array.set([x0 * K, y0 * K, x1 * K, y1 * K], this.n++ * 4);
  }
  lineTo(points, close) {
    for (let i = 1; i < points.length; i++) this.line(...points[i - 1], ...points[i]);
    if (close) this.line(...points.at(-1), ...points[0]);
  }
  arc(x, y, r, from = 0, to = 360, steps = 16) {
    let last = null;
    for (let i = 0; i <= steps; i++) {
      const a = (from + ((to - from) * i) / steps) * DEG,
        p = [x + r * Math.sin(a), y + r * Math.cos(a)];
      if (last) this.line(...last, ...p);
      last = p;
    }
  }
  // h: height in degrees. align: 0 starts at x, 0.5 centred, 1 ends there. (ux, uy) along the text.
  text(value, x, y, h = 0.62, align = 0, ux = 1, uy = 0) {
    const s = String(value).toUpperCase(),
      k = h / 6,
      step = 5.9 * k;
    let at = -align * (s.length * step - 1.9 * k);
    for (const c of s) {
      for (const stroke of STROKES[c] ?? [])
        for (let i = 1; i < stroke.length; i++) {
          const [a, b] = [stroke[i - 1], stroke[i]].map(([gx, gy]) => {
            const px = at + gx * k,
              py = (gy - 3) * k;
            return [x + px * ux - py * uy, y + px * uy + py * ux];
          });
          this.line(...a, ...b);
        }
      at += step;
    }
  }
  // Direction outside (degrees of bearing and height) to a place on the glass, or null behind.
  see(bearing, height, out = [0, 0]) {
    const c = Math.cos(height * DEG);
    return this.project(this.v.set(Math.sin(bearing * DEG) * c, Math.sin(height * DEG), -Math.cos(bearing * DEG) * c), out);
  }
  project(v, out = [0, 0]) {
    v.applyQuaternion(this.turn);
    if (v.z > -0.02) return null;
    out[0] = v.x / -v.z / DEG;
    out[1] = v.y / -v.z / DEG;
    return out;
  }
  // The place of something on or over the ground.
  spot(s, p, alt) {
    const { heading, distance } = leg(s, p),
      drop = distance * distance / 12742000;
    return this.see(heading, Math.atan2(alt - s.alt - drop, Math.max(1, distance)) / DEG);
  }
  dashed(a, b, parts = 5) {
    for (let i = 0; i < parts; i++) {
      const [p, q] = [i / parts, (i + 0.55) / parts].map((k) => [a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k]);
      this.line(...p, ...q);
    }
  }
  draw(s, dt, daylight = 1) {
    this.n = 0;
    const on = s.electrical && s.avionics && !s.failures?.avionics && !s.wreck;
    this.mesh.visible = Boolean(on);
    if (!on) return;
    this.clock += dt;
    this.uniforms.uLight.value = 0.16 + 0.62 * daylight ** 0.8;
    this.turn.setFromEuler(this.euler.set(s.pitch * DEG, -s.heading * DEG, -s.roll * DEG, 'YXZ')).invert();
    const blink = this.clock % 0.5 < 0.32,
      gear = s.gear > 0.5,
      { x: cx, y: cy } = GLASS;
    // Straight ahead along the fuselage.
    this.line(-0.9, 0, -0.25, 0);
    this.line(0.25, 0, 0.9, 0);
    this.line(0, 0.25, 0, 0.7);
    this.line(0, -0.25, 0, -0.55);

    // Where the aircraft is really going.
    const ground = s.groundSpeed * 0.51444,
      moving = ground > 12,
      climb = moving ? Math.atan2(s.vs || 0, ground) / DEG : s.pitch,
      way = moving ? s.track ?? s.heading : s.heading;
    let fpm = this.see(way, climb);
    if (fpm) fpm = [clamp(fpm[0], cx - 6.5, cx + 6.5), clamp(fpm[1], cy - 8.6, cy + 8.6)];
    if (fpm && this.path) for (const i of [0, 1]) fpm[i] = this.path[i] += (fpm[i] - this.path[i]) * (1 - Math.exp(-dt / 0.06));
    this.path = fpm;
    this.ladder(s, way);
    if (fpm) {
      const [x, y] = fpm;
      this.arc(x, y, 0.5, 0, 360, 16);
      this.line(x - 1.6, y, x - 0.5, y);
      this.line(x + 0.5, y, x + 1.6, y);
      this.line(x, y + 0.5, x, y + 1.15);
      // On the approach: three marks for the angle of the wing, right in the middle one.
      if (gear && !s.grounded) {
        const e = y + clamp((s.aoa - 12) * 0.42, -2, 2);
        for (const d of [-0.84, 0, 0.84]) this.line(x - 2.35, e + d, x - 1.9, e + d);
        this.line(x - 2.35, e - 0.84, x - 2.35, e + 0.84);
      }
    }
    this.tapes(s);
    this.goal(s, fpm);

    // Figures round the edge.
    this.text((s.gLoad ?? 1).toFixed(1), cx - 11.7, cy + 7.6, 0.95);
    this.text('M ' + (s.mach || 0).toFixed(2), cx - 11.7, cy - 6.6, 0.76);
    this.text(s.burner > 0.02 ? 'AB ' + Math.round(s.burner * 100) : 'PWR ' + Math.round(clamp(s.throttle / 0.8, 0, 1) * 100), cx - 11.7, cy - 7.8, 0.76);
    const mode = s.ap ? 'AP ' + (s.apLat || '') + ' ' + (s.apVert || '') : s.approach ? 'ILS' : gear ? 'GEAR DN' : 'NAV';
    this.text(mode, cx - 11.7, cy - 9.0, 0.76);
    if (s.sense && s.sense.height < 1500) this.text('R ' + Math.round(s.sense.height / FT / 10) * 10, cx + 11.7, cy - 6.6, 0.76, 1);
    if (s.toWaypoint) {
      this.text((s.toDistance < 100 ? s.toDistance.toFixed(1) : Math.round(s.toDistance)) + ' NM', cx + 11.7, cy - 7.8, 0.76, 1);
      this.text(String(s.toWaypoint).split(' ')[0].slice(0, 8), cx + 11.7, cy - 9.0, 0.76, 1);
    }

    // What needs doing now.
    const height = s.sense?.height ?? 1e4,
      left = (s.vs || 0) < -3 ? height / -s.vs : 99;
    if (!s.grounded && left < 5.5 && (!gear || s.vs < -9) && blink) {
      this.line(cx - 4, cy - 4, cx + 4, cy + 4);
      this.line(cx - 4, cy + 4, cx + 4, cy - 4);
      this.text('PULL UP', cx, cy - 5.4, 1.1, 0.5);
    } else if (s.stall && !s.grounded && blink) this.text('STALL', cx, cy + 5, 1.2, 0.5);
    else if (s.warning && blink) this.text(String(s.warning).replaceAll('·', '-').slice(0, 26), cx, cy + 5, 0.8, 0.5);
    else if (s.brake && s.grounded) this.text('BRAKE', cx, cy + 5, 0.9, 0.5);

    this.mesh.geometry.instanceCount = this.n;
    this.lines.clearUpdateRanges();
    this.lines.addUpdateRange(0, this.n * 4);
    this.lines.needsUpdate = true;
  }
  // Lines of equal height, five degrees apart, about the way ahead.
  ladder(s, way) {
    const along = this.path ? this.path[0] : 0,
      right = new T.Vector3(Math.cos(way * DEG), 0, Math.sin(way * DEG)),
      from = new T.Vector3();
    const first = Math.round(s.pitch / 5) * 5;
    for (let e = first - 25; e <= first + 25; e += 5) {
      if (Math.abs(e) > 90) continue;
      const c = Math.cos(e * DEG),
        at = (side) => {
          from.set(Math.sin(way * DEG) * c, Math.sin(e * DEG), -Math.cos(way * DEG) * c).addScaledVector(right, Math.tan(side * DEG));
          return this.project(from);
        };
      const a = at(-1.7), b = at(1.7);
      if (!a || !b || Math.hypot((a[0] + b[0]) / 2 - along * 0.5, (a[1] + b[1]) / 2 - GLASS.y) > 13) continue;
      const reach = e === 0 ? 7.4 : 4.8,
        p = at(-reach), q = at(reach);
      if (!p || !q) continue;
      const l = Math.hypot(q[0] - p[0], q[1] - p[1]) || 1,
        u = [(q[0] - p[0]) / l, (q[1] - p[1]) / l];
      if (e >= 0) {
        this.line(...p, ...a);
        this.line(...b, ...q);
      } else {
        this.dashed(p, a, 4);
        this.dashed(q, b, 4);
      }
      if (!e) continue;
      // The ends point to the horizon.
      const t = e > 0 ? -0.45 : 0.45;
      this.line(...p, p[0] - u[1] * t, p[1] + u[0] * t);
      this.line(...q, q[0] - u[1] * t, q[1] + u[0] * t);
      for (const [end, side] of [[p, -1], [q, 1]]) this.text(Math.abs(e), end[0] + u[0] * side * 0.95, end[1] + u[1] * side * 0.95, 0.72, 0.5, ...u);
    }
    if (s.gear > 0.5 && !s.grounded) {
      // The way down to a runway, three degrees below the horizon.
      from.set(Math.sin(way * DEG) * Math.cos(3 * DEG), -Math.sin(3 * DEG), -Math.cos(way * DEG) * Math.cos(3 * DEG));
      const m = from.clone(),
        p = this.project(from.addScaledVector(right, -0.055)),
        q = this.project(m.addScaledVector(right, 0.055));
      if (p && q) this.dashed([...p], [...q], 9);
    }
  }
  tapes(s) {
    const { x: cx, y } = GLASS,
      bar = (x, side, value, small, large, per, format) => {
        // x: the edge of the scale; ticks run outwards.
        const span = 5;
        for (let v = Math.ceil((value - span / per) / small) * small; v <= value + span / per; v += small) {
          if (v < 0) continue;
          const at = y + (v - value) * per,
            big = Math.round(v / small) % Math.round(large / small) === 0;
          this.line(x, at, x + side * (big ? 0.5 : 0.28), at);
          if (big && Math.abs(at - y) > 1.05) this.text(format(v), x + side * 0.8, at, 0.74, side < 0 ? 1 : 0);
        }
      };
    const ias = Math.max(0, s.ias || 0),
      feet = s.alt / FT;
    bar(cx - 7.7, -1, ias, 10, 50, 0.055, (v) => Math.round(v / 10));
    bar(cx + 7.2, 1, feet, 100, 500, 0.0055, (v) => (v / 1000).toFixed(1));
    const boxed = (x, side, value, wide) => {
      const e = x + side * 0.12;
      this.lineTo([[e, y], [e + side * 0.4, y + 0.74], [e + side * wide, y + 0.74], [e + side * wide, y - 0.74], [e + side * 0.4, y - 0.74]], true);
      this.text(value, e + side * (wide - 0.3), y, 0.94, side > 0 ? 1 : 0);
    };
    boxed(cx - 7.7, -1, Math.round(ias), 3.5);
    boxed(cx + 7.2, 1, (Math.round(feet / 10) * 10).toLocaleString('en-US').replace(',', ''), 5);
    // Height gained or lost each second.
    const vs = clamp((s.vs || 0) / 30, -1, 1) * 4.5;
    if (Math.abs(vs) > 0.1) this.line(cx + 6.9, y, cx + 6.9, y + vs);
    // Chosen speed and height.
    const caret = (x, side, off) => {
      const at = y + clamp(off, -5, 5);
      this.lineTo([[x + side * 0.45, at + 0.28], [x, at], [x + side * 0.45, at - 0.28]]);
    };
    if (s.autothrottle || s.ap) caret(cx - 7.65, 1, (s.targetSpeed - ias) * 0.055);
    if (s.ap && !s.approach) caret(cx + 6.8, -1, (s.targetAlt - feet) * 0.0055);
    // Heading, along the bottom or the top.
    const h = s.heading,
      low = s.gear > 0.5 ? GLASS.y + 9 : GLASS.y - 8.1; // out of the way of the runway
    for (let v = Math.ceil((h - 11) / 5) * 5; v <= h + 11; v += 5) {
      const at = cx + (v - h) * 0.36,
        ten = v % 10 === 0;
      this.line(at, low, at, low - (ten ? 0.4 : 0.22));
      if (ten) this.text(String((((v % 360) + 360) % 360) / 10).padStart(2, '0'), at, low + 0.72, 0.68, 0.5);
    }
    this.lineTo([[cx - 0.22, low - 0.75], [cx, low - 0.45], [cx + 0.22, low - 0.75]]);
    if (s.toHeading != null && s.toWaypoint) {
      const at = cx + clamp(wrap(s.toHeading - h) * 0.36, -4, 4);
      this.line(at - 0.12, low, at - 0.12, low - 0.7);
      this.line(at + 0.12, low, at + 0.12, low - 0.7);
    }
  }
  // The next point of the route and the runway, where they are outside.
  goal(s, fpm) {
    const { route = [], dest } = s.plan || {},
      next = route[0] ?? dest;
    if (!next) return;
    const near = dest && leg(s, dest).distance < 12 * NM && !s.grounded;
    const at = this.spot(s, next, next === dest ? dest.elev || 0 : (next.level ?? s.alt / FT) * FT);
    const within = at && Math.abs(at[0] - GLASS.x) < 7.2 && Math.abs(at[1] - GLASS.y) < 8.2;
    if (within && !(near && next === dest)) this.lineTo([[at[0], at[1] + 0.5], [at[0] + 0.5, at[1]], [at[0], at[1] - 0.5], [at[0] - 0.5, at[1]]], true);
    else if (!within && fpm && !near && !s.grounded) {
      // Out of sight: a line from the path marker shows which way to turn.
      const off = wrap(leg(s, next).heading - s.heading),
        a = clamp(off * 1.5, -90, 90) * DEG;
      this.line(fpm[0] + 0.42 * Math.sin(a), fpm[1] + 0.42 * Math.cos(a), fpm[0] + 1.7 * Math.sin(a), fpm[1] + 1.7 * Math.cos(a));
    }
    if (near && dest.length) {
      const corners = [[0, -1], [0, 1], [dest.length, 1], [dest.length, -1]].map(([d, side]) => {
        const p = this.spot(s, offset(offset(dest, dest.course, d), dest.course + 90, side * 26), dest.elev || 0);
        return p && [...p];
      });
      if (corners.every(Boolean)) this.lineTo(corners, true);
    }
    // Localiser and glide path: bars beside the path marker, to be brought onto it.
    if (s.approach && fpm && s.plan.along > 0) {
      const { cross, along, glide } = s.plan,
        x = fpm[0] + clamp(-Math.atan2(cross, along + 3000) / DEG, -2, 2) * 1.6,
        y = fpm[1] + clamp(Math.atan2(glide - s.alt, along + 300) / DEG, -1, 1) * 3;
      this.line(x, fpm[1] - 1.9, x, fpm[1] + 1.9);
      this.line(fpm[0] - 1.9, y, fpm[0] + 1.9, y);
    }
  }
  dispose() {
    this.mesh.geometry.dispose();
    this.mesh.material.dispose();
  }
}
