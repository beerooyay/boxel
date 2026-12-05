import assert from 'node:assert/strict';
import test from 'node:test';
import * as survey from '../demo/landmarks.js';
import * as valley from '../demo/valley-layout.js';
import { basinGrid } from '../demo/water-surface.js';
import { fieldSites } from '../demo/field-sites.js';

test('the expanded chart doubles horizontal travel while retaining actual tread elevations and local path width', () => {
  assert.equal(2*valley.WORLD_HALF,512);
  for (const [i, path] of valley.groundTrails.entries()) {
    const drawn = survey.groundTrails[i];
    assert.equal(path.length,drawn.length);
    for (let j=1;j<path.length;j++) {
      const [x,z,height]=path[j], [px,pz]=path[j-1];
      const [dx,dz,h]=drawn[j], [prevX,prevZ]=drawn[j-1];
      assert.equal(height,h);
      assert.equal(Math.hypot(x-px,z-pz),2*Math.hypot(dx-prevX,dz-prevZ));
      assert.ok(valley.trailDistance((x+px)/2,(z+pz)/2)<1e-8);
    }
  }
  const [x,z]=valley.shoreWalk[0], [tx,tz]=valley.shoreWalk[1];
  const run=Math.hypot(tx-x,tz-z), mx=(x+tx)/2, mz=(z+tz)/2;
  assert.equal(valley.trailCover(mx,mz),1);
  assert.equal(valley.trailCover(mx-2*(tz-z)/run,mz+2*(tx-x)/run),0);
});

test('both lakes and the entire spring run remain inside the local-resolution water grid', () => {
  const {x0,z0,width,height,step}=basinGrid;
  assert.equal(step,.24);
  const waterSites=[[-12,16], ...fieldSites.filter(s=>['spring','willow','reedwater'].includes(s.id)).map(s=>s.point)];
  for(let z=valley.spring.z;z<=-16;z++) waterSites.push([valley.riverX(z),z]);
  for(const [x,z] of waterSites) {
    assert.ok(x>x0 && x<x0+width*step && z>z0 && z<z0+height*step);
    assert.equal(valley.waterLevel(x,z),survey.waterLevel(x/2,z/2));
  }
  assert.equal(valley.terrainHeight(...valley.summit,0),19.9);
});
