import * as T from 'three';

// A camera-facing ribbon keeps the channel legible at kilometre ranges. The
// hot core and its blue-violet air glow share one HDR, depth-tested mesh.
const vertexShader = `
attribute vec3 tangent;
attribute vec3 channel;
varying vec2 vChannel;
#include <common>
#include <logdepthbuf_pars_vertex>
void main() {
  vec4 p = modelViewMatrix * vec4(position, 1.0);
  vec3 axis = mat3(modelViewMatrix) * tangent;
  vec3 side = cross(axis, -normalize(p.xyz));
  if (dot(side, side) < 1.e-6) side = cross(axis, vec3(0.0, 1.0, 0.0));
  if (dot(side, side) < 1.e-6) side = cross(axis, vec3(1.0, 0.0, 0.0));
  // Maintain a small angular width so very distant filaments do not alias
  // away. Branches retain a narrower core and less luminance than the trunk.
  float width = max(channel.y, abs(p.z) * .00055 * sqrt(max(.55, channel.y) / 2.0));
  p.xyz += normalize(side) * channel.x * width * 12.0;
  vChannel = channel.xz;
  gl_Position = projectionMatrix * p;
  #include <logdepthbuf_vertex>
}`;

const fragmentShader = `
uniform float intensity;
varying vec2 vChannel;
#include <logdepthbuf_pars_fragment>
void main() {
  float edge = abs(vChannel.x);
  float radius = edge * 12.0;
  // Approximate the pixel-integrated Gaussian for the subpixel hot channel.
  float pixel = fwidth(vChannel.x) * 4.2;
  float variance = 1.0 + 1.6 * pixel * pixel;
  float hot = exp(-1.6 * radius * radius / variance) * inversesqrt(variance);
  float inner = exp(-.19 * radius * radius);
  float halo = exp(-.035 * radius * radius) * (1.0 - smoothstep(.72, 1.0, edge));
  float power = intensity * vChannel.y;
  // Premultiplied linear emission. Only a small amount of sky radiance is
  // replaced by the fringe; its light is added before atmospheric scattering.
  float alpha = min(1.0, power * (hot * .83 + inner * .09 + halo * .035));
  if (alpha < .002) discard;
  vec3 emission = power * (hot * vec3(22.0, 24.0, 29.0)
                        + inner * vec3(1.1, 1.4, 2.8)
                        + halo * vec3(.10, .13, .32));
  #include <logdepthbuf_fragment>
  gl_FragColor = vec4(emission, alpha);
}`;

const MAX_POINTS = 2048;

function randomGenerator(seed) {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) | 0;
    let n = Math.imul(state ^ (state >>> 15), 1 | state);
    n ^= n + Math.imul(n ^ (n >>> 7), 61 | n);
    return ((n ^ (n >>> 14)) >>> 0) / 4294967296;
  };
}

// Midpoint displacement creates large stepped deviations as well as sharp
// fine-scale kinks. Ground channels descend monotonically; cloud channels
// wander both horizontally and vertically instead.
function channelPath(from, to, levels, random, ground) {
  let points = [from, to];
  for (let level = 0; level < levels; ++level) {
    const next = [points[0]];
    for (let i = 1; i < points.length; ++i) {
      const a = points[i - 1], b = points[i];
      const displacement = a.distanceTo(b) * (.19 + random() * .12);
      const angle = random() * Math.PI * 2;
      const middle = a.clone().lerp(b, .5);
      middle.x += Math.cos(angle) * displacement;
      middle.z += Math.sin(angle) * displacement;
      if (!ground) middle.y += (random() - .5) * displacement * .85;
      next.push(middle, b);
    }
    points = next;
  }
  return points;
}

export class Lightning {
  constructor() {
    this.scene = new T.Scene();
    this.scene.name = 'Lightning';
    this.geometry = new T.BufferGeometry();
    for (const name of ['position', 'tangent', 'channel']) {
      this.geometry.setAttribute(name, new T.BufferAttribute(new Float32Array(MAX_POINTS * 6), 3).setUsage(T.DynamicDrawUsage));
    }
    this.geometry.setIndex(new T.BufferAttribute(new Uint16Array(MAX_POINTS * 6), 1).setUsage(T.DynamicDrawUsage));
    this.geometry.setDrawRange(0, 0);
    this.material = new T.ShaderMaterial({
      vertexShader, fragmentShader,
      uniforms: { intensity: { value: 0 } },
      transparent: true, premultipliedAlpha: true, toneMapped: false,
      side: T.DoubleSide, forceSinglePass: true,
      depthWrite: true, depthTest: true,
    });
    this.mesh = new T.Mesh(this.geometry, this.material);
    this.mesh.frustumCulled = false;
    this.mesh.visible = false;
    this.scene.add(this.mesh);
    this.direction = new T.Vector3();
  }

  strike(seed, height, ground) {
    const random = randomGenerator(seed);
    const from = new T.Vector3(0, height, 0);
    const azimuth = random() * Math.PI * 2;
    const reach = height * (.9 + random() * .95);
    const to = ground ? new T.Vector3() : new T.Vector3(
      Math.cos(azimuth) * reach, height * (.93 + random() * .14), Math.sin(azimuth) * reach,
    );
    const trunk = channelPath(from, to, 7, random, ground);
    const width = Math.min(3.4, Math.max(1.45, height * .0006));
    const paths = [{ points: trunk, width, power: 1, taper: ground ? .26 : .96 }];

    // Several forks leave different sections of the trunk. They branch again
    // into shorter filaments, which fade out before reaching the ground.
    const forks = 5 + Math.floor(random() * 4);
    for (let i = 0; i < forks; i++) {
      const at = (.07 + .75 * (i + random()) / forks) * (trunk.length - 1);
      const start = trunk[Math.floor(at)];
      const angle = azimuth + (i % 2 ? -1 : 1) * (.45 + random() * 1.8) + (ground ? i * 1.1 : 0);
      const length = height * (.12 + random() * .36) * (1 - .48 * at / trunk.length);
      const end = new T.Vector3(start.x + Math.cos(angle) * length,
        ground ? Math.max(height * .045, start.y - length * (.55 + random() * .8)) : start.y + (random() - .5) * length * .46,
        start.z + Math.sin(angle) * length);
      const points = channelPath(start, end, 5, random, ground);
      const branchWidth = width * (.34 + random() * .31);
      paths.push({ points, width: branchWidth, power: .48 + random() * .23, taper: .95 });

      const offshoot = points[Math.floor(points.length * (.25 + random() * .42))];
      const twigAngle = angle + (random() - .5) * 2.6;
      const twigLength = length * (.3 + random() * .4);
      const tip = new T.Vector3(offshoot.x + Math.cos(twigAngle) * twigLength,
        ground ? Math.max(height * .025, offshoot.y - twigLength * .9) : offshoot.y + (random() - .5) * twigLength * .8,
        offshoot.z + Math.sin(twigAngle) * twigLength);
      paths.push({ points: channelPath(offshoot, tip, 4, random, ground), width: branchWidth * .42, power: .34, taper: .98 });
    }

    const position = this.geometry.getAttribute('position');
    const tangent = this.geometry.getAttribute('tangent');
    const channel = this.geometry.getAttribute('channel');
    const index = this.geometry.index;
    let vertices = 0, indices = 0;
    for (const path of paths) {
      const { points } = path;
      for (let i = 0; i < points.length; ++i) {
        const p = points[i];
        const t = i / (points.length - 1);
        const direction = this.direction.subVectors(points[Math.min(i + 1, points.length - 1)], points[Math.max(0, i - 1)]).normalize();
        const radius = path.width * (1 - path.taper * t) * (.82 + random() * .36);
        const power = path.power * (1 - path.taper * t * t) * (.9 + random() * .2);
        for (let side = 0; side < 2; ++side) {
          position.setXYZ(vertices + side, p.x, p.y, p.z);
          tangent.setXYZ(vertices + side, direction.x, direction.y, direction.z);
          channel.setXYZ(vertices + side, side ? 1 : -1, radius, power);
        }
        if (i < points.length - 1) {
          index.array.set([vertices, vertices + 1, vertices + 2, vertices + 1, vertices + 3, vertices + 2], indices);
          indices += 6;
        }
        vertices += 2;
      }
    }
    this.geometry.setDrawRange(0, indices);
    for (const attribute of [position, tangent, channel, index]) attribute.needsUpdate = true;
  }

  update(intensity) {
    const value = T.MathUtils.clamp(intensity, 0, 1);
    this.material.uniforms.intensity.value = value;
    this.mesh.visible = value > .002 && this.geometry.drawRange.count > 0;
  }

  dispose() {
    this.geometry.dispose();
    this.material.dispose();
    this.scene.remove(this.mesh);
  }
}
