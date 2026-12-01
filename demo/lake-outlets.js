// The two lake outlets use the same surveyed sections for the riverbed,
// water surface and current. Distances are in metres from the lake mouth.
const smooth = (a,b,x) => {
  const t = Math.max(0,Math.min(1,(x-a)/(b-a)));
  return t*t*(3-2*t);
};

export const lakeOutlets = [
  { name: 'Willow Run', x: -20, z: -7.4, west: true, length: 54, fall: .92 },
  { name: 'Reedwater', x: -10.8, z: 23, west: false, length: 51, fall: .68 }
];
function bend(r,s) {
  return r.west ? 1.9*Math.sin(s*.12)+1.2*Math.sin(s*.235)
    : 3.7*Math.sin(s*.125)-1.2*Math.sin(s*.27)+.10*s;
}
export function outletPoint(r,s) {
  return r.west ? [r.x-s,r.z+bend(r,s)] : [r.x+bend(r,s),r.z+s];
}

// Cache the winding centreline and sections once. Habitat, terrain and
// shore-light bakes each visit these same stations hundreds of thousands of times.
for (const r of lakeOutlets) {
  r.sections=[];
  for(let i=0;i<=2*r.length;i++) {
    const s=.5*i, [x,z]=outletPoint(r,s), pool=smooth(r.length-12,r.length-3,s);
    const bar=.5+.5*Math.cos(s*.29);
    const dx=r.west?-1:(bend(r,s+.1)-bend(r,s-.1))*5;
    const dz=r.west?(bend(r,s+.1)-bend(r,s-.1))*5:1;
    const speed=(r.west?.81:.62)*smooth(1,10,s)*(1-.94*pool)/Math.hypot(dx,dz);
    r.sections.push({x,z,dx:dx*speed,dz:dz*speed,level:-r.fall*smooth(3,r.length-6,s),
      width:(r.west?2.25:2.95)+.53*bar+(r.west?2.0:3.15)*pool,
      depth:(r.west?.46+.20*bar:1.24+.60*bar)+(r.west?1.36:1.48)*pool});
  }
}

export function outletAt(x,z,terrain=false) {
  // The two bounding boxes are disjoint, including the full bank skirts.
  let r;
  if (x>=-89 && x<=-15 && z>=-24 && z<=9) r=lakeOutlets[0];
  else if(x>= (terrain?-52:-32) && x<=(terrain?36:16) && z>=18 && z<=(terrain?112:92)) r=lakeOutlets[1];
  else return null;
  const axis=r.west?r.x-x:z-r.z;
  const s=Math.min(r.length,Math.max(0,axis));
  const id=Math.min(r.sections.length-2,Math.floor(s*2)), t=s*2-id;
  const a=r.sections[id], b=r.sections[id+1];
  const cx=a.x+(b.x-a.x)*t, cz=a.z+(b.z-a.z)*t;
  const d=Math.hypot(x-cx,z-cz);
  const side=r.west?z-cz:x-cx;
  // An inside bar alternates banks through successive bends.
  let width=(a.width+(b.width-a.width)*t)*(1+.19*Math.sin(.21*s)*Math.tanh(side));
  // At the end of each run the current loses its grip. Willow scours a pocket
  // beneath its north bank. At Reedwater a broad, two-lobed backwater opens
  // on the eastern side of a lower bar. Both outer banks taper to the valley.
  const terminal=smooth(r.length-17,r.length-6,s);
  if(terminal>0) {
    const outward=Math.tanh(side*.65);
    const lobe=r.west ? .55-1.05*outward+.52*Math.cos((s-r.length+4)*.33)
      : 1.40+1.26*outward+1.03*Math.cos((s-r.length+2)*.48);
    width+=terminal*lobe;
  }
  const skirt=8+(terrain && !r.west ? 19*terminal*smooth(r.length-2,r.length+8,axis) : 0);
  if(d>=width+skirt) return null;
  return {x:cx,z:cz,d,width,skirt,depth:a.depth+(b.depth-a.depth)*t,
    level:a.level+(b.level-a.level)*t,dx:a.dx+(b.dx-a.dx)*t,dz:a.dz+(b.dz-a.dz)*t,
    mouth:smooth(1,11,axis),terminal,bankSide:side,west:r.west,station:s};
}
export function outletBed(site,ground,distanceFromTrail) {
  const {level,depth,width,d,mouth}=site;
  let bed=level-depth+depth*smooth(.12,1.,d/width)
    +.62*smooth(.87,1.45,d/width);
  if (site.terminal>0) {
    const edge=d/width, side=Math.tanh(site.bankSide);
    if(site.west) {
      // Outside the swimming lane the north side rises in two bedrock benches.
      const bench=smooth(.65,.84,edge)*(1-smooth(1.19,1.50,edge));
      const beds=.38+.74*smooth(.79,.88,edge)+.48*smooth(1.01,1.08,edge);
      bed+=site.terminal*bench*(.5-.5*side)*beds;
    } else {
      // A shallow shelf breaks up the east bank; light reaches its bed.
      const shelf=smooth(.38,.72,edge)*(1-smooth(.88,1.22,edge));
      bed+=site.terminal*shelf*(.52+.46*side)*(.58+.36*Math.cos(.43*site.station));
    }
  }
  // Feather the mouths into the old lake bed and leave the graded treads clear.
  const profile=bed+Math.min(0,ground-bed)*(1-mouth);
  const shoulder=smooth(1.25,3.4,distanceFromTrail);
  const original=(1-smooth(width+1.2,width+8,d))*shoulder;
  const extended=(1-smooth(width+1.2,width+(site.skirt??8),d))*shoulder;
  const land=original+(extended-original)*smooth(6,16,distanceFromTrail);
  return ground+(profile-ground)*land;
}
