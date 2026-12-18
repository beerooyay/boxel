import test from 'node:test';
import assert from 'node:assert/strict';
import {createBend} from '../demo/water-bend.js';
import {createWaterSurface} from '../demo/water-surface.js';
import {bootPivots} from '../demo/paw-tracks.js';

test('dry ground and blocked wet cells cannot supply a current',()=>{
  for(const floor of [1,-1]){
    const b=createBend(()=>0,()=>floor,()=>assert.fail('dry splash'),()=>false);
    b.update(.02,{x:0,y:0,z:0,yaw:1,pitch:0},true);
    assert.equal(b.state.dry,true);
    assert.equal(b.state.source,null);
    b.update(.02,{},false);
    assert.equal(b.state.dry,false);
  }
});

for(const hz of [30,60,120])test('guide and return a current to simulated water at '+hz+' Hz',()=>{
  const hits=[],p={x:0,y:0,z:0,yaw:0,pitch:0};
  const bed=(x,z)=>z<-.5?-1:1;
  const surface=createWaterSurface({x0:-12,z0:-12,width:96,height:96,step:.25},
    (x,z,b)=>Object.assign(b,{level:0,depth:-bed(x,z),vx:0,vz:0}));
  const b=createBend(()=>0,bed,(x,y,z,v)=>{
    hits.push([x,z]);
    assert.ok(surface.touch(x,z,v,.7));
  },(x,z)=>surface.contactAt(x,z,{}));
  const tick=hold=>{b.update(1/hz,p,hold);surface.advance(1/hz,0,0);};
  for(let i=0;i<hz;i++)tick(true);
  const source=b.state.source;
  assert.equal(b.state.pose,1);
  assert.equal(b.state.field[3],0);
  assert.equal(hits.length,0);
  p.yaw=.75;
  for(let i=0;i<hz;i++)tick(true);
  assert.equal(source,b.state.source);
  assert.ok(b.state.aim[0]>1);
  tick(false);
  const end=b.state.target;
  assert.ok(end[0]>4 && end[2]<-1);
  assert.equal(hits.length,1);
  for(let i=0;i<hz;i++)tick(false);
  assert.deepEqual(hits[1],[end[0],end[2]]);
  assert.equal(hits.length,2);
  assert.equal(b.state.source,null);
  assert.ok(b.state.field.every(x=>x===0));
});

test('a loaded pivot crosses the yaw seam smoothly and lifting resets the mark',()=>{
  const stamps=[],pivot=bootPivots((...a)=>stamps.push(a));
  const s={heading:[3.1,0],paws:[1,0,0,.1,-1,0,.1,.1]};
  const step=()=>pivot.update(s,()=>0,()=>-.1);
  step();s.heading[0]=-3.1;step();
  assert.equal(stamps.length,0);
  s.heading[0]=-2.8;step();step();
  assert.equal(stamps.length,1);
  s.paws[2]=.15;step();s.heading[0]=0;s.paws[2]=0;step();
  assert.equal(stamps.length,1);
});
