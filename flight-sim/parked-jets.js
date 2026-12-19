// Airliners parked at airports: light copies of the A380 model, drawn as instances.
// The twins are the same airframe without outer engines, in the size of smaller
// airliners. Distant aircraft use a much simpler mesh.
import * as T from 'three';
import { GLTFLoader } from './vendor/GLTFLoader.js';
import { MeshoptDecoder } from './vendor/meshopt_decoder.module.js';

// Model and scale [across, up, along] to the size of an A380, A330, A320 and a regional jet.
export const JETS = {
  jumbo: { model: 'jumbo', scale: [1, 1, 1] },
  wide: { model: 'twin', scale: [0.745, 0.7, 0.876] },
  narrow: { model: 'twin', scale: [0.442, 0.49, 0.517] },
  regional: { model: 'twin', scale: [0.334, 0.41, 0.4] },
};
const LIVERY = [0x17386b, 0xb3202a, 0x0f6b62, 0xe07a1c, 0x2b2f7f, 0x6d757c, 0x0a7fb5, 0x5a1f5e, 0x1f6f3a, 0xc9a227];
export const livery = (i) => LIVERY[i % LIVERY.length];
// Beyond this many metres, for a full size aircraft, the simple mesh is used.
const NEAR = 500;

let loading;
const load = () =>
  (loading ??= new GLTFLoader()
    .setMeshoptDecoder(MeshoptDecoder)
    .loadAsync(new URL('./models/a380-parked.glb', import.meta.url).href)
    .then(({ scene }) => {
      const kinds = {};
      scene.traverse((o) => {
        if (!o.isMesh) return;
        const m = o.material;
        m.map.anisotropy = 4;
        m.envMapIntensity = 0.8;
        m.customProgramCacheKey = () => 'parked-jet';
        // Low alpha marks the parts that take the airline's colour.
        m.onBeforeCompile = (shader) => {
          shader.fragmentShader = shader.fragmentShader.replace(
            '#include <color_fragment>',
            `#ifdef USE_COLOR
              diffuseColor.rgb*=mix(vColor.rgb,vec3(1.),clamp((diffuseColor.a-.25)/.75,0.,1.));
            #endif
            diffuseColor.a=1.;`,
          );
        };
        // Compressed coordinates carry their own scale and offset.
        o.updateWorldMatrix(true, false);
        kinds[o.name || o.parent.name] = { geometry: o.geometry, material: m, base: o.matrixWorld.clone() };
      });
      return kinds;
    })
    .catch((error) => {
      loading = null;
      throw error;
    }));

// items: [{ type, matrix, colour }]. The matrix puts an aircraft with its nose to -z,
// its wheels at y = 0 and its middle at the origin.
export class ParkedJets {
  constructor(items, done) {
    this.group = new T.Group();
    this.group.name = 'Parked airliners';
    this.sets = [];
    this.eye = new T.Vector3(Infinity, 0, 0);
    if (!items.length) return;
    load()
      .then((kinds) => {
        if (this.gone) return;
        this.build(items, kinds);
        done?.();
      })
      .catch((error) => console.warn('Parked aircraft unavailable:', error.message));
  }
  build(items, kinds) {
    for (const model of ['jumbo', 'twin']) {
      const own = items.filter((it) => JETS[it.type].model === model);
      if (!own.length) continue;
      const meshes = [model, model + '_far'].map((name) => {
        const m = new T.InstancedMesh(kinds[name].geometry, kinds[name].material, own.length);
        m.setColorAt(0, new T.Color());
        m.castShadow = m.receiveShadow = true;
        m.name = 'Parked ' + name;
        this.group.add(m);
        return m;
      });
      const set = {
        meshes,
        list: own.map((it) => {
          const scale = JETS[it.type].scale,
            at = it.matrix.clone().scale(new T.Vector3(...scale));
          return {
            at: new T.Vector3().setFromMatrixPosition(it.matrix),
            reach: NEAR * scale[2],
            colour: new T.Color(it.colour),
            matrices: [model, model + '_far'].map((name) => at.clone().multiply(kinds[name].base)),
          };
        }),
      };
      // One bound round every aircraft, whichever mesh each is using.
      const box = new T.Box3();
      for (const it of set.list) box.expandByPoint(it.at);
      const bound = box.getBoundingSphere(new T.Sphere());
      bound.radius += 60;
      for (const m of meshes) m.boundingSphere = bound.clone();
      this.sets.push(set);
    }
    this.sort();
  }
  // eye: viewpoint in the group's own frame.
  update(x, y, z) {
    if (Math.abs(x - this.eye.x) + Math.abs(y - this.eye.y) + Math.abs(z - this.eye.z) < 25) return;
    this.eye.set(x, y, z);
    this.sort();
  }
  sort() {
    for (const { meshes, list } of this.sets) {
      const count = [0, 0];
      for (const it of list) {
        // A margin keeps an aircraft from flicking between the two.
        const far = it.at.distanceTo(this.eye) > it.reach * (it.far ? 0.93 : 1) ? 1 : 0;
        it.far = far;
        meshes[far].setMatrixAt(count[far], it.matrices[far]);
        meshes[far].setColorAt(count[far]++, it.colour);
      }
      meshes.forEach((m, i) => {
        m.count = count[i];
        m.visible = count[i] > 0;
        m.instanceMatrix.needsUpdate = m.instanceColor.needsUpdate = true;
      });
    }
  }
  dispose() {
    this.gone = true;
    for (const { meshes } of this.sets) for (const m of meshes) m.dispose();
    this.group.removeFromParent();
  }
}
