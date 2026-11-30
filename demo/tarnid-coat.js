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

// Relative shaft length, shoulder ruff and lift for the four groomed coats.
const coats = {
  plume:    { length: 1,    ruff: .38, lift: .92, tipping:[.32,.31,.29] },
  mineral:  { length: .91,  ruff: .55, lift: .82, tipping:[.66,.48,.34] },
  heavy:    { length: .96,  ruff: .26, lift: .88, tipping:[.58,.39,.22] },
  streamer: { length: .68,  ruff: .17, lift: .62, tipping:[.52,.52,.56] }
};

// Small, opaque guard-hair tufts. Sample the finished skin once, then carry
// its blended bone weights so the groom follows a stride or a spreading fan.
export function addTarnidCoat(values, indices, patches, dna, vertex, groom, pandanBackColor=null) {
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
  for (const {start,end,tail,tangents,sides} of patches) {
    const pandanBody=Boolean(pandanBackColor) && !tail;
    for (let tri=start; tri<end; tri+=3) {
      const ids=indices.slice(tri,tri+3);
      const pts=ids.map(i=>positions.slice(i*3,i*3+3).map(x=>1000*x));
      const edges=pts.slice(1).map(p=>p.map((x,k)=>x-pts[0][k]));
      if(!tail && ids.every(id=>!colours[4*id+3])) continue;
      const ring=tail?Math.floor((tri-start)/(sides*6)):0;
      let density=tail ? .61 : .76;
      if(pandanBody) {
        const [leg,neck]=pandanRegions(pts.reduce((s,p)=>s+p[1],0)/3,pts.reduce((s,p)=>s+p[2],0)/3);
        density+=1.35*leg+2.0*neck;
      }
      const count=Math.hypot(...cross(...edges))*density;
      for (let n=Math.floor(count+random()); n>0; n--) {
        const u=Math.sqrt(random()), v=random(), bary=[1-u,u*(1-v),u*v];
        const sample=(array,stride,k)=>ids.reduce((sum,id,i)=>sum+bary[i]*array[id*stride+k],0);
        const root=[0,1,2].map(k=>sample(positions,3,k)*1000);
        const [x,y,z]=root;
        const face=!tail && y<-16.5;
        // Leave clear space for the lids, folded ears, nose and toe pads.
        if(!tail && (z<(pandanBody?1.7:2.2) || y < -24.5 || (face && z>24)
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
        let lay;
        if(tail) {
          const next=ids.reduce((s,id,i)=>s+bary[i]*groom[3*id+2]/255,0);
          const blend=saturate(next*(tangents.length-1)-ring);
          lay=tangents[ring].map((v,k)=>v+(tangents[ring+1][k]-v)*blend);
          if(form==='plume') lay[0]+=.48*normal[0]*(1-rootWeight)**3;
        } else {
          const fall=1.65*ruff+2.55*lowerLimb+2.8*bib+2.0*leg+.47*neck;
          lay=[x*(face?.40:.037+.11*ruff),1-.64*leg+.68*neck,
            -.25-fall+.32*lockWave];
        }
        const alongNormal=lay.reduce((sum,v,k)=>sum+v*normal[k],0);
        const direction=unit(lay.map((v,k)=>v-normal[k]*alongNormal));
        const side=unit(cross(normal,direction));
        // Keep a very short nap around the eye, grading into longer cheeks.
        const orbitY=-22.3-2.3*(dna.build[1]-1), orbitZ=21.05+2.5*(dna.build[0]-1);
        const eyeMask=face?Math.exp(-((y-orbitY)**2)/2.2-((z-orbitZ)**2)/.69):0;
        if(eyeMask>.65) continue;
        const cheek=.42+1.0*saturate((y+23.8)/4)*(1-eyeMask);
        const coatLength=face?cheek:.80+body*(1.36+(.65+coat.ruff)*ruff);
        const bodyLength=coat.length*(coatLength+2.4*bib)+(.45+.85*saturate((z-3)/6))*leg+1.1*neck;
        const tailLength=2.75-.95*rootWeight**5+(form==='plume'?.64*(1-rootWeight)**3:0);
        const length=(tail?tailLength:bodyLength)*(.68+.59*random()+.10*lockWave);
        const width=length*(tail?.088+.061*random():.061+.042*random())*(1-.24*neck-.16*leg)*(1-.26*bib);
        const variation=random();
        const pigment=pandanBody && y>-16 && z>18 ? pandanBackColor(x,y,z) : [0,1,2].map(k=>sample(colours,4,k)/65535);
        const tone=(tail?.75+.49*variation:.82+.37*variation)*(1-.18*eyeMask);
        const color=pigment.map(c=>c*tone);
        // Pale guard tips occur in broken groups across the exposed mantle.
        // The insulating hair beneath them holds the local coat colour.
        const exposed=tail?1:saturate(.43+.7*normal[2])*body;
        const tipping=exposed*(.035+.36*variation**5)*(.65+.35*lockWave);
        const shaftColor=color.map((c,k)=>c+(coat.tipping[k]-c)*tipping*.40);
        const tipColor=color.map((c,k)=>c+(coat.tipping[k]-c)*tipping);
        const influence=new Map();
        ids.forEach((id,i)=>{
          for(let k=4*id;k<4*id+4;k++) if(weights[k]) influence.set(joints[k],(influence.get(joints[k])||0)+weights[k]*bary[i]);
        });
        const bones=[...influence].sort((a,b)=>b[1]-a[1]).slice(0,4);
        const sum=bones.reduce((s,b)=>s+b[1],0);
        while(bones.length<4) bones.push([0,0]);
        const w=bones.map(b=>b[1]/sum), j=bones.map(b=>b[0]);
        const phase=Math.round(255*variation);
        function tuft(d,s,h,u,tint,surfaceNormal=normal) {
          const p=root.map((v,k)=>v+length*(d*direction[k]+h*normal[k])+s*width*side[k]);
          const id=vertex(p,surfaceNormal,w,j,tint,GUARD_HAIR);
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
