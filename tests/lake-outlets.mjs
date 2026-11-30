import test from 'node:test';
import assert from 'node:assert/strict';
import { lakeOutlets, outletAt, outletPoint } from '../demo/lake-outlets.js';
import { riverCurrent, terrainHeight, waterLevel } from '../demo/landmarks.js';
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
      if(s>8) assert.ok((xa-x)*vx+(za-z)*vz>0);
      for(const side of [-1,1]) {
        const bx=reach.west?x:x+side*(site.width+1.5), bz=reach.west?z+side*(site.width+1.5):z;
        assert.ok(bx>basinGrid.x0 && bx<basinGrid.x0+basinGrid.width*basinGrid.step);
        assert.ok(bz>basinGrid.z0 && bz<basinGrid.z0+basinGrid.height*basinGrid.step);
        if(s>15) assert.ok(terrainHeight(bx,bz,5)>waterLevel(bx,bz)+.08);
      }
    }
    const [x,z]=outletPoint(reach,reach.length);
    assert.ok(waterLevel(x,z)-terrainHeight(x,z,5)>1.1);
  });
}
