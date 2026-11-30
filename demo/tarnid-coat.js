// Give neighbouring coat faces a shared lighting normal while keeping the
// breaks at sharply folded ears. Pigment boundaries can cross a smooth flank.
export function softenCoatNormals(positions, normals, colours) {
  const groups = new Map();
  for (let i=0; i<positions.length/3; i++) {
    if (!colours[4*i+3]) continue;
    const p = 3*i, key = positions[p]+','+positions[p+1]+','+positions[p+2];
    const group = groups.get(key);
    if (group) group.push(p);
    else groups.set(key,[p]);
  }
  const authored = normals.slice();
  for (const group of groups.values()) {
    for (const p of group) {
      const x = authored[p], y = authored[p+1], z = authored[p+2];
      let sx=0, sy=0, sz=0;
      for (const q of group) {
        const alignment=x*authored[q]+y*authored[q+1]+z*authored[q+2];
        const w=Math.max(0,Math.min(1,(alignment-0.45)*3));
        sx+=w*authored[q]; sy+=w*authored[q+1]; sz+=w*authored[q+2];
      }
      const blend=0.85/(Math.hypot(sx,sy,sz)||1);
      normals[p]=0.15*x+blend*sx; normals[p+1]=0.15*y+blend*sy; normals[p+2]=0.15*z+blend*sz;
    }
  }
}

// Guard-hair ribbons use the existing three groom bytes for their strand coordinates.
export const GUARD_HAIR = .78;
export const UNDERCOAT = .86;
export const LONG_HAIR = .72;
export const CORNEA = .30;
export const NOSE_LEATHER = .24;
export const PLUME_HAIR = .67;
export const PLUME_SKIN = .63;

// Four banks of guard hairs share the same texture on every animal. Each
// texel carries coverage and premultiplied shaft pigment, so the mip chain
// keeps fine, differently coloured fibres visible at grazing angles.
const fibreTextures = new WeakMap();
export function fibreTexture(gl) {
  if (fibreTextures.has(gl)) return fibreTextures.get(gl);
  const width=64, height=128, pixels=new Uint8Array(width*height*2*5);
  let state=0x19c732a1;
  const random=()=>((state=(Math.imul(state,1664525)+1013904223)>>>0)/4294967296);
  for(let bank=0;bank<4;bank++) {
    for(let strand=0;strand<64;strand++) {
      const root=(strand+random())/64;
      const locks=4+bank%3, cluster=Math.floor(root*locks);
      const mid=(cluster+.50+.10*Math.sin(3*cluster+bank))/locks;
      const flyaway=strand%9===2;
      const bend=(random()-.5)*.10, curl=(random()-.5)*.06;
      const groupBend=.075*Math.sin(2.45*cluster+1.3*bank);
      const end=flyaway?.94+.06*random():.46+.52*Math.sqrt(random());
      const radius=.42+.78*random(), tone=.12+.44*random()+.31*(.5+.5*Math.sin(cluster*2+bank));
      for(let y=0;y<height*end;y++) {
        const t=y/(height-1), progress=t/end;
        const x=(root+(mid-root)*(flyaway?.24:.84)*Math.sqrt(t)+(bend+groupBend)*Math.sin(Math.PI*t)+curl*Math.sin(6.*t))*width;
        const w=radius*(1-.78*progress*progress);
        for(let i=Math.max(0,Math.floor(x-w));i<=Math.min(width-1,Math.ceil(x+w));i++) {
          const a=Math.max(0,Math.min(1,w+.5-Math.abs(i+.5-x)))*Math.min(1,(1-progress)*12);
          const at=2*((bank*height+y)*width+i);
          pixels[at]=Math.round(255*a+(1-a)*pixels[at]);
          pixels[at+1]=Math.round(255*a*tone+(1-a)*pixels[at+1]);
        }
      }
    }
  }
  // A second layer of short, overlapping hairs tiles over the undercoat.
  // Wrap the strokes at both boundaries so grazing light never exposes a seam.
  const offset=4*height*width*2;
  // This tile's coverage channel is free on opaque skin. Bake the orbital
  // folds into it once; colour and eye shape are supplied by the family.
  for(let y=0;y<height;y++) for(let x=0;x<width;x++) {
    const u=(x+.5)/width, v=(y+.5)/height;
    const a=Math.atan2(2*v-1,2*u-1), r=Math.hypot(2*u-1,2*v-1);
    const fold=Math.sin(29*a+.88*Math.sin(7*a)+1.95*r);
    const fleck=Math.cos(53*a-3.2*r+.85*fold);
    const collar=Math.exp(-((r-.57-.034*fold)**2)/.0032);
    const at=offset+2*(y*width+x);
    pixels[at]=Math.round(132+37*fold+27*fleck+30*collar);
    pixels[at+1]=99;
  }
  for(let strand=0;strand<1400;strand++) {
    const rootX=random()*width, rootY=random()*height;
    const len=8+31*random(), bend=1.3+2.4*random(), drift=(random()-.42)*4;
    const tone=32+184*random(), w=.45+.85*random();
    for(let dy=0;dy<len;dy++) {
      const t=dy/len, y=(Math.floor(rootY)+dy)%height;
      const x=rootX+drift*t+bend*Math.sin(Math.PI*t);
      const radius=w*(1-.53*t);
      for(let i=Math.floor(x-radius);i<=Math.ceil(x+radius);i++) {
        const a=.78*Math.max(0,Math.min(1,radius+.5-Math.abs(x-i-.5)))*Math.sin(Math.PI*t)**.45;
        const at=offset+2*(y*width+(i+width)%width)+1;
        pixels[at]=Math.round(pixels[at]+(tone-pixels[at])*a);
      }
    }
  }
  // Longer changes in the lay sit under the fine shafts. Both repeat across
  // the tile and enter the same mip chain, including on lower-res displays.
  for(let y=0;y<height;y++) for(let x=0;x<width;x++) {
    const u=2*Math.PI*(x+.5)/width, v=2*Math.PI*(y+.5)/height;
    const lay=Math.cos(3*u+v+.62*Math.sin(v-2*u));
    const at=offset+2*(y*width+x)+1;
    pixels[at]=Math.round(Math.max(0,Math.min(255,pixels[at]+5*lay+3*Math.cos(5*u-2*v))));
  }
  const active=gl.getParameter(gl.ACTIVE_TEXTURE);
  const target=gl.TEXTURE_2D_ARRAY, texture=gl.createTexture();
  gl.activeTexture(gl.TEXTURE4);
  gl.bindTexture(target,texture);
  gl.texImage3D(target,0,gl.RG8,width,height,5,0,gl.RG,gl.UNSIGNED_BYTE,pixels);
  gl.texParameteri(target,gl.TEXTURE_MAG_FILTER,gl.LINEAR);
  gl.texParameteri(target,gl.TEXTURE_MIN_FILTER,gl.LINEAR_MIPMAP_LINEAR);
  gl.generateMipmap(target);
  if(Number.isInteger(active)) gl.activeTexture(active);
  fibreTextures.set(gl,texture);
  return texture;
}

// Relative shaft length, shoulder ruff and lift for the four groomed coats.
const coats = {
  plume:    { length: 1,    ruff: .38, lift: .92, tipping:[.32,.31,.29] },
  mineral:  { length: .91,  ruff: .55, lift: .82, tipping:[.66,.48,.34] },
  heavy:    { length: .72,  ruff: .24, lift: .72, tipping:[.58,.39,.22] },
  streamer: { length: .68,  ruff: .17, lift: .62, tipping:[.52,.52,.56] }
};

// Small, strand-masked guard-hair tufts. Sample the finished skin once, then carry
// its blended bone weights so the groom follows a stride or a spreading fan.
export function addTarnidCoat(values, indices, patches, dna, vertex, groom, pandan=null) {
  const [positions, normals, weights, joints, colours] = values;
  const {form,seed}=dna, coat=coats[form];
  let state = (seed ^ 0x7621bcad) >>> 0;
  function random() {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    return state / 4294967296;
  }
  const cross = (a,b) => [a[1]*b[2]-a[2]*b[1],a[2]*b[0]-a[0]*b[2],a[0]*b[1]-a[1]*b[0]];
  function unit(a) {
    const length=Math.hypot(...a)||1;
    return a.map(x=>x/length);
  }
  // Bind-space influence fades across the shoulder and stops above the toes.
  const saturate=x=>Math.max(0,Math.min(1,x));
  function pandanRegions(y,z) {
    const leg=saturate((13-z)/4)*saturate((z-1.25)/2);
    const neck=Math.exp(-((y+17.1)**2)/19)*saturate((z-10)/4);
    return [leg,neck];
  }
  for (const {start,end,tail,tangents,sides,dorsalRings,ear} of patches) {
    const pandanBody=Boolean(pandan) && !tail;
    for (let tri=start; tri<end; tri+=3) {
      const ids=indices.slice(tri,tri+3);
      const pts=ids.map(i=>positions.slice(i*3,i*3+3).map(x=>1000*x));
      const edges=pts.slice(1).map(p=>p.map((x,k)=>x-pts[0][k]));
      if(!tail && ids.every(id=>!colours[4*id+3] || colours[4*id+3]===Math.round(NOSE_LEATHER*65535))) continue;
      const ring=tail?Math.floor((tri-start)/(sides*6)):0;
      let density=tail ? .61 : .76;
      if(pandanBody) {
        const y=pts.reduce((s,p)=>s+p[1],0)/3;
        const [leg,neck]=pandanRegions(y,pts.reduce((s,p)=>s+p[2],0)/3);
        density=.65+.83*leg+1.4*neck+1.82*saturate((-y-16)/5);
      }
      const count=Math.hypot(...cross(...edges))*density;
      for (let n=Math.floor(count+random()); n>0; n--) {
        const u=Math.sqrt(random()), v=random(), bary=[1-u,u*(1-v),u*v];
        const sample=(array,stride,k)=>ids.reduce((sum,id,i)=>sum+bary[i]*array[id*stride+k],0);
        const root=[0,1,2].map(k=>sample(positions,3,k)*1000);
        const [x,y,z]=root;
        const face=!tail && y<-16.5;
        // Leave clear space for the lids, folded ears, nose and toe pads.
        if(!tail && (z<(pandanBody?1.7:2.2) || (!pandanBody && (y < -24.5 || (face && z>24)))
          || (pandanBody && face && sample(colours,4,3)<.72*65535)
          || (y>10 && ids.every(id=>joints[id*4]===31)))) continue;
        const normal=unit([0,1,2].map(k=>sample(normals,3,k)));
        const ruff=Math.exp(-((y+12)**2)/32);
        const bib=form==='plume' && !tail
          ? Math.exp(-((y+15.8)**2)/18-((z-16)**2)/32-x*x/32) : 0;
        const [leg,neck]=pandanBody?pandanRegions(y,z):[0,0];
        const lowerLimb=tail?0:saturate((13-z)/8);
        const body=saturate((z-4)/8);
        const rootWeight=tail?sample(weights,4,0):0;
        // Adjacent follicles share a sweep over the shoulder and breeches.
        // Both sides lie towards the belly. At the tail, follow its actual
        // centreline, including the turn down into Bracken's hanging pod.
        const lockWave=Math.sin(.53*y+.69*z+.32*Math.abs(x)+dna.phase);
        let lay, tailAlong, dorsalAngle;
        if(tail) {
          tailAlong=sample(groom,3,2)/255;
          const blend=saturate(tailAlong*(tangents.length-1)-ring);
          lay=tangents[ring].map((v,k)=>v+(tangents[ring+1][k]-v)*blend);
          if(dorsalRings) {
            const crown=dorsalRings[ring].angle+(dorsalRings[ring+1].angle-dorsalRings[ring].angle)*blend;
            const angle=Math.atan2(sample(groom,3,1)-127,sample(groom,3,0)-127)-crown;
            dorsalAngle=Math.atan2(Math.sin(angle),Math.cos(angle));
            // Part the hair at the crest and comb it back and out on either side.
            const across=cross(normal,lay), splay=.68*Math.sin(dorsalAngle*1.9)*saturate(1-Math.abs(dorsalAngle)/1.35);
            lay=lay.map((v,k)=>v+splay*across[k]);
            lay[0]+=.48*normal[0]*(1-rootWeight)**3;
          }
        } else {
          const mantleFall=pandanBody?1.05*saturate(.35+.6*normal[0]*Math.sign(x)):0;
          const fall=mantleFall+1.65*ruff+2.55*lowerLimb+2.8*bib+2.0*leg+.47*neck;
          lay=[x*(face?.40:.037+.11*ruff),1-.64*leg+.68*neck,-.25-fall+.32*lockWave];
          if(pandanBody && face) {
            const cap=saturate((z-21)/4);
            lay=[x*(.35+.15*cap),.74+.95*cap,-.82+.74*cap+.20*lockWave];
          }
        }
        const alongNormal=lay.reduce((sum,v,k)=>sum+v*normal[k],0);
        const direction=unit(lay.map((v,k)=>v-normal[k]*alongNormal));
        const side=unit(cross(normal,direction));
        // Keep a very short nap around the eye, grading into longer cheeks.
        const orbitY=pandanBody?pandan.orbitY:-22.3-2.3*(dna.build[1]-1);
        const orbitZ=pandanBody?pandan.orbitZ:21.05+2.5*(dna.build[0]-1);
        const eyeMask=face?Math.exp(-((y-orbitY)**2)/2.2-((z-orbitZ)**2)/.69):0;
        if(eyeMask>.65) continue;
        const cheek=pandanBody?.42+.91*saturate((y+25.4)/4.5)*(1-eyeMask)
          :.42+1.0*saturate((y+23.8)/4)*(1-eyeMask);
        const coatLength=face?cheek:.80+body*(1.36+(.65+coat.ruff)*ruff);
        const bodyLength=coat.length*(coatLength+2.4*bib)+(.33+.57*saturate((z-3)/6))*leg+.78*neck;
        const bottomNap=tail && form==='heavy' ? .95-.53*saturate(-normal[2]) : 1;
        const tailLength=(2.75-.95*rootWeight**5+(form==='plume'?.64*(1-rootWeight)**3:0))*bottomNap;
        const length=(ear?.47:tail?tailLength:bodyLength)*(.68+.59*random()+.10*lockWave);
        const width=length*(tail?.088+.061*random():.061+.042*random())*(1-.24*neck-.16*leg)*(1-.26*bib)
          *(pandanBody && face?.81:1);
        const variation=random();
        const pigment=pandanBody && y>-16 && z>18 ? pandan.backColor(x,y,z) : [0,1,2].map(k=>sample(colours,4,k)/65535);
        const lockShade=.89+.15*lockWave;
        const tone=(tail?.66+.57*variation:.73+.48*variation)*lockShade*(1-.18*eyeMask);
        const color=pigment.map(c=>c*tone);
        // Pale guard tips occur in broken groups across the exposed mantle.
        // The insulating hair beneath them holds the local coat colour.
        const exposed=tail?1:saturate(.43+.7*normal[2])*body;
        const tipping=exposed*(.035+.36*variation**5)*(.65+.35*lockWave);
        const shaftColor=color.map((c,k)=>c+(coat.tipping[k]-c)*tipping*.40);
        const tipColor=color.map((c,k)=>c+(coat.tipping[k]-c)*tipping);
        if(dorsalRings && Math.abs(dorsalAngle)<1.23) {
          const part=Math.abs(dorsalAngle+.11*Math.sin(8*tailAlong+dna.phase));
          const band=Math.sin(Math.PI*saturate((tailAlong-.21)/.74))**1.3;
          const ice=Math.exp(-7*part*part), flax=Math.exp(-9*(part-.62)**2);
          const blue=ice>.81*flax, density=(blue?ice:flax)*band;
          // Separate pigmented guard hairs emerge from charcoal follicles.
          // Even through a bright lock, dark hairs show between the light ends.
          if(variation>1-(blue?.83:.77)*density) {
            const gain=(blue?.68:.64)*density*(.84+.16*lockWave);
            for(let k=0;k<3;k++) {
              const shade=blue?.86*dna.lumen[k]+.14*dna.bib[k]:dna.bib[k];
              shaftColor[k]+=(shade-shaftColor[k])*gain;
              tipColor[k]+=(shade-tipColor[k])*gain*.68;
            }
          }
        }
        const influence=new Map();
        ids.forEach((id,i)=>{
          for(let k=4*id;k<4*id+4;k++) if(weights[k]) influence.set(joints[k],(influence.get(joints[k])||0)+weights[k]*bary[i]);
        });
        const bones=[...influence].sort((a,b)=>b[1]-a[1]).slice(0,4);
        const sum=bones.reduce((s,b)=>s+b[1],0);
        while(bones.length<4) bones.push([0,0]);
        const w=bones.map(b=>b[1]/sum), j=bones.map(b=>b[0]);
        const phase=Math.round(255*variation);
        let alongPlume;
        if(dorsalRings) {
          // A wet plume folds and narrows. Its longer guard-hair tips must
          // follow the skin farther down the shaft than their follicles do.
          const delta=dorsalRings[ring+1].center.map((v,k)=>v-dorsalRings[ring].center[k]);
          const arc=(dorsalRings.length-1)*delta.reduce((sum,v)=>sum+v*v,0);
          alongPlume=length*delta.reduce((sum,v,k)=>sum+v*direction[k],0)/arc;
        }
        function tuft(d,s,h,u,tint,surfaceNormal=normal) {
          const p=root.map((v,k)=>v+length*(d*direction[k]+h*normal[k])+s*width*side[k]);
          let skinWeights=w, skinJoints=j;
          if(dorsalRings) {
            const end=saturate(tailAlong+d*alongPlume);
            const distal=saturate(1-rootWeight+end*end*(3-2*end)-tailAlong*tailAlong*(3-2*tailAlong));
            skinWeights=[1-distal,distal,0,0];
            skinJoints=[31,joints[4*ids[0]+1],0,0];
          }
          const id=vertex(p,surfaceNormal,skinWeights,skinJoints,tint,dorsalRings?PLUME_HAIR:GUARD_HAIR);
          groom[3*id]=Math.round(255*u);
          groom[3*id+1]=Math.round(255*d);
          groom[3*id+2]=phase;
          return id;
        }
        const curl=.86*lockWave+.55*(variation-.5);
        const lift=tail?.95:coat.lift*(1-.35*lowerLimb);
        const leftNormal=unit(normal.map((v,k)=>v-.22*side[k]));
        const rightNormal=unit(normal.map((v,k)=>v+.22*side[k]));
        const left=tuft(0,-1,-.018,0,color,leftNormal), right=tuft(0,1,-.018,1,color,rightNormal);
        const tip=tuft(1,1.60*curl-.25,.17*lift,.36,tipColor);
        if(length<1.0) {
          indices.push(left,tip,right);
          continue;
        }
        const midLeft=tuft(.56,curl-.79,.13*lift,.10,shaftColor,leftNormal);
        const midRight=tuft(.56,curl+.79,.13*lift,.90,shaftColor,rightNormal);
        indices.push(left,midLeft,right,right,midLeft,midRight);
        if(length>1.75 && variation>.45) {
          const part=tuft(.64,curl,.18*lift,.51,shaftColor);
          const fringe=tuft(.85,1.48*curl+.64,.22*lift,.78,tipColor,rightNormal);
          indices.push(midLeft,part,midRight,midLeft,tip,part,part,fringe,midRight);
        } else indices.push(midLeft,tip,midRight);
      }
    }
  }
}
