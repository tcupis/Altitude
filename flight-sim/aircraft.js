import * as THREE from 'three';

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

function canvas(w, h) {
  const image = document.createElement('canvas');
  image.width = w;
  image.height = h;
  const ctx = image.getContext('2d');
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

function skinTexture(jet) {
  const t = canvas(jet ? 4096 : 2048, jet ? 1024 : 512);
  const { ctx, w, h } = t;
  const grad = ctx.createLinearGradient(0, 0, 0, h);
  grad.addColorStop(0, '#f8faf9');
  grad.addColorStop(0.38, '#f1f5f5');
  grad.addColorStop(0.46, '#c4d0d3');
  grad.addColorStop(0.54, '#c4d0d3');
  grad.addColorStop(0.62, '#f1f5f5');
  grad.addColorStop(1, '#f8faf9');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, w, h);
  if (jet) {
    for (const y of [0.35, 0.65]) {
      ctx.fillStyle = '#103e5f';
      ctx.fillRect(w * 0.05, y * h - 8, w * 0.91, 16);
      ctx.fillStyle = '#37afb6';
      ctx.fillRect(w * 0.05, y * h - 3, w * 0.91, 6);
    }
    ctx.fillStyle = '#647d8a';
    ctx.globalAlpha = 0.2;
    for (let x = w * 0.1; x < w * 0.86; x += 84) ctx.fillRect(x, 0, 2, h);
    ctx.globalAlpha = 1;
    for (const y of [0.222, 0.149, 0.778, 0.851]) {
      let index = 0;
      for (let x = w * 0.11; x < w * 0.785; x += 39, index++) {
        if ([10, 11, 27, 28, 47, 48, 63].includes(index)) continue;
        rounded(ctx, x, y * h - 10, 20, 20, 5, '#304a5c', '#aabdc4', 1.8);
        rounded(ctx, x + 3, y * h - 7, 14, 11, 3, '#203c53');
        ctx.fillStyle = 'rgba(172,216,235,.3)';
        ctx.fillRect(x + 5, y * h - 6, 11, 2);
      }
    }
    for (const y of [0.22, 0.15, 0.78, 0.85]) {
      for (const x of [0.106, 0.23, 0.397, 0.592, 0.772]) {
        rounded(ctx, w * x - 8, h * y - 22, 39, 45, 6, null, '#7e949c', 2.5);
        rounded(ctx, w * x + 5, h * y - 9, 13, 15, 3, '#304a5c');
        ctx.fillStyle = '#b36d47';
        ctx.fillRect(w * x + 19, h * y + 5, 7, 3);
      }
    }
    for (const [y, angle] of [
      [0.285, 0],
      [0.715, Math.PI],
    ]) {
      ctx.save();
      ctx.translate(w * 0.251, h * y);
      ctx.rotate(angle);
      ctx.fillStyle = '#173f59';
      ctx.textAlign = 'center';
      ctx.font = 'bold 66px Arial';
      ctx.fillText('S K Y L I N E', 0, 20);
      ctx.fillStyle = '#427d90';
      ctx.font = '23px Arial';
      ctx.fillText('A I R W A Y S', 0, 44);
      ctx.restore();
    }
    for (const [y, angle] of [
      [0.28, 0],
      [0.72, Math.PI],
    ]) {
      ctx.save();
      ctx.translate(w * 0.835, h * y);
      ctx.rotate(angle);
      ctx.font = 'bold 28px Arial';
      ctx.textAlign = 'center';
      ctx.fillStyle = '#234a61';
      ctx.fillText('G-SKYL', 0, 5);
      ctx.restore();
    }
    // Cockpit glazing wraps around the rounded upper nose.
    for (const flip of [false, true]) {
      ctx.save();
      if (flip) {
        ctx.translate(0, h);
        ctx.scale(1, -1);
      }
      const panes = [
        [
          [69, 23],
          [201, 81],
          [178, 122],
          [87, 91],
        ],
        [
          [205, 82],
          [260, 111],
          [247, 145],
          [184, 123],
        ],
        [
          [264, 112],
          [335, 130],
          [342, 157],
          [252, 146],
        ],
      ];
      for (const points of panes) {
        const glass = ctx.createLinearGradient(150, 75, 210, 147);
        glass.addColorStop(0, '#28506c');
        glass.addColorStop(0.72, '#10283d');
        glass.addColorStop(1, '#264357');
        path(ctx, points, '#7993a2', 3, glass);
      }
      ctx.restore();
    }
  } else {
    for (const y of [0.34, 0.66]) {
      ctx.fillStyle = '#23476d';
      ctx.fillRect(15, h * y - 13, w - 40, 26);
      ctx.fillStyle = '#c38a4d';
      ctx.fillRect(15, h * y + 15, w - 40, 4);
    }
    for (const [y, angle] of [
      [0.23, 0],
      [0.77, Math.PI],
    ]) {
      ctx.save();
      ctx.translate(w * 0.38, h * y);
      ctx.rotate(angle);
      // Door and rear quarter window, with a forward diagonal windshield pillar.
      ctx.fillStyle = '#233e53';
      ctx.strokeStyle = '#92a4ae';
      ctx.lineWidth = 4;
      ctx.beginPath();
      ctx.moveTo(-154, -37);
      ctx.lineTo(2, -37);
      ctx.lineTo(2, 33);
      ctx.lineTo(-190, 33);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      rounded(ctx, 15, -37, 127, 70, 9, '#233e53', '#92a4ae', 4);
      ctx.fillStyle = 'rgba(155,202,218,.23)';
      ctx.fillRect(-148, -32, 140, 11);
      ctx.fillRect(24, -30, 110, 11);
      rounded(ctx, -190, -44, 336, 129, 7, null, '#8c9ea3', 2);
      ctx.fillStyle = '#738690';
      ctx.fillRect(98, 48, 24, 5);
      ctx.restore();
    }
    for (const mirror of [false, true]) {
      ctx.save();
      if (mirror) {
        ctx.translate(0, h);
        ctx.scale(1, -1);
      }
      path(
        ctx,
        [
          [w * 0.225, h * 0.012],
          [w * 0.283, h * 0.012],
          [w * 0.296, h * 0.185],
          [w * 0.244, h * 0.2],
        ],
        '#a4b3b8',
        3,
        '#29475b',
      );
      path(
        ctx,
        [
          [w * 0.234, h * 0.028],
          [w * 0.278, h * 0.028],
          [w * 0.288, h * 0.152],
        ],
        '#557687',
        2,
      );
      ctx.restore();
    }
    for (const [y, angle] of [
      [0.31, 0],
      [0.69, Math.PI],
    ]) {
      ctx.save();
      ctx.translate(w * 0.68, h * y);
      ctx.rotate(angle);
      ctx.fillStyle = '#183c65';
      ctx.textAlign = 'center';
      ctx.font = 'bold 42px Arial';
      ctx.fillText('N172GX', 0, 10);
      ctx.restore();
    }
  }
  t.texture.needsUpdate = true;
  return t.texture;
}

// A lofted fuselage with independently specified horizontal and vertical radii.
function hull(parent, profile, material, exponent = 2) {
  const radial = 48,
    lengthSegments = 120;
  const positions = [],
    uv = [],
    indices = [];
  const z0 = profile[0][0],
    z1 = profile.at(-1)[0];
  let segment = 0;
  for (let i = 0; i <= lengthSegments; i++) {
    const u = i / lengthSegments;
    const z = z0 + (z1 - z0) * u;
    while (segment < profile.length - 2 && z > profile[segment + 1][0]) segment++;
    const a = profile[segment],
      b = profile[segment + 1];
    const t = (z - a[0]) / (b[0] - a[0]);
    const [rx, ry, cy] = [1, 2, 3].map((j) => THREE.MathUtils.lerp(a[j], b[j], t));
    for (let k = 0; k <= radial; k++) {
      const v = k / radial,
        angle = v * Math.PI * 2;
      const s = Math.sin(angle),
        c = Math.cos(angle);
      positions.push(
        rx * Math.sign(s) * Math.abs(s) ** (2 / exponent),
        cy + ry * Math.sign(c) * Math.abs(c) ** (2 / exponent),
        z,
      );
      uv.push(u, v);
      if (i < lengthSegments && k < radial) {
        const p = i * (radial + 1) + k,
          q = p + radial + 1;
        indices.push(p, q, p + 1, p + 1, q, q + 1);
      }
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(indices);
  g.computeVertexNormals();
  const mesh = new THREE.Mesh(g, material);
  parent.add(mesh);
  return mesh;
}

// Each station is [span, height, leading edge, trailing edge, half thickness].
function airfoil(parent, sections, material, side = 1) {
  const corners = [
    [0, 0],
    [0.1, 0.67],
    [0.28, 1],
    [0.54, 0.78],
    [0.8, 0.3],
    [1, 0],
    [0.8, -0.25],
    [0.54, -0.61],
    [0.28, -0.76],
    [0.1, -0.52],
  ];
  const positions = [],
    indices = [];
  for (let i = 0; i < sections.length; i++) {
    const [x, y, lead, trail, half] = sections[i];
    for (const [f, t] of corners) positions.push(x * side, y + t * half, THREE.MathUtils.lerp(lead, trail, f));
  }
  const rings = corners.length;
  for (let i = 0; i < sections.length - 1; i++) {
    for (let k = 0; k < rings; k++) {
      const a = i * rings + k,
        b = i * rings + ((k + 1) % rings),
        c = a + rings,
        d = b + rings;
      if (side > 0) indices.push(a, b, c, b, d, c);
      else indices.push(a, c, b, b, c, d);
    }
  }
  for (let k = 1; k < rings - 1; k++) {
    const last = (sections.length - 1) * rings;
    if (side > 0) indices.push(0, k + 1, k, last, last + k, last + k + 1);
    else indices.push(0, k, k + 1, last, last + k + 1, last + k);
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.setIndex(indices);
  geometry.computeVertexNormals();
  const mesh = new THREE.Mesh(geometry, material);
  parent.add(mesh);
  return mesh;
}

function fin(parent, sections, material) {
  // Airfoil sections lofted along Y instead of X for a vertical stabilizer.
  const mesh = airfoil(parent, sections, material);
  mesh.rotation.z = Math.PI / 2;
  return mesh;
}

function controlSurface(parent, x0, x1, y0, y1, front0, front1, back0, back1, thickness, material, side) {
  const hinge = new THREE.Group();
  const a = v3(side * x0, y0, front0),
    b = v3(side * x1, y1, front1);
  const direction = b.clone().sub(a).normalize();
  const q = new THREE.Quaternion().setFromUnitVectors(v3(1, 0, 0), direction);
  hinge.position.copy(a);
  hinge.quaternion.copy(q);
  parent.add(hinge);
  const movable = new THREE.Group();
  hinge.add(movable);
  const surface = airfoil(
    movable,
    [
      [x0, y0, front0, back0, thickness],
      [x1, y1, front1, back1, thickness * 0.6],
    ],
    material,
    side,
  );
  // Keep all vertices fixed in model coordinates at zero deflection,
  // then rotate the child around its hinge's span axis.
  surface.position.copy(a).negate().applyQuaternion(q.clone().invert());
  surface.quaternion.copy(q.clone().invert());
  return { movable, side };
}

function wheel(parent, x, y, z, radius, width, tire, metal) {
  const tyre = cylinder(parent, radius, radius, width, x, y, z, tire, 20);
  tyre.rotation.z = Math.PI / 2;
  const rim = cylinder(parent, radius * 0.55, radius * 0.55, width * 1.02, x, y, z, metal, 18);
  rim.rotation.z = Math.PI / 2;
  const hub = cylinder(parent, radius * 0.16, radius * 0.16, width * 1.12, x, y, z, tire, 12);
  hub.rotation.z = Math.PI / 2;
}

function light(parent, x, y, z, color, r) {
  const mat = new THREE.MeshStandardMaterial({
    color,
    emissive: color,
    emissiveIntensity: 1.8,
    roughness: 0.3,
  });
  const glass = sphere(parent, r, r * 0.65, r * 1.2, x, y, z, mat, 12);
  return glass;
}

function makeJet() {
  const exterior = new THREE.Group();
  exterior.name = 'A380-800 airframe';
  const white = satin(0xf0f4f5, 0.36, 0.13),
    silver = satin(0xc6d0d6, 0.35, 0.48);
  const steel = satin(0x9aa8b3, 0.29, 0.75),
    dark = satin(0x29333d, 0.62, 0.2);
  const rubber = satin(0x171b22, 0.88, 0.02),
    blue = satin(0x174e72, 0.34, 0.14);
  const cyan = satin(0x359fac, 0.3, 0.18),
    panel = satin(0xdfe5e9, 0.5, 0.2);
  const skin = satin(0xffffff, 0.4, 0.15);
  skin.map = skinTexture(true);
  hull(
    exterior,
    [
      [-36.35, 0.025, 0.04, -0.58],
      [-35.9, 1.28, 1.28, -0.54],
      [-35, 2.04, 2.02, -0.37],
      [-33.5, 2.9, 2.91, -0.14],
      [-31.2, 3.46, 3.72, 0.06],
      [-27.7, 3.61, 4.03, 0],
      [-20, 3.61, 4.06, 0],
      [13, 3.61, 4.06, 0],
      [20.4, 3.27, 3.72, 0.15],
      [25, 2.62, 3.03, 0.6],
      [30.4, 1.5, 1.8, 1.17],
      [34.5, 0.52, 0.74, 1.75],
      [36, 0.04, 0.1, 1.95],
    ],
    skin,
  );
  const flaps = [],
    ailerons = [],
    elevators = [],
    spoilers = [],
    gear = [],
    engines = [],
    lights = [];
  for (const side of [-1, 1]) {
    // Main swept wing box, trailing edge surfaces are separate on their hinges.
    airfoil(
      exterior,
      [
        [3.1, -1.4, -9, 8.4, 1.03],
        [9, -1.28, -5.7, 9.7, 0.74],
        [17, -0.62, -0.4, 12.7, 0.49],
        [27, 0.32, 7.2, 16.1, 0.28],
        [38.7, 1.77, 14.9, 19.8, 0.12],
        [39.7, 1.97, 15.76, 20.2, 0.055],
      ],
      silver,
      side,
    );
    flaps.push(controlSurface(exterior, 4.0, 10.4, -1.37, -1.17, 8.7, 10.15, 15.2, 15.5, 0.28, panel, side));
    flaps.push(controlSurface(exterior, 10.7, 17.2, -1.15, -0.61, 10.2, 12.8, 15.6, 17, 0.24, panel, side));
    flaps.push(controlSurface(exterior, 17.45, 24, -0.6, 0.04, 12.9, 15.1, 17.05, 18.5, 0.17, panel, side));
    ailerons.push(controlSurface(exterior, 24.1, 31.5, 0.04, 0.86, 15.1, 17.5, 18.5, 20.15, 0.13, panel, side));
    ailerons.push(
      controlSurface(exterior, 31.7, 39.65, 0.88, 1.96, 17.6, 20.18, 20.2, 21.35, 0.095, panel, side),
    );
    for (const [x, y, z] of [
      [7, -1.88, 13.4],
      [13, -1.55, 14.7],
      [19, -0.9, 16.2],
      [24.5, -0.28, 17.3],
    ]) {
      sphere(exterior, 0.36, 0.42, 2, x * side, y, z, white);
    }
    for (const [a, b, y, z0, z1] of [
      [7.7, 10, -0.55, 5.5, 6.2],
      [11, 14.5, -0.25, 7.2, 8.0],
      [16.6, 20.4, -0.06, 10.65, 11.8],
      [21.3, 24.7, 0.28, 12.6, 13.9],
    ]) {
      spoilers.push(controlSurface(exterior, a, b, y, y + 0.2, z0, z1, z0 + 1.4, z1 + 1.25, 0.08, panel, side));
    }
    // The A380 has small swept wingtip fences.
    const fence = airfoil(
      exterior,
      [
        [0, 0, 0, 3.3, 0.095],
        [1, 0, 0.65, 2.8, 0.07],
        [1.65, 0, 1.26, 2.28, 0.018],
      ],
      blue,
      side,
    );
    fence.rotation.z = (side * Math.PI) / 2;
    fence.position.set(side * 39.65, 1.94, 16.95);
    lights.push(light(exterior, side * 39.82, 2.08, 16.0, side < 0 ? 0xff2934 : 0x31ef78, 0.21));
    lights.push(light(exterior, side * 39.65, 2.03, 20, 0xf5faff, 0.15));
    // Horizontal stabilizer.
    airfoil(
      exterior,
      [
        [1.15, 1.7, 24.5, 30.9, 0.45],
        [8, 2.16, 28.8, 33.85, 0.22],
        [14.75, 2.74, 33.4, 35.7, 0.07],
      ],
      silver,
      side,
    );
    elevators.push(controlSurface(exterior, 1.9, 14.75, 1.76, 2.74, 30.95, 35.7, 34.4, 37, 0.16, panel, side));
    for (const [x, y, z] of [
      [11.4, -3.0, -6.0],
      [24.0, -1.85, 3.25],
    ]) {
      const pod = new THREE.Group();
      pod.position.set(side * x, y, z);
      exterior.add(pod);
      // Pylon passes through the wingbox, leaving room below for the nacelle.
      box(pod, 0.58, 1.55, 3.55, 0, 1.04, 0.7, white).rotation.x = -0.14;
      const nacelle = new THREE.Group();
      nacelle.position.y = -0.42;
      pod.add(nacelle);
      const rings = [
        [-2.65, 1.52],
        [-2.46, 1.75],
        [-1.95, 1.86],
        [1.15, 1.78],
        [2.24, 1.31],
        [2.76, 0.9],
        [2.84, 0.87],
      ];
      const points = rings.map(([z, r]) => new THREE.Vector2(r, z));
      const body = new THREE.Mesh(new THREE.LatheGeometry(points, 48), white);
      body.rotation.x = Math.PI / 2;
      nacelle.add(body);
      const lip = new THREE.Mesh(new THREE.TorusGeometry(1.56, 0.16, 12, 48), steel);
      lip.position.z = -2.57;
      nacelle.add(lip);
      const intake = new THREE.Mesh(new THREE.CylinderGeometry(1.44, 1.61, 1.14, 48, 1, true), dark);
      intake.position.z = -2.06;
      nacelle.add(intake);
      intake.rotation.x = Math.PI / 2;
      intake.material = dark;
      const fan = new THREE.Group();
      fan.position.z = -2.28;
      nacelle.add(fan);
      const fanMat = satin(0x647681, 0.36, 0.62);
      const shape = new THREE.Shape();
      shape.moveTo(0.19, 0);
      shape.lineTo(0.55, -0.15);
      shape.lineTo(1.36, -0.29);
      shape.lineTo(1.4, -0.09);
      shape.lineTo(0.94, 0.14);
      shape.lineTo(0.24, 0.1);
      shape.closePath();
      const blades = new THREE.InstancedMesh(new THREE.ShapeGeometry(shape), fanMat, 20);
      fanMat.side = THREE.DoubleSide;
      const dummy = new THREE.Object3D();
      for (let i = 0; i < 20; i++) {
        dummy.rotation.z = (i * Math.PI) / 10;
        dummy.updateMatrix();
        blades.setMatrixAt(i, dummy.matrix);
      }
      fan.add(blades);
      sphere(fan, 0.27, 0.27, 0.49, 0, 0, -0.12, steel);
      const stripe = new THREE.Mesh(new THREE.TorusGeometry(1.83, 0.05, 7, 48), blue);
      stripe.position.z = -1.79;
      nacelle.add(stripe);
      const exhaust = cylinder(nacelle, 0.94, 1.15, 0.68, 0, 0, 2.32, steel, 36);
      exhaust.rotation.x = Math.PI / 2;
      const inner = cylinder(nacelle, 0.6, 0.72, 0.76, 0, 0, 2.52, dark, 36);
      inner.rotation.x = Math.PI / 2;
      engines.push({ fan, x: side * x });
    }
  }
  engines.sort((a, b) => a.x - b.x);
  fin(
    exterior,
    [
      [1.2, 0, 22.9, 32.6, 0.65],
      [6.6, 0, 27.6, 34.2, 0.39],
      [12.4, 0, 31.3, 35.2, 0.16],
      [14.6, 0, 33.2, 35.7, 0.055],
    ],
    blue,
  );
  const rudder = new THREE.Group();
  rudder.position.set(0, 2.2, 32.1);
  exterior.add(rudder);
  fin(
    rudder,
    [
      [0, 0, 0, 2.4, 0.22],
      [5.4, 0, 1.8, 3.3, 0.18],
      [10.3, 0, 3.1, 4.25, 0.08],
      [12.4, 0, 3.45, 3.8, 0.045],
    ],
    cyan,
  );
  const tailMarkShape = new THREE.Shape();
  tailMarkShape.moveTo(-1.05, -3.1);
  tailMarkShape.lineTo(0.9, 3);
  tailMarkShape.lineTo(1.15, 3);
  tailMarkShape.lineTo(-0.39, -3.1);
  tailMarkShape.closePath();
  const tailMark = new THREE.Mesh(new THREE.ShapeGeometry(tailMarkShape), basic(0xf2faf9));
  tailMark.rotation.y = Math.PI / 2;
  tailMark.rotation.z = -0.25;
  tailMark.position.set(0.3, 9.2, 33.0);
  exterior.add(tailMark);
  const tailMark2 = tailMark.clone();
  tailMark2.rotation.y = -Math.PI / 2;
  tailMark2.rotation.z = 0.25;
  tailMark2.position.x = -0.3;
  exterior.add(tailMark2);
  // Nose, wing, and body landing gear: a four-bogie main assembly and twin nose wheels.
  const gearPods = [
    [0, -3.48, -24.4, 1, 2, 0.48, 0.43],
    [-4.9, -1.65, 5.95, 2, 2, 0.62, 0.52],
    [4.9, -1.65, 5.95, 2, 2, 0.62, 0.52],
    [-2.45, -3.33, 10.95, 3, 2, 0.64, 0.52],
    [2.45, -3.33, 10.95, 3, 2, 0.64, 0.52],
  ];
  for (const [x, y, z, rows, columns, r, width] of gearPods) {
    const pivot = new THREE.Group();
    pivot.position.set(x, y, z);
    exterior.add(pivot);
    const axleY = -9.5 - y + r;
    const strut = cylinder(pivot, 0.22, 0.3, -axleY - 0.2, 0, (axleY + 0.2) / 2, 0, steel, 16);
    rod(pivot, v3(0, -0.1, -0.5), v3(0, axleY + 1, 0.12), 0.16, dark);
    const legWidth = rows === 1 ? 0.65 : 1.18;
    if (rows > 1) box(pivot, 0.58, 0.45, (rows - 1) * 1.52 + 0.6, 0, axleY + 0.3, 0, steel);
    for (let j = 0; j < rows; j++) {
      const wz = (j - (rows - 1) * 0.5) * r * 2.56;
      rod(pivot, v3(-legWidth * 0.5, axleY, wz), v3(legWidth * 0.5, axleY, wz), 0.15, steel);
      for (let k = 0; k < columns; k++) wheel(pivot, (k - 0.5) * legWidth, axleY, wz, r, width, rubber, steel);
    }
    gear.push({ pivot, sign: x < 0 ? -1 : x > 0 ? 1 : 0 });
  }
  lights.push(light(exterior, 0, 4.1, -9, 0xff3434, 0.21), light(exterior, 0, -4.12, -8, 0xff3434, 0.19));
  return { exterior, flaps, ailerons, elevators, spoilers, gear, engines, lights, rudder };
}

function makeCessna() {
  const exterior = new THREE.Group();
  exterior.name = 'Cessna 172S airframe';
  const white = satin(0xfafbf9, 0.44, 0.08),
    silver = satin(0xbac6cb, 0.33, 0.42);
  const steel = satin(0x82919e, 0.35, 0.72),
    dark = satin(0x333b41, 0.65, 0.04);
  const rubber = satin(0x151a20, 0.85, 0.02),
    blue = satin(0x1b4875, 0.36, 0.15);
  const skin = satin(0xffffff, 0.4, 0.1);
  skin.map = skinTexture(false);
  hull(
    exterior,
    [
      [-4.0, 0.06, 0.07, 0.08],
      [-3.83, 0.53, 0.48, 0.03],
      [-3.3, 0.64, 0.53, 0.01],
      [-2.53, 0.69, 0.61, 0.05],
      [-2.1, 0.73, 0.87, 0.1],
      [-1.55, 0.75, 0.91, 0.12],
      [0.12, 0.72, 0.84, 0.13],
      [0.67, 0.62, 0.64, 0.03],
      [1.75, 0.37, 0.38, 0.06],
      [3.4, 0.17, 0.17, 0.15],
      [4.05, 0.035, 0.035, 0.2],
    ],
    skin,
    2.65,
  );
  const flaps = [],
    ailerons = [],
    elevators = [],
    lights = [];
  for (const side of [-1, 1]) {
    airfoil(
      exterior,
      [
        [0.58, 0.89, -1.84, -0.4, 0.13],
        [3.9, 0.89, -1.74, -0.34, 0.085],
        [5.27, 0.91, -1.55, -0.31, 0.06],
        [5.5, 0.93, -1.44, -0.31, 0.035],
      ],
      white,
      side,
    );
    flaps.push(controlSurface(exterior, 0.61, 2.82, 0.89, 0.89, -0.4, -0.36, 0.35, 0.31, 0.055, silver, side));
    ailerons.push(
      controlSurface(exterior, 2.84, 5.48, 0.9, 0.93, -0.36, -0.31, 0.31, 0.22, 0.035, silver, side),
    );
    rod(exterior, v3(side * 0.58, -0.48, -0.92), v3(side * 3.56, 0.84, -1.14), 0.061, white);
    rod(exterior, v3(side * 2.73, 0.56, -1.09), v3(side * 2.73, 0.85, -1.29), 0.022, silver);
    airfoil(
      exterior,
      [
        [0.12, 0.16, 2.42, 3.14, 0.095],
        [1.32, 0.17, 2.6, 3.37, 0.06],
        [1.72, 0.19, 2.75, 3.42, 0.025],
      ],
      white,
      side,
    );
    elevators.push(
      controlSurface(exterior, 0.2, 1.71, 0.16, 0.19, 3.15, 3.42, 3.82, 3.87, 0.045, silver, side),
    );
    rod(exterior, v3(side * 0.45, -0.44, -0.72), v3(side * 1.12, -1.07, -0.62), 0.067, white);
    wheel(exterior, side * 1.12, -1.1, -0.62, 0.25, 0.19, rubber, steel);
    // Optional aerodynamic fixed-gear fairing.
    sphere(exterior, 0.135, 0.15, 0.33, side * 1.12, -1.0, -0.64, white);
    lights.push(light(exterior, side * 5.49, 0.95, -1.43, side < 0 ? 0xff3039 : 0x30ed73, 0.075));
  }
  fin(
    exterior,
    [
      [0.17, 0, 2.25, 3.71, 0.116],
      [1.05, 0, 2.96, 3.85, 0.085],
      [1.82, 0, 3.38, 3.93, 0.05],
      [2.2, 0, 3.62, 4.02, 0.025],
    ],
    white,
  );
  const rudder = new THREE.Group();
  exterior.add(rudder);
  rudder.position.set(0, 0.3, 3.73);
  fin(
    rudder,
    [
      [0.02, 0, 0, 0.37, 0.04],
      [1.1, 0, 0.14, 0.49, 0.037],
      [1.91, 0, 0.3, 0.44, 0.016],
    ],
    blue,
  );
  rod(exterior, v3(0, -0.29, -3.23), v3(0, -1.11, -3.11), 0.057, steel);
  wheel(exterior, 0, -1.12, -3.1, 0.23, 0.17, rubber, steel);
  sphere(exterior, 0.12, 0.14, 0.28, 0, -1.0, -3.09, white);
  const prop = new THREE.Group();
  prop.position.set(0, 0.04, -3.99);
  exterior.add(prop);
  const bladeShape = new THREE.Shape();
  bladeShape.moveTo(0.07, -0.025);
  bladeShape.bezierCurveTo(0.25, -0.17, 0.67, -0.13, 0.94, -0.09);
  bladeShape.quadraticCurveTo(1, -0.05, 1, 0.025);
  bladeShape.bezierCurveTo(0.72, 0.083, 0.39, 0.15, 0.07, 0.025);
  bladeShape.closePath();
  const bladeMat = satin(0x343b45, 0.32, 0.32);
  bladeMat.side = THREE.DoubleSide;
  for (let i = 0; i < 2; i++) {
    const blade = new THREE.Mesh(new THREE.ShapeGeometry(bladeShape), bladeMat);
    blade.rotation.z = i * Math.PI;
    prop.add(blade);
    const tip = box(prop, 0.1, 0.042, 0.01, 0.92 * (i ? -1 : 1), 0, 0, white);
  }
  sphere(exterior, 0.13, 0.13, 0.27, 0, 0.04, -4.12, steel);
  const blurMat = new THREE.MeshBasicMaterial({
    color: 0xb8d1dc,
    opacity: 0,
    transparent: true,
    side: THREE.DoubleSide,
    depthWrite: false,
  });
  const blur = new THREE.Mesh(new THREE.CircleGeometry(1.0, 60), blurMat);
  blur.position.set(0, 0.04, -4.01);
  exterior.add(blur);
  // Wing-top aerials and steps.
  rod(exterior, v3(0, 1.0, -0.8), v3(0, 1.22, -0.59), 0.016, dark);
  rod(exterior, v3(0, 0.56, 1.38), v3(0, 0.84, 1.52), 0.014, dark);
  lights.push(light(exterior, 0, 2.2, 3.73, 0xff3333, 0.075), light(exterior, 0, 0.25, 4.08, 0xf5ffff, 0.04));
  return {
    exterior,
    flaps,
    ailerons,
    elevators,
    spoilers: [],
    gear: [],
    engines: [],
    prop,
    blur,
    rudder,
    lights,
  };
}
function text(ctx, value, x, y, size = 24, color = '#c7e9e8', align = 'left', weight = '') {
  ctx.fillStyle = color;
  ctx.font = (weight ? weight + ' ' : '') + size + 'px "Arial", sans-serif';
  ctx.textAlign = align;
  ctx.textBaseline = 'middle';
  ctx.fillText(String(value), x, y);
}

function path(ctx, points, stroke, width = 2, fill = null) {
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

function circle(ctx, x, y, r, stroke, width = 2, fill = null) {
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

function attitude(ctx, x, y, w, h, s, round = false) {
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
    const range = rad * clamp(s.toDistance / 20, 0.11, 0.97);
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
  text(ctx, '20 NM', 18, h - 19, 17, '#94acb6');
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
const DECK_C = 0.55,
  DECK_HALF = 1.12,
  DECK_FLOOR = -1.25,
  DECK_CEIL = 0.6,
  DU_W = 512,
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
const deckMaterials = () => ({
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
  floor: lining(0x262c33, 0.97, 0.0),
  pillar: lining(0x4d5963, 0.62, 0.06),
  frame: lining(0x1d2226, 0.55, 0.15),
  rubber: satin(0x0f1011, 0.92, 0.0),
  door: lining(0x74828e, 0.8, 0.04),
  glass: new THREE.MeshPhysicalMaterial({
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
function halo(parent, w, h, x, y, z) {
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

/** Unlit decorative pushbutton (part of the merged structure). */
function decoPb(f, M, x, y, w = 0.026, h = 0.026) {
  box(f.s, w + 0.008, h + 0.008, 0.005, x, y, 0.0025, M.bezel);
  box(f.s, w, h, 0.011, x, y, 0.0085, M.plate);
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

// --- Faceplate painting --------------------------------------------------------
function engrave(ctx, value, x, y, size, align = 'center', color = '#e9eef0', weight = 'bold') {
  text(ctx, value, x, y, size, color, align, weight);
}
function panelModule(ctx, x, y, w, h, title, s = 1) {
  rounded(ctx, x, y, w, h, 6 * s, '#30363c', '#4b545b', 2 * s);
  if (!title) return;
  ctx.font = 'bold ' + Math.round(17 * s) + 'px Arial';
  const tw = ctx.measureText(title).width;
  const cx = x + w / 2,
    ty = y + 15 * s;
  path(
    ctx,
    [
      [x + 10 * s, ty + 7 * s],
      [x + 10 * s, ty],
      [cx - tw / 2 - 8 * s, ty],
    ],
    '#dfe5e8',
    1.6 * s,
  );
  path(
    ctx,
    [
      [cx + tw / 2 + 8 * s, ty],
      [x + w - 10 * s, ty],
      [x + w - 10 * s, ty + 7 * s],
    ],
    '#dfe5e8',
    1.6 * s,
  );
  engrave(ctx, title, cx, ty, 17 * s);
}
function faceplate(f, w, h, px, py, paint, z = 0.0015, x = 0, y = 0) {
  const t = canvas(px, py);
  paint(t.ctx, px / w, t);
  t.texture.anisotropy = 8;
  const mat = new THREE.MeshStandardMaterial({ map: t.texture, roughness: 0.62, metalness: 0.08 });
  return flatPlane(f.s, w, h, x, y, z, mat);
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
  const alt = feet(s.alt),
    span = 6000,
    lo = Math.max(-1000, Math.floor((alt - span * 0.42) / 500) * 500),
    hi = lo + span;
  const Y = (a) => bottom - ((a - lo) / span) * (bottom - top),
    X = (nm) => x0 + (nm / 20) * (x1 - x0);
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
      [X(20), Y(alt + perNm * 20)],
    ],
    '#3df07a',
    2.5,
  );
  if (s.toWaypoint && s.toDistance < 20) {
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
  for (let nm = 0; nm <= 20; nm += 5) {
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
  t.texture.anisotropy = 8;
  const mat = new THREE.MeshBasicMaterial({ map: t.texture, toneMapped: false });
  const mesh = flatPlane(f.d, w, h, x, y, 0.0235, mat);
  mesh.name = name;
  if (action) mesh.userData.action = action;
  let blank = false;
  return {
    t,
    mesh,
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

// --- Structure -------------------------------------------------------------------
function deckShell(S, M) {
  const c = DECK_C,
    L = c - DECK_HALF,
    R = c + DECK_HALF;
  // Windscreen: 4 forward panes in a shallow V, raked back, slim pillars.
  const px = [L, c - 0.92, c, c + 0.92, R],
    pz = [-0.62, -0.92, -1.06, -0.92, -0.62],
    yb = -0.1,
    yt = 0.3,
    rake = 0.3;
  const B = px.map((x, i) => v3(x, yb, pz[i])),
    T = px.map((x, i) => v3(x, yt, pz[i] + rake));
  for (let i = 0; i < 4; i++) {
    quad(S, B[i], B[i + 1], T[i + 1], T[i], M.glass);
    // Glareshield top up to the pane, and the header above it.
    const F0 = v3(px[i], -0.085, -0.64),
      F1 = v3(px[i + 1], -0.085, -0.64);
    quad(S, F0, F1, B[i + 1], B[i], M.glare);
    quad(S, T[i], T[i + 1], v3(px[i + 1], DECK_CEIL, T[i + 1].z), v3(px[i], DECK_CEIL, T[i].z), M.wall);
    rod(S, B[i], B[i + 1], 0.012, M.frame);
    rod(S, T[i], T[i + 1], 0.016, M.frame);
  }
  for (let i = 0; i < 5; i++) {
    const r = i === 2 ? 0.024 : i % 4 === 0 ? 0.03 : 0.028;
    rod(S, B[i], T[i], r, M.pillar);
  }
  // Side walls with two windows each (forward trapezoid, aft sliding window).
  for (const side of [-1, 1]) {
    const x = side < 0 ? L : R,
      wx = x + side * 0.015;
    const wall = (z0, z1, y0, y1) => slab(S, wx - 0.015, wx + 0.015, y0, y1, z0, z1, M.wall);
    wall(-0.95, 1.0, DECK_FLOOR, yb);
    wall(-0.36, 1.0, yt, DECK_CEIL);
    wall(0.4, 1.0, yb, yt);
    wall(-0.02, 0.05, yb, yt);
    wall(0.05, 0.4, yb, -0.06);
    wall(0.05, 0.4, 0.26, yt);
    const a = v3(x, yb, -0.62),
      b = v3(x, yt, -0.32),
      d = v3(x, yb, -0.02),
      e = v3(x, yt, -0.02);
    quad(S, a, d, e, b, M.glass);
    quad(S, v3(x, -0.06, 0.05), v3(x, -0.06, 0.4), v3(x, 0.26, 0.4), v3(x, 0.26, 0.05), M.glass);
    // Window frames and the sliding-window handle.
    for (const [p, q] of [
      [a, d],
      [b, e],
      [v3(x, -0.06, 0.05), v3(x, -0.06, 0.4)],
      [v3(x, 0.26, 0.05), v3(x, 0.26, 0.4)],
      [v3(x, -0.06, 0.4), v3(x, 0.26, 0.4)],
    ])
      rod(S, p.clone().setX(x - side * 0.005), q.clone().setX(x - side * 0.005), 0.011, M.frame);
    slab(S, x - side * 0.022 - 0.008, x - side * 0.022 + 0.008, 0.02, 0.14, 0.372, 0.388, M.metal);
    // Lining above the windscreen corner and the window sill.
    slab(S, Math.min(x, x - side * 0.09), Math.max(x, x - side * 0.09), yb - 0.04, yb, -0.6, 0.45, M.panel);
  }
  // Floor, ceiling, rear wall with door, and a dark bulkhead behind the panels.
  slab(S, L, R, DECK_FLOOR - 0.02, DECK_FLOOR, -0.98, 1.02, M.floor);
  slab(S, L, R, DECK_CEIL, DECK_CEIL + 0.02, -1.0, 1.02, M.wall);
  slab(S, L, R, DECK_FLOOR, DECK_CEIL, 1.0, 1.03, M.wall);
  slab(S, c - 0.33, c + 0.33, DECK_FLOOR, 0.42, 0.985, 1.0, M.door);
  slab(S, c + 0.2, c + 0.28, -0.2, -0.17, 0.96, 0.985, M.metal);
  slab(S, L, R, DECK_FLOOR, -0.12, -0.99, -0.95, M.frame);
  // Ceiling coves either side of the overhead.
  for (const side of [-1, 1]) {
    const x0 = c + side * 0.46,
      x1 = c + side * DECK_HALF;
    quad(S, v3(x0, 0.5, -0.78), v3(x1, 0.3, -0.36), v3(x1, 0.3, 1.0), v3(x0, 0.5, 1.0), M.wall);
    quad(S, v3(x0, 0.5, -0.78), v3(x0, DECK_CEIL, -0.78), v3(x0, DECK_CEIL, 1.0), v3(x0, 0.5, 1.0), M.wall);
  }
}

function deckSeat(S, M, x) {
  slab(S, x - 0.06, x + 0.06, DECK_FLOOR, -0.86, 0.1, 0.32, M.seatFrame);
  slab(S, x - 0.22, x + 0.22, DECK_FLOOR, DECK_FLOOR + 0.04, -0.15, 0.55, M.metal);
  const pan = box(S, 0.46, 0.11, 0.52, x, -0.8, 0.16, M.seat);
  pan.rotation.x = 0.06;
  box(S, 0.42, 0.04, 0.44, x, -0.735, 0.15, M.seatPad).rotation.x = 0.06;
  const back = box(S, 0.46, 0.78, 0.13, x, -0.34, 0.46, M.seat);
  back.rotation.x = -0.12;
  box(S, 0.4, 0.66, 0.04, x, -0.35, 0.395, M.seatPad).rotation.x = -0.12;
  box(S, 0.3, 0.2, 0.12, x, 0.13, 0.52, M.seat).rotation.x = -0.12;
  for (const side of [-1, 1]) {
    slab(S, x + side * 0.25 - 0.03, x + side * 0.25 + 0.03, -0.58, -0.53, -0.02, 0.44, M.seatPad);
    slab(S, x + side * 0.25 - 0.012, x + side * 0.25 + 0.012, -0.72, -0.58, 0.32, 0.36, M.seatFrame);
  }
}

// --- Panel painting helpers for static faceplates --------------------------------
function paintKccu(ctx, k) {
  ctx.fillStyle = '#25292d';
  ctx.fillRect(0, 0, ctx.canvas.width, ctx.canvas.height);
  const W = ctx.canvas.width;
  const key = (x, y, w, h, label, color = '#3a4047') => {
    rounded(ctx, x, y, w, h, 4, color, '#14171a', 2);
    if (label) text(ctx, label, x + w / 2, y + h / 2, Math.min(16, h * 0.5), '#e8ecee', 'center', 'bold');
  };
  const rows = ['1234567890', 'QWERTYUIOP', 'ASDFGHJKL', 'ZXCVBNM./'];
  rows.forEach((row, r) =>
    row.split('').forEach((ch, i) => key(10 + i * 24 + r * 6, 100 + r * 30, 21, 26, ch)),
  );
  key(30, 222, 160, 26, 'SPACE');
  ['DIR', 'PERF', 'INIT', 'DATA', 'F-PLN', 'NAV', 'FUEL', 'SEC'].forEach((label, i) =>
    key(10 + (i % 4) * 60, 10 + Math.floor(i / 4) * 40, 54, 32, label, '#2f363c'),
  );
  text(ctx, 'KCCU', W / 2, 272, 16, '#9aa7ad', 'center', 'bold');
  rounded(ctx, 60, 300, 136, 120, 18, '#1b1e21', '#3a4047', 3);
}

function cockpitJet() {
  const cockpit = new THREE.Group();
  cockpit.name = 'A380 flight deck';
  const S = new THREE.Group(),
    M = deckMaterials(),
    controls = [],
    instruments = [],
    animators = [];
  const c = DECK_C,
    L = c - DECK_HALF,
    R = c + DECK_HALF;
  deckShell(S, M);
  deckSeat(S, M, 0);
  deckSeat(S, M, 2 * c);

  // ---- Glareshield: body, FCU (centre), EFIS control panels and master lights.
  slab(S, L, R, -0.163, -0.085, -0.7, -0.64, M.glare);
  slab(S, L, R, -0.163, -0.11, -0.8, -0.7, M.glare);
  const GS = deckFrame(S, cockpit, c, -0.124, -0.6395);
  const fcuW = 0.8,
    fcuH = 0.074;
  faceplate(
    { s: GS.s },
    fcuW,
    fcuH,
    1280,
    125,
    (ctx, k) => {
      ctx.fillStyle = '#2a2f34';
      ctx.fillRect(0, 0, 1280, 125);
      const X = (x) => (x / fcuW + 0.5) * 1280,
        Y = (y) => (0.5 - y / fcuH) * 125;
      for (const [x, label] of [
        [-0.33, 'SPD  MACH'],
        [-0.17, 'HDG  TRK'],
        [0.15, 'ALT'],
        [0.345, 'V/S  FPA'],
      ])
        engrave(ctx, label, X(x), Y(-0.03), 13);
      engrave(ctx, 'LOC', X(-0.07), Y(0.003), 13);
      engrave(ctx, 'APPR', X(0.255), Y(0.003), 13);
      engrave(ctx, 'EXPED', X(0.255), Y(0.03), 12, 'center', '#aeb8bd');
      engrave(ctx, 'METRIC ALT', X(0.06), Y(0.034), 11, 'center', '#aeb8bd');
      path(
        ctx,
        [
          [X(-0.105), 8],
          [X(-0.105), 117],
        ],
        '#4b545b',
        2,
      );
      path(
        ctx,
        [
          [X(0.1), 8],
          [X(0.1), 117],
        ],
        '#4b545b',
        2,
      );
    },
    0.0008,
  );
  slab(GS.s, -fcuW / 2 - 0.006, fcuW / 2 + 0.006, -fcuH / 2 - 0.004, fcuH / 2 + 0.004, -0.004, 0.0005, M.bezel);
  // FCU LCD windows share one small canvas with four cells.
  const lcd = canvas(768, 64);
  const lcdMat = new THREE.MeshBasicMaterial({ map: lcd.texture, toneMapped: false });
  const lcdX = [-0.33, -0.17, 0.15, 0.345];
  lcdX.forEach((x, i) => {
    const g = new THREE.PlaneGeometry(0.075, 0.025);
    const uv = g.attributes.uv;
    for (let j = 0; j < uv.count; j++) uv.setX(j, (i + uv.getX(j)) / 4);
    const m = new THREE.Mesh(g, lcdMat);
    m.position.set(x, 0.019, 0.0028);
    GS.d.add(m);
    box(GS.s, 0.081, 0.031, 0.002, x, 0.019, 0.0006, M.bezel);
  });
  let lcdKey = '';
  instruments.push({
    every: 3,
    phase: 1,
    draw: (s) => {
      const powered = displayPower(s);
      const spd = powered ? String(Math.round(s.targetSpeed || 0)).padStart(3, '0') : '';
      const managedLat = s.nav || s.approach;
      const hdg = powered ? (managedLat ? '---' : String(Math.round(s.targetHdg || 0) % 360).padStart(3, '0')) : '';
      const alt = powered ? String(Math.round(s.targetAlt || 0)).padStart(5, '0') : '';
      const fpm = Math.round(((s.vs || 0) * 196.85) / 100) * 100;
      const vs = powered ? (s.ap && !s.altHold && !s.approach ? (fpm >= 0 ? '+' : '-') + String(Math.abs(fpm)).padStart(4, '0') : '-----') : '';
      const key = [spd, hdg, alt, vs, s.autothrottle, managedLat, s.altHold, powered].join('|');
      if (key === lcdKey) return;
      lcdKey = key;
      const ctx = lcd.ctx;
      ctx.fillStyle = '#0a0c0b';
      ctx.fillRect(0, 0, 768, 64);
      if (!powered) {
        lcd.texture.needsUpdate = true;
        return;
      }
      const amber = '#ffcf8a';
      const cell = (i, label, value, dot) => {
        const x = i * 192;
        text(ctx, label, x + 10, 14, 14, amber, 'left', 'bold');
        text(ctx, value, x + 182, 38, 40, amber, 'right', 'bold');
        if (dot) circle(ctx, x + 22, 44, 7, null, 1, amber);
      };
      cell(0, 'SPD', spd, s.autothrottle);
      cell(1, 'HDG', hdg, managedLat);
      cell(2, 'ALT  LVL/CH', alt, s.altHold);
      cell(3, 'V/S', vs, false);
      lcd.texture.needsUpdate = true;
    },
  });
  deckKnob(GS, M, controls, { name: 'SPD knob', x: -0.33, y: -0.008, r: 0.013 });
  deckKnob(GS, M, controls, {
    action: 'hdgHold',
    name: 'HDG knob (heading hold)',
    x: -0.17,
    y: -0.008,
    r: 0.013,
    ringLight: true,
  });
  deckKnob(GS, M, controls, {
    action: 'altHold',
    name: 'ALT knob (altitude hold)',
    x: 0.15,
    y: -0.008,
    r: 0.013,
    ringLight: true,
  });
  deckKnob(GS, M, controls, { name: 'V/S knob', x: 0.345, y: -0.008, r: 0.013 });
  fcuPb(GS, M, controls, { action: 'nav', name: 'LOC / NAV', x: -0.07, y: -0.019, label: 'LOC' });
  fcuPb(GS, M, controls, { action: 'ap', name: 'AP 1', x: -0.025, y: 0.016, label: 'AP1' });
  fcuPb(GS, M, controls, { action: 'ap', name: 'AP 2', x: 0.025, y: 0.016, label: 'AP2' });
  fcuPb(GS, M, controls, { action: 'autothrottle', name: 'A/THR', x: 0.0, y: -0.019, label: 'A/THR' });
  fcuPb(GS, M, controls, { action: 'approach', name: 'APPR', x: 0.255, y: -0.019, label: 'APPR' });
  decoPb(GS, M, 0.255, 0.016, 0.03, 0.014);
  decoPb(GS, M, 0.06, 0.016, 0.022, 0.012);
  // EFIS control panels at each end, ahead of each pilot.
  for (const side of [-1, 1]) {
    const ex = side * 0.74;
    const EF = deckFrame(S, cockpit, c + ex, -0.124, -0.6395);
    faceplate(EF, 0.32, 0.074, 512, 125, (ctx) => {
      ctx.fillStyle = '#2a2f34';
      ctx.fillRect(0, 0, 512, 125);
      engrave(ctx, 'QNH', 70, 16, 14);
      rounded(ctx, 30, 26, 84, 28, 3, '#0a0c0b', '#111', 1);
      text(ctx, '1013', 108, 41, 22, '#ffcf8a', 'right', 'bold');
      engrave(ctx, 'STD', 72, 113, 12);
      engrave(ctx, 'FD', 128, 46, 12, 'right');
      engrave(ctx, 'LS', 128, 90, 12, 'right');
      engrave(ctx, 'ND MODE', 285, 16, 13);
      engrave(ctx, 'ROSE  ARC  PLAN', 285, 113, 11, 'center', '#aeb8bd');
      engrave(ctx, 'RANGE NM', 410, 16, 13);
      engrave(ctx, '10  20  40  80', 410, 113, 11, 'center', '#aeb8bd');
      path(
        ctx,
        [
          [215, 8],
          [215, 117],
        ],
        '#4b545b',
        2,
      );
    });
    slab(EF.s, -0.166, 0.166, -0.039, 0.039, -0.004, 0.0005, M.bezel);
    deckKnob(EF, M, controls, { x: -0.115, y: -0.012, r: 0.013 });
    decoPb(EF, M, -0.055, 0.01, 0.022, 0.012);
    decoPb(EF, M, -0.055, -0.016, 0.022, 0.012);
    deckKnob(EF, M, controls, { x: 0.018, y: 0.0, r: 0.014 });
    deckKnob(EF, M, controls, { x: 0.098, y: 0.0, r: 0.014 });
    // MASTER WARN / MASTER CAUT, outboard of each EFIS panel.
    const wx = c + side * 0.97;
    const warn = new THREE.MeshBasicMaterial({ map: legendTexture('MASTER\nWARN', 1.3, 'bold', true), toneMapped: false, color: LIT.dim.clone() });
    const caut = new THREE.MeshBasicMaterial({ map: legendTexture('MASTER\nCAUT', 1.3, 'bold', true), toneMapped: false, color: LIT.dim.clone() });
    slab(S, wx - 0.045, wx + 0.045, -0.158, -0.09, -0.646, -0.638, M.bezel);
    flatPlane(cockpit, 0.036, 0.028, wx - 0.021, -0.124, -0.6372, warn);
    flatPlane(cockpit, 0.036, 0.028, wx + 0.021, -0.124, -0.6372, caut);
    animators.push((s, pulse, blink) => {
      const w = Boolean(s.warning || s.stall || s.overspeed),
        f = Object.values(s.failures || {}).some(Boolean);
      warn.color.copy(w && blink < 0.75 ? LIT.red : LIT.dim);
      caut.color.copy(f && !w ? LIT.amber : LIT.dim);
    });
  }

  // ---- Main instrument panel: PFD, ND | SFD | EWD | SND | ND, PFD.
  const MIP = deckFrame(S, cockpit, c, -0.34, -0.76, -0.16);
  slab(MIP.s, -DECK_HALF, DECK_HALF, -0.13, 0.165, -0.06, 0, M.panel);
  slab(MIP.s, -DECK_HALF, DECK_HALF, 0.155, 0.17, -0.06, 0.012, M.frame);
  const du = { w: 0.165, h: 0.217, cw: DU_W, ch: DU_H };
  const upper = [
    [-0.665, 'Captain PFD', drawPfdDu, 2, 0],
    [-0.47, 'Captain ND', drawNdDu, 3, 1],
    [0, 'Engine and warning display', drawEwd, 3, 2],
    [0.47, 'First officer ND', drawNdDu, 3, 0],
    [0.665, 'First officer PFD', drawPfdDu, 2, 1],
  ];
  for (const [x, name, drawer, every, phase] of upper)
    instruments.push(displayUnit(MIP, M, { ...du, x, y: 0.012, drawer, name, every, phase }));
  instruments.push(displayUnit(MIP, M, { x: -0.235, y: 0.04, w: 0.085, h: 0.085, cw: 256, ch: 256, drawer: drawSfd, name: 'Standby flight display', every: 4, phase: 3 }));
  instruments.push(displayUnit(MIP, M, { x: 0.235, y: 0.04, w: 0.085, h: 0.085, cw: 256, ch: 256, drawer: drawSnd, name: 'Standby navigation display', every: 6, phase: 2 }));
  // Small panel details: DU brightness knobs, loudspeaker grilles.
  for (const x of [-0.765, -0.565, 0.565, 0.765, -0.1, 0.1]) deckKnob(MIP, M, controls, { x, y: -0.105, r: 0.008, depth: 0.01 });
  for (const x of [-0.95, 0.95]) {
    slab(MIP.s, x - 0.07, x + 0.07, -0.05, 0.08, 0, 0.004, M.plate);
    for (let i = 0; i < 6; i++) slab(MIP.s, x - 0.055, x + 0.055, -0.035 + i * 0.019, -0.03 + i * 0.019, 0.004, 0.006, M.bezel);
  }

  // ---- Lower centre panel: MFD 1 | SD | MFD 2, gear lever, autobrake.
  const LCP = deckFrame(S, cockpit, c, -0.58, -0.71, -0.55);
  slab(LCP.s, -0.4, 0.4, -0.125, 0.122, -0.06, 0, M.panel);
  instruments.push(displayUnit(LCP, M, { ...du, x: -0.2, y: -0.004, drawer: drawMfd, name: 'Captain MFD', every: 6, phase: 4, action: 'fms' }));
  instruments.push(displayUnit(LCP, M, { ...du, x: 0, y: -0.004, drawer: drawSd, name: 'System display', every: 5, phase: 3, action: 'systems' }));
  instruments.push(displayUnit(LCP, M, { ...du, x: 0.2, y: -0.004, drawer: drawMfd, name: 'First officer MFD', every: 6, phase: 1, action: 'fms' }));
  // Landing gear lever with wheel knob and three gear lights.
  slab(LCP.s, 0.315, 0.385, -0.11, 0.07, 0, 0.003, M.plate);
  slab(LCP.s, 0.343, 0.357, -0.085, 0.045, 0.003, 0.004, M.bezel);
  const gearLights = new THREE.MeshBasicMaterial({ map: legendTexture('▼ ▼ ▼', 2.4), transparent: true, depthWrite: false, toneMapped: false, color: LIT.dim.clone() });
  flatPlane(LCP.d, 0.06, 0.022, 0.35, 0.098, 0.004, gearLights);
  slab(LCP.s, 0.315, 0.385, 0.084, 0.112, 0, 0.003, M.bezel);
  const gearPivot = new THREE.Group();
  gearPivot.position.set(0.35, -0.02, 0.004);
  LCP.d.add(gearPivot);
  const gearMat = satin(0xdfe3e2, 0.4, 0.1);
  const gearArm = box(gearPivot, 0.008, 0.008, 0.05, 0, 0, 0.025, M.metal);
  const gearKnob = cylinder(gearPivot, 0.017, 0.017, 0.012, 0, 0, 0.055, gearMat, 22);
  gearKnob.rotation.x = Math.PI / 2;
  const gearHit = box(gearPivot, 0.05, 0.05, 0.07, 0, 0, 0.035, M.pick);
  tagAction('gear', 'LDG GEAR lever', gearArm, gearKnob, gearHit);
  controls.push({
    action: 'gear',
    mat: gearMat,
    cap: gearKnob,
    indicator: (s) => (s.gearTarget ?? s.gear) > 0.5,
    set: (down, highlight, pulse, s) => {
      gearPivot.rotation.x = down ? 0.55 : -0.55;
      gearPivot.position.y = down ? -0.06 : 0.02;
      const g = s.gear ?? 1;
      gearLights.color.copy(g > 0.99 ? LIT.green : g > 0.01 ? LIT.red : LIT.dim);
      glowCap(gearMat, highlight, pulse);
    },
  });
  legendPlane(LCP.s, 'LDG GEAR', 0.35, -0.118, 0.004, 0.06, 0.011, new THREE.Color(0.9, 0.92, 0.92));
  legendPlane(LCP.s, 'UP', 0.375, 0.05, 0.004, 0.016, 0.009, new THREE.Color(0.9, 0.92, 0.92));
  legendPlane(LCP.s, 'DN', 0.375, -0.09, 0.004, 0.016, 0.009, new THREE.Color(0.9, 0.92, 0.92));
  slab(LCP.s, -0.385, -0.315, -0.11, 0.07, 0, 0.003, M.plate);
  legendPlane(LCP.s, 'AUTO BRK', -0.35, 0.05, 0.004, 0.06, 0.011, new THREE.Color(0.9, 0.92, 0.92));
  legendPlane(LCP.s, 'DISARM   MAX', -0.35, -0.04, 0.004, 0.064, 0.009, new THREE.Color(0.75, 0.8, 0.82));
  deckKnob(LCP, M, controls, {
    action: 'autobrake',
    name: 'AUTO BRK selector',
    x: -0.35,
    y: 0.0,
    r: 0.016,
    depth: 0.02,
    angles: [0.7, -0.7],
  });

  // ---- Lower front: knee panels, kick plates, rudder pedals.
  for (const [x0, x1] of [
    [L, c - 0.4],
    [c + 0.4, R],
  ]) {
    slab(S, x0, x1, DECK_FLOOR, -0.47, -0.8, -0.74, M.panel);
    slab(S, x0, x1, DECK_FLOOR, -1.05, -0.74, -0.7, M.console);
  }
  const pedals = [];
  for (const px of [0, 2 * c])
    for (const side of [-1, 1]) {
      const g = new THREE.Group();
      g.position.set(px + side * 0.12, -1.07, -0.64);
      cockpit.add(g);
      box(g, 0.02, 0.16, 0.02, 0, 0.05, -0.03, M.metal);
      box(g, 0.09, 0.17, 0.018, 0, 0.0, 0, M.rubber).rotation.x = -0.45;
      pedals.push({ g, side });
    }

  // ---- Centre pedestal: wide forward section (thrust quadrant, KCCUs), narrower aft section.
  slab(S, c - 0.4, c + 0.4, DECK_FLOOR, -0.69, -0.68, -0.15, M.console);
  slab(S, c - 0.25, c + 0.25, DECK_FLOOR, -0.69, -0.15, 0.75, M.console);
  const PD = deckFrame(S, cockpit, c, -0.6895, 0.035, -Math.PI / 2);
  // Pedestal local frame: +x starboard, +y forward, +z up; y spans [-0.715, 0.715].
  const leverTop = (r, length) => 0.44 - Math.sin(r) * length;
  faceplate(
    PD,
    0.8,
    0.53,
    1024,
    678,
    (ctx) => {
      const X = (x) => (x / 0.8 + 0.5) * 1024,
        Y = (y) => (0.5 - (y - 0.45) / 0.53) * 678;
      ctx.fillStyle = '#23282d';
      ctx.fillRect(0, 0, 1024, 678);
      panelModule(ctx, X(-0.215), Y(0.67), X(0.215) - X(-0.215), Y(0.235) - Y(0.67), 'THRUST LEVERS', 1.2);
      for (const x of [-0.075, -0.025, 0.025, 0.075, -0.17, 0.17])
        rounded(ctx, X(x) - 9, Y(0.6), 18, Y(0.29) - Y(0.6), 8, '#090a0b', '#3a4148', 2);
      for (const [th, value] of [
        [1, 'TOGA'],
        [0.88, 'FLX MCT'],
        [0.7, 'CL'],
        [0, 'IDLE'],
      ]) {
        const y = Y(leverTop(0.25 - th * 0.7, 0.16));
        path(
          ctx,
          [
            [X(-0.1), y],
            [X(0.1), y],
          ],
          '#e9eef0',
          2,
        );
        engrave(ctx, value, X(-0.104), y, 13, 'right');
      }
      engrave(ctx, 'REV', X(-0.104), Y(0.33), 13, 'right', '#ffad1f');
      engrave(ctx, 'SPEED BRK', X(-0.17), Y(0.62), 13);
      engrave(ctx, 'RET', X(-0.186), Y(leverTop(-0.3, 0.13)), 13, 'right');
      engrave(ctx, '1/2', X(-0.186), Y(leverTop(0, 0.13)), 13, 'right');
      engrave(ctx, 'FULL', X(-0.186), Y(leverTop(0.3, 0.13)), 13, 'right');
      engrave(ctx, 'FLAPS', X(0.17), Y(0.65), 13);
      FLAP_NAMES.forEach((value, i) => engrave(ctx, value, X(0.186), Y(leverTop(-0.3 + i * 0.12, 0.13)), 13, 'left'));
      for (const side of [-1, 1]) rounded(ctx, X(side * 0.315) - 112, Y(0.6), 224, Y(0.25) - Y(0.6), 10, '#1a1d20', '#3a4148', 3);
    },
    0.0008,
    0,
    0.45,
  );
  faceplate(
    PD,
    0.5,
    0.9,
    640,
    1152,
    (ctx) => {
      const X = (x) => (x / 0.5 + 0.5) * 640,
        Y = (y) => (0.5 - (y + 0.265) / 0.9) * 1152;
      ctx.fillStyle = '#23282d';
      ctx.fillRect(0, 0, 640, 1152);
      panelModule(ctx, X(-0.13), Y(0.18), X(0.13) - X(-0.13), Y(-0.085) - Y(0.18), 'ENG', 1.1);
      for (let i = 0; i < 4; i++) {
        const x = -0.075 + i * 0.05;
        engrave(ctx, String(i + 1), X(x), Y(0.168) + 4, 13);
        engrave(ctx, 'ON', X(x + 0.019), Y(0.11), 10, 'center', '#aeb8bd');
        engrave(ctx, 'OFF', X(x + 0.019), Y(0.075), 10, 'center', '#aeb8bd');
      }
      engrave(ctx, 'MASTER', X(0), Y(0.043), 12);
      engrave(ctx, 'CRANK', X(-0.07), Y(-0.03), 12);
      engrave(ctx, 'NORM', X(0), Y(0.0), 12);
      engrave(ctx, 'IGN START', X(0.075), Y(-0.03), 12);
      engrave(ctx, 'MODE', X(0), Y(-0.07), 12);
      panelModule(ctx, X(-0.24), Y(0.18), X(-0.145) - X(-0.24), Y(0.0) - Y(0.18), 'TRIM', 0.85);
      engrave(ctx, 'NOSE DN', X(-0.1925), Y(0.143), 11);
      engrave(ctx, 'NOSE UP', X(-0.1925), Y(0.028), 11);
      panelModule(ctx, X(0.145), Y(0.18), X(0.24) - X(0.145), Y(0.0) - Y(0.18), 'PARK BRK', 0.85);
      engrave(ctx, 'OFF', X(0.192), Y(0.135), 11);
      engrave(ctx, 'ON', X(0.225), Y(0.03), 11);
      panelModule(ctx, X(-0.24), Y(-0.095), X(0.24) - X(-0.24), Y(-0.225) - Y(-0.095), 'ECP', 1);
      ['ENG', 'BLEED', 'PRESS', 'EL/AC', 'EL/DC', 'FUEL', 'HYD', 'WHEEL', 'F/CTL', 'DOOR'].forEach((key, i) => {
        const x = X(-0.19 + (i % 5) * 0.095),
          y = Y(-0.14 - Math.floor(i / 5) * 0.045);
        rounded(ctx, x - 26, y - 13, 52, 26, 4, '#3a4047', '#121416', 2);
        text(ctx, key, x, y, 12, '#e8ecee', 'center', 'bold');
      });
      for (const side of [-1, 1]) {
        const x0 = X(side < 0 ? -0.24 : 0.005),
          x1 = X(side < 0 ? -0.005 : 0.24),
          w = x1 - x0;
        panelModule(ctx, x0, Y(-0.24), w, Y(-0.405) - Y(-0.24), side < 0 ? 'RMP 1' : 'RMP 2', 0.9);
        for (const [j, freq] of (side < 0 ? ['118.700', '121.900'] : ['121.500', '123.450']).entries()) {
          const wx = x0 + 10 + j * (w / 2 - 4);
          rounded(ctx, wx, Y(-0.272), w / 2 - 16, 34, 4, '#0a0c0b', '#111', 1);
          text(ctx, freq, wx + w / 2 - 22, Y(-0.272) + 17, 24, '#ffcf8a', 'right', 'bold');
        }
        ['VHF1', 'VHF2', 'VHF3', 'HF', 'NAV'].forEach((key, i) => {
          const x = x0 + 26 + i * ((w - 52) / 4);
          rounded(ctx, x - 22, Y(-0.33) - 13, 44, 26, 4, '#3a4047', '#121416', 2);
          text(ctx, key, x, Y(-0.33), 11, '#e8ecee', 'center', 'bold');
        });
        panelModule(ctx, x0, Y(-0.42), w, Y(-0.565) - Y(-0.42), side < 0 ? 'ACP 1' : 'ACP 2', 0.9);
      }
      panelModule(ctx, X(-0.24), Y(-0.58), X(0.24) - X(-0.24), Y(-0.705) - Y(-0.58), 'SURV', 1);
      rounded(ctx, X(-0.07), Y(-0.615), X(0.07) - X(-0.07), 40, 4, '#0a0c0b', '#111', 1);
      text(ctx, '2000', X(0.06), Y(-0.615) + 20, 30, '#ffcf8a', 'right', 'bold');
    },
    0.0008,
    0,
    -0.265,
  );
  for (const side of [-1, 1]) {
    const x0 = side < 0 ? -0.24 : 0.005;
    deckKnob(PD, M, controls, { x: x0 + 0.19, y: -0.375, r: 0.013, depth: 0.014 });
    for (let i = 0; i < 6; i++) deckKnob(PD, M, controls, { x: x0 + 0.025 + i * 0.037, y: -0.5, r: 0.0065, depth: 0.01 });
  }
  deckKnob(PD, M, controls, { x: 0.16, y: -0.655, r: 0.012, depth: 0.012 });
  // Thrust levers with reverser latches.
  const thrustPivots = [];
  for (let i = 0; i < 4; i++) {
    const x = -0.075 + i * 0.05;
    const pivot = new THREE.Group();
    pivot.position.set(x, 0.44, -0.07);
    PD.d.add(pivot);
    rod(pivot, v3(0, 0, 0), v3(0, 0, 0.16), 0.0075, M.metal);
    const grip = box(pivot, 0.042, 0.03, 0.05, 0, -0.004, 0.17, M.knob);
    grip.name = 'Thrust lever ' + (i + 1);
    const latchMat = satin(0xd9dcdc, 0.35, 0.3);
    const latch = box(pivot, 0.03, 0.012, 0.022, 0, 0.024, 0.15, latchMat);
    latch.rotation.x = 0.5;
    tagAction('reverse', 'REV latch ' + (i + 1), latch);
    controls.push({
      action: 'reverse',
      mat: latchMat,
      cap: latch,
      set: (on, highlight, pulse) => {
        latch.rotation.x = on ? 1.2 : 0.5;
        glowCap(latchMat, highlight, pulse);
      },
    });
    thrustPivots.push(pivot);
  }
  const padControl = (action, name, label, x, y, w, h) => {
    const mat = satin(0x3a4047, 0.5, 0.1);
    const pad = box(PD.d, w, h, 0.008, x, y, 0.004, mat);
    const tag = legendPlane(PD.d, label, x, y, 0.009, w * 0.86, h * 0.7, new THREE.Color(0.92, 0.94, 0.94));
    const ring = halo(PD.d, w + 0.012, h + 0.012, x, y, 0.0012);
    tagAction(action, name, pad, tag);
    controls.push({
      action,
      mat,
      cap: pad,
      indicator: () => false,
      set: (on, highlight, pulse) => {
        glowCap(mat, highlight, pulse);
        ring.visible = highlight;
        ring.material.opacity = 0.25 + 0.55 * pulse;
      },
    });
  };
  // TOGA / IDLE detent tabs act as power shortcuts.
  padControl('full', 'TOGA detent', 'TOGA', 0.124, leverTop(-0.45, 0.16), 0.032, 0.018);
  padControl('idle', 'IDLE detent', 'IDLE', 0.124, leverTop(0.25, 0.16), 0.032, 0.018);
  // Speedbrake (left) and flap (right) levers.
  const lever = (x, action, name, handle) => {
    const pivot = new THREE.Group();
    pivot.position.set(x, 0.44, -0.06);
    PD.d.add(pivot);
    const mat = satin(handle, 0.45, 0.15);
    rod(pivot, v3(0, 0, 0), v3(0, 0, 0.13), 0.0065, M.metal);
    const grip = box(pivot, 0.04, 0.026, 0.02, 0, 0, 0.14, mat);
    const hit = box(pivot, 0.05, 0.05, 0.06, 0, 0, 0.13, M.pick);
    if (action) tagAction(action, name, grip, hit);
    else grip.name = name;
    return { pivot, mat, grip };
  };
  const speedbrake = lever(-0.17, 'spoiler', 'SPEED BRAKE lever', 0x5a6168);
  controls.push({
    action: 'spoiler',
    mat: speedbrake.mat,
    cap: speedbrake.grip,
    set: (on, highlight, pulse) => {
      speedbrake.pivot.rotation.x = on ? 0.3 : -0.3;
      glowCap(speedbrake.mat, highlight, pulse);
    },
  });
  const flap = lever(0.17, null, 'FLAPS lever', 0xe4e6e3);
  animators.push((s) => {
    const list = [0, 8, 15, 20, 30, 40],
      target = s.flapTarget ?? s.flaps ?? 0;
    let idx = 0;
    for (let i = 0; i < list.length; i++) if (Math.abs(list[i] - target) < Math.abs(list[idx] - target)) idx = i;
    flap.pivot.rotation.x = -0.3 + idx * 0.12;
  });
  // Push the pad ahead of the flap lever to retract, the pad behind it to extend.
  padControl('flapsUp', 'FLAPS up one step', 'UP ▲', 0.17, 0.628, 0.036, 0.022);
  padControl('flapsDown', 'FLAPS down one step', 'DN ▼', 0.17, 0.262, 0.036, 0.022);
  // KCCUs: keyboard and cursor control units, both open the flight computer.
  const kccuTex = canvas(256, 448);
  paintKccu(kccuTex.ctx);
  kccuTex.texture.anisotropy = 8;
  const kccuMat = new THREE.MeshStandardMaterial({ map: kccuTex.texture, roughness: 0.6, metalness: 0.05 });
  for (const side of [-1, 1]) {
    const x = side * 0.315;
    const base = box(PD.d, 0.16, 0.3, 0.02, x, 0.44, 0.01, M.console);
    const top = flatPlane(PD.d, 0.155, 0.29, x, 0.44, 0.0205, kccuMat);
    const ball = sphere(PD.d, 0.018, 0.018, 0.012, x, 0.352, 0.022, satin(0x6b7884, 0.2, 0.3), 16);
    const kMat = satin(0x25292d, 0.6, 0.05);
    const rest = box(PD.d, 0.15, 0.04, 0.03, x, 0.27, 0.015, kMat);
    tagAction('fms', side < 0 ? 'Captain KCCU' : 'First officer KCCU', base, top, ball, rest);
    controls.push({ action: 'fms', mat: kMat, cap: rest, indicator: () => false, set: (on, highlight, pulse) => glowCap(kMat, highlight, pulse) });
  }
  // ENG MASTER switches 1-4 with FIRE / FAULT lights.
  for (let i = 0; i < 4; i++) {
    const x = -0.075 + i * 0.05,
      action = 'start' + (i + 1);
    slab(PD.s, x - 0.014, x + 0.014, 0.06, 0.125, 0, 0.006, M.bezel);
    const pivot = new THREE.Group();
    pivot.position.set(x, 0.0925, 0.006);
    PD.d.add(pivot);
    const mat = satin(0xe0e3e2, 0.35, 0.2);
    rod(pivot, v3(0, 0, 0), v3(0, 0, 0.032), 0.004, M.metal);
    const head = box(pivot, 0.022, 0.012, 0.016, 0, 0, 0.038, mat);
    const hit = box(PD.d, 0.036, 0.07, 0.05, x, 0.0925, 0.025, M.pick);
    const lamp = new THREE.MeshBasicMaterial({ map: legendTexture('FIRE\nFAULT', 1.2, 'bold', true), toneMapped: false, color: LIT.dim.clone() });
    flatPlane(PD.d, 0.024, 0.02, x, 0.142, 0.0012, lamp);
    tagAction(action, 'ENG ' + (i + 1) + ' MASTER', head, hit);
    controls.push({
      action,
      mat,
      cap: head,
      indicator: (s) => s.engines?.[i] > 0.15,
      set: (on, highlight, pulse, s) => {
        const set = Boolean(s.engineRunning?.[i] || s.engineStarting?.[i]);
        pivot.rotation.x = set ? -0.5 : 0.5;
        const fire = s.failures?.['engineFire' + (i + 1)],
          fault = s.failures?.['engine' + (i + 1)];
        lamp.color.copy(fire ? LIT.red : fault ? LIT.amber : LIT.dim);
        glowCap(mat, highlight, pulse);
      },
    });
  }
  deckKnob(PD, M, controls, {
    action: 'start',
    name: 'ENG START selector',
    x: 0,
    y: -0.035,
    r: 0.019,
    depth: 0.022,
    indicator: (s) => s.engineStarting?.some(Boolean),
    angles: [0, -0.75],
  });
  // Pitch trim rocker (front half nose down, rear half nose up).
  for (const [action, y, tilt, name] of [
    ['trimDown', 0.1, 0.22, 'PITCH TRIM nose down'],
    ['trimUp', 0.07, -0.22, 'PITCH TRIM nose up'],
  ]) {
    const mat = satin(0x3a4047, 0.45, 0.1);
    const half = box(PD.d, 0.036, 0.03, 0.012, -0.1925, y, 0.008, mat);
    half.rotation.x = tilt;
    const ring = halo(PD.d, 0.048, 0.04, -0.1925, y, 0.0012);
    tagAction(action, name, half);
    controls.push({
      action,
      mat,
      cap: half,
      indicator: () => false,
      set: (on, highlight, pulse) => {
        glowCap(mat, highlight, pulse);
        ring.visible = highlight;
        ring.material.opacity = 0.25 + 0.55 * pulse;
      },
    });
  }
  // Parking brake handle (turns clockwise to ON).
  const parkPivot = new THREE.Group();
  parkPivot.position.set(0.1925, 0.08, 0.004);
  PD.d.add(parkPivot);
  const parkMat = satin(0x1d2023, 0.45, 0.2);
  const parkBase = cylinder(parkPivot, 0.02, 0.022, 0.016, 0, 0, 0.008, M.bezel, 20);
  parkBase.rotation.x = Math.PI / 2;
  const parkHandle = box(parkPivot, 0.018, 0.064, 0.024, 0, 0, 0.026, parkMat);
  const parkHit = box(parkPivot, 0.06, 0.07, 0.05, 0, 0, 0.02, M.pick);
  tagAction('brake', 'PARK BRK handle', parkHandle, parkBase, parkHit);
  controls.push({
    action: 'brake',
    mat: parkMat,
    cap: parkHandle,
    set: (on, highlight, pulse) => {
      parkPivot.rotation.z = on ? -Math.PI / 2 : 0;
      glowCap(parkMat, highlight, pulse);
    },
  });

  // ---- Side consoles: sidesticks, tillers, OITs.
  const sticks = [];
  for (const side of [-1, 1]) {
    const pilotX = side < 0 ? 0 : 2 * c,
      wallX = side < 0 ? L : R,
      inner = pilotX + side * 0.3;
    slab(S, Math.min(wallX, inner), Math.max(wallX, inner), DECK_FLOOR, -0.43, -0.74, 0.55, M.console);
    slab(S, Math.min(wallX, inner), Math.max(wallX, inner), -0.43, -0.425, -0.74, 0.55, M.plate);
    const sx = pilotX + side * 0.42;
    // Armrest and sidestick.
    slab(S, sx - 0.05, sx + 0.05, -0.425, -0.39, -0.12, 0.25, M.seatPad);
    const stick = new THREE.Group();
    stick.position.set(sx, -0.42, -0.25);
    cockpit.add(stick);
    sphere(S, 0.045, 0.012, 0.05, sx, -0.423, -0.25, M.bezel, 18);
    sphere(stick, 0.03, 0.025, 0.032, 0, 0.012, 0, M.rubber, 14);
    const shaft = rod(stick, v3(0, 0, 0), v3(0, 0.07, -0.004), 0.011, M.knob);
    const grip = sphere(stick, 0.021, 0.055, 0.026, 0, 0.11, -0.008, M.knob, 16);
    grip.rotation.x = -0.18;
    sphere(stick, 0.0065, 0.0045, 0.0065, side * -0.012, 0.155, -0.01, satin(0xc23a32, 0.4, 0.1), 10);
    sphere(stick, 0.006, 0.01, 0.006, 0, 0.12, -0.034, M.bezel, 8);
    shaft.name = grip.name = side < 0 ? 'Captain sidestick' : 'First officer sidestick';
    sticks.push(stick);
    // Nosewheel steering tiller.
    const tiller = cylinder(S, 0.035, 0.035, 0.012, sx + side * 0.02, -0.418, -0.52, M.knob, 20);
    tiller.rotation.z = side * 0.25;
    box(S, 0.01, 0.03, 0.01, sx + side * 0.02, -0.395, -0.495, M.knob);
    // Outboard wall: dark lower lining, oxygen mask stowage, document pocket, reading light.
    const wx = wallX - side * 0.004;
    slab(S, Math.min(wx, wx - side * 0.006), Math.max(wx, wx - side * 0.006), -0.425, -0.16, -0.74, 0.5, M.plate);
    slab(S, Math.min(wallX, wallX - side * 0.1), Math.max(wallX, wallX - side * 0.1), -0.425, -0.31, 0.12, 0.34, M.console);
    slab(S, Math.min(wallX, wallX - side * 0.102), Math.max(wallX, wallX - side * 0.102), -0.36, -0.33, 0.14, 0.2, M.chrome);
    legendPlane(cockpit, 'OXY', wallX - side * 0.1025, -0.375, 0.23, 0.05, 0.016, new THREE.Color(0.9, 0.92, 0.92)).rotation.y = side * -Math.PI / 2;
    slab(S, Math.min(wallX, wallX - side * 0.03), Math.max(wallX, wallX - side * 0.03), -0.3, -0.18, -0.05, 0.1, M.frame);
    const lamp = cylinder(S, 0.018, 0.022, 0.03, wallX - side * 0.04, 0.22, 0.12, M.metal, 16);
    lamp.rotation.z = side * 0.9;
    // OIT on the outboard console, angled towards the pilot.
    const OF = deckFrame(S, cockpit, wallX - side * 0.07, -0.335, -0.6, -0.3, -side * 1.0);
    slab(OF.s, -0.098, 0.098, -0.075, 0.075, -0.03, 0, M.bezel);
    instruments.push(displayUnit(OF, M, { x: 0, y: 0, w: 0.17, h: 0.1275, cw: 512, ch: 384, drawer: drawOit, name: side < 0 ? 'Captain OIT' : 'First officer OIT', every: 24, phase: side < 0 ? 5 : 17, action: 'map', bezel: 0.012 }));
  }

  // ---- Overhead panel.
  const OH = deckFrame(S, cockpit, c, 0.445, -0.31, 1.33);
  const ohW = 0.86,
    ohH = 0.92;
  slab(OH.s, -ohW / 2 - 0.02, ohW / 2 + 0.02, -ohH / 2 - 0.02, ohH / 2 + 0.02, -0.09, -0.002, M.panel);
  const OX = (x) => (x / ohW + 0.5) * 1024,
    OY = (y) => (0.5 - y / ohH) * 1096;
  const ohLabels = [];
  const label = (value, x, y, size = 14, color = '#e9eef0') => ohLabels.push([value, x, y, size, color]);
  const modules = [
    [-0.42, -0.15, 0.25, 0.445, 'ADIRS'],
    [-0.42, -0.15, 0.07, 0.235, 'FLT CTL'],
    [-0.42, -0.15, -0.21, 0.055, 'HYD'],
    [-0.42, -0.15, -0.445, -0.225, 'ENG'],
    [-0.135, 0.135, 0.25, 0.445, 'ELEC'],
    [-0.135, 0.135, 0.07, 0.235, 'AIR'],
    [-0.135, 0.135, -0.21, 0.055, 'FUEL'],
    [-0.135, 0.135, -0.445, -0.225, 'APU'],
    [0.15, 0.42, 0.25, 0.445, 'CABIN PRESS'],
    [0.15, 0.42, 0.07, 0.235, 'AVIONICS'],
    [0.15, 0.42, -0.21, 0.055, 'EXT LT'],
    [0.15, 0.42, -0.445, -0.225, 'SIGNS'],
  ];
  const pb = (spec) => {
    airbusPb(OH, M, controls, spec);
    label(spec.title || spec.name, spec.x, spec.y + 0.025, 13);
  };
  const deco = (title, x, y) => {
    decoPb(OH, M, x, y);
    label(title, x, y + 0.025, 12, '#c8d0d4');
  };
  // ELEC
  pb({ action: 'battery', name: 'BAT', x: -0.08, y: 0.31, lower: 'OFF', upper: 'FAULT', upperOn: (s) => s.failures?.electrical });
  pb({ action: 'alternator', name: 'ENG GEN', x: 0.0, y: 0.31, lower: 'OFF', upper: 'FAULT', upperOn: (s) => s.failures?.electrical });
  deco('EXT PWR', 0.08, 0.31);
  deco('ESS BAT', -0.08, 0.37);
  deco('APU GEN', 0.0, 0.37);
  deco('BUS TIE', 0.08, 0.37);
  // AIR
  pb({ action: 'bleed', name: 'ENG BLEED', x: -0.08, y: 0.13, lower: 'OFF', upper: 'FAULT', upperOn: (s) => s.failures?.pressurisation });
  deco('PACK 1', 0.0, 0.13);
  deco('PACK 2', 0.08, 0.13);
  // FUEL
  for (let i = 0; i < 4; i++)
    pb({ action: 'pump', name: 'FEED ' + (i + 1) + ' PUMP', title: 'FEED ' + (i + 1), x: -0.09 + i * 0.06, y: -0.02, lower: 'OFF', upper: 'FAULT', upperOn: (s) => s.failures?.fuel });
  pb({ action: 'crossfeed', name: 'X FEED', x: -0.07, y: -0.09, lower: 'ON', upper: 'OPEN', upperColor: 'green', upperOn: (s) => s.crossfeed });
  pb({ action: 'fuel', name: 'MAIN SUPPLY', x: 0.07, y: -0.09, lower: 'ON', indicator: (s) => s.fuelOn, upper: 'LO PR', upperOn: (s) => s.fuelOn && !s.pump });
  pb({ action: 'transferLeft', name: 'XFR L', x: -0.07, y: -0.16, lower: 'ON' });
  pb({ action: 'transferRight', name: 'XFR R', x: 0.07, y: -0.16, lower: 'ON' });
  label('FUEL SUPPLY', 0.0, -0.09, 11, '#aeb8bd');
  // APU
  pb({ action: 'apu', name: 'APU MASTER SW', title: 'MASTER SW', x: -0.05, y: -0.32, lower: 'ON', upper: 'FAULT', upperOn: (s) => s.failures?.electrical && s.apu });
  const apuStart = airbusPb(OH, M, controls, { name: 'APU START', x: 0.05, y: -0.32, lower: 'ON', upper: 'AVAIL', upperColor: 'green', upperOn: (s) => s.apuRpm > 0.85 });
  label('START', 0.05, -0.295, 13);
  animators.push((s) => apuStart.apply(Boolean(s.apu && s.apuRpm < 0.85), false, 0, s));
  deco('APU BLEED', 0.0, -0.39);
  // HYD
  pb({ action: 'hyd', name: 'ENG PUMPS', x: -0.285, y: -0.03, lower: 'OFF', upper: 'FAULT', upperOn: (s) => s.failures?.hydraulic });
  pb({ action: 'greenPump', name: 'GREEN ELEC PUMP', title: 'G ELEC', x: -0.35, y: -0.12, lower: 'ON', upper: 'FAULT', upperOn: (s) => s.failures?.green });
  pb({ action: 'yellowPump', name: 'YELLOW ELEC PUMP', title: 'Y ELEC', x: -0.22, y: -0.12, lower: 'ON', upper: 'FAULT', upperOn: (s) => s.failures?.yellow });
  // ENG
  pb({ action: 'antiIce', name: 'ENG ANTI ICE', title: 'ANTI ICE', x: -0.35, y: -0.3, lower: 'ON', upper: 'FAULT', upperOn: (s) => s.failures?.icing });
  deco('WING A.ICE', -0.22, -0.3);
  for (let i = 0; i < 4; i++) deco('MAN ' + (i + 1), -0.375 + i * 0.06, -0.39);
  // AVIONICS
  pb({ action: 'avionics', name: 'AVIONICS', title: 'AVIONICS', x: 0.2, y: 0.13, lower: 'ON', upper: 'FAULT', upperOn: (s) => s.failures?.avionics });
  deco('EXTRACT', 0.29, 0.13);
  deco('FANS', 0.375, 0.13);
  // EXT LT toggles
  ['STROBE', 'BEACON', 'NAV', 'LAND'].forEach((title, i) => {
    const x = 0.19 + i * 0.065;
    toggleSwitch(OH, M, controls, { action: 'lights', name: title + ' lights', x, y: -0.07 });
    label(title, x, -0.025, 12);
  });
  // ADIRS / FLT CTL / PRESS / SIGNS decorative content.
  for (let i = 0; i < 3; i++) {
    deckKnob(OH, M, controls, { x: -0.36 + i * 0.075, y: 0.32, r: 0.014, depth: 0.014 });
    label('IR ' + (i + 1), -0.36 + i * 0.075, 0.352, 12);
    label('OFF NAV ATT', -0.36 + i * 0.075, 0.287, 9, '#aeb8bd');
  }
  for (let i = 0; i < 3; i++) {
    deco('PRIM ' + (i + 1), -0.37 + i * 0.055, 0.17);
    deco('SEC ' + (i + 1), -0.37 + i * 0.055, 0.11);
  }
  deckKnob(OH, M, controls, { x: 0.22, y: 0.33, r: 0.016, depth: 0.016 });
  label('LDG ELEV', 0.22, 0.365, 12);
  deco('MODE SEL', 0.31, 0.33);
  deco('DITCHING', 0.38, 0.33);
  for (const [i, title] of ['SEAT BELTS', 'NO SMOKING', 'EMER EXIT LT'].entries()) {
    const x = 0.2 + i * 0.09;
    const nut = cylinder(OH.s, 0.008, 0.008, 0.005, x, -0.33, 0.0025, M.metal, 16);
    nut.rotation.x = Math.PI / 2;
    rod(OH.s, v3(x, -0.33, 0.005), v3(x, -0.318, 0.026), 0.0022, M.chrome);
    label(title, x, -0.295, 11);
  }
  faceplate(OH, ohW, ohH, 1024, 1096, (ctx) => {
    ctx.fillStyle = '#6a7884';
    ctx.fillRect(0, 0, 1024, 1096);
    for (const [x0, x1, y0, y1, title] of modules) panelModule(ctx, OX(x0), OY(y1), OX(x1) - OX(x0), OY(y0) - OY(y1), title, 1.05);
    for (const [value, x, y, size, color] of ohLabels) engrave(ctx, value, OX(x), OY(y), size * 1.2, 'center', color);
  });

  mergeStatic(S, cockpit);
  cockpit.traverse((o) => {
    if (o.material === M.pick) o.visible = false;
  });
  function animate(s, dt, pulse, blink) {
    const throttle = clamp(Number(s.throttle) || 0, 0, 1);
    for (const pivot of thrustPivots) pivot.rotation.x = s.reverse ? 0.55 : 0.25 - throttle * 0.7;
    const pitch = clamp(Number(s.elevator) || 0, -1, 1),
      roll = clamp(Number(s.aileron) || 0, -1, 1);
    for (const stick of sticks) stick.rotation.set(-pitch * 0.26, 0, roll * -0.28);
    const rudder = clamp(Number(s.rudder) || 0, -1, 1);
    for (const { g, side } of pedals) g.position.z = -0.64 + side * rudder * 0.035;
    for (const a of animators) a(s, pulse, blink);
  }
  return { cockpit, controls, instruments, handles: [], animate };
}

function gaugeFace(t, s, key) {
  const { ctx, w, h } = t,
    cx = w / 2,
    cy = h * 0.5,
    r = w * 0.445;
  ctx.fillStyle = '#0d1519';
  ctx.fillRect(0, 0, w, h);
  circle(ctx, cx, cy, r + 8, '#79848a', 7, '#141d22');
  const value =
    key === 'airspeed'
      ? Math.max(0, s.ias || 0)
      : key === 'altimeter'
        ? feet(s.alt)
        : key === 'heading'
          ? heading(s)
          : key === 'vsi'
            ? Math.round((s.vs || 0) * 196.85)
            : key === 'turn'
              ? clamp(s.roll || 0, -40, 40)
              : 0;
  if (key === 'attitude') {
    attitude(ctx, cx - r + 5, cy - r + 5, (r - 5) * 2, (r - 5) * 2, s, true);
    circle(ctx, cx, cy, r - 5, '#10191e', 6);
    for (let i = -60; i <= 60; i += 15) {
      const a = (i - 90) * DEG;
      path(
        ctx,
        [
          [cx + (r - 10) * Math.cos(a), cy + (r - 10) * Math.sin(a)],
          [cx + (r - 21) * Math.cos(a), cy + (r - 21) * Math.sin(a)],
        ],
        '#eee9dc',
        3,
      );
    }
    return;
  }
  if (key === 'turn') {
    text(ctx, 'TURN COORD', cx, 65, 22, '#f6f3ec', 'center', 'bold');
    ctx.save();
    ctx.translate(cx, cy);
    ctx.rotate(-value * DEG);
    path(
      ctx,
      [
        [-121, 0],
        [-39, -2],
        [-15, -8],
        [-5, -53],
        [5, -53],
        [15, -8],
        [39, -2],
        [121, 0],
        [121, 10],
        [37, 12],
        [0, 20],
        [-37, 12],
        [-121, 10],
      ],
      null,
      1,
      '#e7ebe1',
    );
    ctx.restore();
    for (const side of [-1, 1])
      path(
        ctx,
        [
          [cx + side * 126, cy - 22],
          [cx + side * 126, cy + 27],
        ],
        '#f5f4e9',
        5,
      );
    rounded(ctx, cx - 83, cy + 62, 166, 25, 12, '#c0c5bc', '#e7e5da', 2);
    circle(ctx, cx + clamp(s.rudder || 0, -1, 1) * 55, cy + 75, 11, null, 1, '#171d20');
    text(ctx, '2 MIN', cx, cy + 118, 19, '#ecece3', 'center');
    return;
  }
  const labels =
    key === 'airspeed'
      ? { min: 0, max: 200, step: 20, title: 'AIRSPEED', unit: 'KNOTS' }
      : key === 'altimeter'
        ? { min: 0, max: 1000, step: 100, title: 'ALTITUDE', unit: '100 FT' }
        : key === 'heading'
          ? { min: 0, max: 360, step: 30, title: 'HEADING', unit: 'DEG MAG' }
          : { min: -2000, max: 2000, step: 500, title: 'VERT SPEED', unit: 'FT/MIN' };
  const sweep = key === 'altimeter' || key === 'heading' ? 360 : 280;
  const start = key === 'altimeter' || key === 'heading' ? -90 : -230;
  const getAngle = (v) => (start + ((v - labels.min) / (labels.max - labels.min)) * sweep) * DEG;
  if (key === 'airspeed') {
    for (const [a, b, c] of [
      [39, 85, '#f4f4ea'],
      [48, 129, '#53b578'],
      [129, 163, '#d8b944'],
    ]) {
      ctx.beginPath();
      ctx.arc(cx, cy, r - 12, getAngle(a), getAngle(b));
      ctx.strokeStyle = c;
      ctx.lineWidth = 9;
      ctx.stroke();
    }
  }
  for (let i = labels.min; i <= labels.max; i += labels.step / 2) {
    if (sweep === 360 && i === labels.max) continue;
    const angle = getAngle(i),
      major = i % labels.step === 0;
    path(
      ctx,
      [
        [cx + (r - 23) * Math.cos(angle), cy + (r - 23) * Math.sin(angle)],
        [cx + (r - (major ? 41 : 33)) * Math.cos(angle), cy + (r - (major ? 41 : 33)) * Math.sin(angle)],
      ],
      '#ecede4',
      major ? 3 : 1.8,
    );
    if (major) {
      const tick =
        key === 'altimeter'
          ? i / 100
          : key === 'heading'
            ? { 0: 'N', 90: 'E', 180: 'S', 270: 'W' }[i] || i / 10
            : key === 'vsi'
              ? Math.abs(i / 100)
              : i;
      text(
        ctx,
        tick,
        cx + (r - 59) * Math.cos(angle),
        cy + (r - 59) * Math.sin(angle),
        22,
        '#edf0e6',
        'center',
        'bold',
      );
    }
  }
  text(ctx, labels.title, cx, cy - 45, 20, '#ededdf', 'center', 'bold');
  text(ctx, labels.unit, cx, cy + 50, 17, '#c8d4d0', 'center');
  const pointer = key === 'altimeter' ? ((value % 1000) + 1000) % 1000 : clamp(value, labels.min, labels.max);
  const a = getAngle(pointer);
  path(
    ctx,
    [
      [cx - Math.cos(a) * 23, cy - Math.sin(a) * 23],
      [cx + Math.cos(a) * (r - 36), cy + Math.sin(a) * (r - 36)],
    ],
    '#f9f9ed',
    6,
  );
  if (key === 'altimeter') {
    const b = getAngle((((value % 10000) + 10000) % 10000) / 10);
    path(
      ctx,
      [
        [cx - Math.cos(b) * 12, cy - Math.sin(b) * 12],
        [cx + Math.cos(b) * (r - 83), cy + Math.sin(b) * (r - 83)],
      ],
      '#e1e1d5',
      9,
    );
  }
  circle(ctx, cx, cy, 10, '#828d8a', 2, '#2e373b');
  rounded(ctx, cx - 61, cy + 75, 122, 31, 4, '#080c10', '#65737b');
  text(
    ctx,
    key === 'heading' ? headingText(s) : Math.round(value),
    cx,
    cy + 91,
    23,
    '#d6eddb',
    'center',
    'bold',
  );
}

function gauge(parent, x, y, z, r, key) {
  const base = cylinder(parent, r + 0.007, r + 0.007, 0.033, x, y, z - 0.021, satin(0x11181c, 0.7, 0.12), 48);
  base.rotation.x = Math.PI / 2;
  const t = canvas(384, 384);
  const m = new THREE.MeshBasicMaterial({ map: t.texture });
  const mesh = new THREE.Mesh(new THREE.CircleGeometry(r, 64), m);
  mesh.position.set(x, y, z);
  parent.add(mesh);
  return {
    t,
    mesh,
    draw: (s) => {
      gaugeFace(t, s, key);
      t.texture.needsUpdate = true;
    },
  };
}

function cockpitCessna() {
  const cockpit = new THREE.Group();
  cockpit.name = 'C172S flight deck';
  const controls = [],
    instruments = [];
  const { gray, trim, frame } = panelGeometry(cockpit, false);
  for (let rowIndex = 0; rowIndex < 2; rowIndex++) {
    const keys = rowIndex ? ['turn', 'heading', 'vsi'] : ['airspeed', 'attitude', 'altimeter'];
    keys.forEach((key, i) =>
      instruments.push(gauge(cockpit, -0.72 + i * 0.282, -0.3 - rowIndex * 0.251, -1.263, 0.119, key)),
    );
  }
  instruments.push(
    screen(cockpit, 0.52, -0.329, -1.263, 0.508, 0.21, (t, s) => drawFms(t, s, false), 'GPS radio'),
  );
  instruments.push(
    screen(
      cockpit,
      0.52,
      -0.554,
      -1.263,
      0.5,
      0.211,
      (t, s) => drawEcam(t, s, false),
      'Engine monitoring display',
    ),
  );
  button(cockpit, 'fms', 'GPS', 0.92, -0.277, -1.25, 0.17, 0.055, controls);
  button(cockpit, 'nav', 'NAV', 0.92, -0.345, -1.25, 0.17, 0.055, controls);
  button(cockpit, 'ap', 'AP', 0.92, -0.418, -1.25, 0.17, 0.055, controls);
  button(cockpit, 'altHold', 'ALT', 0.92, -0.488, -1.25, 0.17, 0.055, controls);
  button(cockpit, 'hdgHold', 'HDG', 0.92, -0.558, -1.25, 0.17, 0.055, controls);
  button(cockpit, 'approach', 'APPR', 0.92, -0.628, -1.25, 0.17, 0.055, controls);
  row(
    cockpit,
    [
      ['battery', 'MASTER'],
      ['alternator', 'ALT'],
      ['avionics', 'AVIONICS'],
      ['fuel', 'FUEL', (s) => s.fuelOn],
      ['start', 'START', (s) => s.rpm > 0.08],
      ['pump', 'PUMP'],
      ['lights', 'LIGHTS'],
    ],
    -0.696,
    -1.25,
    -1.09,
    1.09,
    0.046,
    controls,
  );
  row(
    cockpit,
    [
      ['flapsUp', 'FLAP −'],
      ['flapsDown', 'FLAP +'],
      ['trimDown', 'TRIM −'],
      ['trimUp', 'TRIM +'],
      ['brake', 'PARK BRK'],
      ['mixture', 'MIXTURE', (s) => Number(s.mixture) > 0],
    ],
    -0.751,
    -1.25,
    -1.09,
    1.09,
    0.046,
    controls,
  );
  // Traditional black throttle and red mixture pull knobs between the instrument stacks.
  const throttleKnob = cylinder(cockpit, 0.035, 0.035, 0.09, 0.09, -0.61, -1.18, trim, 24);
  throttleKnob.rotation.x = Math.PI / 2;
  label(cockpit, 'THROT', 0.09, -0.656, -1.24, 0.118, 0.027);
  const mixKnob = knob(
    cockpit,
    'mixture',
    'MIX',
    0.2,
    -0.61,
    -1.18,
    0.034,
    controls,
    (s) => Number(s.mixture) > 0,
  );
  mixKnob.material.color.setHex(0xb83732);
  label(cockpit, 'C172S', 0.14, -0.325, -1.24, 0.21, 0.036, '#d5dfd9', 35);
  label(cockpit, 'SKYHAWK', 0.14, -0.36, -1.24, 0.21, 0.024, '#a0b3b6', 30);
  const yoke = new THREE.Group();
  yoke.position.set(-1.04, -0.57, -1.08);
  cockpit.add(yoke);
  rod(yoke, v3(0, 0, 0), v3(0, 0, -0.16), 0.022, gray);
  box(yoke, 0.1, 0.055, 0.045, 0, 0, 0, trim);
  for (const side of [-1, 1]) {
    rod(yoke, v3(side * 0.025, -0.01, 0), v3(side * 0.097, -0.06, 0), 0.02, trim);
    rod(yoke, v3(side * 0.097, -0.06, 0), v3(side * 0.12, 0.03, 0.002), 0.023, trim);
    sphere(yoke, 0.029, 0.045, 0.032, side * 0.12, 0.048, 0.002, trim, 12);
  }
  return { cockpit, controls, instruments, handles: [], throttleKnob, yoke };
}

function buildCockpit(jet) {
  const c = jet ? cockpitJet() : cockpitCessna();
  c.cockpit.add(new THREE.HemisphereLight(0xdceeff, 0x8a989c, 2.3));
  const illumination = new THREE.DirectionalLight(0xe6f0ff, 1.5);
  illumination.position.set(0.4, 0.9, 0.7);
  c.cockpit.add(illumination);
  return c;
}

/**
 * Both groups use a right-handed metric frame (+X starboard, +Y sky, -Z nose).
 * Render cockpit with a separate camera at its origin. State angles are degrees.
 */
export function createAircraft(type) {
  const jet = type === 'a380';
  const model = jet ? makeJet() : makeCessna();
  const flightdeck = buildCockpit(jet);
  let displayTime = 1,
    displayTick = 0,
    propAngle = 0,
    engineAngles = [0, 0, 0, 0],
    blinkTime = 0;
  function update(s, dt) {
    const elapsed = clamp(Number(dt) || 0, 0, 0.25);
    for (const f of model.flaps) f.movable.rotation.x = (s.flaps || 0) * DEG * f.side;
    for (const a of model.ailerons) a.movable.rotation.x = clamp(Number(s.aileron) || 0, -1, 1) * -0.29;
    for (const e of model.elevators)
      e.movable.rotation.x = clamp(Number(s.elevator) || 0, -1, 1) * 0.29 * -e.side;
    for (const p of model.spoilers) {
      p.movable.visible = Boolean(s.spoiler);
      p.movable.rotation.x = (s.spoiler ? 1 : 0) * -0.7 * p.side;
    }
    model.rudder.rotation.y = clamp(Number(s.rudder) || 0, -1, 1) * 0.33;
    const gearPosition = clamp(Number(s.gear ?? 1), 0, 1);
    for (const g of model.gear) {
      g.pivot.visible = gearPosition > 0.025;
      g.pivot.rotation.z = g.sign * (1 - gearPosition) * Math.PI * 0.49;
      g.pivot.rotation.x = g.sign === 0 ? (1 - gearPosition) * Math.PI * 0.52 : 0;
      g.pivot.scale.setScalar(0.22 + 0.78 * gearPosition);
    }
    model.engines.forEach(({ fan }, i) => {
      engineAngles[i] = (engineAngles[i] + elapsed * (Number(s.engines?.[i]) || 0) * 105) % (Math.PI * 2);
      fan.rotation.z = engineAngles[i];
    });
    if (model.prop) {
      const rpm = clamp(Number(s.rpm ?? s.engines?.[0] ?? 0), 0, 1.2);
      propAngle = (propAngle + elapsed * rpm * 165) % (Math.PI * 2);
      model.prop.rotation.z = propAngle;
      model.prop.visible = rpm < 0.55;
      model.blur.material.opacity = clamp((rpm - 0.18) * 0.2, 0, 0.14);
      model.blur.visible = rpm > 0.18;
    }
    blinkTime = (blinkTime + elapsed) % 1.5;
    model.lights.forEach((l, i) => {
      const on = Boolean(s.lights);
      l.material.emissiveIntensity = on
        ? i >= model.lights.length - 2
          ? 1.6 + 2.4 * (blinkTime < 0.18)
          : 2.1
        : 0;
    });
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
    if (flightdeck.throttleKnob)
      flightdeck.throttleKnob.position.z = -1.22 + (1 - (Number(s.throttle) || 0)) * 0.075;
    if (flightdeck.stick)
      flightdeck.stick.rotation.set(-(Number(s.elevator) || 0) * 0.26, 0, (Number(s.aileron) || 0) * -0.28);
    if (flightdeck.yoke) {
      flightdeck.yoke.rotation.z = -(Number(s.aileron) || 0) * 0.65;
      flightdeck.yoke.position.z = -1.08 + (Number(s.elevator) || 0) * 0.055;
    }
    // Displays redraw on a ~30 Hz tick; each one every `every` ticks, staggered by `phase`.
    displayTime += elapsed;
    if (displayTime >= 1 / 30) {
      displayTime = displayTick === 0 ? 0 : displayTime % (1 / 30);
      for (const instrument of flightdeck.instruments)
        if (displayTick === 0 || (displayTick + (instrument.phase || 0)) % (instrument.every || 2) === 0) instrument.draw(s);
      displayTick++;
    }
  }
  function dispose() {
    const geometries = new Set(),
      materials = new Set(),
      textures = new Set();
    for (const group of [model.exterior, flightdeck.cockpit]) {
      group.traverse((obj) => {
        if (obj.geometry) geometries.add(obj.geometry);
        for (const m of [obj.material].flat())
          if (m) {
            materials.add(m);
            for (const value of Object.values(m)) if (value?.isTexture) textures.add(value);
          }
        if (obj.isInstancedMesh) obj.dispose();
      });
      group.removeFromParent();
    }
    geometries.forEach((g) => g.dispose());
    textures.forEach((t) => t.dispose());
    materials.forEach((m) => m.dispose());
    if (jet) legendCache.clear();
  }
  update({ gear: 1 }, 0);
  return { exterior: model.exterior, cockpit: flightdeck.cockpit, update, dispose };
}
