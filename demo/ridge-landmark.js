import { caveCenter } from './landmarks.js';

const northReach=18.3, southReach=8;
export const caveAxis = depth => .44*Math.sin(.36*depth)-.35*Math.sin(.18*depth);

// The south opening stays at the mushroom beds. The long side of the hill
// shelters the passage until it emerges onto the northern shelf.
export function createCaveHill(groundAt, [centerX,centerZ] = caveCenter, scale = 1) {
  const base = groundAt(centerX,centerZ), positions=[], faces=[];
  const rings=12, slices=64;
  const addSurface = underside => {
    const first=positions.length/3;
    for (let i=0;i<=rings;i++) {
      const r=i/rings;
      for (let j=0;j<slices;j++) {
        const a=j*2*Math.PI/slices;
        const outline=1+.045*Math.sin(3*a+.6)+.03*Math.sin(5*a);
        const x=13*r*Math.cos(a)*outline, side=Math.sin(a);
        // Oblique bedding leaves one projecting cheek and a recessed opposite lip.
        const overhang=side<0 ? r*r*side*side*(1.2*Math.sin(.41*x+.55)+.95*Math.sin(.18*x)) : 0;
        const z=(side<0?northReach:southReach)*r*side*outline+overhang;
        const floor=groundAt(centerX+x*scale,centerZ+z*scale)-base;
        const wall=Math.max(0,1-((x-caveAxis(z))/3.2)**2);
        const seam=.42*Math.sin(.59*x+.22*z)+.22*Math.sin(.98*x-.43*z);
        const vault=(3.95+seam)*Math.sqrt(wall);
        const spur=Math.exp(-((x+4.3)**2/30+(z+9)**2/65));
        const shoulder=3.2*Math.exp(-((x+5.8)**2/16+(z+11)**2/45))*(1-r*r);
        const roof=shoulder+(5.7+.42*Math.sin(.34*x+.18*z))*(1-r*r)**1.3+1.65*spur;
        const ceiling=floor-1+vault;
        const y=underside ? ceiling : Math.max(floor-.7+roof,ceiling+.48+wall*(.56+.29*Math.sin(.62*x+.17*z))+1.1*spur);
        positions.push(x*scale,y,z*scale);
      }
    }
    for(let i=0;i<rings;i++) for(let j=0;j<slices;j++){
      const a=first+i*slices+j,b=first+i*slices+(j+1)%slices;
      const c=a+slices,d=b+slices;
      if(i) faces.push(...(underside?[a,c,b]:[a,b,c]));
      faces.push(...(underside?[b,c,d]:[b,d,c]));
    }
    return first+rings*slices;
  };
  const rim=addSurface(false), lip=addSurface(true);
  for(let j=0;j<slices;j++){
    const k=(j+1)%slices;
    faces.push(rim+j,rim+k,lip+j,rim+k,lip+k,lip+j);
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
    if (Math.abs(x)>15*scale || z < (-northReach-2)*scale || z > (southReach+1)*scale) return null;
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
    const cover=.55+.2*Math.sin(.63*dx+.34*dz);
    if(roll>cover) return false;
    const roof=spanAt(x,z);
    if(!roof || roof.up<.64 || roof.top<groundAt(x,z)+.15) return false;
    stand.y=roof.top; stand.blade=.55+.3*cover;
    return true;
  }
  function crownGrassTile(x,z,size) {
    return x<=centerX+15*scale && x+size>=centerX-15*scale && z<=centerZ+(southReach+1)*scale && z+size>=centerZ-(northReach+2)*scale ? crownGrass : null;
  }
  const pos = Float32Array.from(positions), idx = Uint16Array.from(faces);
  return {
    spanAt, crownGrassTile, site:Float32Array.of(centerX,base,centerZ,0),
    mesh:{pos:[pos],nor:[normals],levels:[idx],errors:[0,0]},
  };
}
