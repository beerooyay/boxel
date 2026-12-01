// Survey each tree against the traversable centreline, including the elevated
// arch. Large old trees can shade a path when their lowest bough clears it.
export function walkingCorridor(walks,crest) {
  const segments=[];
  for (const trail of [...walks,crest]) for (let i=1;i<trail.length;i++) {
    const [x,z]=trail[i-1], dx=trail[i][0]-x, dz=trail[i][1]-z, length=Math.hypot(dx,dz);
    if (length) segments.push({x,z,dx:dx/length,dz:dz/length,length,roof:trail===crest,
      xmin:Math.min(x,x+dx),xmax:Math.max(x,x+dx),zmin:Math.min(z,z+dz),zmax:Math.max(z,z+dz)});
  }
  return segments;
}

// Each bin bounds all triangles reaching that height or below. A tall fork
// sharing a vertex with a low branch is conservatively included in its bin.
export function lowCanopyRadii(mesh) {
  const bins=new Float32Array(32), p=mesh.position, ix=mesh.index;
  for (let i=0;i<mesh.nearCount;i+=3) {
    const a=3*ix[i],b=3*ix[i+1],c=3*ix[i+2];
    const low=Math.min(p[a+1],p[b+1],p[c+1]);
    const bin=Math.min(31,Math.max(0,Math.floor(low*24)));
    bins[bin]=Math.max(bins[bin],Math.hypot(p[a],p[a+2]),Math.hypot(p[b],p[b+2]),Math.hypot(p[c],p[c+2]));
  }
  for(let i=1;i<bins.length;i++) bins[i]=Math.max(bins[i],bins[i-1]);
  return bins;
}

export function walkingClearance(segments,groundAt,x,y,z,h,spread,mesh,low) {
  const sway=h*.18+.12, full=h*mesh.radius*spread+sway, reach=full+1;
  let margin=Infinity;
  for(const s of segments) {
    if(x<s.xmin-reach || x>s.xmax+reach || z<s.zmin-reach || z>s.zmax+reach) continue;
    const along=Math.min(s.length,Math.max(0,(x-s.x)*s.dx+(z-s.z)*s.dz));
    const px=s.x+s.dx*along,pz=s.z+s.dz*along, distance=Math.hypot(x-px,z-pz);
    if(distance>=reach) continue;
    const chord=Math.sqrt(reach*reach-distance*distance);
    const left=Math.max(0,along-chord),right=Math.min(s.length,along+chord);
    const tread=(u)=>groundAt(s.x+s.dx*u,s.z+s.dz*u,s.roof);
    const top=Math.max(tread(left),tread(along),tread(right))+2.6;
    if(y>top+.3) continue;
    const band=Math.max(0,Math.min(31,Math.floor((top-y+.3)/h*24)));
    margin=Math.min(margin,distance-(h*low[band]*spread+sway));
  }
  return margin;
}
