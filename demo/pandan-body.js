// Axial sections in the shared quadruped bind space. The raised scapulae
// carry the mass above the forefeet, while the rear heel rolls onto the sole.
const trunk = [
  // back, midline height, half-width, rise to spine, depth to sternum
  [-16.4,20.9,4.2,3.6,3.7],[-14.6,20.0,5.3,5.9,6.1],
  [-12.6,19.4,6.65,7.75,8.4],[-10.4,18.9,7.40,9.05,9.3],
  [-8.1,18.15,7.65,9.55,9.25],[-5.5,17.6,7.35,8.95,8.55],
  [-2.2,17.1,6.95,8.15,7.8],[1.1,17.05,6.60,7.55,6.95],
  [4.2,17.15,6.85,7.1,6.8],[6.7,17.35,6.95,6.75,6.9],
  [8.9,17.7,6.25,6.1,6.45],[10.8,18.0,4.6,4.8,4.95],
  [12.05,18.25,2.5,2.65,2.85],[12.5,18.35,.54,.57,.62]
];
// Height, lateral centre, fore/aft centre, half-width, half-length.
const foreleg = [
  [.08,5.17,-11.25,1.60,2.0],[.36,5.17,-11.45,1.99,2.48],
  [1.24,5.12,-11.30,2.02,2.28],[2.0,5.10,-10.85,1.77,1.97],
  [3.45,5.02,-10.35,1.54,1.61],[5.5,4.98,-10.15,1.81,1.84],
  [8.1,4.94,-9.52,2.12,2.23],[10.6,5.0,-8.62,2.33,2.42],
  [13.15,5.22,-9.12,2.65,3.10],[15.7,5.16,-9.94,2.93,3.48],
  [18.8,4.68,-10.04,2.99,3.67],[21.7,3.92,-9.64,2.59,3.18],
  [23.3,3.32,-9.34,1.7,2.04]
];
const hindleg = [
  [.07,4.91,7.40,1.42,2.32],[.38,4.95,7.44,1.85,2.79],
  [1.17,4.96,7.63,1.86,2.59],[2.11,4.89,8.46,1.62,2.15],
  [3.45,4.77,9.30,1.46,1.70],[5.45,4.72,9.65,1.57,1.68],
  [7.35,4.71,8.86,1.75,1.99],[9.05,4.82,7.10,2.19,2.28],
  [11.25,4.94,5.66,2.59,2.71],[13.8,4.99,5.57,2.99,3.30],
  [16.3,4.68,6.12,3.12,3.72],[19.3,4.02,6.72,2.98,3.33],
  [21.65,3.34,6.8,2.05,2.50]
];
const spine = [[-16.4,7],[-14.7,6],[-12.1,5],[-9,4],[-5,3],[.6,2],[4.4,1],[11.5,0]];
const foreBones = [[.5,46],[1.65,45],[3.6,19],[9.1,19],[12.2,18],[16,17],[19.9,4],[23.3,4]];
const hindBones = [[.5,44],[1.9,43],[4.5,26],[7.9,25],[11.4,25],[15.6,24],[18.5,23],[21.65,1]];
function skinAt(value, keys, opposite=0) {
  let i=1;
  while(i<keys.length-1 && value>keys[i][0]) i++;
  const [a,first]=keys[i-1], [b,second]=keys[i];
  const t=Math.min(1,Math.max(0,(value-a)/(b-a)));
  // Right-side front leg bones follow the left by three slots. Hind legs
  // and the auxiliary paw bones follow their partners by four slots.
  const mirror=j=>!opposite||j<17 ? j : j+(j>=23 ? 4 : 3);
  return [[1-t,t,0,0],[mirror(first),mirror(second),0,0]];
}
// Cubic sections avoid a hard contour at the elbow, ribs or heel. Corners
// never wander in the longitudinal axis between two defined stations.
function stations(rows) {
  const samples=[];
  for(let k=0;k<rows.length-1;k++) {
    const a=rows[Math.max(0,k-1)],b=rows[k],c=rows[k+1],d=rows[Math.min(rows.length-1,k+2)];
    samples.push(b,b.map((v,i)=>i===0?(v+c[i])/2:(-a[i]+9*v+9*c[i]-d[i])/16));
  }
  samples.push(rows.at(-1));
  return samples;
}
export function buildPandanBody(vertex,indices,neckRim,dna,pigment,finish) {
  const sides=24, tau=2*Math.PI;
  const width=dna.build[0]/1.43;
  const sections=stations(trunk);
  function join(first,second,count,upward=false) {
    for(let i=0;i<count;i++) {
      const j=(i+1)%count;
      if(upward) indices.push(first+i,first+j,second+i,first+j,second+j,second+i);
      else indices.push(first+i,second+i,first+j,first+j,second+i,second+j);
    }
  }
  let prev;
  for(const [y,h,rx,top,bottom] of sections) {
    const [w,bones]=skinAt(y,spine);
    let base;
    for(let i=0;i<sides;i++) {
      const a=tau*i/sides,c=Math.cos(a),s=Math.sin(a);
      const x=width*rx*Math.sign(c)*Math.abs(c)**.90;
      const roll=Math.exp(-((y+10)**2)/12-((Math.abs(c)-.52)**2)/.052)*Math.max(0,s);
      const z=h+(s>0?top:bottom)*Math.sign(s)*Math.abs(s)**.93+.84*roll*dna.anatomy.shoulderScale;
      const id=vertex([x,y,z],[c,0,s],w,bones,pigment(x,y,z),finish);
      if(i===0)base=id;
      if(y===sections[0][0]) neckRim.set(i,id);
    }
    if(prev!==undefined) join(prev,base,sides);
    prev=base;
  }
  for(let i=1;i<sides-1;i++) indices.push(prev,prev+i+1,prev+i);
  for(const fore of [true,false]) for(const side of [-1,1]) {
    const limbSides=20, rows=stations(fore?foreleg:hindleg);
    prev=undefined;
    for(const [z,sideCentre,y,rx,ry] of rows) {
      const [w,bones]=skinAt(z,fore?foreBones:hindBones,side<0);
      let base;
      for(let i=0;i<limbSides;i++) {
        const a=tau*i/limbSides, c=Math.cos(a), s=Math.sin(a);
        const x=side*sideCentre*width+c*rx*width;
        const back=y+s*ry;
        const ankle=Math.max(0,Math.min(1,(6-z)/5));
        const colour=pigment(x,back,z).map(v=>v*(1-.48*ankle));
        const id=vertex([x,back,z],[c,s,0],w,bones,colour,finish);
        if(i===0)base=id;
      }
      if(prev!==undefined) join(prev,base,limbSides,true);
      else for(let i=1;i<limbSides-1;i++) indices.push(base,base+i+1,base+i);
      prev=base;
    }
    for(let i=1;i<limbSides-1;i++) indices.push(prev,prev+i,prev+i+1);
  }
}
