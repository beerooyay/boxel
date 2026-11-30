import { archCrestOffset, archLookout, archStrike, hollowArch } from './landmarks.js';

// A remnant of tilted beds on the eastern shelf. Each station is a cut across
// the strike: distance, crest, ceiling of the eroded opening, half thickness.
const sections = [
  [-25.4,-2,-8,.55], [-24.6,1.5,-8,1.4], [-23.5,4.2,-8,2.8], [-22.4,7.5,-8,4.2],
  [-21,10.3,-8,5.0], [-19.4,14.5,-8,5.7], [-17.2,15.3,-8,6.1],
  [-16.3,22.5,-7,5.6], [-13.5,22,-6,5.1], [-12.2,21.9,-3,4.7],
  [-11.8,21.4,5.5,4.1], [-11.0,20.9,11.5,3.9], [-10.1,20.7,13.4,3.8],
  [-8.7,20.6,13.2,3.9], [-7.3,21.0,15.3,3.7], [-3.3,20.7,15.1,3.5],
  [-2.6,19.4,14.5,3.8], [1.6,19.3,14.7,3.4], [4.7,18.8,14.5,3.1],
  [5.5,18.7,13.4,3.2], [9.7,18.4,13.3,3.8], [11.8,18.6,11.2,4.0],
  [14.1,18.0,10.7,4.1], [15.8,16.4,7.4,4.7], [17.4,16.6,6.2,5.3],
  [19.4,15.3,2.8,5.6], [20.6,15.0,-3.5,6.2], [22.7,16.7,-7,6.5],
  [24.2,16.8,-8,6.5], [25.0,13.7,-8,6.0], [28.2,13.2,-8,5.1],
  [30,10.1,-8,4.6], [34,9.2,-8,4.8], [36.2,5.1,-8,4], [39,4.5,-8,3.4], [43,-2,-8,2.2],
];
// The front lip projects over an undercut, the cap tips away and the back
// face fractures differently. The two walls do not mirror each other.
const contour = [
  [0.49,0.00], [0.83,0.07], [0.97,0.26], [0.89,0.46], [1.09,0.50],
  [0.99,0.63], [0.90,0.79], [0.98,0.82], [0.68,0.96], [0.26,1.00], [0,0.996],
  [-0.35,0.97], [-0.70,0.92], [-0.99,0.75], [-0.91,0.53],
  [-1.02,0.46], [-0.99,0.26], [-0.76,0.12], [-0.39,0.045], [0,-0.02],
];
const [centerX,centerZ] = hollowArch;
const [strikeX,strikeZ] = archStrike;

export function createRidgeArch(groundAt) {
  const base = groundAt(centerX,centerZ);
  const positions = [], faces = [];
  function cut(offset, u, crest, ceiling, depth) {
    const bend = Math.sin(0.155*u+0.4)*1.2 + u*0.055 + offset;
    for (const [across,h] of contour) {
      const fracture = Math.sin(u*1.48+across*0.78+h*1.12);
      const bedding = 0.35*Math.sin(0.42*crest*h+u*0.21) + 0.29*Math.sin(u*0.67+h*4.8);
      // The cap projects lakeward at the western abutment. Grow only its
      // upper beds so the opening and the talus below keep their old shape.
      const apron=offset===0 ? Math.max(0,1-((u-archLookout.along)/7.2)**2) : 0;
      const cap=Math.max(0,(h-.72)/.28)*apron;
      const d = bend + across*(depth + 0.23*fracture + bedding + cap*(across>0 ? 4.0 : 1.9)) + 0.56*(h-0.45);
      const x = strikeX*u-strikeZ*d, z = strikeZ*u+strikeX*d;
      // Buried feet reach into the actual hillside, even where the slope
      // falls away into water. Only the arch itself has a suspended soffit.
      const bottom = ceiling < -1 ? Math.min(ceiling,groundAt(centerX+x,centerZ+z)-base-1.4) : ceiling;
      let y = bottom+(crest-bottom)*h + fracture*0.23 + 0.27*across
              + 0.18*Math.sin(2.3*u-3.1*h+across);
      // Weathering cut a continuous bench near the upper edge of the main
      // bed. The edges and overhangs retain their fractured cross-section.
      if (offset===0 && h>0.90 && u>-18 && u<26) {
        const side=d-archCrestOffset(u), width=2.85+apron*(side>0 ? 4.9 : 2.8);
        const lateral=Math.max(0,Math.min(1,(width-Math.abs(side))/1.1));
        const weight=lateral*Math.min(1,(u+18)/1.7,(26-u)/3);
        const tread=16.55+0.152*(26-Math.max(0,u+4))+0.08*Math.sin(u*.49)+0.035*d;
        y+=(tread-y)*weight;
      }
      // The western toe and its companion fin weather into the meadow above
      // the bank. Bury the end ring so the player sees a taper at ground level.
      if (u < -22) {
        const taper=Math.min(1,(-22-u)/(offset===0?3.4:2.6));
        const grade=groundAt(centerX+x,centerZ+z)-base-0.45;
        y+=(Math.min(y,grade)-y)*taper*taper*(3-2*taper);
      }
      positions.push(x,y,z);
    }
  }
  function sheet(stations, offset = 0) {
    const first = positions.length/3, size = contour.length;
    for (let i=0; i<stations.length-1; i++) {
      const a=stations[i], b=stations[i+1], steps=Math.ceil((b[0]-a[0])/1.25);
      for (let j=0; j<steps; j++) cut(offset,...a.map((v,k) => v+(b[k]-v)*j/steps));
    }
    cut(offset,...stations[stations.length-1]);
    const end = positions.length/3;
    for (let start=first; start<end-size; start+=size) {
      for (let j=0; j<size; j++) {
        const a=start+j, b=start+(j+1)%size;
        faces.push(a,a+size,b, b,a+size,b+size);
      }
    }
    for (let j=1; j<size-1; j++) {
      faces.push(first,first+j,first+j+1, end-size,end-size+j+1,end-size+j);
    }
  }
  sheet(sections);
  // Remnant fins and talus benches at the two ends expose the same dipping beds.
  sheet([[-24.6,-2,-9,.6],[-23.8,2.1,-8,1.35],[-23,6.2,-8,2.4],
    [-22.2,17.1,-8,1.8],[-20.7,18.6,-8,1.9],[-20,12.1,-8,2.6],
    [-17.6,11.7,-8,2.8],[-16.3,7.3,-8,2.5],[-13.1,4.9,-8,1.6],[-12,-1,-8,1.1]],5.6);
  sheet([[16,-1,-8,1.1],[18.5,4.7,-8,2.7],[20.5,7.6,-8,3.0],
    [24,8.3,-8,3.4],[25.6,6.4,-8,3.6],[29.5,5.9,-8,3.2],
    [31.6,4.0,-8,2.4],[35,3.5,-8,1.8],[37,-1,-8,1.1]],5.3);
  // The cap breaks back into the scree as discontinuous bedding ribs. Each
  // end dips below the slope; only the scarp and part of its lip are exposed.
  for (const [start,end,offset,relief] of [[19.5,27.4,14.3,2.3],[28.9,36.3,14.6,1.8],
    [25.5,33.8,19.2,2.5],[33.1,40.6,21.1,1.7],[22,27.2,23.6,1.5]]) {
    const stations=[];
    for (let i=0;i<=6;i++) {
      const t=i/6, u=start+(end-start)*t, d=archCrestOffset(u)-0.65+offset;
      const x=centerX+strikeX*u-strikeZ*d, z=centerZ+strikeZ*u+strikeX*d;
      const lip=Math.min(1,3.9*t,3.4*(1-t));
      const crest=groundAt(x,z)-base-0.75+(relief+0.75)*lip;
      stations.push([u,crest,-8,.55+lip*.95]);
    }
    sheet(stations,offset);
  }
  const normals = new Float32Array(positions.length), bins = new Map();
  const binKey = (x,z) => Math.floor(x/2)+1024*Math.floor(z/2);
  for (let i=0; i<faces.length; i+=3) {
    const a=faces[i]*3, b=faces[i+1]*3, c=faces[i+2]*3;
    const ux=positions[b]-positions[a], uy=positions[b+1]-positions[a+1], uz=positions[b+2]-positions[a+2];
    const vx=positions[c]-positions[a], vy=positions[c+1]-positions[a+1], vz=positions[c+2]-positions[a+2];
    const nx=uy*vz-uz*vy, ny=uz*vx-ux*vz, nz=ux*vy-uy*vx;
    for (const k of [a,b,c]) { normals[k]+=nx; normals[k+1]+=ny; normals[k+2]+=nz; }
    if (Math.abs(ny)<0.000001) continue;
    const ax=positions[a], az=positions[a+2];
    const row = {ax, az, y:base+positions[a+1], ux,uz,uy,vx,vz,vy,inv:-1/ny,up:ny/Math.hypot(nx,ny,nz)};
    for (let x=Math.floor(Math.min(ax,ax+ux,ax+vx)/2); x<=Math.floor(Math.max(ax,ax+ux,ax+vx)/2); x++) {
      for (let z=Math.floor(Math.min(az,az+uz,az+vz)/2); z<=Math.floor(Math.max(az,az+uz,az+vz)/2); z++) {
        const key=x+1024*z;
        if (!bins.has(key)) bins.set(key,[]);
        bins.get(key).push(row);
      }
    }
  }
  for (let i=0; i<normals.length; i+=3) {
    const length = Math.hypot(normals[i],normals[i+1],normals[i+2]) || 1;
    normals[i]/=length; normals[i+1]/=length; normals[i+2]/=length;
  }
  // Intersect the exact rendered tris so the shelf can be walked under and
  // the sloping ends can be scrambled over. Farther locations cost one AABB.
  function spanAt(x,z) {
    x-=centerX; z-=centerZ;
    if (Math.abs(x)>46 || z< -24 || z>40) return null;
    const candidates=bins.get(binKey(x,z));
    if (!candidates) return null;
    let bottom=Infinity, top=-Infinity, up=0;
    for (const row of candidates) {
      const dx=x-row.ax, dz=z-row.az;
      const u=(dx*row.vz-dz*row.vx)*row.inv, v=(row.ux*dz-row.uz*dx)*row.inv;
      if (u < -1e-6 || v < -1e-6 || u+v>1.000001) continue;
      const y=row.y+u*row.uy+v*row.vy;
      bottom=Math.min(bottom,y);
      if (y>top) { top=y; up=row.up; }
    }
    return top>=bottom ? {bottom,top,up} : null;
  }
  // Meadow roots belong to the soil pockets on the upper bed. The passage
  // below has its own surface. Only tiles overlapping the crown query it.
  function crownGrass(x,z,roll,stand) {
    const dx=x-centerX, dz=z-centerZ;
    const along=dx*strikeX+dz*strikeZ, side=dz*strikeX-dx*strikeZ-archCrestOffset(along);
    if (along < -16.7 || along > 23.3 || Math.abs(side)>6.2) return false;
    const turnout=Math.hypot((along-archLookout.along)/archLookout.length,(side-archLookout.across)/archLookout.width);
    const tread=Math.hypot(Math.max(0,archLookout.along-along),side);
    const edge=Math.min(1,(tread-.78)/.55,(turnout-.78)/.33);
    if (edge<=0) return false;
    // Wind scours strips along the grain. Fescue collects off the tread
    // in drifts with short, sparse blades at their ragged margins.
    const seam=.50+.30*Math.sin(.73*along+.48*side)+.21*Math.sin(1.64*side-.29*along)+.13*Math.sin(2.05*along-1.31*side);
    const cover=edge*Math.max(0,Math.min(.94,1.19*seam-.10));
    if (roll>=cover) return false;
    const roof=spanAt(x,z);
    if (!roof || roof.up<.76 || roof.top<base+15.4 || roll>=cover*Math.min(1,(roof.up-.76)/.16)) return false;
    const outward=Math.sign(side)*.43, lip=spanAt(x-strikeZ*outward,z+strikeX*outward);
    if (!lip || Math.abs(lip.top-roof.top)>.43) return false;
    stand.y=roof.top; stand.blade=.37+.46*cover;
    return true;
  }
  function crownGrassTile(x,z,size) {
    const dx=x+size*.5-centerX, dz=z+size*.5-centerZ, reach=(strikeX+strikeZ)*size*.5;
    const along=dx*strikeX+dz*strikeZ, across=dz*strikeX-dx*strikeZ;
    return along+reach>=-17 && along-reach<=24 && Math.abs(across)<=9+reach ? crownGrass : null;
  }
  const pos = Float32Array.from(positions), idx = Uint16Array.from(faces);
  return {
    spanAt, crownGrassTile, site:Float32Array.of(centerX,base,centerZ,0),
    mesh:{pos:[pos,pos,pos],nor:[normals,normals,normals],levels:[idx,idx,idx],errors:[0,0]},
  };
}
