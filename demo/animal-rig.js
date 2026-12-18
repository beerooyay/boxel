import { tarnidMesh } from './tarnids.js';
import { softenCoatNormals, fibreTexture, GUARD_HAIR, UNDERCOAT, LONG_HAIR, CORNEA, NOSE_LEATHER, PLUME_HAIR } from './tarnid-coat.js';
// The Quaternius pack uses one skin per animal and flat-colour materials.
const component = { 5120: Int8Array, 5121: Uint8Array, 5122: Int16Array, 5123: Uint16Array, 5125: Uint32Array, 5126: Float32Array };
const width = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4, MAT4: 16 };
const MAX_JOINTS = 64;
const paletteBuffers = new WeakMap();
const palettePrograms = new WeakSet();
const UNIT = [1, 1, 1];
const ORIGIN = [0, 0, 0], IDENTITY = [0, 0, 0, 1];

function multiply(out, a, b) {
  for (let col = 0; col < 16; col += 4) {
    for (let row = 0; row < 4; row++) {
      out[col + row] = a[row] * b[col] + a[row + 4] * b[col + 1]
        + a[row + 8] * b[col + 2] + a[row + 12] * b[col + 3];
    }
  }
}

function localMatrix(out, [px, py, pz, x, y, z, w], [sx, sy, sz]) {
  const xx = 2*x*x, yy = 2*y*y, zz = 2*z*z, xy = 2*x*y, xz = 2*x*z, yz = 2*y*z;
  const wx = 2*w*x, wy = 2*w*y, wz = 2*w*z;
  out[0] = (1 - yy - zz)*sx; out[1] = (xy+wz)*sx; out[2] = (xz-wy)*sx; out[3] = 0;
  out[4] = (xy-wz)*sy; out[5] = (1 - xx - zz)*sy; out[6] = (yz+wx)*sy; out[7] = 0;
  out[8] = (xz+wy)*sz; out[9] = (yz-wx)*sz; out[10] = (1 - xx - yy)*sz; out[11] = 0;
  out[12] = px; out[13] = py; out[14] = pz; out[15] = 1;
}

export function interpolate(out, a, ai, b, bi, count, t, offset) {
  let sign = 1;
  if (count === 4 && a[ai]*b[bi] + a[ai+1]*b[bi+1] + a[ai+2]*b[bi+2] + a[ai+3]*b[bi+3] < 0) sign = -1;
  for (let k = 0; k < count; k++) out[offset+k] = a[ai+k] * (1-t) + b[bi+k] * t * sign;
  if (count === 4) {
    const norm = Math.hypot(out[offset], out[offset+1], out[offset+2], out[offset+3]);
    for (let k = 0; k < count; k++) out[offset+k] /= norm;
  }
}

function readRig(bytes, keep) {
  const header = new DataView(bytes);
  if (header.getUint32(0, true) !== 0x46546c67 || header.getUint32(4, true) !== 2) throw Error('Invalid animal GLB');
  const length = header.getUint32(12, true);
  const model = JSON.parse(new TextDecoder().decode(new Uint8Array(bytes, 20, length)));
  const binary = 28 + length;
  function read(id) {
    const a = model.accessors[id], view = model.bufferViews[a.bufferView], Type = component[a.componentType];
    const offset = binary + (view.byteOffset || 0) + (a.byteOffset || 0);
    const columns = width[a.type], size = columns * Type.BYTES_PER_ELEMENT;
    const stride = view.byteStride || size;
    let values;
    if (stride === size) values = new Type(bytes, offset, a.count * columns);
    else {
      values = new Type(a.count * columns);
      for (let i=0; i<a.count; i++)
        values.set(new Type(bytes,offset+i*stride,columns),i*columns);
    }
    if (!a.normalized) return values;
    const max = {5120:127,5121:255,5122:32767,5123:65535}[a.componentType];
    return Float32Array.from(values, value=>Math.max(-1,value/max));
  }
  const skinned = model.nodes.find(node => node.skin !== undefined);
  const skin = model.skins[skinned.skin];
  const rest = model.nodes.map(n => Float32Array.of(...(n.translation ?? ORIGIN), ...(n.rotation ?? IDENTITY)));
  const order = [];
  function addBranch(index, parent) {
    order.push({ index, parent, scale: model.nodes[index].scale ?? UNIT });
    for (const child of model.nodes[index].children ?? []) addBranch(child, index);
  }
  for (const root of model.scenes[model.scene].nodes) addBranch(root, -1);
  // A tiny accessor can otherwise pin the entire GLB, including its images,
  // after upload. Detach just the persistent views, sharing repeated timelines.
  const tracksById = new Map();
  function persistent(id) {
    if (!tracksById.has(id)) {
      const data = read(id);
      tracksById.set(id, data.buffer === bytes ? data.slice() : data);
    }
    return tracksById.get(id);
  }
  const inverse = persistent(skin.inverseBindMatrices);
  const bones = skin.joints.map((index, i) => ({ index, inverse: inverse.subarray(16*i, 16*i+16) }));
  // The stag carries a rigid antler mesh under its head joint.
  const parts = [];
  model.nodes.forEach((node, index) => {
    if (node.mesh === undefined) return;
    const rigid = node.skin === undefined ? bones.push({ index }) - 1 : -1;
    for (const primitive of model.meshes[node.mesh].primitives) parts.push({ primitive, rigid });
  });
  if (bones.length > MAX_JOINTS) throw Error('Animal exceeds the skin palette');
  const clips = {};
  for (const animation of model.animations) {
    const name = animation.name.split('|').pop();
    if (!keep.includes(name)) continue;
    const tracks = animation.channels.map(({ sampler, target }) => {
      const sample = animation.samplers[sampler];
      return { index: target.node, offset: target.path === 'rotation' ? 3 : 0,
        step: sample.interpolation === 'STEP', times: persistent(sample.input), values: persistent(sample.output) };
    });
    clips[name] = { tracks, duration: Math.max(...tracks.map(t => t.times[t.times.length - 1])) };
  }
  for (const name of keep) if (!clips[name]) throw Error('Missing animal animation: ' + name);
  const image = index => {
    const source=model.images[index], view=model.bufferViews[source.bufferView];
    return new Blob([new Uint8Array(bytes,binary+(view.byteOffset||0),view.byteLength)],{type:source.mimeType});
  };
  return { model, read, rest, order, bones, clips, parts, image };
}

// The light sees the same gaps between guard hairs as the camera.
const coatFibre = `
uniform highp sampler2DArray uFibreAtlas;
vec2 coatFibre(vec3 hair, bool longLock) {
  vec2 uv = clamp(hair.xy,.008,.992);
  if (longLock) uv.y = .18+.81*hair.y;
  vec2 fibre = texture(uFibreAtlas,vec3(uv,min(3.,floor(hair.z*4.)))).rg;
  if (fibre.r < (longLock ? mix(.15,.31,hair.y) : .33)) discard;
  return fibre;
}`;

export function animalProgram(program, vertexHeader, depthOnly = false) {
  return program(vertexHeader + `
layout(location=0) in vec3 aPos;
layout(location=1) in vec3 aNor;
layout(location=4) in vec4 aColour;
layout(location=5) in vec3 aGroom;
layout(location=6) in vec2 aUV;
layout(location=7) in vec3 aGrowth;
uniform float uGrowth;
layout(location=2) in vec4 aWeights;
layout(location=3) in uvec4 aJoints;
layout(std140) uniform AnimalPalette { mat4 uBones[${MAX_JOINTS}]; };
uniform mat3 uAnimalBasis;
uniform vec3 uAnimalOrigin;
uniform float uAnimalScale, uAnimalWet, uAnimalWaterLevel, uNight;
out vec3 vWP, vN, vFur;
out vec2 vWaterLight;
out vec3 vCoatPosition;
out vec3 vHair;
out vec2 vUV;
flat out float vCoat;
void main() {
  mat4 skin = uBones[aJoints.x] * aWeights.x + uBones[aJoints.y] * aWeights.y
            + uBones[aJoints.z] * aWeights.z + uBones[aJoints.w] * aWeights.w;
  vWP = uAnimalOrigin + uAnimalBasis * (skin * vec4(aPos + uGrowth*aGrowth, 1.)).xyz * uAnimalScale;
  vFur = aColour.rgb;
  vCoat = aColour.a;
  // Allow for the source rig's 100x armature transform. Bind-space
  // markings move with the skin through every gait.
  vCoatPosition = aPos * (100. * uAnimalScale);
  // Unbound attributes on stock animals have zero RGB. Generated tail
  // vertices carry a seamless angular projection and a root-to-tip coordinate.
  vHair=aGroom.rgb;
  vUV=aUV;
  vN = uAnimalBasis * mat3(skin) * aNor;
  vWaterLight = vec2(0.);
  if (uMirror > 0. && uAnimalWet > 0.) {
    float depth = swimmerWaterline(vWP.xz,uAnimalWaterLevel) - vWP.y;
    vWaterLight.x = depth;
    if (depth > -0.30) {
      vec4 pulse = surfaceAt(vWP.xz);
      depth += waterWave(vWP.xz,uTime).x + pulse.x;
      vWaterLight = vec2(depth,planktonLight(pulse.a)/(1.+3.7*max(0.,depth)));
    }
  }
  gl_Position = project(vWP);
}`, depthOnly ? coatFibre + `
in vec3 vHair; flat in float vCoat;
void main() {
  bool longLock = abs(vCoat-${LONG_HAIR})<.001;
  if (longLock || abs(vCoat-${GUARD_HAIR})<.001 || abs(vCoat-${PLUME_HAIR})<.001) coatFibre(vHair,longLock);
}` : coatFibre + `
in vec3 vWP, vN, vFur;
in vec2 vWaterLight;
in vec3 vCoatPosition;
in vec3 vHair;
in vec2 vUV;
flat in float vCoat;
uniform float uClip, uAnimalWet, uAnimalScale, uCharge;
uniform bool uAuthoredSkin, uSkinMapped;
uniform vec3 uCoatBalance;
uniform vec4 uCore;
uniform bool uStudio;
uniform sampler2D uSkinColour, uSkinNormal;
out vec4 o;
void main() {
  if (vWP.y < uClip) discard;
  vec3 N = normalize(vN), V = normalize(uCam-vWP);
  if(uAuthoredSkin){
    vec3 albedo=texture(uSkinColour,vUV).rgb;
    vec4 detail=vec4(0.);
    if(uSkinMapped){
      detail=texture(uSkinNormal,vUV);
      vec3 dx=dFdx(vWP), dy=dFdy(vWP);
      vec2 sx=dFdx(vUV), sy=dFdy(vUV);
      vec3 tangent=cross(dy,N)*sx.x+cross(N,dx)*sy.x;
      vec3 bitangent=cross(dy,N)*sx.y+cross(N,dx)*sy.y;
      float span=max(dot(tangent,tangent),dot(bitangent,bitangent));
      if(span>1.e-14) {
        vec3 map=detail.xyz*2.-1.;
        if(uCore.w>0.) map.z=sqrt(max(.01,1.-dot(map.xy,map.xy)));
        float unit=inversesqrt(span);
        N=normalize(mat3(tangent*unit,bitangent*unit,N)*vec3(.74*map.xy,map.z));
      }
    }
    if(uCore.w>0.){
      // Golem relief packs tangent XY, emissive mineral seams and polish.
      float wet=uAnimalWet*(.58+.42*smoothstep(-.23,.01,vWaterLight.x));
      vec3 stone=albedo*mix(1.14,.73,wet);
      float rough=mix(1.-detail.a,.27,wet);
      float edge=1.-clamp(dot(N,V),0.,1.);
      float mask=detail.b;
      stone*=mix(vec3(1.),.11+.89*uCore.rgb,smoothstep(.02,.48,mask)*min(1.,uCore.a));
      vec3 veins=uCore.rgb*(mask*(uCore.a+uCharge*3.5)+uCharge*.085*edge*edge);
      if(uStudio){
        vec3 key=normalize(vec3(.72,.86,.47));
        vec3 rim=normalize(vec3(-.74,.42,-.5));
        vec3 lit=stone*(vec3(.33,.44,.56)+vec3(2.22,1.98,1.72)*max(0.,dot(N,key)));
        lit+=vec3(.38,.61,.82)*pow(max(dot(N,rim),0.),3.);
        lit+=vec3(.25)*pow(max(0.,dot(N,normalize(key+V))),mix(92.,12.,rough));
        o=vec4(pow((lit+veins)/(.75+lit+veins),vec3(.4545)),1.);
        return;
      }
      vec3 lit=pbr(stone,rough,0.,N,V,vWP);
      lit+=sqrt(stone)*ambient(N)*(.38+.65*edge*edge);
      o=vec4(tonemap(fogged(lit+veins,vWP)),0.);
      return;
    }
    // The four scans already carry their anatomical markings. Keep highlights
    // neutral while balancing the darker coat against the daylight field plates.
    float peak=max(albedo.r,max(albedo.g,albedo.b));
    vec3 coat=albedo*mix(uCoatBalance,vec3(1.),smoothstep(.35,.85,peak));
    float sun=directLight(vWP);
    // A fresh waterline wets the tips first. Higher fibres keep their dry
    // sheen and pick up a cool reflection from the lake under the muzzle.
    float waterFilm=smoothstep(-.23,.01,vWaterLight.x)*uAnimalWet;
    float damp=.55*uAnimalWet+.45*waterFilm;
    vec3 rgb=pbr(coat*mix(1.,.59,damp),mix(.74,.36,damp),0.,N,V,vWP,sun,0.);
    float bounce=(1.-smoothstep(.02,.65,abs(vWaterLight.x)))*uAnimalWet;
    rgb+=vec3(.009,.031,.036)*bounce*(1.-uNight)*(.35+.65*max(0.,-N.y));
    // Broad fibre scattering follows the silhouette, with fine variation
    // from the groom normal. Wet fur clumps and loses its soft edge.
    float edge=1.-clamp(abs(dot(normalize(vN),V)),0.,1.);
    float backlight=smoothstep(.12,.88,-dot(V,uSunDir));
    float rim=edge*edge*mix(edge,1.,backlight)*(1.-.82*damp);
    rgb+=rim*(vec3(.029,.044,.065)*(1.-uNight)*max(0.,N.y)
        +(.054+.13*backlight)*uSunCol*sun*smoothstep(-.57,.48,dot(N,uSunDir)));
    // The UV pigment picks out individual fibres or exposed cores within
    // the region bound to the relevant tail bones. Eyes and bibs stay unlit.
    float fibre=vFur.r*smoothstep(.016,.10,min(albedo.g,albedo.b)-albedo.r);
    float core=vFur.g*smoothstep(.12,.38,albedo.r-albedo.g)*smoothstep(.045,.15,albedo.g-albedo.b);
    rgb+=uNight*(fibre*vec3(.05,.19,.18)+core*vec3(.45,.19,.035));
    if(uCharge>0.){
      vec3 light=vec3(.03,2.05,7.)*vFur.r*smoothstep(.004,.063,min(albedo.g,albedo.b)-albedo.r)+vec3(5.8,3.4,.14)*core;
      if(vFur.b>0.){
        if(vCoat>.99){
          // Basko's overlapping plates have pale edges and darker roots.
          light+=vec3(3.3,.68,.045)*vFur.b*smoothstep(.4,.81,albedo.r);
        }else{
          float silver=smoothstep(.17,.5,albedo.g)*smoothstep(-.013,.025,albedo.b-albedo.r);
          light+=vec3(.21,3.5,4.55)*vFur.b*silver;
        }
      }
      rgb+=uCharge*light;
    }
    rgb+=vec3(.14,.66,.48)*vWaterLight.y*smoothstep(0.,.055,vWaterLight.x)*uNight*uNight*.25;
    o=vec4(tonemap(fogged(rgb,vWP)),0.);
    return;
  }
  vec3 pigment = vFur;
  bool plumeHair=abs(vCoat-${PLUME_HAIR})<.001;
  bool guardHair=abs(vCoat-${GUARD_HAIR})<.001 || plumeHair;
  bool longHair=abs(vCoat-${LONG_HAIR})<.001;
  bool eye=abs(vCoat-${CORNEA})<.001;
  if (guardHair) {
    vec2 fibre=coatFibre(vHair,false);
    float shaft=fibre.g/max(.33,fibre.r);
    pigment*=mix(.46+shaft*1.02+.13*vHair.y,1.,.46*uAnimalWet);
  } else if (abs(vCoat-${UNDERCOAT})<.001) {
    vec3 p=vCoatPosition*(10./uAnimalScale);
    float limb=1.-smoothstep(4.,12.,p.z);
    float across=.78*abs(p.x)+mix(.68*p.z+.16*p.y,.56*p.y,limb);
    float along=mix(p.y,-p.z,limb);
    // Fur sweeps from the nasal bridge towards the ears, crossing the
    // centre of the forehead continuously before turning down the cheeks.
    float crown=(1.-smoothstep(-19.,-15.5,p.y))*smoothstep(19.2,21.8,p.z);
    across=mix(across,p.x+.16*sin(.45*p.y)+.11*p.z,crown);
    across+=.31*sin(.52*along+.22*p.z)+.14*sin(.86*across-.31*along);
    if(abs(vHair.z-.60)<.08 && p.y<-16.) {
      float face=smoothstep(0.,4.,-16.-p.y);
      across=mix(across,1.48*(abs(p.x)+.34*p.z)+.31*sin(.76*p.y),face);
      along=mix(along,p.y+.55*abs(p.x),face);
    }
    vec2 lay=vec2(.16*across,.12*along);
    float fibre=texture(uFibreAtlas,vec3(lay,4.)).g-.45;
    pigment*=1.+(1.-.66*uAnimalWet)*1.62*fibre;
    // Fern-shaped brows open into a paler cheek over a dark orbital stripe.
    // These coordinates follow the fitted eye of each individual at rest.
    // Pandan's eye patches follow the volume of the short skull. Projecting
    // the long-snouted families' tear line here would darken its nasal bridge.
    if(vHair.z>.04 && abs(vHair.z-.60)>.08 && p.y<-15.) {
      vec2 face=(vHair.xy-.5)*12.;
      float feather=.26*fibre;
      float browLine=.99+.17*face.x-.045*face.x*face.x;
      vec2 line=vec2(.61*face.x,2.14*(face.y-browLine+feather));
      float brow=exp(-dot(line,line));
      line=vec2(.54*(face.x+.50),1.92*(face.y-.17*face.x+feather));
      float tear=exp(-dot(line,line));
      line=vec2(.49*(face.x-.76),1.45*(face.y+1.05-.12*face.x+feather));
      float cheek=exp(-dot(line,line));
      vec3 fawn=mix(vec3(.53,.42,.29),vec3(.60,.54,.47),smoothstep(.65,.85,vHair.z));
      pigment=mix(pigment,vec3(.023,.016,.014),tear*.61);
      pigment=mix(pigment,fawn,brow*.62+cheek*.40);
    }
  } else if (longHair) {
    // The long horsehair locks have continuous shafts with distinct loose ends.
    vec2 fibre=coatFibre(vHair,true);
    pigment*=.65+.79*fibre.g/max(.15,fibre.r);
  } else if (eye && vHair.z<.01) {
    float tissue=texture(uFibreAtlas,vec3(vHair.xy,4.)).r;
    pigment*=.84+.32*tissue;
  } else if (eye) {
    vec2 uv=2.*vHair.xy-1.;
    float radius=length(uv), aa=clamp(fwidth(radius),.018,.20);
    float aperture=mix(.52,.70,uNight);
    float pupil=length(vec2(uv.x/(aperture*vHair.z),uv.y/aperture));
    float pupilEdge=1.-smoothstep(1.-aa,1.+aa,pupil);
    float rim=smoothstep(.63-aa,.97+aa,radius);
    float tissue=texture(uFibreAtlas,vec3(vHair.xy,4.)).r;
    float lidShade=1.05-.65*smoothstep(-.58,.66,uv.y);
    float luma=dot(pigment,vec3(.21,.72,.07));
    pigment=mix(pigment,vec3(luma),.14);
    pigment=mix(pigment*(.46+1.12*tissue)*lidShade,vec3(.016,.012,.011),rim);
    pigment=mix(pigment,vec3(.0035,.0045,.0055),pupilEdge);
  } else if(abs(vCoat-${NOSE_LEATHER})<.001) {
    // The nostril folds turn up at the wing and taper into the nasal pad.
    vec2 uv=2.*vHair.xy-1.;
    float wing=abs(uv.x)-.64;
    float naris=length(vec2(wing/.30,(uv.y-.07-.69*wing)/.24));
    vec3 leather=mix(vec3(.055,.045,.040)*(.82+.33*uv.y),vec3(.0025,.002,.002),1.-smoothstep(.42,1.13,naris));
    pigment=mix(vFur,leather,smoothstep(0.,.56,vHair.z));
  } else if (vCoat>0. && uNight<1.) {
    // Longitudinal guard hairs follow the dorsal axis; break up their lay
    // in small locks. Fade the grain when a lock is smaller than a pixel.
    vec3 p = vCoatPosition;
    float across = p.x + 0.68*p.z;
    float axial=p.y;
    if (vHair.x+vHair.y>.01) {
      across=.16*(vHair.x+.63*vHair.y)+.006*sin(vHair.z*11.+3.*vHair.x);
      axial=.68*vHair.z;
    }
    vec2 lay = vec2(138.*across, 13.*axial);
    float resolved = 1.-smoothstep(0.35,1.1,max(fwidth(lay.x),fwidth(lay.y)));
    float lock = vnoise(vec2(35.*across,5.*axial));
    float hair = vnoise(lay + vec2(3.6*lock,0.));
    pigment *= 1.+(1.-uNight)*(1.-0.75*uAnimalWet)*resolved*mix(0.18*(lock-0.5)+0.36*(hair-0.5),0.36*(lock-0.5)+0.61*(hair-0.5),step(.01,vHair.x+vHair.y));
  }
  // Hair coverage has already discarded the gaps before shadow-map and cloud lookups.
  float facing = dot(N,uSunDir);
  float edge = 1.-clamp(dot(N,V),0.,1.);
  float sheen = edge*edge*edge*smoothstep(-0.25,0.60,-dot(V,uSunDir))*vCoat*(1.-uNight)*(1.-0.86*uAnimalWet);
  float sun = facing>0. || sheen>0.001 ? directLight(vWP) : 0.;
  float cover=canopyCover(vWP);
  vec3 color;
  if(eye) {
    // A moist cornea reflects openings in the sky as the head turns. Limit
    // the reflection to the aperture so the shaded far eye retains a pupil.
    vec3 R=reflect(-V,N);
    vec3 Hh=normalize(V+uSunDir);
    float glint=pow(max(dot(N,Hh),0.),288.);
    float opening=dot(R,normalize(vec3(.25*uSunDir.x,1.,.25*uSunDir.z)));
    float skylight=(.019*smoothstep(.35,.93,R.y)+.14*smoothstep(.970,.998,opening))*(1.-.80*cover);
    float lid=1.-smoothstep(.72,1.,length(2.*vHair.xy-1.));
    color=pigment*(ambient(N)*1.65+uSunCol*sun*max(facing,0.)*.57);
    // The broad sky aperture is also visible in shade. Its small reflection
    // slides across the pupil with the viewing angle and rises with the sun.
    vec2 uv=2.*vHair.xy-1.;
    vec2 windowUV=vec2(.27-.46*dot(V,N),.15+.24*max(0.,uSunDir.y));
    vec2 spot=(uv-windowUV)*vec2(11.,12.);
    float catchlight=(1.-smoothstep(.24,1.,dot(spot,spot)))*(.28-.16*cover);
    color+=lid*(vec3(.73,.86,1.)*(skylight+catchlight)*(1.-.94*uNight)+uSunCol*sun*glint*.29);
  } else {
    color=pbr(pigment*mix(1.,.7,uAnimalWet),mix(abs(vCoat-.23)<.011?.59:.88,.56,uAnimalWet),0.,N,V,vWP,sun,cover);
    color+=(.06+.20*pigment)*uSunCol*sun*sheen;
    if(abs(vCoat-${NOSE_LEATHER})<.001) {
      float sky=smoothstep(.03,.83,reflect(-V,N).y);
      color+=vec3(.044,.044,.047)*sky*(.25+.75*vHair.z)*(1.-.90*uNight);
    }
  }
  if(longHair) {
    // Find the direction of the skinned shaft from the cross-lock coordinate.
    // A small keratin highlight travels along the mane as the player turns.
    vec3 shaft=dFdx(vWP)*dFdy(vHair.x)-dFdy(vWP)*dFdx(vHair.x);
    shaft*=inversesqrt(max(1e-14,dot(shaft,shaft)));
    float along=dot(shaft,normalize(V+uSunDir));
    float glint=pow(max(0.,1.-along*along),12.);
    color+=(.010+.038*pigment)*uSunCol*sun*glint*(1.-uNight);
  }
  if(plumeHair) {
    // Local emission follows the pigment of the guard hair itself.
    float aqua=max(0.,min(pigment.g-pigment.r,pigment.b-pigment.r)-.024);
    color+=vec3(.21,.84,1.)*aqua*(.56+1.38*uNight);
  }
  if (abs(vCoat-.5)<.001) color += vFur*(.18+.85*uNight);
  if (abs(vCoat-.56)<.001) color += vFur*(.72+1.10*uNight);
  if(abs(vCoat-.5)<.001 || abs(vCoat-.56)<.001)
    color=mix(color,vec3(6.5,6.7,7.),uCharge);
  // Grazing green light from the excited water catches the wet flanks and
  // paws. Keep the fur pigment and let the refracted scene carry it to the eye.
  float immersed = smoothstep(0.,0.055,vWaterLight.x);
  color += vec3(0.14,0.66,0.48)*(0.26+0.74*vFur)*(0.64+0.36*N.y)*vWaterLight.y*immersed*uNight*uNight;
  o = vec4(tonemap(fogged(color, vWP)), 0.);
}`);
}

// Flat-shaded faces split vertices for their render normals. Grass and water
// only need the posed surface, so skin each identical position/influence once.
function contactMesh(positions, joints, weights, triangles) {
  const ids = new Map(), source = [];
  const remap = new Uint16Array(positions.length/3);
  remap.fill(65535);
  for (const vertex of triangles) {
    if (remap[vertex]!==65535) continue;
    const p = 3*vertex, b = 4*vertex;
    let key = positions[p] + ',' + positions[p+1] + ',' + positions[p+2];
    for (let j = b; j < b+4; j++) key += ';' + joints[j] + ',' + weights[j];
    let id = ids.get(key);
    if (id === undefined) {
      id = source.length;
      ids.set(key, id);
      source.push(vertex);
    }
    remap[vertex] = id;
  }
  const indices = Uint16Array.from(triangles, vertex => remap[vertex]);
  const bind = new Float32Array(source.length*3);
  const skinJoints = new Uint8Array(source.length*4), skinWeights = new Float32Array(source.length*4);
  for (let i = 0; i < source.length; i++) {
    const p = source[i]*3, b = source[i]*4;
    bind.set(positions.subarray(p,p+3), 3*i);
    skinJoints.set(joints.subarray(b,b+4), 4*i);
    skinWeights.set(weights.subarray(b,b+4), 4*i);
  }
  return { bind, joints: skinJoints, weights: skinWeights, indices, positions: new Float32Array(bind.length) };
}

// Merge the material groups once. Their colours travel with the vertices, so a
// visible animal needs one indexed submission, including its eyes and antlers.
function uploadAnimal(gl, model, parts, read, contact) {
  const total = parts.reduce((n, {primitive}) => n + model.accessors[primitive.attributes.POSITION].count, 0);
  if (total > 65535) throw Error('Animal exceeds the vertex index range');
  const attributes = [3, 3, 4, 4, 4];
  const arrays = attributes.map((n, slot) => slot === 3 ? new Uint8Array(n * total)
    : slot === 4 ? new Uint16Array(n * total) : new Float32Array(n * total));
  const [positions, normals, weights, joints, colours] = arrays;
  const indices = [], surfaces = [];
  let base = 0;
  for (const {primitive, rigid} of parts) {
    const a = primitive.attributes, pos = read(a.POSITION), n = pos.length / 3;
    const triangles = read(primitive.indices);
    positions.set(pos, 3 * base);
    normals.set(read(a.NORMAL), 3 * base);
    const material = model.materials[primitive.material];
    const colour = material.pbrMetallicRoughness.baseColorFactor.slice(0,3).map(v=>Math.round(v*65535));
    // The husky and stag exports retained Blender's generic material names.
    const coat = /^(Main(?:_.*)?|Hair|Grey)$/.test(material.name) ||
      (rigid<0 && (material.name==='Material' || (primitive.material===1 && material.name.startsWith('Material.'))));
    colour.push(coat ? 65535 : 0);
    for (let i = base; i < base + n; i++) colours.set(colour, 4 * i);
    if (rigid >= 0) {
      for (let i = base; i < base + n; i++) { weights[4*i] = 1; joints[4*i] = rigid; }
    } else {
      const j = read(a.JOINTS_0), w = read(a.WEIGHTS_0);
      joints.set(j, 4 * base); weights.set(w, 4 * base);
      if (contact) surfaces.push(contactMesh(pos, j, w, triangles));
    }
    for (const i of triangles) indices.push(i + base);
    base += n;
  }
  softenCoatNormals(positions,normals,colours);
  return uploadGeometry(gl, arrays, indices, surfaces);
}

function uploadGeometry(gl, arrays, indices, surfaces) {
  const attributes = [3,3,4,4,4,3,2,3];
  const vao = gl.createVertexArray();
  gl.bindVertexArray(vao);
  const buffers = [];
  function bindBuffer(target) {
    const buffer = gl.createBuffer();
    buffers.push(buffer);
    gl.bindBuffer(target, buffer);
  }
  arrays.forEach((data, slot) => {
    if(!data)return;
    bindBuffer(gl.ARRAY_BUFFER);
    gl.bufferData(gl.ARRAY_BUFFER, data, gl.STATIC_DRAW);
    gl.enableVertexAttribArray(slot);
    if (slot === 3) gl.vertexAttribIPointer(slot, 4, gl.UNSIGNED_BYTE, 0, 0);
    else gl.vertexAttribPointer(slot, attributes[slot], slot===5 ? gl.UNSIGNED_BYTE : slot===4 ? gl.UNSIGNED_SHORT : gl.FLOAT, slot>=4, 0, 0);
  });
  bindBuffer(gl.ELEMENT_ARRAY_BUFFER);
  const indexData=ArrayBuffer.isView(indices)?indices:Uint16Array.from(indices);
  gl.bufferData(gl.ELEMENT_ARRAY_BUFFER,indexData,gl.STATIC_DRAW);
  gl.bindVertexArray(null);
  function dispose() {
    gl.deleteVertexArray(vao);
    buffers.forEach(buffer => gl.deleteBuffer(buffer));
  }
  return { vao, count: indices.length, indexType:indexData instanceof Uint32Array?gl.UNSIGNED_INT:gl.UNSIGNED_SHORT, surfaces, dispose };
}

// Channel gains in linear light. Aven is charcoal and fawn, Bracken is
// silver-taupe, Basko is ochre and Selka is warm slate above the water.
const coatBalance = {
  plume: [1.45,1.35,1.26], mineral: [.90,.91,1.08],
  heavy: [.76,.66,.70], streamer: [1.075,1,.96]
};

export async function skinTexture(gl,blob,srgb,textureSize) {
    const options={colorSpaceConversion:'none',premultiplyAlpha:'none'};
    if(textureSize) Object.assign(options,{resizeWidth:textureSize,resizeHeight:textureSize,resizeQuality:'high'});
    const bitmap=typeof createImageBitmap==='function'?await createImageBitmap(blob,options):null;
    const tex=gl.createTexture();
    if(bitmap){
      gl.activeTexture(gl.TEXTURE0+21);
      gl.bindTexture(gl.TEXTURE_2D,tex);
      gl.texImage2D(gl.TEXTURE_2D,0,srgb?gl.SRGB8_ALPHA8:gl.RGBA8,gl.RGBA,gl.UNSIGNED_BYTE,bitmap);
      gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MIN_FILTER,gl.LINEAR_MIPMAP_LINEAR);
      gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MAG_FILTER,gl.LINEAR);
      gl.generateMipmap(gl.TEXTURE_2D);
      bitmap.close();
    }
    return tex;
}

async function uploadAuthored(gl, { model, read, parts, image, bones }, form, textureSize) {
  if(parts.length!==1 || parts[0].rigid>=0) throw Error('The authored Tarnid requires one skinned mesh');
  const {primitive}=parts[0], attributes=primitive.attributes, material=model.materials[primitive.material];
  const position=read(attributes.POSITION), positions=position.length/3;
  const weights=read(attributes.WEIGHTS_0), joints=Uint8Array.from(read(attributes.JOINTS_0));
  const masks=new Uint16Array(positions*4);
  const plume=form==='plume', mineral=form==='mineral';
  if(plume || mineral){
    const region=plume ? /^plume_/i : /^(Upper|Lower)Tail[456]$/;
    const marked=bones.map(({index})=>region.test(model.nodes[index].name));
    for(let i=0;i<masks.length;i+=4){
      let weight=0;
      for(let j=i;j<i+4;j++) if(marked[joints[j]]) weight+=weights[j];
      masks[i+Number(mineral)]=Math.round(Math.min(1,weight)*65535);
    }
  }
  // The blue channel holds the remaining two charge regions. Bind-space
  // envelopes never drift across the skin when the neck or spine flexes.
  if(form==='streamer'||form==='heavy'){
    const dorsal=form==='heavy';
    const marked=bones.map(({index})=>(dorsal?/^(Pelvis|Spine|Chest|Neck|UpperNeck)$/:/^(Head|Tail[1-6])$/).test(model.nodes[index].name));
    const ramp=x=>Math.min(1,Math.max(0,x));
    for(let k=0;k<positions;k++){
      const i=4*k,x=Math.abs(position[3*k]),y=position[3*k+1],z=position[3*k+2];
      let w=0;
      for(let j=i;j<i+4;j++)if(marked[joints[j]])w+=weights[j];
      if(dorsal){
        masks[i+3]=65535;
        w*=ramp((y-.29+1.1*x*x)/.065)*ramp((.205-x)/.045)*ramp((.59-z)/.1);
      }else if(z>0){
        w*=ramp((y-.39)/.055)*ramp((.57-y)/.05);
      }
      masks[i+2]=Math.round(ramp(w)*65535);
    }
  }
  const arrays=[position,read(attributes.NORMAL),weights,joints,masks,null,read(attributes.TEXCOORD_0)];
  async function texture(slot, srgb) {
    if(!slot) return null;
    const info=model.textures[slot.index], source=info.extensions?.EXT_texture_webp?.source??info.source;
    return skinTexture(gl,image(source),srgb,textureSize);
  }
  const colour=await texture(material.pbrMetallicRoughness.baseColorTexture,true);
  try {
    const normal=await texture(material.normalTexture,false);
    const indices=read(primitive.indices);
    const geo=uploadGeometry(gl,arrays,indices instanceof Uint32Array?indices:Uint16Array.from(indices),[]);
    return {...geo, colour, normal, dispose(){geo.dispose();gl.deleteTexture(colour);if(normal)gl.deleteTexture(normal);}};
  } catch(error){gl.deleteTexture(colour);throw error;}
}

export async function loadAnimal(gl, shader, url, keep, contact = false, dna = null, authoredForm = null, textureSize = 0) {
  const response = await fetch(url);
  if (!response.ok) throw Error('Could not load ' + url);
  const decoded=readRig(await response.arrayBuffer(),keep);
  const { model, read, rest, order, bones, clips, parts } = decoded;
  let geometry, jawHinge;
  if (dna) {
    const jawJoint=bones.length;
    if(jawJoint>=MAX_JOINTS) throw Error('No skin slot available for the Tarnid jaw');
    bones.push(bones[8]); // Shares the head bind transform until the gesture opens the jaw.
    const mesh=tarnidMesh(model,parts,read,dna,jawJoint);
    const {arrays,indices,contactIndices}=mesh;
    jawHinge=mesh.jawHinge;
    const [positions,,weights,joints]=arrays;
    geometry=uploadGeometry(gl,arrays,indices,[contactMesh(positions,joints,weights,contactIndices)]);
  } else geometry=authoredForm?await uploadAuthored(gl,decoded,authoredForm,textureSize):uploadAnimal(gl,model,parts,read,contact);
  const {surfaces,dispose}=geometry;
  const world = rest.map(() => new Float32Array(16)), local = new Float32Array(16);
  const matrices = new Float32Array(MAX_JOINTS * 16);
  const skinMatrices = bones.map((_, i) => matrices.subarray(i*16, (i+1)*16));

  function sample(pose, clip, time) {
    for (let i = 0; i < rest.length; i++) pose[i].set(rest[i]);
    for (const { index, offset, step, times, values } of clip.tracks) {
      let low = 0, high = times.length - 1;
      while (high - low > 1) {
        const mid = (low + high) >> 1;
        if (times[mid] <= time) low = mid; else high = mid;
      }
      const t = step ? Number(time >= times[high]) : high === low ? 0 : Math.max(0, Math.min(1, (time - times[low]) / (times[high] - times[low])));
      const count = offset ? 4 : 3;
      interpolate(pose[index], values, low*count, values, high*count, count, t, offset);
    }
  }
  function apply(pose, adjustBone, lift = 0, resolvePose) {
    for (const { index, parent, scale } of order) {
      localMatrix(local, pose[index], scale);
      if (parent < 0) world[index].set(local);
      else multiply(world[index], world[parent], local);
      if (adjustBone) adjustBone(index, world);
    }
    if(resolvePose)resolvePose(world);
    updateSkin(lift);
  }
  function updateSkin(lift=0) {
    for (let i = 0; i < bones.length; i++) {
      const bone = bones[i], m = skinMatrices[i];
      if (bone.inverse) multiply(m, world[bone.index], bone.inverse);
      else m.set(world[bone.index]);
      m[13] -= lift;
    }
  }
  const draw=paletteDraw(gl,shader,geometry,matrices,bones.length,authoredForm);
  return { rest, clips, sample, apply, updateSkin, draw, dispose, skinMatrices, surfaces, world, jawHinge,
    boneNames: bones.map(bone => model.nodes[bone.index].name),
    nodeIndex: name => model.nodes.findIndex(n => n.name === name) };
}


// Motion frames are joint-local. The authored golem lives in a shared bind space.
export function golemSkin(gl,shader,{arrays,indices,bind},normal,colour){
  const geometry=uploadGeometry(gl,arrays,indices,[]);
  const matrices=new Float32Array(bind.length*16);
  const joints=bind.map((_,i)=>matrices.subarray(i*16,i*16+16));
  const draw=paletteDraw(gl,shader,geometry,matrices,bind.length,'golem');
  Object.assign(geometry,{normal,colour,core:new Float32Array(4),growth:0});
  return {
    geometry,
    draw(frames,...args){
      for(let i=0;i<bind.length;i++)multiply(joints[i],frames[i],bind[i]);
      draw(...args);
    },
    dispose(){
      gl.deleteTexture(geometry.normal);
      gl.deleteTexture(geometry.colour);
      geometry.dispose();
    }
  };
}

const unlit=new Float32Array(4);
function paletteDraw(gl,shader,geometry,matrices,jointCount,authoredForm){
  const {vao,count,indexType}=geometry;
  const fibres=fibreTexture(gl);
  function draw(origin, basis, scale, wet = 0, target = shader) {
    gl.activeTexture(gl.TEXTURE4);
    gl.bindTexture(gl.TEXTURE_2D_ARRAY,fibres);
    gl.uniform1i(target.u('uFibreAtlas'),4);
    if(!paletteBuffers.has(gl)){
      const buffer=gl.createBuffer();
      gl.bindBuffer(gl.UNIFORM_BUFFER,buffer);
      gl.bufferData(gl.UNIFORM_BUFFER,MAX_JOINTS*64,gl.DYNAMIC_DRAW);
      paletteBuffers.set(gl,buffer);
    }
    const palette=paletteBuffers.get(gl);
    if(!palettePrograms.has(target)){
      const slot=gl.getUniformBlockIndex(target,'AnimalPalette');
      if(slot!==gl.INVALID_INDEX)gl.uniformBlockBinding(target,slot,0);
      palettePrograms.add(target);
    }
    gl.bindBuffer(gl.UNIFORM_BUFFER,palette);
    gl.bufferSubData(gl.UNIFORM_BUFFER,0,matrices.subarray(0,jointCount*16));
    gl.bindBufferBase(gl.UNIFORM_BUFFER,0,palette);
    gl.uniform1i(target.u('uAuthoredSkin'),Number(Boolean(authoredForm)));
    gl.uniform1i(target.u('uSkinMapped'),Number(!!geometry.normal));
    // Give each sampler type its own unit even for untextured wildlife.
    gl.uniform1i(target.u('uSkinColour'),21); gl.uniform1i(target.u('uSkinNormal'),22);
    gl.uniform1f(target.u('uGrowth'),geometry.growth||0);
    gl.uniform4fv(target.u('uCore'),geometry.core||unlit);
    if(authoredForm){
      gl.uniform3fv(target.u('uCoatBalance'),coatBalance[authoredForm]||UNIT);
      gl.activeTexture(gl.TEXTURE0+21);gl.bindTexture(gl.TEXTURE_2D,geometry.colour);
      gl.activeTexture(gl.TEXTURE0+22);gl.bindTexture(gl.TEXTURE_2D,geometry.normal);
    }
    gl.uniformMatrix3fv(target.u('uAnimalBasis'), false, basis);
    gl.uniform3fv(target.u('uAnimalOrigin'), origin);
    gl.uniform1f(target.u('uAnimalScale'), scale);
    gl.uniform1f(target.u('uAnimalWet'), wet);
    gl.bindVertexArray(vao);
    gl.drawElements(gl.TRIANGLES, count, indexType, 0);
  }
  return draw;
}
