import { UNDERCOAT } from './tarnid-coat.js';

// Width changes follow the load-bearing muscles of the existing rig. The paw
// and toe joints keep their authored hinges through walking and paddling.
const profiles = {
  plume:    { forearm:.33, thigh:.25, hock:.26, toes:4, innerThumb:true, reach:.65, arch:.96, nail:.52 },
  mineral:  { forearm:.43, thigh:.41, hock:.43, toes:4, reach:.72, arch:1.04, nail:.49 },
  heavy:    { forearm:.21, thigh:.24, hock:.24, toes:5, reach:1.05, arch:.86, nail:.73 },
  streamer: { forearm:.26, thigh:.44, hock:.37, toes:4, reach:.53, arch:1.12, nail:.27 }
};

export function pawToeCount(species) {
  if (species.id === 'Horse_White') return 0;
  const paw=profiles[species.form];
  return paw ? paw.toes+Number(Boolean(paw.innerThumb)) : 3;
}

export function sculptLeg(p,x,y,z,weight,form) {
  if(!weight || z<=2 || z>=16) return;
  const leg=profiles[form], front=y<0;
  const muscle=Math.exp(-(((z-(front?9.6:12))/(front?2.8:3.0))**2));
  const joint=Math.exp(-(((z-(front?2.9:7.5))/(front?1.05:1.3))**2));
  const wrist=Math.exp(-(((z-(front?4.5:4.9))/1.55)**2));
  // Work about the individual limb axis, so widening the calf does not
  // move the whole leg out from underneath the body.
  const across=x-Math.sign(x)*(front?3.17:3.35);
  p[0]+=weight*across*((front?leg.forearm:leg.thigh)*muscle-.13*wrist);
  p[1]+=weight*((front?.38:-.54)*muscle+(front?.15:leg.hock)*joint);
}

// Measure the four skinned toe boxes after the family and seed sculpts.
// Use the same toe joint as the sole when the paw rolls off the trail.
export function toeBoxes(values) {
  const [positions,,weights,joints,colours]=values, boxes=new Map();
  for(let i=0;i<positions.length/3;i++) {
    const b=i*4, joint=joints[b];
    if(weights[b]<.51 || joint<44 || joint>50 || joint%2) continue;
    const x=positions[i*3]*1000, y=positions[i*3+1]*1000, z=positions[i*3+2]*1000;
    let box=boxes.get(joint);
    if(!box) {
      box={left:x,right:x,front:y,back:y,top:z,colour:[0,0,0],count:0};
      boxes.set(joint,box);
    }
    box.left=Math.min(box.left,x); box.right=Math.max(box.right,x);
    box.front=Math.min(box.front,y); box.back=Math.max(box.back,y);
    box.top=Math.max(box.top,z);
    for(let k=0;k<3;k++) box.colour[k]+=colours[b+k]/65535;
    box.count++;
  }
  return boxes;
}

const toeRings = [
  // Length, width, bottom and top of each furry knuckle relative to the pad.
  [0,.64,.22,.74],[.32,1,.05,1],[.61,1.05,.02,.91],
  [.85,.84,.025,.73],[.98,.49,.09,.55],[1,.12,.18,.39]
];
const clawRings = [[0,.88,.48],[.43,.96,.48],[.78,.60,.32],[1,.04,.18]];

export function addPaw(box,joint,form,bib,vertex,indices,contactIndices) {
  const leg=profiles[form], count=leg.toes, sides=8;
  const step=(box.right-box.left)/count, centre=(box.left+box.right)/2;
  const rootY=box.front+.56*(box.back-box.front), pigment=box.colour.map(v=>v/box.count);
  const horn=pigment.map((v,k)=>.025+.12*v+(form==='plume'?.23:.10)*bib[k]);
  const skin=[1,0,0,0], bones=[joint,0,0,0];
  function stitch(id,k) {
    const j=id-k+(k+1)%sides;
    indices.push(id-sides,j-sides,id,j-sides,j,id);
  }
  for(let toe=0;toe<count+Number(Boolean(leg.innerThumb));toe++) {
    const thumb=toe===count, inward=-Math.sign(centre);
    const lane=toe-(count-1)/2, outer=Math.abs(lane)/((count-1)/2);
    const rootX=centre+(thumb ? inward*step*1.77 : lane*step*.84);
    const startY=thumb ? rootY+.17*(box.back-box.front) : rootY;
    const tipY=thumb ? startY-.46*(box.back-box.front) : box.front-leg.reach*(1.48-.78*outer);
    const sweep=thumb ? inward*.57*step : lane*step*(form==='heavy'?.30:.22);
    const height=box.top*leg.arch*(1-.14*outer), width=(thumb?.40:.53)*step;
    const start=indices.length;
    for(let r=0;r<toeRings.length;r++) {
      const [t,radius,low,high]=toeRings[r];
      for(let k=0;k<sides;k++) {
        const a=2*Math.PI*k/sides, nx=Math.cos(a), nz=Math.sin(a);
        const p=[rootX+t*t*sweep+width*radius*nx,startY+(tipY-startY)*t,
          height*(low+(high-low)*(.5+.5*nz))];
        const tint=pigment.map((v,c)=>v*(.70+.30*(1-Math.abs(nx)))+.07*bib[c]*Math.max(0,nz));
        const id=vertex(p,[nx,-.55*t*t,nz],skin,bones,tint,UNDERCOAT);
        if(r) stitch(id,k);
      }
    }
    // The broad digits touch grass and water. The small nail is cosmetic.
    for(let i=start;i<indices.length;i++) contactIndices.push(indices[i]);
    for(let r=0;r<clawRings.length;r++) {
      const [t,radius,level]=clawRings[r];
      for(let k=0;k<sides;k++) {
        const a=2*Math.PI*k/sides, nx=Math.cos(a), nz=Math.sin(a);
        const p=[rootX+sweep*(1+.15*t)+width*.44*radius*nx,
          tipY+.22-leg.nail*t,height*level+width*.37*radius*nz];
        const id=vertex(p,[nx,-.36*t,nz],skin,bones,horn,0);
        if(r) stitch(id,k);
      }
    }
  }
}
