import * as THREE from 'three';
import { LAYER, VERTEX_DEPTH } from '../depth.js';
import { terrainUniforms } from '../terrain-material.js';
import { FAR_SHADOW } from '../shadows.js';
import { streetDetails } from '../traffic.js';
import { nearTrees } from '../near-trees.js';

// Opaque screen-door coverage retains depth writes and doesn't require sorting
// thousands of transparent faces. Each object carries one stable timing offset.
const DITHER = 'fract(52.982 * fract(dot(gl_FragCoord.xy,vec2(.06711056,.00583715))))';
const COVERAGE = `
  float reachFar = transition.y * (1. - .16 * arrival);
  // Towers (the first to arrive) stay solid almost to the limit.
  coverage = (1. - smoothstep(reachFar * mix(.89,.70,smoothstep(0.,.08,arrival)), reachFar, sceneRange)) * smoothstep(.42*arrival, .42*arrival+.58, transition.x);`;

// Buildings and trees are made of small faces, so logarithmic depth can be set
// per vertex. The fragment shader then leaves depth alone and the GPU can skip
// hidden walls before shading them.
const vertexDepth = (shader) => {
  shader.vertexShader = shader.vertexShader
    .replace('#include <logdepthbuf_pars_vertex>', 'uniform float logDepthBufFC;')
    .replace('#include <logdepthbuf_vertex>', VERTEX_DEPTH);
  shader.fragmentShader = shader.fragmentShader
    .replace('#include <logdepthbuf_pars_fragment>', '')
    .replace('#include <logdepthbuf_fragment>', '');
};

const HASH = `
float cellHash(vec2 p){vec3 q=fract(vec3(p.xyx)*.1031);q+=dot(q,q.yzx+33.33);return fract((q.x+q.y)*q.z);}`;

// Facades: windows from bay and floor coordinates, per style. Detail narrower
// than a pixel fades to the average so towers do not shimmer in the distance.
export function buildingMaterial(transition) {
  const material = new THREE.MeshLambertMaterial();
  material.customProgramCacheKey = () => 'city-facade';
  material.onBeforeCompile = (shader) => {
    vertexDepth(shader);
    Object.assign(shader.uniforms, {
      transition,
      uNight: terrainUniforms.uNight,
      uLight: terrainUniforms.uLight,
      uSnow: terrainUniforms.uSnow,
      uWetness: terrainUniforms.uWetness,
      uMipBias: terrainUniforms.uMipBias,
    });
    shader.vertexShader =
      `attribute float arrival; attribute vec4 tint; attribute vec2 facade;
       uniform vec3 transition; varying float coverage; varying vec2 vFacade; varying vec3 vTint; varying float vUp;
       flat varying float vStyle;\n` +
      shader.vertexShader.replace('#include <project_vertex>', `#include <project_vertex>
        vec3 scenePoint = (modelMatrix * vec4(transformed,1.)).xyz;
        float sceneRange = length(vec3(scenePoint.xz,1.15*(scenePoint.y-transition.z)));
        vFacade = facade*.0625; vTint = pow(tint.rgb,vec3(2.2)); vTint = mix(vec3(dot(vTint,vec3(.3,.59,.11))),vTint,.74); vStyle = floor(tint.a*255.+.5); vUp = normal.y;
        ${COVERAGE}
        // High rises (zero arrival delay) retain solid silhouettes longer.
        float tower=1.-smoothstep(0.,.08,arrival);
        coverage+=tower*coverage*(1.-coverage)*.75;`);
    shader.fragmentShader =
      `uniform float uNight,uLight,uSnow,uWetness,uMipBias; varying float coverage; varying vec2 vFacade; varying vec3 vTint; varying float vUp;
       flat varying float vStyle;\n${HASH}\n` +
      shader.fragmentShader
        .replace('#include <clipping_planes_fragment>', `#include <clipping_planes_fragment>
          if(coverage < .999 && coverage <= ${DITHER}) discard;`)
        .replace('#include <color_fragment>', `#include <color_fragment>
          vec3 wall = vTint;
          vec3 glow = vec3(0.);
          float glaze = 0.;
          vec2 cell = floor(vFacade), bay = fract(vFacade);
          vec2 px = max(fwidth(vFacade)*exp2(uMipBias),vec2(.0001));
          if(vStyle > .5 && vStyle < 4.5 && vFacade.y > 0.){
            // Window opening inside each bay: half-size and centre.
            vec2 size = vStyle<1.5 ? vec2(.19,.23) : vStyle<2.5 ? vec2(.27,.27) : vStyle<3.5 ? vec2(.46,.41) : vec2(.40,.10);
            float shop = vStyle>1.5&&vStyle<2.5&&vFacade.y<1. ? 1. : 0.;
            size = mix(size,vec2(.43,.36),shop);
            float centre = vStyle>3.5 ? .74 : .52;
            vec2 d = abs(bay-vec2(.5,centre))-size;
            vec2 edge = 1.-smoothstep(-px*.5,px*.5,d);
            float blur = smoothstep(.3,.95,max(px.x,px.y));
            float pane = mix(edge.x*edge.y,size.x*size.y*4.,blur);
            float id = cellHash(cell+vStyle*7.);
            // Sky in the upper panes, dark rooms lower down; blinds vary by bay.
            vec3 facing = normalize(vNormal);
            float grazing = pow(1.-abs(dot(facing,normalize(vViewPosition))),3.);
            float blind = mix(step(.8,id)*.5,.1,blur);
            vec3 room = mix(vec3(.060,.068,.075),vec3(.30,.29,.26),blind)+vTint*.10;
            bool curtain = vStyle>2.5&&vStyle<3.5;
            // Panes mirror the sky above and the darker city below.
            vec3 bounce = inverseTransformDirection(reflect(-normalize(vViewPosition),facing),viewMatrix);
            bounce.y += (id-.5)*.07*(1.-blur);
            vec3 sky = mix(vec3(.50,.57,.62),vec3(.17,.29,.46),smoothstep(0.,.55,bounce.y));
            sky = mix(vec3(.085,.095,.10),sky,smoothstep(-.20,.07,bounce.y));
            if(curtain) room = mix(vTint*.30,room,.35);
            glaze = pane;
            wall = mix(wall,mix(room,sky,clamp((curtain?.50:.22)+grazing*.8,0.,1.)),pane);
            // Reveals: a thin darker sill line below each opening.
            float sill = (1.-smoothstep(0.,.05+px.y,abs(bay.y-(centre-size.y-.03))))*edge.x*(1.-blur);
            wall *= 1.-.22*sill;
            // Lit rooms at night. Offices light whole floors, homes single rooms.
            float whole = cellHash(vec2(cell.y,floor(cell.x/9.))+3.);
            // Some blocks are busy, most are nearly dark.
            // At distance keep occupancy tied to the building tint, not
            // the window cell passing through the pixel.
            vec2 block=floor(vTint.rg*90.);
            float busy = cellHash(vec2(floor(cell.x/37.),vStyle+11.)+block);
            busy=mix(busy,cellHash(block+vec2(0.,vStyle+11.)),blur);
            busy = .25+1.5*busy*busy;
            float share0 = (vStyle<1.5 ? .22 : vStyle<3.5 ? .24 : .10)*busy;
            float chance = vStyle>1.5&&vStyle<3.5 ? id*.45+whole*.55 : id;
            float lit = mix(step(1.-share0,chance),share0*.75,blur);
            vec3 warm = mix(vec3(1.,.62,.30),vec3(1.,.86,.66),vStyle<1.5 ? id*.6 : .55+.45*whole);
            // Average the remaining room variation beyond pixel resolution.
            warm=mix(warm,vec3(1.,.74,.48),blur);
            glow = warm*pane*lit*mix(.45+.9*fract(id*17.3),.9,blur)*(shop>0.?1.6:1.);
          } else if(vStyle < .5){
            // Flat roofs: felt seams and weathering.
            vec2 q = vFacade;
            wall *= .86+.22*cellHash(floor(q/3.7))*(1.-smoothstep(.2,1.2,max(px.x,px.y)/3.7))+.06*sin(q.x*.31)*sin(q.y*.27);
          } else if(vStyle > 7.5){
            // Bridge deck: one lamp spacing per unit along, kerb to kerb across.
            float lane = abs(vFacade.y-.5)*2., fineness = 1.-smoothstep(.006,.05,px.x);
            float dash = step(.5,fract(vFacade.x*5.))*(1.-smoothstep(.012,.03+px.y,abs(vFacade.y-.5)));
            wall = mix(wall,vec3(.50),dash*fineness*.7);
            wall = mix(wall,vec3(.30,.295,.28),smoothstep(.80-px.y,.80+px.y,lane)*.6);
            vec2 q = vec2((abs(fract(vFacade.x)-.5))*2.,0.);
            glow = wall*vec3(1.,.62,.30)*(.5+2.2*pow(q.x,2.))*1.5;
          } else if(vStyle > 6.5){
            // Monuments under floodlights.
            glow = vTint*vec3(1.,.80,.56)*.62;
          } else if(vStyle > 5.5){
            // Courses of tiles with slight colour variation.
            float course = fract(vFacade.y*2.6);
            float fine = 1.-smoothstep(.25,.9,px.y*2.6);
            wall *= .94+fine*(.12*smoothstep(0.,.35,course)-.06)+.09*(cellHash(floor(vFacade*vec2(1.3,2.6)))-.5)*fine;
          }
          // Streets occlude the sky: walls darken towards the pavement.
          if(abs(vUp)<.3&&vStyle<6.5) wall *= mix(.62,1.,smoothstep(-.1,2.6,vFacade.y));
          if(vUp>.35) wall = mix(wall,vec3(.80,.84,.88),smoothstep(.2,.7,uSnow)*.92);
          else wall *= 1.-uWetness*.15;
          diffuseColor.rgb = wall;`)
        .replace('#include <lights_fragment_begin>', `#include <lights_fragment_begin>\n${FAR_SHADOW}`)
        .replace('#include <opaque_fragment>', `
          outgoingLight += glow*uNight*.85;
          // Street light spill on the lowest floors.
          if(abs(vUp)<.3) outgoingLight += diffuseColor.rgb*vec3(1.,.58,.26)*uNight*.22*(1.-smoothstep(0.,4.5,vFacade.y));
          #include <opaque_fragment>`);
  };
  return material;
}

// One irregular crown of 30 triangles, shared by every tree. x and z are unit
// radius, y runs 0..1 from the trunk foot to the top.
let crown;
function crownGeometry() {
  if (crown) return crown;
  const position = [0, 0, 0],
    index = [],
    sides = 6,
    rings = [[0.14, 0.66], [0.45, 1], [0.78, 0.7]];
  rings.forEach(([y, r], k) => {
    for (let i = 0; i < sides; i++) {
      const a = ((i + (k % 2) * 0.5) / sides) * Math.PI * 2,
        wob = 1 + 0.08 * Math.sin(i * 2.4 + k * 1.9);
      position.push(Math.cos(a) * r * wob, y + 0.025 * Math.sin(i * 3.1 + k), Math.sin(a) * r * wob);
    }
  });
  position.push(0, 1, 0);
  const top = position.length / 3 - 1,
    at = (k, i) => 1 + k * sides + (i % sides);
  for (let i = 0; i < sides; i++) {
    index.push(0, at(0, i), at(0, i + 1), at(2, i), top, at(2, i + 1));
    for (let k = 0; k < 2; k++) index.push(at(k, i), at(k + 1, i), at(k, i + 1), at(k, i + 1), at(k + 1, i), at(k + 1, i + 1));
  }
  crown = new THREE.BufferGeometry();
  crown.setAttribute('position', new THREE.Float32BufferAttribute(position, 3));
  crown.setIndex(index);
  crown.computeVertexNormals();
  // From far away a crown is one square that faces the viewer, marked by a normal of zero.
  // Its corners hold -1..1 across and up.
  const card = position.length / 3;
  position.push(-1, -1, 0, 1, -1, 0, -1, 1, 0, 1, 1, 0);
  const facing = [...crown.getAttribute('normal').array, ...new Array(12).fill(0)];
  crown.setAttribute('position', new THREE.Float32BufferAttribute(position, 3));
  crown.setAttribute('normal', new THREE.Float32BufferAttribute(facing, 3));
  // Closer ones keep only the widest ring: 12 triangles instead of 36.
  const far = [];
  for (let i = 0; i < sides; i++) far.push(0, at(1, i), at(1, i + 1), at(1, i), top, at(1, i + 1));
  crown.userData.index = [new THREE.Uint16BufferAttribute([card, card + 1, card + 2, card + 2, card + 1, card + 3], 1), new THREE.Uint16BufferAttribute(far, 1), crown.index];
  return crown;
}
const TREE_VERTEX = `
  attribute vec4 place, look; attribute vec4 leaf; varying vec3 vLeaf; varying vec3 vTree; varying vec3 vCrown; varying vec3 vCard; varying float vNear; uniform float uNearTrees;`;
// Close to the aircraft the detailed trees of near-trees.js take over.
const GIVE_WAY = `
  vec3 spot = (modelMatrix*vec4(place.xyz,1.)).xyz;
  vNear = uNearTrees>0. ? 1.-smoothstep(uNearTrees*.84,uNearTrees,length(vec3(spot.xz,1.15*(spot.y-transition.z)))) : 0.;`;
const TREE_SHAPE = `
  float turn = look.y*40.+place.x;
  mat2 spin = mat2(cos(turn),sin(turn),-sin(turn),cos(turn));
  float cone = look.z;
  float taper = mix(1.,clamp(1.25*(1.-position.y)+.06,0.,1.2)/max(.35,1.-abs(position.y-.46)*1.1),cone);
  vec3 shaped = position;
  shaped.xz = spin*(position.xz*vec2(1.,.82+.3*look.y))*taper*look.x*place.w;
  shaped.y = position.y*place.w;
  float up = position.y;
  bool card = dot(normal,normal)<.25;
  vCard = vec3(0.);
  vec3 cardNormal = vec3(0.,1.,0.);
  if(card){
    // toEye: towards the viewer in the tile's own directions.
    vec3 side = normalize(cross(vec3(.0001,1.,0.),toEye)), rise = cross(toEye,side);
    float steep = abs(toEye.y), high = length(vec2(.5*sqrt(max(0.,1.-steep*steep)),look.x*.9*steep));
    shaped = place.w*(vec3(0.,.5,0.)+side*position.x*look.x*mix(.92,.8,cone)+rise*position.y*high);
    up = clamp(shaped.y/place.w,0.,1.);
    vCard = vec3(position.xy,1.+cone*(1.-steep));
    cardNormal = normalize(side*position.x*.8+rise*position.y*.6+toEye*.55+vec3(0.,.3,0.));
  }`;
const TO_EYE = `vec3 toEye = normalize(transpose(mat3(modelMatrix))*(cameraPosition-(modelMatrix*vec4(place.xyz,1.)).xyz));`;
const TO_LIGHT = `vec3 toEye = normalize(transpose(mat3(modelMatrix))*vec3(viewMatrix[0][2],viewMatrix[1][2],viewMatrix[2][2]));`;
// Round for broadleaved trees, pointed for conifers.
const CARD_CUT = `
        if(vCard.z>.5){
          float narrow=vCard.z-1.,y=vCard.y;
          float edge=mix(sqrt(max(0.,1.-y*y)),max(0.,(1.-y)*.5),narrow);
          if(abs(vCard.x)>edge) discard;
        }`;


function treeMaterials(transition) {
  const material = new THREE.MeshLambertMaterial();
  material.customProgramCacheKey = () => 'woodland';
  material.onBeforeCompile = (shader) => {
    vertexDepth(shader);
    Object.assign(shader.uniforms, { transition, uSnow: terrainUniforms.uSnow, detailMap: terrainUniforms.detailMap, uNearTrees: nearTrees });
    shader.vertexShader = `uniform vec3 transition; varying float coverage;${TREE_VERTEX}\n` + shader.vertexShader
      .replace('#include <beginnormal_vertex>', `${TO_EYE}
${TREE_SHAPE}
        float turned = look.y*40.+place.x;
        vec2 flatNormal = mat2(cos(turned),sin(turned),-sin(turned),cos(turned))*normal.xz;
        // Lean normals upwards: light scatters through a crown from above.
        vec3 objectNormal = card ? cardNormal : normalize(vec3(flatNormal.x,normal.y*.8+.35,flatNormal.y));`)
      .replace('#include <begin_vertex>', 'vec3 transformed = shaped+place.xyz;')
      .replace('#include <project_vertex>', `#include <project_vertex>
        vec3 scenePoint = (modelMatrix * vec4(transformed,1.)).xyz;
        float sceneRange = length(vec3(scenePoint.xz,1.15*(scenePoint.y-transition.z)));
        float arrival = look.w;
        ${COVERAGE}
        ${GIVE_WAY}
        // Deep green to olive, darker for conifers.
        vec3 broad = mix(vec3(.052,.088,.026),vec3(.135,.158,.048),look.y);
        vec3 own = mix(broad,vec3(.028,.052,.026)*(.8+.5*look.y),look.z);
        // Take the ground photo's colour so crowns belong to their surroundings.
        float lush = clamp((leaf.g-max(leaf.r,leaf.b)*.96)*14.,0.,1.);
        vLeaf = mix(own,pow(leaf.rgb,vec3(2.2))*(.75+.5*look.y),mix(.6,.3,look.z)*lush)*mix(.45,1.2,up);
        vCrown = card ? cardNormal : position-vec3(0.,.45,0.);
        vTree = vec3(position.x*look.x,position.y,position.z*look.x)*place.w+look.y*31.;`);
    shader.fragmentShader = `uniform float uSnow; uniform sampler2D detailMap; varying float coverage; varying vec3 vLeaf, vTree, vCrown, vCard; varying float vNear;\n` + shader.fragmentShader
      .replace('#include <clipping_planes_fragment>', `#include <clipping_planes_fragment>
        if(coverage < .999 && coverage <= ${DITHER}) discard;${CARD_CUT}
        if(vNear > 0. && vNear > ${DITHER}) discard;
        vec3 side = pow(abs(normalize(vCrown))+.001,vec3(3.));
        side /= side.x+side.y+side.z;
        vec4 leaf = texture2D(detailMap,vTree.zy*.11)*side.x+texture2D(detailMap,vTree.xz*.11)*side.y+texture2D(detailMap,vTree.xy*.11)*side.z;
        float clump = leaf.a*.6+leaf.g*.4;
        float fine = 1.-smoothstep(60.,900.,length(vViewPosition));
        // Ragged leafy outline close to the viewer.
        float rim = abs(dot(normalize(vNormal),normalize(vViewPosition)));
        if(rim < (clump-.22)*.85*fine) discard;`)
      .replace('#include <color_fragment>', `#include <color_fragment>
        diffuseColor.rgb = vLeaf*mix(1.,.35+1.35*clump,.35+.65*fine);
        diffuseColor.rgb = mix(diffuseColor.rgb,vec3(.74,.79,.83),smoothstep(.25,.8,uSnow)*.7);`)
      .replace('#include <lights_fragment_begin>', `#include <lights_fragment_begin>\n${FAR_SHADOW}`);
  };
  const depth = new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking, side: THREE.DoubleSide });
  depth.customProgramCacheKey = () => 'woodland-depth';
  depth.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, { transition, uNearTrees: nearTrees });
    shader.vertexShader = `uniform vec3 transition;${TREE_VERTEX}\n` + shader.vertexShader
      .replace('#include <begin_vertex>', `${TO_LIGHT}\n${TREE_SHAPE}\n${GIVE_WAY}\nvec3 transformed = shaped+place.xyz;`);
    shader.fragmentShader = `varying float vNear; varying vec3 vCard;\n` + shader.fragmentShader
      .replace('#include <clipping_planes_fragment>', `#include <clipping_planes_fragment>
        if(vNear >= .5) discard;${CARD_CUT}`);
  };
  return { material, depth };
}

export function sceneryDetails(data) {
  const group = new THREE.Group(),
    transition = { value: new THREE.Vector3(0, 1, 0) },
    owned = [];
  const [cx, cy, cz, extent, reach] = data.frame;
  let buildings = null,
    crowns = null,
    indices = null;
  if (data.positions.length) {
    const geometry = new THREE.BufferGeometry();
    const packed = new THREE.InterleavedBuffer(data.positions, 4);
    geometry.setAttribute('position', new THREE.InterleavedBufferAttribute(packed, 3, 0, true));
    geometry.setAttribute('arrival', new THREE.InterleavedBufferAttribute(packed, 1, 3, true));
    geometry.setAttribute('normal', new THREE.InterleavedBufferAttribute(new THREE.InterleavedBuffer(data.normals, 4), 3, 0, true));
    geometry.setAttribute('tint', new THREE.BufferAttribute(data.tint, 4, true));
    geometry.setAttribute('facade', new THREE.BufferAttribute(data.facade, 2));
    indices = [new THREE.BufferAttribute(data.farIndex, 1), new THREE.BufferAttribute(data.index, 1)];
    geometry.setIndex(indices[1]);
    geometry.boundingSphere = new THREE.Sphere(new THREE.Vector3(), reach);
    const material = buildingMaterial(transition),
      mesh = new THREE.Mesh(geometry, material);
    // Positions are fractions of the tile's extent about its centre.
    mesh.position.set(cx, cy, cz);
    mesh.scale.setScalar(extent);
    buildings = geometry;
    mesh.userData.layer = LAYER.buildings;
    mesh.castShadow = mesh.receiveShadow = true;
    group.add(mesh);
    owned.push(geometry, material);
  }
  if (data.trees) {
    const source = crownGeometry(),
      geometry = new THREE.InstancedBufferGeometry();
    geometry.index = source.index;
    geometry.attributes.position = source.attributes.position;
    geometry.attributes.normal = source.attributes.normal;
    geometry.setAttribute('place', new THREE.InstancedBufferAttribute(data.place, 4));
    geometry.setAttribute('look', new THREE.InstancedBufferAttribute(data.look, 4, true));
    geometry.setAttribute('leaf', new THREE.InstancedBufferAttribute(data.leaf, 4, true));
    geometry.instanceCount = data.trees;
    crowns = geometry;
    const [x, y, z, r] = data.treeBounds;
    geometry.boundingSphere = new THREE.Sphere(new THREE.Vector3(x, y, z), r + 30);
    const { material, depth } = treeMaterials(transition),
      mesh = new THREE.Mesh(geometry, material);
    mesh.customDepthMaterial = depth;
    mesh.userData.layer = LAYER.trees;
    mesh.castShadow = mesh.receiveShadow = true;
    group.add(mesh);
    owned.push(geometry, material, depth);
    group.userData.crowns = mesh;
  }
  // Distant tiles drop parapets and roof plant, then whole buildings smaller than `least`
  // metres, one after another. trees: 2 whole crowns, 1 simple ones, 0 flat cards.
  // boxes: plain boxes for small buildings.
  let crownLevel = 2,
    level = data.levels.length,
    range = NaN;
  group.userData.detail = (trees, trim, least, boxes) => {
    if (crowns && trees !== crownLevel) crowns.setIndex(crown.userData.index[(crownLevel = trees)]);
    if (!buildings) return;
    while (level > 3 && data.levels[level - 3] < least) level -= 3;
    while (level < data.levels.length && data.levels[level] >= least) level += 3;
    const index = indices[boxes ? 0 : 1];
    if (buildings.index !== index) buildings.setIndex(index);
    const count = boxes ? data.levels[level - 1] : trim ? Infinity : data.levels[level - 2];
    if (count !== range) buildings.setDrawRange(0, (range = count));
  };
  group.userData.mesh = buildings;
  group.userData.streets = streetDetails(data, group, transition, owned);
  // The tile moves with the local origin. Within it, traffic and trees
  // animate in shaders and all local transforms stay fixed.
  const bounds = new THREE.Sphere(), part = new THREE.Sphere();
  group.traverse((object) => {
    object.updateMatrix();
    object.matrixAutoUpdate = false;
    if (object.geometry) bounds.union(part.copy(object.geometry.boundingSphere).applyMatrix4(object.matrix));
  });
  group.userData.bounds = bounds;
  group.userData.transition = transition.value;
  group.userData.dispose = () => owned.forEach((o) => o.dispose());
  return group;
}
