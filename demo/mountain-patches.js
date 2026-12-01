// Pack the distant mountain triangles in spatial order. A whole mountainside
// is one range of indices. Its smaller sections occupy adjacent subranges.
export function mountainPatches(positions, cols, rows) {
  const idx = new Uint32Array(cols*rows*6), stride = cols+1;
  let cursor=0, leaves=0;
  function group(x0,z0,x1,z1,size) {
    const first=cursor, children=[];
    let xmin=Infinity, ymin=Infinity, zmin=Infinity, xmax=-Infinity, ymax=-Infinity, zmax=-Infinity;
    if (size>8) {
      const half=size/2;
      for(let z=z0;z<z1;z+=half) for(let x=x0;x<x1;x+=half) {
        const child=group(x,z,Math.min(x1,x+half),Math.min(z1,z+half),half);
        children.push(child);
        xmin=Math.min(xmin,child.xmin); xmax=Math.max(xmax,child.xmax);
        ymin=Math.min(ymin,child.ymin); ymax=Math.max(ymax,child.ymax);
        zmin=Math.min(zmin,child.zmin); zmax=Math.max(zmax,child.zmax);
      }
    } else {
      leaves++;
      for(let z=z0;z<=z1;z++) for(let x=x0;x<=x1;x++) {
        const vertex=z*stride+x, k=3*vertex;
        xmin=Math.min(xmin,positions[k]); xmax=Math.max(xmax,positions[k]);
        ymin=Math.min(ymin,positions[k+1]); ymax=Math.max(ymax,positions[k+1]);
        zmin=Math.min(zmin,positions[k+2]); zmax=Math.max(zmax,positions[k+2]);
        if(x===x1 || z===z1) continue;
        idx[cursor++]=vertex; idx[cursor++]=vertex+1; idx[cursor++]=vertex+stride;
        idx[cursor++]=vertex+1; idx[cursor++]=vertex+stride+1; idx[cursor++]=vertex+stride;
      }
    }
    return {first,end:cursor,xmin,xmax,ymin,ymax,zmin,zmax,children};
  }
  const patches=[];
  for(let z=0;z<rows;z+=32) for(let x=0;x<cols;x+=32)
    patches.push(group(x,z,Math.min(cols,x+32),Math.min(rows,z+32),32));
  return {idx, patches, fullCount:cursor, drawCounts:new Int32Array(leaves), byteOffsets:new Int32Array(leaves)};
}

// Once a box is wholly inside a clip plane every child is inside it too.
// Reject only when the furthest corner is outside. Intersecting leaves draw
// all their triangles, leaving exact clipping to the GPU.
export function visibleMountainRuns(mesh, planes) {
  const {drawCounts,byteOffsets}=mesh;
  let runs=0,end=-1;
  function visit(box,mask) {
    for(let i=0;i<6;i++) {
      const bit=1<<i;
      if (!(mask&bit)) continue;
      const k=4*i, a=planes[k], b=planes[k+1], c=planes[k+2], d=planes[k+3];
      const far=a*(a>=0?box.xmax:box.xmin)+b*(b>=0?box.ymax:box.ymin)+c*(c>=0?box.zmax:box.zmin)+d;
      if (far < -1e-5) return;
      const near=a*(a>=0?box.xmin:box.xmax)+b*(b>=0?box.ymin:box.ymax)+c*(c>=0?box.zmin:box.zmax)+d;
      if (near >= 1e-5) mask &= ~bit;
    }
    if (mask && box.children.length) {
      for(const child of box.children) visit(child,mask);
    } else {
      // One draw can cross a short off-screen interval. Driving another
      // Metal draw can cost more than clipping a few extra vertices.
      const gap = box.first-end;
      if(!runs || gap>384*3) {
        byteOffsets[runs]=box.first*Uint32Array.BYTES_PER_ELEMENT;
        drawCounts[runs++]=0;
      } else drawCounts[runs-1]+=gap;
      drawCounts[runs-1]+=box.end-box.first;
      end=box.end;
    }
  }
  for(const box of mesh.patches) visit(box,63);
  return runs;
}
