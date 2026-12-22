import * as THREE from 'three';
import { deckLight } from './deck-light.js';
import { cockpitA380 } from './cockpit-a380.js';
import { drawRadar } from './radar.js';

const DEG = Math.PI / 180;
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const basic = (color) => new THREE.MeshBasicMaterial({ color });
const satin = (color, roughness = 0.44, metalness = 0.08) =>
  new THREE.MeshStandardMaterial({ color, roughness, metalness });
const v3 = (x, y, z) => new THREE.Vector3(x, y, z);

function box(parent, w, h, d, x, y, z, material) {
  const mesh = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), material);
  mesh.position.set(x, y, z);
  parent.add(mesh);
  return mesh;
}

function sphere(parent, rx, ry, rz, x, y, z, material, segments = 20) {
  const mesh = new THREE.Mesh(new THREE.SphereGeometry(1, segments, 12), material);
  mesh.scale.set(rx, ry, rz);
  mesh.position.set(x, y, z);
  parent.add(mesh);
  return mesh;
}

function cylinder(parent, r1, r2, length, x, y, z, material, segments = 24) {
  const mesh = new THREE.Mesh(new THREE.CylinderGeometry(r1, r2, length, segments), material);
  mesh.position.set(x, y, z);
  parent.add(mesh);
  return mesh;
}

function rod(parent, a, b, radius, material, radius2 = radius) {
  const dir = b.clone().sub(a);
  const mesh = cylinder(parent, radius2, radius, dir.length(), 0, 0, 0, material, 12);
  mesh.position.copy(a).add(b).multiplyScalar(0.5);
  mesh.quaternion.setFromUnitVectors(v3(0, 1, 0), dir.normalize());
  return mesh;
}

export function canvas(w, h) {
  const image = document.createElement('canvas');
  image.width = w;
  image.height = h;
  // Kept in main memory: copying a GPU-backed canvas into a texture stalls the
  // frame by several milliseconds, and the displays do it many times a second.
  const ctx = image.getContext('2d', { willReadFrequently: true });
  const texture = new THREE.CanvasTexture(image);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 4;
  return { image, ctx, texture, w, h };
}

function rounded(ctx, x, y, w, h, r, fill, stroke, width = 1) {
  ctx.beginPath();
  ctx.roundRect(x, y, w, h, r);
  if (fill) {
    ctx.fillStyle = fill;
    ctx.fill();
  }
  if (stroke) {
    ctx.strokeStyle = stroke;
    ctx.lineWidth = width;
    ctx.stroke();
  }
}

export function text(ctx, value, x, y, size = 24, color = '#c7e9e8', align = 'left', weight = '') {
  ctx.fillStyle = color;
  ctx.font = (weight ? weight + ' ' : '') + size + 'px "Arial", sans-serif';
  ctx.textAlign = align;
  ctx.textBaseline = 'middle';
  ctx.fillText(String(value), x, y);
}

export function path(ctx, points, stroke, width = 2, fill = null) {
  ctx.beginPath();
  points.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
  if (fill) {
    ctx.closePath();
    ctx.fillStyle = fill;
    ctx.fill();
  }
  if (stroke) {
    ctx.strokeStyle = stroke;
    ctx.lineWidth = width;
    ctx.stroke();
  }
}

export function circle(ctx, x, y, r, stroke, width = 2, fill = null) {
  ctx.beginPath();
  ctx.arc(x, y, r, 0, Math.PI * 2);
  if (fill) {
    ctx.fillStyle = fill;
    ctx.fill();
  }
  if (stroke) {
    ctx.strokeStyle = stroke;
    ctx.lineWidth = width;
    ctx.stroke();
  }
}
const feet = (m) => Math.round((m || 0) * 3.28084);
const heading = (s) => ((Math.round(s.heading || 0) % 360) + 360) % 360;
const headingText = (s) => String(heading(s)).padStart(3, '0');
const displayPower = (s) => Boolean(s.battery || s.avionics || s.engines?.some((e) => e > 0.1));

export function attitude(ctx, x, y, w, h, s, round = false) {
  ctx.save();
  if (round) {
    ctx.beginPath();
    ctx.arc(x + w / 2, y + h / 2, w / 2, 0, Math.PI * 2);
    ctx.clip();
  } else {
    ctx.beginPath();
    ctx.rect(x, y, w, h);
    ctx.clip();
  }
  ctx.translate(x + w * 0.5, y + h * 0.5);
  ctx.rotate(-(s.roll || 0) * DEG);
  const shift = clamp(((s.pitch || 0) * h) / 42, -h, h);
  const blue = ctx.createLinearGradient(0, -h, 0, shift);
  blue.addColorStop(0, '#163e6b');
  blue.addColorStop(1, '#4b99c9');
  ctx.fillStyle = blue;
  ctx.fillRect(-w * 2, -h * 2, w * 4, h * 2 + shift);
  const brown = ctx.createLinearGradient(0, shift, 0, h);
  brown.addColorStop(0, '#9d6634');
  brown.addColorStop(1, '#5b361e');
  ctx.fillStyle = brown;
  ctx.fillRect(-w * 2, shift, w * 4, h * 2);
  path(
    ctx,
    [
      [-w * 2, shift],
      [w * 2, shift],
    ],
    '#e7efe9',
    2.7,
  );
  for (let i = -40; i <= 40; i += 5) {
    if (i === 0) continue;
    const yy = shift - (i * h) / 42;
    const half = i % 10 === 0 ? w * 0.135 : w * 0.065;
    path(
      ctx,
      [
        [-half, yy],
        [half, yy],
      ],
      '#f1f2e9',
      1.7,
    );
    if (i % 10 === 0) {
      text(ctx, Math.abs(i), -half - 8, yy, 15, '#f0f2ed', 'right');
      text(ctx, Math.abs(i), half + 8, yy, 15, '#f0f2ed');
    }
  }
  ctx.restore();
  const midX = x + w * 0.5,
    midY = y + h * 0.5;
  path(
    ctx,
    [
      [midX - w * 0.37, midY],
      [midX - w * 0.15, midY],
      [midX - w * 0.1, midY + 8],
      [midX - w * 0.05, midY + 8],
    ],
    '#ffcf57',
    4,
  );
  path(
    ctx,
    [
      [midX + w * 0.37, midY],
      [midX + w * 0.15, midY],
      [midX + w * 0.1, midY + 8],
      [midX + w * 0.05, midY + 8],
    ],
    '#ffcf57',
    4,
  );
  circle(ctx, midX, midY, 3, '#ffcf57', 2);
  path(
    ctx,
    [
      [midX - 9, y + 5],
      [midX, y + 19],
      [midX + 9, y + 5],
    ],
    null,
    1,
    '#e7efef',
  );
}

function drawPfd(t, s) {
  const { ctx, w, h } = t;
  ctx.fillStyle = '#090f17';
  ctx.fillRect(0, 0, w, h);
  if (!displayPower(s)) return;
  const speed = Math.max(0, s.ias || 0),
    altitude = feet(s.alt);
  text(ctx, s.ap ? 'AP1' : 'FD', 14, 17, 18, '#74f4b4');
  text(ctx, s.altHold ? 'ALT HOLD' : 'VERT SPD', w * 0.5, 17, 17, '#75f6bb', 'center');
  text(ctx, s.nav ? 'NAV' : 'HDG', w - 14, 17, 18, '#75f6bb', 'right');
  attitude(ctx, 112, 40, 288, 248, s);
  for (const isSpeed of [true, false]) {
    const x = isSpeed ? 12 : 406,
      value = isSpeed ? speed : altitude,
      step = isSpeed ? 10 : 100,
      scale = isSpeed ? 5 : 0.5;
    ctx.save();
    ctx.beginPath();
    ctx.rect(x, 35, 94, 265);
    ctx.clip();
    ctx.fillStyle = '#222d36';
    ctx.fillRect(x, 35, 94, 265);
    const around = Math.floor(value / step) * step;
    for (let tick = around - 5 * step; tick <= around + 5 * step; tick += step) {
      if (isSpeed && tick < 0) continue;
      const yy = 167 + (value - tick) * scale;
      const major = tick % (step * 2) === 0;
      if (isSpeed) {
        path(
          ctx,
          [
            [x + 86, yy],
            [x + 86 - (major ? 15 : 8), yy],
          ],
          '#d1dddd',
          1.5,
        );
        if (major) text(ctx, tick, x + 67, yy, 18, '#d1dddd', 'right');
      } else {
        path(
          ctx,
          [
            [x + 2, yy],
            [x + (major ? 15 : 8), yy],
          ],
          '#d1dddd',
          1.5,
        );
        if (major) text(ctx, tick, x + 22, yy, 16);
      }
    }
    ctx.restore();
    rounded(ctx, x - 2, 149, 98, 36, 3, '#04080c', '#ebecdf', 2);
    text(ctx, Math.round(value), x + 47, 168, isSpeed ? 25 : 21, '#ffffff', 'center', 'bold');
  }
  text(ctx, 'IAS KT', 59, 311, 14, '#8faebd', 'center');
  text(ctx, 'ALT FT', 452, 311, 14, '#8faebd', 'center');
  rounded(ctx, 149, 311, 213, 62, 1, '#131e29', '#476774');
  const hd = heading(s);
  for (let i = -2; i <= 2; i++) {
    const a = (Math.round(hd / 10) * 10 + i * 10 + 360) % 360;
    const x = 255 + i * 46 - (hd % 10 > 5 ? (hd % 10) - 10 : hd % 10) * 4.6;
    path(
      ctx,
      [
        [x, 322],
        [x, 330],
      ],
      '#b1c9d3',
    );
    text(ctx, String(a).padStart(3, '0'), x, 344, 15, '#9dc0d0', 'center');
  }
  rounded(ctx, 224, 346, 62, 26, 2, '#05090c', '#d9ebeb');
  text(ctx, headingText(s), 255, 359, 22, '#f3f4ed', 'center', 'bold');
}

// The range knob sets the map, its profile and the weather radar together.
const mapRange = (s) => s.wxRadar?.range || 20;
function drawNd(t, s) {
  const { ctx, w, h } = t;
  ctx.fillStyle = '#09151d';
  ctx.fillRect(0, 0, w, h);
  if (!displayPower(s)) return;
  text(ctx, 'GS ' + Math.round(s.groundSpeed || 0) + ' KT', 14, 18, 17, '#8bd1cc');
  text(ctx, 'TRK ' + headingText(s), w - 14, 18, 17, '#8bd1cc', 'right');
  const cx = w / 2,
    cy = h * 0.82,
    rad = w * 0.42;
  ctx.save();
  ctx.beginPath();
  ctx.rect(0, 38, w, h - 50);
  ctx.clip();
  for (const factor of [0.5, 0.75, 1]) {
    ctx.beginPath();
    ctx.arc(cx, cy, rad * factor, -Math.PI * 0.96, -Math.PI * 0.04);
    ctx.strokeStyle = '#7798a0';
    ctx.lineWidth = 1.1;
    ctx.stroke();
  }
  for (let d = -80; d <= 80; d += 10) {
    const theta = (d - 90) * DEG;
    const outside = v3(cx + Math.cos(theta) * rad, cy + Math.sin(theta) * rad, 0);
    const inside = v3(
      cx + Math.cos(theta) * (rad - (d % 30 === 0 ? 13 : 7)),
      cy + Math.sin(theta) * (rad - (d % 30 === 0 ? 13 : 7)),
      0,
    );
    path(
      ctx,
      [
        [outside.x, outside.y],
        [inside.x, inside.y],
      ],
      '#b7d5d9',
      1.8,
    );
    if (d % 30 === 0)
      text(
        ctx,
        Math.round(((heading(s) + d + 360) % 360) / 10) % 36,
        cx + Math.cos(theta) * (rad + 16),
        cy + Math.sin(theta) * (rad + 16),
        18,
        '#b7d5d9',
        'center',
      );
  }
  if (s.toWaypoint) {
    const bearing = (((s.toHeading - heading(s) + 540) % 360) - 180) * DEG;
    const range = rad * clamp(s.toDistance / mapRange(s), 0.11, 0.97);
    const x = cx + Math.sin(bearing) * range,
      y = cy - Math.cos(bearing) * range;
    path(
      ctx,
      [
        [cx, cy],
        [x, y],
      ],
      '#76ed92',
      2.6,
    );
    path(
      ctx,
      [
        [x, y - 6],
        [x + 6, y],
        [x, y + 6],
        [x - 6, y],
        [x, y - 6],
      ],
      '#78ec91',
      2,
    );
    text(ctx, s.toWaypoint, x + 10, y - 9, 16, '#78ec91', 'left');
  }
  path(
    ctx,
    [
      [cx, cy - 17],
      [cx + 4, cy - 3],
      [cx + 22, cy + 4],
      [cx + 22, cy + 7],
      [cx + 4, cy + 4],
      [cx + 3, cy + 17],
      [cx + 10, cy + 20],
      [cx + 10, cy + 23],
      [cx, cy + 20],
      [cx - 10, cy + 23],
      [cx - 10, cy + 20],
      [cx - 3, cy + 17],
      [cx - 4, cy + 4],
      [cx - 22, cy + 7],
      [cx - 22, cy + 4],
      [cx - 4, cy - 3],
    ],
    null,
    1,
    '#ebf5ed',
  );
  ctx.restore();
  rounded(ctx, cx - 43, 29, 86, 29, 2, '#0e161b', '#bdcecf');
  text(ctx, headingText(s), cx, 43, 23, '#e2eeeb', 'center');
  text(ctx, mapRange(s) + ' NM', 18, h - 19, 17, '#94acb6');
  text(ctx, s.ap ? 'AP ENGAGED' : 'MANAGED NAV', w - 14, h - 19, 17, s.ap ? '#73eea1' : '#a2d5df', 'right');
}

function drawEcam(t, s, jet) {
  const { ctx, w, h } = t;
  ctx.fillStyle = '#080e14';
  ctx.fillRect(0, 0, w, h);
  if (!displayPower(s)) return;
  text(ctx, jet ? 'ENGINE / WARNING' : 'ENGINE MONITOR', w / 2, 20, 21, '#d9dfdd', 'center', 'bold');
  const n = jet ? 4 : 1;
  for (let i = 0; i < n; i++) {
    const x = ((i + 0.5) * w) / n,
      y = 104,
      r = Math.min(43, (w / n) * 0.33);
    const val = clamp(Number(s.engines?.[i] ?? s.rpm ?? 0), 0, 1.1);
    ctx.beginPath();
    ctx.arc(x, y, r, Math.PI * 0.75, Math.PI * 2.25);
    ctx.strokeStyle = '#b4c6c8';
    ctx.lineWidth = 3;
    ctx.stroke();
    const angle = Math.PI * 0.75 + val * Math.PI * 1.5;
    path(
      ctx,
      [
        [x, y],
        [x + Math.cos(angle) * (r - 4), y + Math.sin(angle) * (r - 4)],
      ],
      '#61f39b',
      3.5,
    );
    text(ctx, String(i + 1), x, y - 15, 17, '#a0b5be', 'center');
    text(ctx, Math.round(val * 100), x, y + 24, 22, '#86ee9e', 'center', 'bold');
  }
  text(ctx, jet ? 'N1 %' : 'RPM %', w / 2, 163, 17, '#bccfce', 'center');
  path(
    ctx,
    [
      [10, 180],
      [w - 10, 180],
    ],
    '#365360',
  );
  for (const [i, label, stat] of [
    [0, 'FUEL', Math.round(s.fuel || 0) + ' KG'],
    [1, 'GEAR', s.gear > 0.95 ? 'DOWN' : s.gear < 0.05 ? 'UP' : 'TRANSIT'],
    [2, 'FLAPS', Math.round(s.flaps || 0) + '°'],
    [3, 'V/S', Math.round((s.vs || 0) * 196.85) + ' FPM'],
    [4, 'TRIM', Number(s.trim || 0).toFixed(1)],
    [5, 'BRAKE', s.brake ? 'SET' : 'RELEASED'],
  ]) {
    const y = 199 + i * 28;
    text(ctx, label, 18, y, 18, '#99b9c3');
    text(ctx, stat, w - 18, y, 17, '#80edac', 'right');
  }
}

function drawFms(t, s, jet) {
  const { ctx, w, h } = t;
  ctx.fillStyle = '#090f16';
  ctx.fillRect(0, 0, w, h);
  if (!displayPower(s)) return;
  text(ctx, jet ? 'ACTIVE FLIGHT PLAN' : 'GPS / NAV', w * 0.5, 23, 22, '#a9dfe5', 'center', 'bold');
  const rows = [
    ['TO', s.toWaypoint || 'EGLL'],
    ['DIST', (s.toDistance || 0).toFixed(1) + ' NM'],
    ['BRG', Math.round(s.toHeading || 0) + '°'],
    ['ALT', feet(s.alt) + ' FT'],
    ['THR', Math.round((s.throttle || 0) * 100) + '%'],
    ['AP', s.ap ? 'ENGAGED' : 'MANUAL'],
    ['NAV', s.nav ? 'ON' : 'OFF'],
    ['APPR', s.approach ? 'ARMED' : 'OFF'],
  ];
  rows.forEach(([a, b], i) => {
    const y = 65 + i * 37;
    text(ctx, a, 23, y, 20, '#7e9fa9');
    text(ctx, b, w - 23, y, 20, '#77efa5', 'right');
    path(
      ctx,
      [
        [17, y + 16],
        [w - 17, y + 16],
      ],
      '#18303c',
    );
  });
}

function screen(parent, x, y, z, w, h, renderer, name) {
  const frame = satin(0x101923, 0.67, 0.05);
  const body = box(parent, w + 0.026, h + 0.027, 0.038, x, y, z - 0.023, frame);
  const t = canvas(512, 384);
  const mat = new THREE.MeshBasicMaterial({ map: t.texture, toneMapped: false });
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(w, h), mat);
  mesh.position.set(x, y, z);
  mesh.name = name;
  parent.add(mesh);
  return {
    t,
    mesh,
    draw: (s) => {
      renderer(t, s);
      t.texture.needsUpdate = true;
    },
  };
}

function label(parent, textValue, x, y, z, w, h, color = '#c5d0d6', fontSize = 44) {
  const t = canvas(clamp(Math.ceil((64 * w) / h), 64, 512), 64);
  t.ctx.clearRect(0, 0, t.w, t.h);
  text(t.ctx, textValue, t.w * 0.5, t.h * 0.5, fontSize, color, 'center', 'bold');
  const material = new THREE.MeshBasicMaterial({ map: t.texture, transparent: true, depthWrite: false });
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(w, h), material);
  mesh.position.set(x, y, z);
  parent.add(mesh);
  return mesh;
}

function button(parent, action, title, x, y, z, w, h, controls, indicator = null) {
  const mat = new THREE.MeshStandardMaterial({
    color: 0x293640,
    roughness: 0.7,
    metalness: 0.1,
    emissive: 0x000000,
  });
  const frame = box(parent, w + 0.012, h + 0.012, 0.026, x, y, z - 0.012, satin(0x101820, 0.75, 0));
  const cap = box(parent, w, h, 0.026, x, y, z, mat);
  cap.userData.action = action;
  frame.userData.action = action;
  cap.name = title;
  const tag = label(
    parent,
    title,
    x,
    y - 0.001,
    z + 0.014,
    w * 0.93,
    h * 0.88,
    '#e1e5dd',
    title.length > 8 ? 33 : title.length > 5 ? 38 : 46,
  );
  tag.userData.action = action;
  controls.push({ action, mat, cap, indicator });
  return cap;
}

function row(parent, items, y, z, left, right, h, controls) {
  const gap = 0.009;
  const w = (right - left - gap * (items.length - 1)) / items.length;
  items.forEach(([action, title, indicator], i) =>
    button(parent, action, title, left + w * 0.5 + i * (w + gap), y, z, w, h, controls, indicator),
  );
}

function knob(parent, action, title, x, y, z, r, controls, indicator) {
  const mat = satin(0x242f34, 0.54, 0.1);
  const k = cylinder(parent, r, r, 0.045, x, y, z, mat, 20);
  k.rotation.x = Math.PI / 2;
  k.userData.action = action;
  const base = cylinder(parent, r + 0.009, r + 0.009, 0.012, x, y, z - 0.02, satin(0x111921), 20);
  base.rotation.x = Math.PI / 2;
  base.userData.action = action;
  const mark = box(parent, 0.012, r * 0.75, 0.005, x, y + r * 0.32, z + 0.026, basic(0xf2faf6));
  mark.userData.action = action;
  const l = label(parent, title, x, y - r - 0.021, z + 0.021, r * 2.9, 0.025, '#c4d1d3', 39);
  l.userData.action = action;
  controls.push({ action, mat, cap: k, indicator });
  return k;
}

function panelGeometry(parent, jet) {
  const gray = jet ? satin(0x344958, 0.75, 0.03) : satin(0x353d40, 0.82, 0.02);
  const trim = satin(0x1b252d, 0.74, 0.04),
    frame = satin(0x63737b, 0.62, 0.08);
  const upholstery = satin(jet ? 0x273c4b : 0x9b998a, 0.89, 0.01);
  // A wrap-around cowl, with instrument panel recessed under the glareshield.
  box(parent, 2.92, 0.71, 0.15, 0, -0.515, -1.37, gray);
  box(parent, 3.02, 0.065, 0.34, 0, -0.154, -1.27, trim).rotation.x = -0.06;
  box(parent, 3.0, 0.025, 0.03, 0, -0.119, -1.11, frame);
  for (const side of [-1, 1]) {
    box(parent, 0.15, 1.62, 0.32, side * 1.37, -0.04, -1.23, upholstery).rotation.z = side * 0.22;
    rod(parent, v3(side * 0.91, 0.91, -1.75), v3(side * 1.24, -0.14, -1.3), 0.035, trim);
    rod(parent, v3(side * 0.88, 0.91, -1.73), v3(side * 1.2, -0.135, -1.26), 0.019, frame);
    rod(parent, v3(side * 1.43, 0.4, -0.65), v3(side * 1.25, -0.2, -1.29), 0.052, upholstery);
    box(parent, 0.35, 0.14, 1.05, side * 1.24, -0.38, -0.73, gray).rotation.z = side * 0.1;
  }
  if (jet) {
    rod(parent, v3(0.38, 0.87, -1.69), v3(0.54, -0.13, -1.43), 0.029, frame);
    box(parent, 2.5, 0.19, 0.4, 0, 0.99, -1.55, upholstery);
  } else {
    rod(parent, v3(0, 0.91, -1.93), v3(0, 0.51, -1.87), 0.017, frame);
    box(parent, 2.7, 0.18, 0.56, 0, 0.87, -1.4, upholstery);
    sphere(parent, 0.58, 0.1, 0.68, 0, -0.22, -2.4, satin(0xf1f3f0, 0.45, 0.03));
  }
  // Small bolts at the corners of instrument sections.
  for (const x of [-1.07, -0.52, 0, 0.52, 1.07])
    for (const y of [-0.205, -0.828]) {
      const b = cylinder(parent, 0.012, 0.012, 0.006, x, y, -1.286, satin(0x84949c, 0.6, 0.3), 10);
      b.rotation.x = Math.PI / 2;
    }
  return { gray, trim, frame, upholstery };
}

// ---------------------------------------------------------------------------
// A380 flight deck. Built around the captain's design eye at the origin:
// +X starboard, +Y up, -Z forward. The deck centreline (pedestal, centre
// windscreen pillar, FCU, overhead) is at x = DECK_C; the F/O sits at 2 * DECK_C.
// Every panel is built in a "panel frame" whose local +Z faces the pilot, so the
// same pushbutton/knob helpers work on the glareshield, overhead and pedestal.
// ---------------------------------------------------------------------------
const DU_W = 512,
  DU_H = 680,
  FLAP_NAMES = ['0', '1', '1+F', '2', '3', 'FULL'];
const LIT = {
  dim: new THREE.Color(0.055, 0.06, 0.066),
  blue: new THREE.Color(0.22, 0.72, 1.9),
  white: new THREE.Color(1.55, 1.55, 1.5),
  amber: new THREE.Color(2.1, 0.95, 0.08),
  green: new THREE.Color(0.25, 1.9, 0.55),
  red: new THREE.Color(2.2, 0.16, 0.1),
  fcu: new THREE.Color(0.2, 1.7, 0.45),
  fcuDim: new THREE.Color(0.05, 0.075, 0.06),
};
const HIGHLIGHT = 0xff631e;

function lining(color, roughness = 0.8, metalness = 0.03) {
  const m = satin(color, roughness, metalness);
  m.side = THREE.DoubleSide;
  return m;
}
// Moulded plastic, crackle paint and fabric: fine relief, faint handling marks
// and darker, duller creases. size is the grain in metres.
function grain(material, size, relief, wear = 1) {
  material.onBeforeCompile = (shader) => {
    shader.uniforms.uGrain = { value: new THREE.Vector3(1 / size, relief, wear) };
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vGrainAt;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvGrainAt=position;');
    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
varying vec3 vGrainAt;
uniform vec3 uGrain;
float gHash(vec3 p){p=fract(p*.3183+.1);p*=17.;return fract(p.x*p.y*p.z*(p.x+p.y+p.z));}
float gNoise(vec3 x){
 vec3 i=floor(x),f=fract(x);f=f*f*(3.-2.*f);
 return mix(mix(mix(gHash(i),gHash(i+vec3(1,0,0)),f.x),mix(gHash(i+vec3(0,1,0)),gHash(i+vec3(1,1,0)),f.x),f.y),
  mix(mix(gHash(i+vec3(0,0,1)),gHash(i+vec3(1,0,1)),f.x),mix(gHash(i+vec3(0,1,1)),gHash(i+vec3(1,1,1)),f.x),f.y),f.z);
}`,
      )
      .replace(
        '#include <color_fragment>',
        `#include <color_fragment>
vec3 gp=vGrainAt*uGrain.x;
// Fade the relief out before it is finer than a pixel.
float gSeen=1.-smoothstep(.35,1.1,length(fwidth(gp)));
float gFine=gSeen>0.?gNoise(gp):.5;
float gMarks=gNoise(vGrainAt*9.)*.6+gNoise(vGrainAt*31.)*.4;
diffuseColor.rgb*=1.+((gFine-.5)*.16*gSeen+(gMarks-.5)*.22)*uGrain.z;`,
      )
      .replace(
        '#include <roughnessmap_fragment>',
        `#include <roughnessmap_fragment>
roughnessFactor=clamp(roughnessFactor+(gMarks-.5)*.22*uGrain.z,.05,1.);`,
      )
      .replace(
        '#include <normal_fragment_maps>',
        `#include <normal_fragment_maps>
if(gSeen>0.){
 vec3 sx=dFdx(vViewPosition),sy=dFdy(vViewPosition);
 vec3 r1=cross(sy,normal),r2=cross(normal,sx);
 float det=dot(sx,r1),h=gFine*uGrain.y*gSeen/uGrain.x;
 vec3 g=sign(det)*(dFdx(h)*r1+dFdy(h)*r2);
 normal=normalize(abs(det)*normal+g);
}`,
      );
  };
  material.customProgramCacheKey = () => 'deck-grain';
  return material;
}
const DECK_GRAIN = {
  wall: [0.0016, 0.5], panel: [0.0011, 0.35, 0.8], console: [0.0012, 0.4], plate: [0.0011, 0.3, 0.7], glare: [0.0022, 0.8],
  wool: [0.0034, 0.45, 1.5], seat: [0.0028, 0.9], seatPad: [0.0035, 1.1], floor: [0.004, 1.2, 1.4], pillar: [0.0014, 0.4], frame: [0.0012, 0.35], door: [0.0016, 0.5],
};
const deckMaterials = () => {
  const set = plainDeckMaterials();
  for (const [name, [size, relief, wear]] of Object.entries(DECK_GRAIN)) grain(set[name], size, relief, wear);
  return set;
};
const plainDeckMaterials = () => ({
  wall: lining(0x8593a0, 0.86),
  panel: lining(0x5f6f7b, 0.74, 0.04),
  console: satin(0x2b3137, 0.72, 0.05),
  plate: satin(0x272c31, 0.7, 0.05),
  glare: lining(0x2f353b, 0.96, 0.0),
  bezel: satin(0x0b0d0f, 0.42, 0.18),
  knob: satin(0x17191c, 0.4, 0.3),
  metal: satin(0xb2b8bc, 0.3, 0.8),
  chrome: satin(0xd4d8da, 0.18, 0.95),
  seat: satin(0x2c3845, 0.93, 0.0),
  seatPad: satin(0x3a4856, 0.9, 0.0),
  seatFrame: satin(0x3d454d, 0.55, 0.35),
  wool: satin(0x6f6a60, 0.97, 0.0),
  floor: lining(0x262c33, 0.97, 0.0),
  pillar: lining(0x4d5963, 0.62, 0.06),
  frame: lining(0x1d2226, 0.55, 0.15),
  rubber: satin(0x0f1011, 0.92, 0.0),
  door: lining(0x74828e, 0.8, 0.04),
  glass: new THREE.MeshPhysicalMaterial({
    userData: { window: true },
    color: 0xe6f2ff,
    transparent: true,
    opacity: 0.08,
    roughness: 0.05,
    metalness: 0,
    envMapIntensity: 1.4,
    depthWrite: false,
    side: THREE.DoubleSide,
  }),
  // Invisible click targets: the meshes are hidden (raycasting ignores visibility).
  pick: new THREE.MeshBasicMaterial({ transparent: true, opacity: 0, depthWrite: false }),
});

function quad(parent, a, b, c, d, material) {
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute([a, b, c, a, c, d].flatMap((p) => [p.x, p.y, p.z]), 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute([0, 0, 1, 0, 1, 1, 0, 0, 1, 1, 0, 1], 2));
  g.computeVertexNormals();
  const mesh = new THREE.Mesh(g, material);
  parent.add(mesh);
  return mesh;
}

function slab(parent, x0, x1, y0, y1, z0, z1, material) {
  return box(parent, x1 - x0, y1 - y0, z1 - z0, (x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2, material);
}

function flatPlane(parent, w, h, x, y, z, material) {
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(w, h), material);
  mesh.position.set(x, y, z);
  parent.add(mesh);
  return mesh;
}

/** Merge every mesh under a detached root into one mesh per material. */
function mergeStatic(root, target) {
  root.updateMatrixWorld(true);
  const buckets = new Map();
  root.traverse((o) => {
    if (!o.isMesh) return;
    const g = o.geometry.index ? o.geometry.toNonIndexed() : o.geometry.clone();
    o.geometry.dispose();
    g.applyMatrix4(o.matrixWorld);
    if (!buckets.has(o.material)) buckets.set(o.material, []);
    buckets.get(o.material).push(g);
  });
  for (const [material, list] of buckets) {
    const count = list.reduce((n, g) => n + g.attributes.position.count, 0);
    const pos = new Float32Array(count * 3),
      nor = new Float32Array(count * 3),
      uv = new Float32Array(count * 2);
    let i = 0;
    for (const g of list) {
      const n = g.attributes.position.count;
      pos.set(g.attributes.position.array, i * 3);
      nor.set(g.attributes.normal.array, i * 3);
      if (g.attributes.uv) uv.set(g.attributes.uv.array, i * 2);
      i += n;
      g.dispose();
    }
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    geometry.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
    geometry.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
    geometry.computeBoundingSphere();
    const mesh = new THREE.Mesh(geometry, material);
    mesh.name = 'flight deck structure';
    target.add(mesh);
  }
}

/** A pair of identically placed groups: s is merged as static structure, d keeps live controls. */
function deckFrame(S, D, x, y, z, rx = 0, ry = 0) {
  const pair = { s: new THREE.Group(), d: new THREE.Group() };
  for (const g of [pair.s, pair.d]) {
    g.position.set(x, y, z);
    g.rotation.set(rx, ry, 0, 'YXZ');
  }
  S.add(pair.s);
  D.add(pair.d);
  return pair;
}

const legendCache = new Map();
function legendTexture(value, aspect, weight = 'bold', boxed = false) {
  const h = 48,
    w = clamp(Math.round(h * aspect), 32, 512),
    key = value + '|' + w + '|' + weight + '|' + boxed;
  if (legendCache.has(key)) return legendCache.get(key);
  const t = canvas(w, h);
  const lines = String(value).split('\n');
  const size = Math.min(h * (lines.length > 1 ? 0.4 : 0.72), (w * (boxed ? 1.2 : 1.45)) / Math.max(...lines.map((l) => l.length)));
  lines.forEach((line, i) =>
    text(t.ctx, line, w / 2, h / 2 + (i - (lines.length - 1) / 2) * size * 1.05, size, '#ffffff', 'center', weight),
  );
  if (boxed) rounded(t.ctx, 3, 3, w - 6, h - 6, 3, null, '#ffffff', 3);
  t.texture.anisotropy = 8;
  legendCache.set(key, t.texture);
  return t.texture;
}
function legendPlane(parent, value, x, y, z, w, h, color, boxed = false) {
  const material = new THREE.MeshBasicMaterial({
    map: legendTexture(value, w / h, 'bold', boxed),
    transparent: true,
    depthWrite: false,
    toneMapped: false,
    color: color.clone ? color.clone() : new THREE.Color(color),
  });
  return flatPlane(parent, w, h, x, y, z, material);
}

function glowCap(mat, highlight, pulse) {
  mat.emissive.setHex(highlight ? HIGHLIGHT : 0);
  mat.emissiveIntensity = highlight ? 0.55 + 1.1 * pulse : 0;
}
export function halo(parent, w, h, x, y, z) {
  const mesh = flatPlane(
    parent,
    w,
    h,
    x,
    y,
    z,
    new THREE.MeshBasicMaterial({ color: 0xff7a2a, transparent: true, depthWrite: false, toneMapped: false }),
  );
  mesh.visible = false;
  mesh.renderOrder = 1;
  return mesh;
}
function tagAction(action, name, ...meshes) {
  for (const m of meshes) {
    m.userData.action = action;
    m.name = name;
  }
}

/** Airbus square lit pushbutton: blank when normal, legends light per state. */
function airbusPb(f, M, controls, spec) {
  const { action, name, x, y } = spec,
    w = spec.w || 0.026,
    h = spec.h || 0.026;
  box(f.s, w + 0.008, h + 0.008, 0.005, x, y, 0.0025, M.bezel);
  const mat = satin(0x15181b, 0.3, 0.15);
  const cap = box(f.d, w, h, 0.012, x, y, 0.009, mat);
  const lower = legendPlane(f.d, spec.lower || 'ON', x, y - h * 0.22, 0.0158, w * 0.8, h * 0.34, LIT.dim);
  const upper = spec.upper ? legendPlane(f.d, spec.upper, x, y + h * 0.22, 0.0158, w * 0.86, h * 0.34, LIT.dim) : null;
  const ring = halo(f.d, w + 0.02, h + 0.02, x, y, 0.0058);
  tagAction(action, name, cap, lower, ...(upper ? [upper] : []));
  const offStyle = spec.lower === 'OFF';
  const upperColor = LIT[spec.upperColor || 'amber'];
  const apply = (on, highlight, pulse, s) => {
    lower.material.color.copy(offStyle ? (on ? LIT.dim : LIT.white) : on ? LIT.blue : LIT.dim);
    if (upper) upper.material.color.copy(spec.upperOn?.(s) ? upperColor : LIT.dim);
    glowCap(mat, highlight, pulse);
    ring.visible = highlight;
    ring.material.opacity = 0.25 + 0.55 * pulse;
  };
  if (action) controls.push({ action, mat, cap, indicator: spec.indicator, set: apply });
  return { cap, apply };
}


/** FCU / EFIS style pushbutton with a green bar light. */
function fcuPb(f, M, controls, { action, name, x, y, label, indicator, w = 0.03, h = 0.017 }) {
  box(f.s, w + 0.006, h + 0.006, 0.004, x, y, 0.002, M.bezel);
  const mat = satin(0x2a2f34, 0.45, 0.12);
  const cap = box(f.d, w, h, 0.012, x, y, 0.008, mat);
  const tag = legendPlane(f.d, label, x, y - h * 0.16, 0.0148, w * 0.78, h * 0.5, new THREE.Color(0.85, 0.87, 0.86));
  const bar = flatPlane(f.d, w * 0.5, 0.0024, x, y + h * 0.28, 0.0148, glowMat(LIT.fcuDim));
  const ring = halo(f.d, w + 0.016, h + 0.016, x, y, 0.0045);
  tagAction(action, name, cap, tag, bar);
  if (action)
    controls.push({
      action,
      mat,
      cap,
      indicator,
      set: (on, highlight, pulse) => {
        bar.material.color.copy(on ? LIT.fcu : LIT.fcuDim);
        glowCap(mat, highlight, pulse);
        ring.visible = highlight;
        ring.material.opacity = 0.25 + 0.55 * pulse;
      },
    });
  return cap;
}
function glowMat(color) {
  return new THREE.MeshBasicMaterial({ color: color.clone(), toneMapped: false });
}

/** Rotary knob with pointer; optional action and indicator rotation. */
function deckKnob(f, M, controls, { action, name, x, y, r = 0.014, depth = 0.016, angles = null, indicator, ringLight }) {
  const skirt = cylinder(f.s, r * 1.18, r * 1.25, 0.004, x, y, 0.002, M.bezel, 24);
  skirt.rotation.x = Math.PI / 2;
  if (!action) {
    const k = cylinder(f.s, r * 0.92, r, depth, x, y, depth / 2 + 0.002, M.knob, 24);
    k.rotation.x = Math.PI / 2;
    box(f.s, r * 0.18, r * 0.85, 0.002, x, y + r * 0.45, depth + 0.0025, M.metal);
    return null;
  }
  const pivot = new THREE.Group();
  pivot.position.set(x, y, 0);
  f.d.add(pivot);
  const mat = satin(0x1b1e21, 0.4, 0.3);
  const k = cylinder(pivot, r * 0.92, r, depth, 0, 0, depth / 2 + 0.002, mat, 24);
  k.rotation.x = Math.PI / 2;
  const mark = box(pivot, r * 0.2, r * 0.85, 0.002, 0, r * 0.45, depth + 0.0025, basic(0xf3f5f2));
  let lamp = null;
  if (ringLight) {
    lamp = new THREE.Mesh(new THREE.RingGeometry(r * 1.28, r * 1.48, 28), glowMat(LIT.fcuDim));
    lamp.position.set(x, y, 0.0045);
    f.d.add(lamp);
  }
  tagAction(action, name, k, mark);
  controls.push({
    action,
    mat,
    cap: k,
    indicator,
    set: (on, highlight, pulse) => {
      if (angles) pivot.rotation.z = on ? angles[1] : angles[0];
      if (lamp) lamp.material.color.copy(on ? LIT.fcu : LIT.fcuDim);
      glowCap(mat, highlight, pulse);
    },
  });
  return pivot;
}

/** Toggle switch: the lever points to +local Y when on. */
function toggleSwitch(f, M, controls, { action, name, x, y, indicator, size = 1 }) {
  const nut = cylinder(f.s, 0.008 * size, 0.008 * size, 0.005, x, y, 0.0025, M.metal, 16);
  nut.rotation.x = Math.PI / 2;
  const pivot = new THREE.Group();
  pivot.position.set(x, y, 0.005);
  f.d.add(pivot);
  const mat = satin(0xc5cbce, 0.25, 0.85);
  const shaft = rod(pivot, v3(0, 0, 0), v3(0, 0, 0.024 * size), 0.0024 * size, mat, 0.0019 * size);
  const tip = sphere(pivot, 0.0042 * size, 0.0042 * size, 0.0058 * size, 0, 0, 0.026 * size, mat, 10);
  const hit = box(f.d, 0.026 * size, 0.034 * size, 0.032 * size, x, y, 0.016 * size, M.pick);
  tagAction(action, name, shaft, tip, hit);
  controls.push({
    action,
    mat,
    cap: shaft,
    indicator,
    set: (on, highlight, pulse) => {
      pivot.rotation.x = on ? -0.55 : 0.55;
      glowCap(mat, highlight, pulse);
    },
  });
}


// --- Display units --------------------------------------------------------------
function landscapeInto(t, x, y, w, h, drawer, s, clipTop = 0) {
  const { ctx } = t;
  ctx.save();
  ctx.translate(x, y);
  ctx.scale(w / 512, h / 384);
  ctx.beginPath();
  ctx.rect(0, clipTop, 512, 384 - clipTop);
  ctx.clip();
  drawer({ ctx, w: 512, h: 384 }, s);
  ctx.restore();
}

function drawFma(ctx, s, y0, h) {
  const cols = [0, 104, 208, 314, 410, 512],
    air = !s.grounded,
    G = '#3df07a',
    B = '#3fd7ff',
    W = '#f2f4f2';
  ctx.fillStyle = '#000';
  ctx.fillRect(0, y0, DU_W, h);
  for (let i = 1; i < 5; i++)
    path(
      ctx,
      [
        [cols[i], y0 + 8],
        [cols[i], y0 + h - 8],
      ],
      '#b9c2c5',
      2,
    );
  const thr = s.autothrottle ? (air ? 'SPEED' : 'THR IDLE') : (s.throttle || 0) > 0.96 ? 'MAN TOGA' : '';
  const vert = s.approach ? 'G/S' : s.altHold ? 'ALT' : s.ap ? 'V/S' : !air && (s.throttle || 0) > 0.9 ? 'SRS' : '';
  const vertArm = s.approach ? '' : s.ap && !s.altHold ? 'ALT' : s.nav && !s.approach ? '' : '';
  const lat = s.approach ? 'LOC' : s.nav ? 'NAV' : s.hdgHold ? 'HDG' : !air && (s.throttle || 0) > 0.9 ? 'RWY' : '';
  const latArm = s.hdgHold && !s.nav && !s.approach && s.toWaypoint ? 'NAV' : '';
  const column = (i, lines) =>
    lines.forEach(([value, color], j) => {
      if (value) text(ctx, value, (cols[i] + cols[i + 1]) / 2, y0 + 22 + j * 25, j ? 20 : 22, color, 'center', 'bold');
    });
  column(0, [[thr, G]]);
  column(1, [
    [vert, G],
    [vertArm, B],
  ]);
  column(2, [
    [lat, G],
    [latArm, B],
  ]);
  column(3, s.approach ? [['CAT 3', W], ['DUAL', W]] : []);
  column(4, [
    [s.ap ? 'AP1' : '', W],
    ['1 FD 2', W],
    [s.autothrottle ? 'A/THR' : '', W],
  ]);
}

function drawPfdDu(t, s) {
  const { ctx } = t;
  ctx.fillStyle = '#000';
  ctx.fillRect(0, 0, DU_W, DU_H);
  if (!displayPower(s)) return;
  landscapeInto(t, 0, 62, 512, 384, drawPfd, s, 34);
  drawFma(ctx, s, 0, 92);
  const y = 452,
    C = '#3fd7ff',
    G = '#3df07a',
    W = '#e9eef0';
  path(
    ctx,
    [
      [12, y],
      [500, y],
    ],
    '#3b4b55',
    2,
  );
  text(ctx, 'SPD', 18, y + 30, 18, W);
  text(ctx, Math.round(s.targetSpeed || 0), 72, y + 30, 26, s.autothrottle ? '#ff6bf0' : C, 'left', 'bold');
  text(ctx, 'M ' + (s.mach || 0).toFixed(3).slice(1), 256, y + 30, 24, G, 'center', 'bold');
  text(ctx, 'ALT', 360, y + 30, 18, W);
  text(ctx, Math.round(s.targetAlt || 0), 494, y + 30, 26, C, 'right', 'bold');
  text(ctx, 'V/S', 18, y + 68, 18, W);
  const fpm = Math.round(((s.vs || 0) * 196.85) / 50) * 50;
  text(ctx, (fpm > 0 ? '+' : '') + fpm, 72, y + 68, 24, G, 'left', 'bold');
  text(ctx, 'GS', 360, y + 68, 18, W);
  text(ctx, Math.round(s.groundSpeed || 0), 494, y + 68, 24, G, 'right', 'bold');
  rounded(ctx, 14, y + 92, 150, 34, 3, null, C, 2);
  text(ctx, 'QNH 1013', 89, y + 109, 22, C, 'center', 'bold');
  text(ctx, 'SAT ' + Math.round(s.outsideTemp ?? 15) + '°C', 494, y + 109, 20, W, 'right');
  path(
    ctx,
    [
      [12, y + 140],
      [500, y + 140],
    ],
    '#3b4b55',
    2,
  );
  const alert = s.warning || (s.stall ? 'STALL' : s.overspeed ? 'OVERSPEED' : '');
  if (alert) text(ctx, alert, 256, y + 180, 26, '#ff3b30', 'center', 'bold');
  else if (s.approach && s.toWaypoint)
    text(ctx, 'LS  ' + s.toWaypoint + '  ' + (s.toDistance || 0).toFixed(1) + ' NM', 256, y + 180, 22, '#ff6bf0', 'center', 'bold');
  else if (s.toWaypoint)
    text(ctx, s.toWaypoint + '  ' + (s.toDistance || 0).toFixed(1) + ' NM', 256, y + 180, 22, G, 'center', 'bold');
}

function drawVd(ctx, s, y0, h) {
  const x0 = 70,
    x1 = 498,
    top = y0 + 24,
    bottom = y0 + h - 34;
  ctx.fillStyle = '#000';
  ctx.fillRect(0, y0, DU_W, h);
  path(
    ctx,
    [
      [0, y0 + 2],
      [DU_W, y0 + 2],
    ],
    '#5d6e78',
    2,
  );
  const far = mapRange(s),
    alt = feet(s.alt),
    span = 6000,
    lo = Math.max(-1000, Math.floor((alt - span * 0.42) / 500) * 500),
    hi = lo + span;
  const Y = (a) => bottom - ((a - lo) / span) * (bottom - top),
    X = (nm) => x0 + (nm / far) * (x1 - x0);
  ctx.save();
  ctx.beginPath();
  ctx.rect(x0, top, x1 - x0, bottom - top);
  ctx.clip();
  if (lo < 0) {
    ctx.fillStyle = '#5a3a1c';
    ctx.fillRect(x0, Y(0), x1 - x0, bottom - Y(0) + 2);
  }
  const target = s.targetAlt || 0;
  if (target > lo && target < hi) {
    ctx.setLineDash([10, 8]);
    path(
      ctx,
      [
        [x0, Y(target)],
        [x1, Y(target)],
      ],
      '#3fd7ff',
      2,
    );
    ctx.setLineDash([]);
  }
  const gs = Math.max(s.groundSpeed || 0, 60),
    perNm = (((s.vs || 0) * 196.85) / gs) * 60;
  path(
    ctx,
    [
      [X(0), Y(alt)],
      [X(far), Y(alt + perNm * far)],
    ],
    '#3df07a',
    2.5,
  );
  if (s.toWaypoint && s.toDistance < far) {
    const x = X(s.toDistance);
    path(
      ctx,
      [
        [x, top],
        [x, bottom],
      ],
      '#3a4a52',
      1,
    );
    text(ctx, s.toWaypoint, x + 5, top + 12, 15, '#3df07a');
  }
  ctx.restore();
  for (let a = Math.ceil(lo / 1000) * 1000; a <= hi; a += 1000) {
    path(
      ctx,
      [
        [x0 - 8, Y(a)],
        [x0, Y(a)],
      ],
      '#d8e0e2',
      2,
    );
    text(ctx, a, x0 - 12, Y(a), 15, '#d8e0e2', 'right');
  }
  path(
    ctx,
    [
      [x0, top],
      [x0, bottom],
      [x1, bottom],
    ],
    '#d8e0e2',
    2,
  );
  for (let nm = 0; nm <= far; nm += far / 4) {
    path(
      ctx,
      [
        [X(nm), bottom],
        [X(nm), bottom + 7],
      ],
      '#d8e0e2',
      2,
    );
    text(ctx, nm, X(nm), bottom + 18, 15, '#9fb4bc', 'center');
  }
  const ay = Y(alt);
  path(
    ctx,
    [
      [x0 + 2, ay - 9],
      [x0 + 20, ay],
      [x0 + 2, ay + 9],
    ],
    '#ffd84d',
    3,
  );
  text(ctx, 'VD', 20, y0 + 20, 16, '#9fb4bc');
}

function drawNdDu(t, s) {
  const { ctx } = t;
  ctx.fillStyle = '#000';
  ctx.fillRect(0, 0, DU_W, DU_H);
  if (!displayPower(s)) return;
  if (s.wxRadar?.enabled && s.wxRadar.cockpit && s.electrical && s.avionics && !s.failures?.avionics) {
    drawRadar(ctx.canvas, s);
    drawVd(ctx, s, 452, DU_H - 452);
    return;
  }
  landscapeInto(t, 0, 8, 512, 440, drawNd, s);
  drawVd(ctx, s, 452, DU_H - 452);
}

function drawEwd(t, s) {
  const { ctx } = t;
  ctx.fillStyle = '#000';
  ctx.fillRect(0, 0, DU_W, DU_H);
  if (!displayPower(s)) return;
  const G = '#3df07a',
    C = '#3fd7ff',
    W = '#e5ebee',
    A = '#ffad1f';
  const air = !s.grounded;
  text(ctx, 'THR LIM', 16, 22, 18, W);
  text(ctx, air ? 'CL' : 'TOGA', 116, 22, 22, C, 'left', 'bold');
  text(ctx, (air ? 92.4 : 100).toFixed(1) + '%', 496, 22, 22, G, 'right', 'bold');
  for (let i = 0; i < 4; i++) {
    const n1 = clamp(Number(s.engines?.[i]) || 0, 0, 1.1),
      cx = 64 + i * 128,
      cy = 104,
      r = 47;
    ctx.beginPath();
    ctx.arc(cx, cy, r, Math.PI * 0.78, Math.PI * 2.05);
    ctx.strokeStyle = '#d8dfe2';
    ctx.lineWidth = 3;
    ctx.stroke();
    const red = Math.PI * 0.78 + Math.PI * 1.27;
    path(
      ctx,
      [
        [cx + Math.cos(red) * (r - 7), cy + Math.sin(red) * (r - 7)],
        [cx + Math.cos(red) * (r + 5), cy + Math.sin(red) * (r + 5)],
      ],
      '#ff3b30',
      4,
    );
    const a = Math.PI * 0.78 + (n1 / 1.1) * Math.PI * 1.27;
    path(
      ctx,
      [
        [cx, cy],
        [cx + Math.cos(a) * (r - 3), cy + Math.sin(a) * (r - 3)],
      ],
      G,
      4,
    );
    const lever = Math.PI * 0.78 + clamp(Number(s.throttle) || 0, 0, 1) * Math.PI * 1.27;
    circle(ctx, cx + Math.cos(lever) * (r + 9), cy + Math.sin(lever) * (r + 9), 5, C, 2.5);
    rounded(ctx, cx - 40, cy + 26, 80, 32, 3, null, '#7b8b93', 2);
    text(ctx, (n1 * 100).toFixed(1), cx + 34, cy + 43, 25, n1 > 0.03 ? G : '#8a989e', 'right', 'bold');
    const egt = n1 > 0.04 ? Math.round(380 + 560 * Math.pow(n1, 1.4)) : Math.round(s.outsideTemp ?? 15);
    const ey = 236;
    ctx.beginPath();
    ctx.arc(cx, ey, 32, Math.PI, Math.PI * 2);
    ctx.strokeStyle = '#d8dfe2';
    ctx.lineWidth = 2.5;
    ctx.stroke();
    const ea = Math.PI + clamp(egt / 1050, 0, 1) * Math.PI;
    path(
      ctx,
      [
        [cx, ey],
        [cx + Math.cos(ea) * 29, ey + Math.sin(ea) * 29],
      ],
      G,
      3,
    );
    text(ctx, egt, cx, ey + 20, 21, G, 'center', 'bold');
  }
  text(ctx, 'N1', 256, 186, 20, W, 'center', 'bold');
  text(ctx, '%', 256, 205, 16, C, 'center');
  text(ctx, 'EGT °C', 256, 275, 17, W, 'center');
  path(
    ctx,
    [
      [10, 296],
      [502, 296],
    ],
    '#5d6e78',
    2,
  );
  text(ctx, 'FOB', 18, 326, 20, W);
  text(ctx, ((s.fuel || 0) / 1000).toFixed(1), 170, 326, 26, G, 'right', 'bold');
  text(ctx, 'T', 178, 326, 18, C);
  text(ctx, 'GW', 18, 360, 20, W);
  text(ctx, ((s.mass || 0) / 1000).toFixed(1), 170, 360, 24, G, 'right', 'bold');
  text(ctx, 'T', 178, 360, 18, C);
  // Slat / flap indication.
  const idx = (() => {
    const list = [0, 8, 15, 20, 30, 40];
    let best = 0;
    for (let i = 0; i < list.length; i++) if (Math.abs(list[i] - (s.flapTarget ?? s.flaps ?? 0)) < Math.abs(list[best] - (s.flapTarget ?? s.flaps ?? 0))) best = i;
    return best;
  })();
  const ext = clamp((s.flaps || 0) / 40, 0, 1);
  text(ctx, 'S', 300, 318, 18, W, 'center', 'bold');
  text(ctx, 'F', 470, 318, 18, W, 'center', 'bold');
  path(
    ctx,
    [
      [340, 322],
      [420, 322],
      [432, 326],
      [340, 330],
    ],
    null,
    1,
    '#8d9ba1',
  );
  path(
    ctx,
    [
      [338, 324],
      [338 - ext * 28, 324 + ext * 14],
    ],
    G,
    5,
  );
  path(
    ctx,
    [
      [430, 326],
      [430 + ext * 30, 326 + ext * 20],
    ],
    G,
    5,
  );
  const moving = Math.abs((s.flaps || 0) - (s.flapTarget ?? s.flaps ?? 0)) > 0.3;
  text(ctx, FLAP_NAMES[idx], 386, 362, 26, moving ? C : G, 'center', 'bold');
  path(
    ctx,
    [
      [10, 386],
      [502, 386],
    ],
    '#5d6e78',
    2,
  );
  const lines = [];
  if (s.warning) lines.push([s.warning, '#ff3b30']);
  if (s.stall) lines.push(['STALL', '#ff3b30']);
  if (s.overspeed) lines.push(['OVERSPEED', '#ff3b30']);
  for (const [key, value] of Object.entries(s.failures || {}))
    if (value && lines.length < 4) lines.push([key.toUpperCase() + ' FAULT', A]);
  const memo = [];
  if (s.brake) memo.push('PARK BRK');
  if (s.spoiler) memo.push(air ? 'SPEED BRK' : 'GND SPLRS');
  if (s.apuRpm > 0.85) memo.push('APU AVAIL');
  else if (s.apu) memo.push('APU START');
  if (s.autobrake) memo.push('AUTO BRK MAX');
  if (s.antiIce) memo.push('ENG A.ICE');
  if (s.crossfeed) memo.push('FUEL X FEED');
  if (s.transferLeft || s.transferRight) memo.push('FUEL TRANSFER');
  if (s.lights) memo.push('LDG LT');
  if (s.reverse) memo.push('REV');
  if (!s.engineRunning?.some(Boolean) && s.battery) memo.push('ENG START');
  lines.forEach(([value, color], i) => text(ctx, value, 20, 418 + i * 32, 22, color, 'left', 'bold'));
  memo.slice(0, 8).forEach((value, i) =>
    text(ctx, value, lines.length ? 300 : 20 + (i >= 6 ? 260 : 0), 418 + ((lines.length ? i : i % 6) * 32), 22, G, 'left', 'bold'),
  );
}

function drawSd(t, s) {
  const { ctx } = t;
  ctx.fillStyle = '#000';
  ctx.fillRect(0, 0, DU_W, DU_H);
  if (!displayPower(s)) return;
  const G = '#3df07a',
    C = '#3fd7ff',
    W = '#e5ebee',
    A = '#ffad1f';
  text(ctx, 'FUEL', 256, 26, 26, W, 'center', 'bold');
  path(
    ctx,
    [
      [216, 42],
      [296, 42],
    ],
    W,
    2,
  );
  const max = 125000;
  const tanks = [
    ['L', s.fuelLeft ?? (s.fuel || 0) / 2, 40],
    ['R', s.fuelRight ?? (s.fuel || 0) / 2, 300],
  ];
  for (const [name, kg, x] of tanks) {
    rounded(ctx, x, 70, 172, 150, 6, null, '#a8b5ba', 2);
    const fill = clamp(kg / max, 0, 1);
    ctx.fillStyle = 'rgba(61,240,122,0.22)';
    ctx.fillRect(x + 3, 70 + 147 - 144 * fill, 166, 144 * fill);
    text(ctx, name + ' WING', x + 86, 92, 18, W, 'center');
    text(ctx, Math.round(kg / 100) * 100, x + 86, 150, 28, G, 'center', 'bold');
    text(ctx, 'KG', x + 86, 180, 16, C, 'center');
  }
  // Feed pumps and cross-feed valve.
  for (let i = 0; i < 4; i++) {
    const x = 84 + i * 115,
      y = 262;
    circle(ctx, x, y, 17, s.pump ? G : A, 3);
    path(
      ctx,
      s.pump
        ? [
            [x, y - 17],
            [x, y + 17],
          ]
        : [
            [x - 17, y],
            [x + 17, y],
          ],
      s.pump ? G : A,
      3,
    );
    text(ctx, i + 1, x, y + 34, 17, W, 'center');
  }
  path(
    ctx,
    [
      [84, 315],
      [428, 315],
    ],
    s.crossfeed ? G : '#5d6e78',
    3,
  );
  circle(ctx, 256, 315, 15, s.crossfeed ? G : W, 3);
  path(
    ctx,
    s.crossfeed
      ? [
          [241, 315],
          [271, 315],
        ]
      : [
          [256, 300],
          [256, 330],
        ],
    s.crossfeed ? G : W,
    3,
  );
  text(ctx, 'X FEED', 256, 343, 15, W, 'center');
  if (s.transferLeft || s.transferRight) {
    const dir = s.transferLeft ? -1 : 1;
    path(
      ctx,
      [
        [256 - dir * 60, 236],
        [256 + dir * 60, 236],
        [256 + dir * 48, 228],
      ],
      G,
      3,
    );
  }
  text(ctx, 'FF', 30, 375, 18, W);
  text(ctx, Math.round(s.fuelFlow || 0), 200, 375, 22, G, 'right', 'bold');
  text(ctx, 'KG/H', 208, 375, 15, C);
  path(
    ctx,
    [
      [10, 396],
      [502, 396],
    ],
    '#5d6e78',
    2,
  );
  text(ctx, 'HYD', 128, 420, 22, W, 'center', 'bold');
  [
    ['GREEN', s.greenPressure],
    ['YELLOW', s.yellowPressure],
  ].forEach(([name, p], i) => {
    const x = 60 + i * 140,
      ok = (p || 0) > 0.8;
    text(ctx, name, x, 450, 17, W, 'center');
    text(ctx, Math.round(((p || 0) * 5000) / 50) * 50, x, 482, 24, ok ? G : A, 'center', 'bold');
    text(ctx, 'PSI', x, 506, 14, C, 'center');
  });
  text(ctx, 'ELEC', 384, 420, 22, W, 'center', 'bold');
  const gen = s.alternator && s.engines?.some((v) => v > 0.15);
  text(ctx, 'BAT', 330, 452, 17, W);
  text(ctx, Math.round((s.batteryCharge ?? 0) * 100) + '%', 492, 452, 20, s.battery ? G : A, 'right', 'bold');
  text(ctx, 'GEN 1-4', 330, 480, 17, W);
  text(ctx, gen ? 'ON' : 'OFF', 492, 480, 20, gen ? G : A, 'right', 'bold');
  text(ctx, 'APU', 330, 508, 17, W);
  text(ctx, Math.round((s.apuRpm || 0) * 100) + '%', 492, 508, 20, s.apuRpm > 0.85 ? G : W, 'right', 'bold');
  path(
    ctx,
    [
      [10, 590],
      [502, 590],
    ],
    '#5d6e78',
    2,
  );
  const tat = Math.round((s.outsideTemp ?? 15) + (s.mach || 0) * (s.mach || 0) * 40);
  text(ctx, 'TAT', 18, 616, 17, W);
  text(ctx, (tat > 0 ? '+' : '') + tat + ' °C', 150, 616, 20, G, 'right');
  text(ctx, 'SAT', 18, 646, 17, W);
  const sat = Math.round(s.outsideTemp ?? 15);
  text(ctx, (sat > 0 ? '+' : '') + sat + ' °C', 150, 646, 20, G, 'right');
  text(ctx, 'CAB ALT', 200, 616, 17, W);
  text(ctx, Math.round(s.cabinAltitude || 0), 380, 616, 20, G, 'right');
  text(ctx, 'FT', 386, 616, 15, C);
  text(ctx, 'GW', 200, 646, 17, W);
  text(ctx, Math.round(s.mass || 0), 380, 646, 20, G, 'right');
  text(ctx, 'KG', 386, 646, 15, C);
}

function drawMfd(t, s) {
  const { ctx } = t;
  ctx.fillStyle = '#000';
  ctx.fillRect(0, 0, DU_W, DU_H);
  if (!displayPower(s)) return;
  ['FMS', 'ATCCOM', 'SURV', 'FCU BKUP'].forEach((tab, i) => {
    const x = 6 + i * 126;
    rounded(ctx, x, 6, 120, 36, 4, i ? '#1c2328' : '#3a4650', i ? '#4c5961' : '#dfe6e9', 2);
    text(ctx, tab, x + 60, 25, 18, i ? '#9fb0b7' : '#ffffff', 'center', 'bold');
  });
  landscapeInto(t, 0, 50, 512, 384, (shim, st) => drawFms(shim, st, true), s);
  ['ACTIVE', 'POSITION', 'SEC INDEX', 'DATA', 'F-PLN', 'PERF', 'FUEL&LOAD', 'WIND'].forEach((key, i) => {
    const x = 8 + (i % 4) * 125,
      y = 452 + Math.floor(i / 4) * 52;
    rounded(ctx, x, y, 118, 42, 4, '#1c2328', '#5d6e78', 2);
    text(ctx, key, x + 59, y + 21, 17, i === 0 ? '#3fd7ff' : '#d0d8db', 'center', 'bold');
  });
  rounded(ctx, 8, 570, 496, 44, 4, '#0b1014', '#5d6e78', 2);
  text(ctx, s.toWaypoint ? 'DIR TO ' + s.toWaypoint : 'ENTER ROUTE', 22, 592, 19, '#ffffff');
  text(ctx, 'CLICK OR PRESS F2 FOR FLIGHT COMPUTER', 256, 645, 15, '#7d939c', 'center');
}

function drawOit(t, s) {
  const { ctx, w, h } = t;
  ctx.fillStyle = '#05080b';
  ctx.fillRect(0, 0, w, h);
  if (!displayPower(s)) return;
  ctx.fillStyle = '#1b2a3a';
  ctx.fillRect(0, 0, w, 44);
  text(ctx, 'ONBOARD INFORMATION', 16, 22, 20, '#e8eef2', 'left', 'bold');
  text(ctx, 'OIT', w - 16, 22, 20, '#7fb6e0', 'right', 'bold');
  ['AIRPORT MAP', 'CHARTS', 'PERFORMANCE', 'E-LOGBOOK', 'MANUALS', 'WEATHER'].forEach((item, i) => {
    const x = 18 + (i % 3) * 162,
      y = 70 + Math.floor(i / 3) * 140;
    rounded(ctx, x, y, 150, 122, 8, i ? '#16212b' : '#24425e', i ? '#33475a' : '#7fb6e0', 2);
    text(ctx, item, x + 75, y + 96, 16, '#dbe6ee', 'center', 'bold');
    circle(ctx, x + 75, y + 46, 24, '#7fb6e0', 3);
  });
  text(ctx, 'Tap to open the moving map', w / 2, h - 18, 15, '#7d939c', 'center');
}

function drawSfd(t, s) {
  const { ctx, w, h } = t;
  ctx.fillStyle = '#000';
  ctx.fillRect(0, 0, w, h);
  if (!displayPower(s)) return;
  attitude(ctx, 58, 34, 140, 160, s);
  ctx.fillStyle = '#222b31';
  ctx.fillRect(4, 34, 52, 160);
  ctx.fillRect(200, 34, 52, 160);
  rounded(ctx, 4, 100, 52, 28, 3, '#000', '#fff', 2);
  text(ctx, Math.round(s.ias || 0), 30, 115, 19, '#fff', 'center', 'bold');
  rounded(ctx, 200, 100, 52, 28, 3, '#000', '#fff', 2);
  text(ctx, Math.round(feet(s.alt) / 10) * 10, 226, 115, 15, '#fff', 'center', 'bold');
  text(ctx, 'STBY', 128, 16, 16, '#9fb4bc', 'center', 'bold');
  text(ctx, headingText(s), 128, 222, 22, '#fff', 'center', 'bold');
  text(ctx, 'QNH 1013', 128, 246, 14, '#3fd7ff', 'center');
}

function drawSnd(t, s) {
  const { ctx, w, h } = t;
  ctx.fillStyle = '#000';
  ctx.fillRect(0, 0, w, h);
  if (!displayPower(s)) return;
  const cx = w / 2,
    cy = h / 2 + 8,
    r = 96,
    hd = s.heading || 0;
  circle(ctx, cx, cy, r, '#d8dfe2', 2);
  for (let d = 0; d < 360; d += 10) {
    const a = (d - hd - 90) * DEG,
      l = d % 30 === 0 ? 13 : 7;
    path(
      ctx,
      [
        [cx + Math.cos(a) * r, cy + Math.sin(a) * r],
        [cx + Math.cos(a) * (r - l), cy + Math.sin(a) * (r - l)],
      ],
      '#d8dfe2',
      2,
    );
    if (d % 30 === 0) text(ctx, d / 10, cx + Math.cos(a) * (r - 26), cy + Math.sin(a) * (r - 26), 16, '#d8dfe2', 'center');
  }
  if (s.toWaypoint) {
    const a = ((s.toHeading || 0) - hd - 90) * DEG;
    path(
      ctx,
      [
        [cx - Math.cos(a) * (r - 30), cy - Math.sin(a) * (r - 30)],
        [cx + Math.cos(a) * (r - 30), cy + Math.sin(a) * (r - 30)],
      ],
      '#3df07a',
      3,
    );
  }
  path(
    ctx,
    [
      [cx, cy - 12],
      [cx + 10, cy + 10],
      [cx - 10, cy + 10],
      [cx, cy - 12],
    ],
    '#ffd84d',
    2.5,
  );
  path(
    ctx,
    [
      [cx, 6],
      [cx - 7, 18],
      [cx + 7, 18],
      [cx, 6],
    ],
    null,
    1,
    '#ffd84d',
  );
  text(ctx, 'STBY NAV', 10, 14, 13, '#9fb4bc');
}

/** Display unit: black bezel and an emissive canvas. Redrawn every `every` display ticks. */
function displayUnit(f, M, { x, y, w, h, cw, ch, drawer, name, every = 2, phase = 0, action = null, bezel = 0.024 }) {
  box(f.s, w + bezel, h + bezel * 1.25, 0.022, x, y, 0.011, M.bezel);
  const t = canvas(cw, ch);
  t.texture.anisotropy = 16;
  const mat = new THREE.MeshBasicMaterial({ map: t.texture, toneMapped: false });
  // The upper bezel shades the glass. Keep the reflection in the existing
  // display draw so the glass never interferes with pointer picking.
  const displayLight = { value: 0 };
  mat.customProgramCacheKey = () => 'flight-display-glass';
  mat.onBeforeCompile = (shader) => {
    shader.uniforms.displayLight = displayLight;
    shader.vertexShader = 'varying vec3 panelEye;\n' + shader.vertexShader.replace(
      '#include <project_vertex>',
      '#include <project_vertex>\n panelEye = transpose(mat3(modelViewMatrix)) * (-mvPosition.xyz);',
    );
    shader.fragmentShader = 'varying vec3 panelEye; uniform float displayLight;\n' + shader.fragmentShader.replace(
      '#include <map_fragment>',
      `#include <map_fragment>
       vec2 border = min(vMapUv,1.-vMapUv);
       float inset = smoothstep(0.,.032,min(border.x,border.y));
       vec3 look = normalize(panelEye);
       float grazing = pow(1.-clamp(look.z,0.,1.),3.);
       float skyBand = smoothstep(.62,1.08,vMapUv.y-look.y*.45);
       diffuseColor.rgb *= mix(.84,1.,inset);
       diffuseColor.rgb += vec3(.66,.81,1.)*displayLight*inset*skyBand*(.008+.035*grazing);`,
    );
  };
  const mesh = flatPlane(f.d, w, h, x, y, 0.0235, mat);
  mesh.name = name;
  if (action) mesh.userData.action = action;
  let blank = false;
  return {
    t,
    mesh,
    displayLight,
    every,
    phase,
    draw: (s) => {
      const powered = displayPower(s);
      if (!powered && blank) return;
      drawer(t, s);
      blank = !powered;
      t.texture.needsUpdate = true;
    },
  };
}

function buildCockpit(jet) {
  // The Cessna deck is fitted directly to the downloaded airframe.
  if (!jet) return { cockpit: new THREE.Group(), controls: [], instruments: [], handles: [] };
  const c = cockpitA380(),
    soft = deckLight();
  c.cockpit.traverse((o) => o.isMesh && soft.apply(o.material));
  soft.load().catch((e) => console.warn(e.message));
  c.dispose = soft.dispose;
  const sky = new THREE.HemisphereLight(0xdceeff, 0x8a989c, 2.3);
  c.cockpit.add(sky);
  const illumination = new THREE.DirectionalLight(0xe6f0ff, 1.5);
  illumination.position.set(0.4, 0.9, 0.7);
  c.cockpit.add(illumination, illumination.target);
  const { shadow } = illumination;
  illumination.target.position.set(0.55, -0.3, -0.1);
  shadow.mapSize.set(2048, 2048);
  Object.assign(shadow.camera, { left: -1.9, right: 1.9, top: 1.9, bottom: -1.9, near: 0.5, far: 6 });
  shadow.camera.updateProjectionMatrix();
  shadow.bias = -0.0006;
  shadow.normalBias = 0.007;
  shadow.radius = 2;
  shadow.autoUpdate = false;
  const drawn = new THREE.Vector3();
  // 1 is daylight; at night the crew work by dim floodlights. `sun` points at the
  // sun in deck axes and `beam` says how much of it comes through the cloud.
  c.brightness = (v, sun, beam = 0) => {
    c.cockpit.userData.daylight = v;
    const day = clamp((v - 0.12) / 0.7, 0, 1);
    soft.uniforms.uDeckMix.value.set(day, (c.cockpit.userData.screens ?? 1) * (1 - 0.6 * day) * 0.5, sun ? beam : 0, soft.uniforms.uDeckMix.value.w);
    for (const instrument of c.instruments) {
      if (instrument.displayLight) instrument.displayLight.value = v * (.45 + .55 * beam);
    }
    if (!sun) {
      sky.intensity = 2.3 * v;
      illumination.intensity = 1.5 * v;
      return;
    }
    sky.intensity = (2.3 - 0.9 * beam) * v;
    illumination.intensity = 5.2 * beam;
    illumination.castShadow = beam > 0.02;
    illumination.position.copy(illumination.target.position).addScaledVector(sun, 3);
    if (beam > 0.02 && (c.cockpit.userData.moved || drawn.distanceToSquared(sun) > 4e-6)) {
      c.cockpit.userData.moved = false;
      drawn.copy(sun);
      illumination.shadow.needsUpdate = true;
    }
  };
  return c;
}

/**
 * Both groups use a right-handed metric frame (+X starboard, +Y sky, -Z nose).
 * Render cockpit with a separate camera at its origin. State angles are degrees.
 */
export function createAircraft(type) {
  const jet = type === 'a380';
  const exterior = new THREE.Group();
  exterior.name = `${type} aircraft frame`;
  let flightdeck = buildCockpit(jet);
  const { brightness } = flightdeck;
  let displayTime = 1,
    displayTick = 0,
    blinkTime = 0;
  function update(s, dt) {
    const elapsed = clamp(Number(dt) || 0, 0, 0.25);
    blinkTime = (blinkTime + elapsed) % 1.5;
    const pulse = 0.5 + 0.5 * Math.sin(blinkTime * Math.PI * 4);
    for (const c of flightdeck.controls) {
      const value = c.indicator ? c.indicator(s) : s[c.action];
      const on = Boolean(value);
      const highlight = Boolean(c.action) && c.action === s.guideAction;
      if (c.set) {
        c.set(on, highlight, pulse, s);
        continue;
      }
      c.mat.emissive?.setHex(highlight ? 0xff631e : on ? 0x22794d : 0x000000);
      if (c.mat.emissiveIntensity !== undefined) c.mat.emissiveIntensity = highlight ? 0.8 : on ? 0.6 : 0;
    }
    flightdeck.animate?.(s, elapsed, pulse, blinkTime);
    for (const pivot of flightdeck.handles) pivot.rotation.x = -(Number(s.throttle) || 0) * 0.82 + 0.25;
    if (flightdeck.stick)
      flightdeck.stick.rotation.set(-(Number(s.elevator) || 0) * 0.26, 0, (Number(s.aileron) || 0) * -0.28);
    // Displays redraw on a ~30 Hz tick; each one every `every` ticks, staggered by `phase`.
    displayTime += elapsed;
    if (displayTime >= 1 / 30) {
      displayTime = displayTick === 0 ? 0 : displayTime % (1 / 30);
      for (const instrument of flightdeck.instruments)
        if (displayTick === 0 || (displayTick + (instrument.phase || 0)) % (instrument.every || 2) === 0) instrument.draw(s);
      displayTick++;
    }
  }
  const release = flightdeck.dispose;
  function dispose() {
    release?.();
    const geometries = new Set(),
      materials = new Set(),
      textures = new Set();
    aircraft.imported?.dispose();
    exterior.removeFromParent();
    flightdeck.cockpit.traverse((obj) => {
      if (obj.geometry) geometries.add(obj.geometry);
      for (const m of [obj.material].flat())
        if (m) {
          materials.add(m);
          for (const value of Object.values(m)) if (value?.isTexture) textures.add(value);
        }
      if (obj.isInstancedMesh) obj.dispose();
    });
    flightdeck.cockpit.removeFromParent();
    geometries.forEach((g) => g.dispose());
    textures.forEach((t) => t.dispose());
    materials.forEach((m) => m.dispose());
    if (jet) legendCache.clear();
  }
  update({ gear: 1 }, 0);
  function fit(next) {
    const root = flightdeck.cockpit;
    root.add(next.deck);
    flightdeck = { ...next, cockpit: root };
    displayTick = 0;
    displayTime = 1;
  }
  const aircraft = { exterior, cockpit: flightdeck.cockpit, update, dispose, fit, brightness };
  return aircraft;
}

// Parts and displays the A380 flight deck is built from.
export {
  LIT,
  DU_W,
  DU_H,
  box,
  sphere,
  cylinder,
  rod,
  rounded,
  satin,
  quad,
  slab,
  flatPlane,
  mergeStatic,
  deckFrame,
  deckMaterials,
  legendTexture,
  legendPlane,
  glowCap,
  tagAction,
  airbusPb,
  fcuPb,
  deckKnob,
  toggleSwitch,
  displayUnit,
  displayPower,
  drawPfdDu,
  drawNdDu,
  drawEwd,
  drawSd,
  drawMfd,
  drawOit,
  drawSfd,
  drawSnd,
};
