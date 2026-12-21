// Materials for runways, taxiways and aprons, and the mesh of one runway.
import * as T from 'three';
import { patch } from './pavement.js';
import { KIND } from './geo/airfield.js';
import { terrainUniforms } from './terrain-material.js';

// Far away the terrain is drawn with a coarser mesh. Lift paving clear of it, but
// never by enough to show from low down.
export const LIFT = `
  vec3 eyeLocal=(inverse(modelMatrix)*vec4(cameraPosition,1.)).xyz;
  transformed.y+=min(min(6.,max(0.,distance(eyeLocal,position)-900.)*.0011),max(0.,eyeLocal.y-position.y)*.1);`;

const COLOUR = `
  int kind=int(vKind+.5);
  vec2 q=vMetre.yx; // along, across
  if(kind==1)diffuseColor.rgb=concrete(q,vec3(.30,.30,.285));
  else if(kind==2){diffuseColor.rgb=turf(q,vec3(.095,.125,.050));soak=1.;}
  else if(kind==3){diffuseColor.rgb=turf(q,vec3(.17,.16,.075));soak=1.;}
  else if(kind>=4&&kind!=6){
    vec3 ink=kind==4?vec3(.70,.70,.67):kind==5?vec3(.66,.43,.045):vec3(.50,.04,.03);
    float worn=texture2D(detailMap,q/2.7).a*.6+texture2D(detailMap,q*1.9).b*.4;
    diffuseColor.rgb=ink*(.72+.5*texture2D(detailMap,q/2.7).a)*mix(.62,1.,smoothstep(.20,.46,worn));
  }else{
    diffuseColor.rgb=asphalt(q,kind==6?vec3(.066,.070,.074):vec3(.092,.096,.102));
    // Tyre marks in both touchdown zones.
    vec2 zone=smoothstep(vec2(120.),vec2(330.),vRun)*(1.-smoothstep(vec2(520.),vec2(1300.),vRun));
    float tracks=exp(-pow((abs(vMetre.x)-4.4)/2.5,2.))+.4*exp(-pow(vMetre.x/7.,2.));
    float streak=texture2D(detailMap,vec2(q.x/410.,q.y/2.3)).g*.6+texture2D(detailMap,vec2(q.x/95.,q.y*1.9)).a*.4;
    float rubber=clamp(max(zone.x,zone.y)*tracks*(.3+1.1*streak),0.,.85);
    diffuseColor.rgb=mix(diffuseColor.rgb,vec3(.020,.020,.022),rubber);
  }`;

export function surfaceMaterial(opacity = 1) {
  const m = patch(new T.MeshStandardMaterial({ roughness: 0.95, opacity, transparent: opacity < 1, depthWrite: opacity === 1 }), 'surface', 'varying float vKind,vGlow; varying vec2 vRun;', COLOUR),
    base = m.onBeforeCompile;
  m.onBeforeCompile = (shader, renderer) => {
    base(shader, renderer);
    shader.vertexShader =
      'attribute float kind,glow; attribute vec2 run; varying float vKind,vGlow; varying vec2 vRun;\n' +
      shader.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\n vKind=kind; vGlow=glow; vRun=run;' + LIFT);
    // Apron floodlights.
    shader.fragmentShader = shader.fragmentShader.replace(
      '#include <emissivemap_fragment>',
      '#include <emissivemap_fragment>\n totalEmissiveRadiance+=diffuseColor.rgb*vec3(1.,.86,.66)*vGlow*uNight*.55;',
    );
  };
  return m;
}

export function fenceMaterial() {
  const m = new T.MeshLambertMaterial({ color: 0x8d9492, side: T.DoubleSide, transparent: true, depthWrite: false });
  m.customProgramCacheKey = () => 'airfield-fence';
  m.onBeforeCompile = (shader) => {
    shader.vertexShader = 'varying vec2 vWeb;\n' + shader.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\n vWeb=uv;');
    shader.fragmentShader =
      'varying vec2 vWeb;\n' +
      shader.fragmentShader.replace(
        '#include <color_fragment>',
        `#include <color_fragment>
        vec2 w=max(fwidth(vWeb),vec2(.0005));
        vec2 d=vec2(vWeb.x+vWeb.y,vWeb.x-vWeb.y)/.07,f=abs(fract(d)-.5);
        float px=max(w.x,w.y)/.07;
        // The mesh averages out to a haze once its wires are finer than a pixel.
        float wire=mix(1.-smoothstep(.03,.03+px,min(f.x,f.y)),.14,smoothstep(.25,.7,px));
        float post=(1.-smoothstep(.04,.04+w.x,abs(fract(vWeb.x/3.+.5)-.5)*3.))*min(1.,.08/w.x);
        float rail=(1.-smoothstep(.025,.025+w.y,abs(vWeb.y-2.5)))*min(1.,.05/w.y);
        diffuseColor.a=max(wire*.75,max(post,rail));
        if(diffuseColor.a<.02)discard;`,
      );
  };
  return m;
}

// Numbers and letters for every runway, on one sheet: 0-9 then L, R and C.
const GLYPHS = '0123456789LRC';
let sheet;
function glyphSheet() {
  if (sheet) return sheet;
  const c = document.createElement('canvas');
  c.width = 128 * GLYPHS.length;
  c.height = 384;
  const ctx = c.getContext('2d', { willReadFrequently: true });
  ctx.fillStyle = '#fff';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'alphabetic';
  [...GLYPHS].forEach((g, i) => {
    ctx.save();
    ctx.translate(i * 128 + 64, 372);
    ctx.font = 'bold 200px Arial, Helvetica, sans-serif';
    const m = ctx.measureText(g);
    ctx.scale(112 / Math.max(70, m.actualBoundingBoxLeft + m.actualBoundingBoxRight), 360 / m.actualBoundingBoxAscent);
    ctx.fillText(g, (m.actualBoundingBoxLeft - m.actualBoundingBoxRight) / 2, 0);
    ctx.restore();
  });
  const map = new T.CanvasTexture(c);
  map.anisotropy = 16;
  const m = new T.MeshStandardMaterial({ map, color: 0xb4b4ae, roughness: 0.9, transparent: true, depthWrite: false });
  m.onBeforeCompile = (shader) => {
    shader.uniforms.uSnow = terrainUniforms.uSnow;
    shader.vertexShader = shader.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>' + LIFT);
    shader.fragmentShader =
      'uniform float uSnow;\n' +
      shader.fragmentShader.replace('#include <map_fragment>', '#include <map_fragment>\n diffuseColor.a*=.9*(1.-.9*smoothstep(.3,.8,uSnow));');
  };
  return (sheet = m);
}

// Grass and gravel strips let the ground show through, so they suit the country around.
const pavement = surfaceMaterial(),
  worn = surfaceMaterial(0.6);

// Build one runway into `group`. Local frame: x right, y up, -z along the runway.
// y(along, lift) is the surface height.
export function buildStrip(group, r, y, aim) {
  const half = r.width / 2,
    l = r.length,
    body = { p: [], kind: [], run: [] },
    glyphs = { p: [], uv: [] },
    moved = r.ends.map((e) => e.displaced || 0);
  const quad = (a, b, c, d, kind) => {
    for (const v of [a, b, c, a, c, d]) {
      body.p.push(...v);
      body.kind.push(kind);
      body.run.push(-v[2] - moved[0], l + v[2] - moved[1]);
    }
  };
  const patchwork = (x0, x1, a, b, lift, kind) => {
    const n = Math.max(1, Math.ceil((b - a) / 30));
    for (let i = 0; i < n; i++) {
      const s = a + ((b - a) * i) / n,
        t = a + ((b - a) * (i + 1)) / n;
      quad([x0, y(s, lift), -s], [x1, y(s, lift), -s], [x1, y(t, lift), -t], [x0, y(t, lift), -t], kind);
    }
  };
  patchwork(-half, half, 0, l, 0, r.paved ? KIND.asphalt : KIND.dirt);
  // Shoulders, then a short edge down into the grass.
  const shoulder = r.paved && r.width >= 40 ? 7.5 : 0,
    side = r.paved ? KIND.shoulder : KIND.dirt,
    edge = half + shoulder,
    foot = edge + (r.paved ? 0.7 : 2);
  if (shoulder) for (const k of [-1, 1]) patchwork(Math.min(k * half, k * edge), Math.max(k * half, k * edge), 0, l, 0, side);
  const n = Math.ceil(l / 30);
  for (let i = 0; i < n; i++) {
    const a = (l * i) / n,
      b = (l * (i + 1)) / n;
    quad([-foot, y(a, -1), -a], [-edge, y(a, 0), -a], [-edge, y(b, 0), -b], [-foot, y(b, -1), -b], side);
    quad([edge, y(a, 0), -a], [foot, y(a, -1), -a], [foot, y(b, -1), -b], [edge, y(b, 0), -b], side);
  }
  quad([-edge, y(0, -1), 0.7], [edge, y(0, -1), 0.7], [edge, y(0, 0), 0], [-edge, y(0, 0), 0], side);
  quad([-edge, y(l, 0), -l], [edge, y(l, 0), -l], [edge, y(l, -1), -l - 0.7], [-edge, y(l, -1), -l - 0.7], side);

  // Marks are measured from one threshold and turned round for the other end.
  const mark = (end, x0, x1, a, b, kind = KIND.white) =>
    end ? patchwork(-x1, -x0, l - b, l - a, 0.03, kind) : patchwork(x0, x1, a, b, 0.03, kind);
  const slanted = (end, x0, a, x1, b, w) => {
    const at = (x, s) => (end ? [-x, y(l - s, 0.03), s - l] : [x, y(s, 0.03), -s]);
    const p = [at(x0, a), at(x0, a + w), at(x1, b + w), at(x1, b)],
      up = (p[1][2] - p[0][2]) * (p[2][0] - p[0][0]) - (p[1][0] - p[0][0]) * (p[2][2] - p[0][2]);
    if (up < 0) p.reverse();
    quad(...p, KIND.white);
  };
  const write = (end, text, a, tall, wide) => {
    const gap = wide * 0.16,
      total = text.length * wide + (text.length - 1) * gap;
    [...text].forEach((ch, k) => {
      const i = GLYPHS.indexOf(ch);
      if (i < 0) return;
      const x = -total / 2 + k * (wide + gap),
        at = (u, v) => {
          const s = a + v * tall,
            q = x + u * wide;
          glyphs.p.push(...(end ? [-q, y(l - s, 0.035), s - l] : [q, y(s, 0.035), -s]));
          glyphs.uv.push((i + u) / GLYPHS.length, v);
        };
      for (const [u, v] of [[0, 0], [1, 0], [1, 1], [0, 0], [1, 1], [0, 1]]) at(u, v);
    });
  };
  if (r.paved) {
    const inset = r.width > 20 ? 1 : 0.5,
      full = l > 900 && r.width >= 18,
      start = [0, 0];
    for (const k of [-1, 1]) patchwork(k * (half - inset) - 0.45, k * (half - inset) + 0.45, 0, l, 0.03, KIND.white);
    r.ends.forEach((end, e) => {
      const t = moved[e],
        usable = l - t,
        name = /^(\d{1,2})([LRC]?)/.exec(end.end),
        tall = r.width >= 28 ? 16 : 9,
        wide = r.width >= 28 ? 5.2 : 2.8;
      if (t) {
        // Displaced threshold: a bar to land beyond, with arrows leading to it.
        mark(e, -half + 1.5, half - 1.5, t - 3, t);
        for (let s = t - 12; s > 30; s -= 60) {
          mark(e, -0.45, 0.45, Math.max(4, s - 36), s - 9);
          for (const k of [-1, 1]) slanted(e, 0, s - 2, k * 3.4, s - 11, 2.4);
        }
      }
      let at = t + 6;
      if (full) {
        // The number of stripes shows the width.
        const bars = Math.max(2, Math.floor((half - 2.4) / 3.5));
        for (let i = 0; i < bars; i++) for (const k of [-1, 1]) {
          const x = k * (2.7 + i * 3.5);
          mark(e, x - 0.9, x + 0.9, t + 6, t + 36);
        }
        at = t + 48;
      }
      if (name) {
        if (name[2]) {
          write(e, name[2], at, tall, wide);
          at += tall + tall * 0.4;
        }
        write(e, name[1].padStart(2, '0'), at, tall, wide);
        at += tall;
      }
      start[e] = at + 12;
      if (usable > 1150 && r.width >= 28) {
        // Aiming point beside the approach lights, touchdown zone bars around it.
        const target = aim(end),
          gap = Math.min(9, half * 0.4),
          w = Math.min(8, half * 0.32);
        for (const k of [-1, 1]) mark(e, Math.min(k * gap, k * (gap + w)), Math.max(k * gap, k * (gap + w)), target, target + 45);
        if (usable > 1500)
          [[150, 3], [450, 2], [600, 2], [750, 1], [900, 1]].forEach(([s, count]) => {
            if (t + s + 60 > l / 2 + t / 2 || Math.abs(t + s - target) < 70) return;
            for (const k of [-1, 1])
              for (let i = 0; i < count; i++) {
                const x = k * (gap + 0.9 + i * 3.3);
                if (Math.abs(x) < half - 3) mark(e, x - 0.9, x + 0.9, t + s, t + s + 22.5);
              }
          });
      }
    });
    for (let s = start[0]; s < l - start[1]; s += 50) patchwork(-0.45, 0.45, s, Math.min(s + 30, l - start[1]), 0.03, KIND.white);
  } else
    for (const k of [-1, 1])
      for (let s = 0; s < l; s += 90) patchwork(k * (half - 0.5) - 0.5, k * (half - 0.5) + 0.5, s, Math.min(l, s + 12), 0.03, KIND.white);

  const add = (data, material) => {
    const g = new T.BufferGeometry();
    for (const [name, size] of [['position', 3], ['kind', 1], ['run', 2], ['uv', 2]]) {
      const list = data[name === 'position' ? 'p' : name];
      if (list) g.setAttribute(name, new T.Float32BufferAttribute(list, size));
    }
    if (data.kind) g.setAttribute('glow', new T.Float32BufferAttribute(new Float32Array(data.kind.length), 1));
    g.computeVertexNormals();
    const m = new T.Mesh(g, material);
    m.receiveShadow = true;
    group.add(m);
    return m;
  };
  add(body, r.paved ? pavement : worn);
  if (glyphs.p.length) add(glyphs, glyphSheet()).renderOrder = 1;
}
export { pavement };
