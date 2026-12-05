import assert from 'node:assert/strict';
import test from 'node:test';
import {readFile} from 'node:fs/promises';
import {primaryAnimal} from '../demo/animal-catalog.js';
import {loadPlayerAnimal} from '../demo/fox.js';
import {advanceFlight, followFlightHeight, requestJump, JUMP_HEIGHT} from '../demo/fox-motion.js';

const basis=[1,0,0,0,1,0,0,0,1];
async function actor(t) {
  t.mock.method(globalThis,'fetch', async url=>new Response(await readFile(url)));
  const animal=await loadPlayerAnimal(new Proxy({},{get:()=>()=>{}}),{},primaryAnimal);
  t.after(()=>animal.dispose());
  return animal;
}

test('Aven drives the start and stop steps from the same speed ramp as ground travel',async t=>{
  const a=await actor(t), dt=1/60;
  let speed=0;
  function stride(target) {
    speed=a.walk.speed(dt,target,true,speed);
    a.advance(dt,speed*dt,false,0,-1,false,false,0);
    return speed*dt;
  }
  for(const [target,clip,finish] of [[a.walkSpeed,'Walk_Start','Walk'],[0,'Walk_Stop','Idle']]){
    let travel=stride(target), frames=1;
    assert.equal(a.clip,clip);
    while(a.clip===clip && frames<150){travel+=stride(target);frames++;}
    assert(frames>40 && frames<75);
    assert.ok(Math.abs(travel-.52)<.025,clip+' carries half the 1.04 m stride');
    for(let i=0;i<40;i++)stride(target);
    assert.equal(a.clip,finish);
  }
});

test('Aven reaches farther and rolls through a stable support interval at walk and trot', async t=>{
  const a=await actor(t), frames=120;
  for(const [clip,speed,cycle,minForeSweep] of [['Walk', a.walkSpeed,1.04,.74],['Trot',1.57,1.44,.80]]){
    const dt=cycle/(speed*frames), distance=speed*dt;
    // Advance through the start or gait morph before measuring two full cycles.
    for(let i=0;i<5*frames;i++) a.advance(dt,distance,true,0,-1,false,false,0);
    const track=[[],[]];
    for(let i=0;i<=2*frames;i++){
      a.advance(dt,distance,true,0,-1,false,false,0);
      assert.equal(a.clip,clip);
      const {paws}=a.sampleGroundShadow(0,0,0,basis);
      for(const [index,paw] of [1,3].entries()) track[index].push({z:paws[paw*4+1], y:paws[paw*4+2]});
    }
    for(const paw of track){
      const z=paw.map(sample=>sample.z);
      assert(Math.max(...z)-Math.min(...z)>minForeSweep,clip+' forepaw sweep');
      let stable=0, longest=0, planted=0, longestPlant=0;
      for(let i=0;i<frames;i++){
        assert(Math.abs(z[i]-z[i+frames])<.0001,clip+' repeats at the requested distance');
      }
      for(let i=1;i<z.length;i++){
        const worldSpeed=Math.abs(distance+z[i]-z[i-1])/dt;
        stable=worldSpeed<.04 ? stable+1 : 0;
        planted=stable && Math.abs(paw[i].y)<.006 ? planted+1 : 0;
        longestPlant=Math.max(longestPlant,planted);
        longest=Math.max(longest,stable);
      }
      assert(longest>=frames*.23,clip+' matches the ground speed through stance');
      assert(longestPlant>=frames*.10,clip+' holds the sampled sole within 6 mm of ground');
    }
  }
});

test('Aven changes footfall sequence, bounds at full speed and keeps ground penetration within a pad',async t=>{
  const a=await actor(t);
  for(const [speed,final] of [[.7,'Walk'],[1.6,'Trot'],[.8,'Walk'],[2.2,'Canter'],[4.2,'Bound']]){
    const high=[0,0,0,0], low=[1,1,1,1];
    for(let i=0;i<280;i++){
      a.advance(1/60,speed/60,true,0,-1,false,false,0);
      if(i>170){
        const {paws}=a.sampleGroundShadow(0,0,0,basis);
        for(let j=0;j<4;j++){
          high[j]=Math.max(high[j],paws[j*4+2]);
          low[j]=Math.min(low[j],paws[j*4+2]);
        }
      }
    }
    assert.equal(a.clip,final);
    for(let i=0;i<4;i++){
      assert.ok(low[i]>=-.0041 && low[i]<.015,final+' sole contacts');
      assert.ok(high[i]>.075,final+' clears each swinging paw');
    }
  }
  a.advance(1/60,.02,true,0,-1,false,false,0,0,0,0,-1,{active:true,lean:0,dig:0,water:true,speed:3});
  assert.equal(a.gait,'Slide');
  a.advance(1/60,.02,true,0,-1,true,false,.25);
  assert.equal(a.clip,'Swim');
});

test('Aven leaves idle, changes speed and brakes through moving gaits',async t=>{
  const a=await actor(t),dt=1/60;
  let speed=0;
  const run=(target,seconds,turning=0)=>{
    const gaits=new Set();
    for(let i=0;i<seconds/dt;i++){
      const next=a.walk.speed(dt,target,true,speed);
      // Start/stop curves and running acceleration all keep the movement speed continuous.
      assert.ok(Math.abs(next-speed)<.16,`speed changed from ${speed} to ${next}`);
      speed=next;
      a.advance(dt,dt*speed,target>2,turning,-1,false,false,0);
      gaits.add(a.clip);
    }
    return [...gaits];
  };
  assert.deepEqual(run(4.2,2),['Walk_Start','Walk','Trot','Canter','Bound']);
  assert.deepEqual(run(4.2,1,.3),['Bound']);
  assert.deepEqual(run(a.walkSpeed,1.5),['Bound','Canter','Trot','Walk']);
  assert.deepEqual(run(a.walkSpeed,1,-.32),['Walk']);
  assert.deepEqual(run(4.2,1.3),['Walk','Trot','Canter','Bound']);
  const stop=run(0,2);
  assert.equal(stop[0],'Bound');
  assert.ok(stop.includes('Walk_Stop'));
  assert.equal(stop.at(-1),'Idle');
});

test('release launches the collision body once, and landing owns the end of the airborne pose',async t=>{
  const a=await actor(t);
  for(const [mode,fps] of [['tap',30],['hold',120],['bound',60]]){
    const dt=1/fps,p={grounded:true,y:0,vy:0,flight:0},seen=new Set();
    const speed=mode==='bound'?3.1:0;
    for(let i=0;i<2*fps;i++)a.advance(dt,dt*speed,true,0,-1,false,false,0);
    a.beginJump();
    let launches=0,peak=0;
    for(let i=0;i<5*fps;i++){
      const held=mode==='hold' && i/fps<1.05;
      const ratio=a.jump.step(dt,held);
      if(ratio){assert.ok(!held);assert.ok(requestJump(p,ratio));launches++;}
      if(!p.grounded)advanceFlight(p,0,dt);
      peak=Math.max(peak,p.y);
      a.advance(dt,dt*speed,true,0,p.grounded?-1:.24+.7*p.flight/p.flightDuration,false,false,0);
      seen.add(a.clip);
      if(held)assert.ok(p.grounded);
    }
    assert.equal(launches,1);
    assert.ok(Math.abs(peak-JUMP_HEIGHT*(mode==='hold'?.50/.38:1))<.01);
    assert.ok(seen.has(mode==='bound'?'Gallop_Leap':mode==='hold'?'Jump_Launch_Far':'Jump_Launch'));
    if(mode!=='bound')assert.ok(seen.has('Jump_Start'));
    if(mode==='hold')assert.ok(seen.has('Jump_Hold'));
    assert.equal(a.clip,mode==='bound'?'Bound':'Idle');
  }
  a.beginJump();
  a.jump.step(.05,true);
  a.advance(.05,0,false,0,-1,true,false,.5);
  assert.equal(a.clip,'Swim');
  assert.equal(a.jump.pending,false);
});


test('the chase camera follows charged flight from takeoff through a level or elevated landing',()=>{
  for (const fps of [30,60,120]) for(const landing of [0,1.7]){
    const dt=1/fps, p={grounded:true,y:0,vy:0,flight:0};
    let height=0;
    requestJump(p,.50/.38);
    while(!p.grounded){
      advanceFlight(p,landing && p.vy<0?landing:0,dt);
      if(p.grounded)break;
      const previous=height;
      height=followFlightHeight(previous,p.y,p.vy,dt);
      assert.ok(Math.abs(height-p.y)<.23,'keeps the silhouette in the chase frame');
      assert.ok(Math.abs(height-previous)<12*dt,'camera moves continuously');
    }
    assert.ok(Math.abs(height-landing)<.55,'the camera reaches the landing with the body');
  }
});
