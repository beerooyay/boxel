import test from 'node:test';
import assert from 'node:assert/strict';
import { lakeOutlets, outletAt, outletPoint, riverCurrent, terrainHeight, waterLevel, metres } from '../demo/valley-layout.js';
import { basinGrid } from '../demo/water-surface.js';

for(const reach of lakeOutlets) {
  test(reach.name+' drains continuously into a deeper pool inside the wave grid',()=>{
    const current=[0,0];
    let previous=0;
    for(let s=0;s<=reach.length;s+=.25) {
      const [x,z]=outletPoint(reach,s), site=outletAt(x,z), level=waterLevel(x,z);
      assert.ok(site);
      assert.ok(level<=previous+1e-8 && previous-level<.02);
      assert.ok(level-terrainHeight(x,z,5)>.33);
      previous=level;
      const [vx,vz]=riverCurrent(x,z,level,current);
      const [xa,za]=outletPoint(reach,s+.02);
      if(s>metres(8)) assert.ok((xa-x)*vx+(za-z)*vz>0);
      for(const side of [-1,1]) {
        const bx=reach.west?x:x+side*(site.width+metres(1.5)), bz=reach.west?z+side*(site.width+metres(1.5)):z;
        assert.ok(bx>basinGrid.x0 && bx<basinGrid.x0+basinGrid.width*basinGrid.step);
        assert.ok(bz>basinGrid.z0 && bz<basinGrid.z0+basinGrid.height*basinGrid.step);
        if(s>metres(15)) assert.ok(terrainHeight(bx,bz,5)>waterLevel(bx,bz)+.08);
      }
    }
    const [x,z]=outletPoint(reach,reach.length);
    assert.ok(waterLevel(x,z)-terrainHeight(x,z,5)>1.1);
  });
}

test('submerged crowns stay below the trough and use the flow of their own reach',async()=>{
  const {aquaticMeadow}=await import('../demo/aquatic-meadow.js');
  const ground=(x,z)=>waterLevel(x,z)-(.75+.61*Math.sin(.39*x+.13*z));
  const current=[0,0], counts=[];
  for(const sparse of [false,true]) {
    let seed=75434;
    const random=()=>((seed=(Math.imul(1664525,seed)+1013904223)>>>0)/4294967296);
    const {aRoot,aLeaf}=aquaticMeadow(ground,random,sparse);
    assert.equal(aRoot.length,aLeaf.length);
    let still=0,flowing=0;
    for(let i=0;i<aRoot.length;i+=4) {
      const [x,y,z,height]=aRoot.subarray(i,i+4), level=waterLevel(x,z);
      assert.ok(Math.abs(y-ground(x,z)+.025)<1e-5);
      assert.ok(y+height<level-.13);
      riverCurrent(x,z,level,current);
      assert.ok(Math.hypot(aLeaf[i+1]-current[0],aLeaf[i+2]-current[1])<.0001);
      if(Math.hypot(...current)>.5) flowing++; else still++;
    }
    assert.ok(still>0 && flowing>0);
    counts.push(aRoot.length);
  }
  assert.ok(counts[1]<counts[0]);
});
