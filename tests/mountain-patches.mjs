import test from 'node:test';
import assert from 'node:assert/strict';
import { mountainPatches, visibleMountainRuns } from '../demo/mountain-patches.js';

test('the mountain hierarchy retains every original triangle, including partial edge patches', () => {
  const cols=39, rows=35, stride=cols+1, pos=new Float32Array(stride*(rows+1)*3);
  for(let z=0;z<=rows;z++) for(let x=0;x<=cols;x++)
    pos.set([x,Math.sin(x*.8)+Math.cos(z*1.3),z],3*(z*stride+x));
  const mesh=mountainPatches(pos,cols,rows), seen=new Set();
  for(let i=0;i<mesh.idx.length;i+=6) {
    const a=mesh.idx[i];
    assert.deepEqual(Array.from(mesh.idx.subarray(i,i+6)),[a,a+1,a+stride,a+1,a+stride+1,a+stride]);
    seen.add(a);
  }
  assert.equal(seen.size,cols*rows);
  for(const mirror of [-1,1]) for(const offset of [-60,-12,6,35]) {
    const planes=[1,0,0,-offset, -.8,.15*mirror,.06,offset+14,
      0,1*mirror,0,1, 0,-1*mirror,0,4, .2,0,1,-14, -.1,0,-1,35];
    const runs=visibleMountainRuns(mesh,planes), submitted=new Uint8Array(mesh.idx.length/3);
    for(let i=0;i<runs;i++) {
      const start=mesh.byteOffsets[i]/12, end=start+mesh.drawCounts[i]/3;
      assert.ok(start>=0 && end<=submitted.length); submitted.fill(1,start,end);
    }
    // Each omitted triangle must lie wholly beyond at least one clip plane.
    for(let t=0;t<submitted.length;t++) if(!submitted[t]){
      const vertices=mesh.idx.subarray(t*3,t*3+3);
      assert.ok(Array.from({length:6},(_,i)=>vertices.every(v=>{
        const k=4*i;
        return pos[3*v]*planes[k]+pos[3*v+1]*planes[k+1]+pos[3*v+2]*planes[k+2]+planes[k+3]<0;
      })).some(Boolean));
    }
  }
});
