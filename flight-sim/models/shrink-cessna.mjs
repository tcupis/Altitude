// Makes c172.glb smaller to download: maps that hold roughness, bumps or upholstery go
// to 1024 px, tiny over-tessellated cabin parts lose triangles that are a fraction of a
// millimetre deep, and precomputed tangents are dropped (the shader derives them).
// Node names, hierarchy and positions stay, because RIGS in models.js finds parts by them.
// Needs @gltf-transform/core, /extensions, /functions, meshoptimizer and sharp.
// See CREDITS.md. Usage: node shrink-cessna.mjs c172-full.glb c172.glb
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { dequantize, meshopt, prune, simplifyPrimitive, weldPrimitive } from '@gltf-transform/functions';
import { MeshoptDecoder, MeshoptEncoder, MeshoptSimplifier } from 'meshoptimizer';
import sharp from 'sharp';

const [, , source, target] = process.argv;
await Promise.all([MeshoptDecoder.ready, MeshoptEncoder.ready, MeshoptSimplifier.ready]);
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ 'meshopt.decoder': MeshoptDecoder, 'meshopt.encoder': MeshoptEncoder });
const doc = await io.read(source),
  root = doc.getRoot();

// The paint and the panel lettering keep their full size.
const sharpMaps = new Set(root.listMaterials().filter((m) => /^(Body_MAT|New_Mat|New_Mat_01)$/.test(m.getName())).map((m) => m.getBaseColorTexture()));
for (const texture of root.listTextures()) {
  if (sharpMaps.has(texture) || texture.getSize()[0] <= 1024) continue;
  const small = await sharp(texture.getImage()).resize(1024, 1024, { kernel: 'lanczos3' }).webp({ quality: 82, effort: 6 }).toBuffer();
  if (small.length < texture.getImage().length) texture.setImage(small);
}

await doc.transform(dequantize());
const SIMPLER = /Interior_(ButtonPlate|Buttons|SeatBelt|Seats|SeatGear|Paddle)/;
const count = () => root.listMeshes().flatMap((m) => m.listPrimitives()).reduce((n, p) => n + p.getIndices().getCount() / 3, 0);
const before = count();
for (const mesh of root.listMeshes())
  for (const prim of mesh.listPrimitives()) {
    prim.setAttribute('TANGENT', null);
    weldPrimitive(prim);
    if (SIMPLER.test(mesh.getName())) simplifyPrimitive(prim, { simplifier: MeshoptSimplifier, ratio: 0, error: 0.0006, lockBorder: false });
  }
// Leaves stay: some are empty nodes that the simulator looks for.
await doc.transform(prune({ keepLeaves: true, keepAttributes: true }), meshopt({ encoder: MeshoptEncoder, level: 'high', quantizePosition: 14 }));
await io.write(target, doc);
console.log(before, '->', count(), 'triangles');
