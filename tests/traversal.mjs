import test from 'node:test';
import {explorerMotion} from '../demo/explorer.js';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {playableAnimals,explorer} from '../demo/animal-catalog.js';
import {loadPlayerAnimal} from '../demo/fox.js';
import {jumpDrive} from '../demo/aven-motion.js';
import {advanceFlight,requestJump,steerFox,walkSpeed,runSpeed} from '../demo/fox-motion.js';
import {groundTravel} from '../demo/tarnid-locomotion.js';

test('shared traversal preserves the ground stride through a moving charge on every rig',async t=>{
  t.mock.method(globalThis,'fetch',async url=>new Response(await readFile(url)));
  const actors=[{species:explorer,jump:jumpDrive(),walk:groundTravel(walkSpeed),walkSpeed,runSpeed}];
  for(const species of playableAnimals){
    const actor=await loadPlayerAnimal(new Proxy({},{get:()=>()=>{}}),{},species);
    actors.push(actor);
    t.after(()=>actor.dispose());
  }
  for(const hz of [30,60,120])for(const speed of [0,1.8,4.8])for(const charge of [false,true]){
    const dt=1/hz;
    let reference;
    for(const actor of actors){
      const p={y:0,grounded:true},pose={yaw:0},sprint=speed>2,forward=Number(speed>0);
      let v=0,peak=0,launched=0;
      const trace=[];
      actor.walk.reset();actor.jump.reset();
      assert.equal(actor.walkSpeed,1.8);assert.equal(actor.runSpeed,4.8);
      const ticks=charge?.6*hz:1;
      for(let i=-hz;i<ticks+hz*2.4;i++){
        const desired=steerFox(pose,0,forward,0,sprint,dt,!p.grounded,true);
        v=actor.walk.speed(dt,desired,p.grounded,v,!!forward);
        trace.push(v);
        if(i===0)actor.jump.begin(!!speed,.4);
        const ratio=actor.jump.step(dt,i>=0&&i<ticks,!!speed,.4);
        if(ratio){
          assert.equal(i-ticks+1,hz*.20);
          assert.ok(requestJump(p,ratio));launched++;
        }
        if(!p.grounded)advanceFlight(p,0,dt);
        if(i>=0)assert.ok(Math.abs(v-speed)<.002,actor.species.id+' lost momentum');
        if(i<ticks)assert.ok(p.grounded);
        peak=Math.max(peak,p.y);
        actor.jump.sample(p.grounded,p.flight/p.flightDuration);
      }
      reference??=trace;
      assert.deepEqual(trace,reference);
      assert.equal(launched,1);
      assert.ok(p.grounded);
      assert.ok(Math.abs(peak-(charge?5.066:3.85))<.005);
    }
  }
});

test('both boots and all four paws take turns lifting and holding ground through a pivot',async t=>{
  t.mock.method(globalThis,'fetch',async url=>new Response(await readFile(url)));
  for(const species of [explorer,...playableAnimals]){
    const actor=species.human ? explorerMotion() :
      await loadPlayerAnimal(new Proxy({},{get:()=>()=>{}}),{},species);
    if(actor.dispose)t.after(()=>actor.dispose());
    for(const side of [-1,1]){
      const dt=1/60, feet=species.human?2:4;
      const lift=Array(feet).fill(0),plants=Array(feet).fill(0);
      let previous,yaw=0;
      for(let i=-45;i<48;i++){
        const angle=i<0?0:side*3.75*dt;
        yaw+=angle;
        const c=Math.cos(yaw),s=Math.sin(yaw);
        actor.advance(dt,Math.abs(angle)*.33,false,i<0?0:side*.36,-1,false,false,0,
          0,0,0,-1,null,0,{x:0,z:0,yaw});
        const pads=actor.sampleGroundShadow(0,0,0,[-c,0,-s,0,1,0,s,0,-c]).paws;
        if(i>=0)for(let k=0;k<feet;k++){
          const j=k*4;
          lift[k]=Math.max(lift[k],pads[j+2]);
          if(Math.max(pads[j+2],previous[j+2])<.02 &&
             Math.hypot(pads[j]-previous[j],pads[j+1]-previous[j+1])<.003)plants[k]++;
        }
        previous=pads.slice();
      }
      assert.ok(lift.every(h=>h>.04),species.id+' clearance '+lift);
      assert.ok(plants.every(n=>n>=8),species.id+' planted frames '+plants);
    }
  }
});
