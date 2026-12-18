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
  const mat = new THREE.MeshBasicMaterial({ map: t.texture });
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

function cockpitJet() {
  const cockpit = new THREE.Group();
  cockpit.name = 'A380 flight deck';
  const controls = [],
    instruments = [];
  const { gray, trim, frame } = panelGeometry(cockpit, true);
  const top = -0.217,
    z = -1.268;
  row(
    cockpit,
    [
      ['battery', 'BAT'],
      ['apu', 'APU'],
      ['hyd', 'HYD'],
      ['pump', 'PUMPS'],
      ['crossfeed', 'X FEED'],
      ['avionics', 'AVIONICS'],
      ['lights', 'LIGHTS'],
    ],
    top,
    z,
    -1.095,
    -0.028,
    0.052,
    controls,
  );
  row(
    cockpit,
    [
      ['ap', 'AP'],
      ['nav', 'NAV'],
      ['approach', 'APPR'],
      ['altHold', 'ALT'],
      ['hdgHold', 'HDG'],
      ['fms', 'FMS'],
    ],
    top,
    z,
    0.02,
    1.095,
    0.052,
    controls,
  );
  // Separate electronic displays are emissive and remain legible under any lighting.
  const sw = 0.43,
    sh = 0.304;
  for (const [i, name, drawer] of [
    [0, 'Primary flight display', drawPfd],
    [1, 'Navigation display', drawNd],
    [2, 'Electronic centralized aircraft monitor', (t, s) => drawEcam(t, s, true)],
    [3, 'Multifunction display', (t, s) => drawFms(t, s, true)],
  ]) {
    const x = (i - 1.5) * 0.455;
    const instrument = screen(cockpit, x, -0.42, -1.26, sw, sh, drawer, name);
    if (i === 3) instrument.mesh.userData.action = 'fms';
    instruments.push(instrument);
  }
  label(cockpit, 'CAPT', -0.686, -0.594, -1.25, 0.21, 0.026);
  label(cockpit, 'NAVIGATION', -0.228, -0.594, -1.25, 0.31, 0.026);
  label(cockpit, 'ECAM', 0.228, -0.594, -1.25, 0.22, 0.026);
  label(cockpit, 'FMS / MFD', 0.686, -0.594, -1.25, 0.27, 0.026);
  row(
    cockpit,
    [
      ['start1', 'ENG 1', (s) => s.engines?.[0] > 0.15],
      ['start2', 'ENG 2', (s) => s.engines?.[1] > 0.15],
      ['start3', 'ENG 3', (s) => s.engines?.[2] > 0.15],
      ['start4', 'ENG 4', (s) => s.engines?.[3] > 0.15],
      ['fuel', 'FUEL', (s) => s.fuelOn],
      ['start', 'START', (s) => s.engines?.some((v) => v > 0.15)],
    ],
    -0.649,
    z,
    -1.09,
    1.09,
    0.052,
    controls,
  );
  row(
    cockpit,
    [
      ['flapsUp', 'FLAP −'],
      ['flapsDown', 'FLAP +'],
      ['gear', 'GEAR', (s) => s.gear > 0.5],
      ['brake', 'PARK BRK'],
      ['spoiler', 'SPOILER'],
      ['reverse', 'REVERSE'],
      ['trimDown', 'TRIM −'],
      ['trimUp', 'TRIM +'],
    ],
    -0.722,
    z,
    -1.09,
    1.09,
    0.052,
    controls,
  );
  // Four throttle levers and spoiler/flap slots at the lower center pedestal.
  const handles = [];
  box(cockpit, 0.6, 0.13, 0.51, 0, -0.85, -1.05, trim).rotation.x = -0.19;
  for (let i = 0; i < 4; i++) {
    const x = (i - 1.5) * 0.12;
    box(cockpit, 0.031, 0.13, 0.026, x, -0.81, -1.232, basic(0x0b1217));
    const pivot = new THREE.Group();
    pivot.position.set(x, -0.89, -1.14);
    cockpit.add(pivot);
    rod(pivot, v3(0, 0, 0), v3(0, 0.11, 0), 0.014, frame);
    box(pivot, 0.075, 0.033, 0.051, 0, 0.11, 0, gray);
    handles.push(pivot);
  }
  const stick = new THREE.Group();
  stick.position.set(-1.14, -0.59, -1.02);
  cockpit.add(stick);
  sphere(stick, 0.075, 0.043, 0.075, 0, 0, 0, trim, 16);
  rod(stick, v3(0, 0, 0), v3(0.025, 0.1, -0.018), 0.024, gray);
  sphere(stick, 0.033, 0.052, 0.037, 0.025, 0.102, -0.018, trim, 12);
  sphere(stick, 0.012, 0.008, 0.012, 0.025, 0.151, -0.019, satin(0xc65048), 10);
  return { cockpit, controls, instruments, handles, stick };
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
    for (const c of flightdeck.controls) {
      const value = c.indicator ? c.indicator(s) : s[c.action];
      const on = Boolean(value);
      const highlight = c.action === s.guideAction;
      c.mat.emissive?.setHex(highlight ? 0xff631e : on ? 0x22794d : 0x000000);
      if (c.mat.emissiveIntensity !== undefined) c.mat.emissiveIntensity = highlight ? 0.8 : on ? 0.6 : 0;
    }
    for (const pivot of flightdeck.handles) pivot.rotation.x = -(Number(s.throttle) || 0) * 0.82 + 0.25;
    if (flightdeck.throttleKnob)
      flightdeck.throttleKnob.position.z = -1.22 + (1 - (Number(s.throttle) || 0)) * 0.075;
    if (flightdeck.stick)
      flightdeck.stick.rotation.set(-(Number(s.elevator) || 0) * 0.26, 0, (Number(s.aileron) || 0) * -0.28);
    if (flightdeck.yoke) {
      flightdeck.yoke.rotation.z = -(Number(s.aileron) || 0) * 0.65;
      flightdeck.yoke.position.z = -1.08 + (Number(s.elevator) || 0) * 0.055;
    }
    displayTime += elapsed;
    if (displayTime >= 0.065) {
      displayTime = 0;
      for (const instrument of flightdeck.instruments) instrument.draw(s);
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
  }
  update({ gear: 1 }, 0);
  return { exterior: model.exterior, cockpit: flightdeck.cockpit, update, dispose };
}
