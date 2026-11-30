// Relative shaft length, shoulder ruff and lift for the four groomed coats.
const coats = {
  plume:    { length: 1,    ruff: .38, lift: .92 },
  mineral:  { length: .91,  ruff: .55, lift: .82 },
  heavy:    { length: .96,  ruff: .26, lift: .88 },
  streamer: { length: .68,  ruff: .17, lift: .62 }
};

// Small, opaque guard-hair tufts. Sample the finished skin once, then carry
// its blended bone weights so the groom follows a stride or a spreading fan.
export function addTarnidCoat(values, indices, patches, seed, vertex, form, pandanBackColor=null) {
  const [positions, normals, weights, joints, colours] = values;
  const coat = coats[form];
  let state = (seed ^ 0x7621bcad) >>> 0;
  function random() {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    return state / 4294967296;
  }
  const cross = (a,b) => [a[1]*b[2]-a[2]*b[1],a[2]*b[0]-a[0]*b[2],a[0]*b[1]-a[1]*b[0]];
  const unit = a => a.map(x=>x/(Math.hypot(...a)||1));
  // Bind-space influence fades across the shoulder and stops above the toes.
  const saturate=x=>Math.max(0,Math.min(1,x));
  function pandanRegions(y,z) {
    const leg=saturate((13-z)/4)*saturate((z-1.25)/2);
    const neck=Math.exp(-((y+17.1)**2)/19)*saturate((z-10)/4);
    return [leg,neck];
  }
  for (const {start,end,tail} of patches) {
    const pandanBody=Boolean(pandanBackColor) && !tail;
    for (let tri=start; tri<end; tri+=3) {
      const ids=indices.slice(tri,tri+3);
      const pts=ids.map(i=>positions.slice(i*3,i*3+3).map(x=>1000*x));
      const edges=pts.slice(1).map(p=>p.map((x,k)=>x-pts[0][k]));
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
        const face=Boolean(pandanBackColor) && !tail && y < -16.5;
        if (!tail && (z<(pandanBody?1.7:3) || (face ? y < -23.5 : y < -22 || (y < -17 && z>20.4)) || (y>10 && ids.every(id=>joints[id*4]===31)))) continue;
        const normal=unit([0,1,2].map(k=>sample(normals,3,k)));
        // The ruff falls down from the neck; the saddle lies toward the rump.
        const ruff = Math.exp(-((y+12)**2)/32);
        const lay=face ? [x*.48,1,-.85] : tail ? [x,y-8,z-19.5] : [x*(.035+.12*ruff),1,-.4-1.3*ruff];
        if(tail && form==='plume') {
          // Comb the distal fringe toward each side of its own plume.
          const crown=ids.reduce((sum,id,i)=>sum+bary[i]*weights[id*4+1],0);
          lay[0]+=11*normal[0]*crown**3;
        }
        const [leg,neck]=pandanBody?pandanRegions(y,z):[0,0];
        const bib=form==='plume' && !tail
          ? Math.exp(-((y+15.8)**2)/18-((z-16)**2)/32-x*x/32) : 0;
        lay[2]-=3*bib;
        lay[1]*=1-.64*leg;
        lay[1]+=.82*neck;
        lay[2]-=2.7*leg+.52*neck;
        // Hair streams over the shoulder, then falls toward the wrist or hock.
        const lowerLimb=tail?0:saturate((13-z)/8);
        lay[2]-=2.2*lowerLimb;
        const alongNormal=lay.reduce((sum,x,k)=>sum+x*normal[k],0);
        const direction=unit(lay.map((x,k)=>x-normal[k]*alongNormal));
        const side=unit(cross(normal,direction));
        // Short velvet on the legs grades into a fuller, close-lying chest coat.
        const body=Math.max(0,Math.min(1,(z-4)/8));
        const coatLength=face ? .50+.82*Math.max(0,Math.min(1,(y+22)/3)) : .82+body*(1.36+.62*ruff);
        // Joint 31 carries both the rump and the plume roots. Follow its weight
        // to grade the short dark guard hairs into the fuller tail groom.
        const baseWeight=tail?ids.reduce((sum,id,i)=>sum+bary[i]*weights[id*4],0):0;
        const rootMix=baseWeight**5;
        const length=(tail ? 2.8-.95*rootMix+(form==='plume'?.64*(1-baseWeight)**3:0) : coat.length*(coatLength+coat.ruff*ruff*body+2.4*bib)+(.45+.85*saturate((z-3)/6))*leg+1.20*neck)*(.62+random()*.72);
        const width=length*(tail?.11+.07*random():.046+.040*random())*(1-.30*neck-.15*leg)*(1-.35*bib);
        const tone=tail?.90+random()*(1.12-.68*rootMix):.86+random()*.42;
        const pigment=pandanBody && y>-16 && z>18 ? pandanBackColor(x,y,z) : [0,1,2].map(k=>sample(colours,4,k)/65535);
        const color=pigment.map(c=>c*tone);
        // Neighboring guard hairs catch a narrow, warm highlight along each lock.
        const glint=tail?0:Math.max(body,.75*leg)*(.5+.5*Math.sin(4*x+1.8*z+.28*y))**3;
        const shaftColor=tail?color:color.map((c,k)=>c*(1+.23*glint)+glint*[.008,.007,.006][k]);
        const influence=new Map();
        ids.forEach((id,i)=>{
          for(let k=4*id;k<4*id+4;k++) if(weights[k]) influence.set(joints[k],(influence.get(joints[k])||0)+weights[k]*bary[i]);
        });
        const bones=[...influence].sort((a,b)=>b[1]-a[1]).slice(0,4);
        const sum=bones.reduce((s,b)=>s+b[1],0);
        while(bones.length<4) bones.push([0,0]);
        const w=bones.map(b=>b[1]/sum), j=bones.map(b=>b[0]);
        const tuft=(d,s,h,pigment=color,surfaceNormal=normal)=>vertex(
          root.map((x,k)=>x+length*(d*direction[k]+h*normal[k])+s*width*side[k]),surfaceNormal,w,j,pigment);
        if (tail) {
          const a=tuft(0,-1,-.025), b=tuft(0,1,-.025);
          const ridge=tuft(.48,.13,.24), tip=tuft(1,0,.39,color.map(c=>c*1.12+.006));
          indices.push(a,ridge,b, a,tip,ridge, ridge,tip,b);
        } else {
          // An open, bent ribbon holds its width through the shaft and tapers at the end.
          const curl=1.25*Math.sin(x*.7+y*.4+z*.3);
          const lift=coat.lift*(1-.30*lowerLimb);
          // A shallow convex shaft rolls the valley light across the hair.
          const leftNormal=unit(normal.map((v,k)=>v-.19*side[k]));
          const rightNormal=unit(normal.map((v,k)=>v+.19*side[k]));
          const left=tuft(0,-1,-.012), right=tuft(0,1,-.012);
          const midLeft=tuft(.56,curl-.64,.16*lift,shaftColor,leftNormal), midRight=tuft(.56,curl+.64,.16*lift,shaftColor,rightNormal);
          const tip=tuft(1,1.65*curl,.20*lift,shaftColor.map(c=>c*1.055+.002));
          indices.push(left,midLeft,right, right,midLeft,midRight, midLeft,tip,midRight);
        }
      }
    }
  }
}
