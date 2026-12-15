import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {quadrupedCapture} from '../demo/tarnid-mocap.js';
import {playableAnimals} from '../demo/animal-catalog.js';
import {loadPlayerAnimal} from '../demo/fox.js';

const profiles=JSON.parse(await readFile(new URL('../demo/tarnid-rigs/profiles.json',import.meta.url)));
const basis=[1,0,0,0,1,0,0,0,1];

for(const species of playableAnimals){
  test(species.id+' maps each capture to its own paw clock and releases it for swim',()=>{
    const profile=profiles[species.rigId],pads=Array.from({length:4},()=>[0,.11,0]);
    const motion=quadrupedCapture(species,profile,.65,pads);
    for(const name of ['Walk','Trot','Canter','Bound','Leap']){
      const gait=profile.clips[name],moved=[false,false,false,false];
      for(let i=0;i<100;i++){
        const phase=i/100,flight=name==='Leap'?phase:null;
        motion.update(name,phase,null,1,flight);
        motion.update(name,phase,null,1,flight,pads);
        assert.ok(motion.body.every(Number.isFinite));
        motion.offsets.forEach((offset,j)=>{
          const length=Math.hypot(...offset);
          if(flight===null && (phase+gait.phase[j])%1<gait.duty[j])assert.equal(length,0);
          if(length>.01)moved[j]=true;
        });
      }
      assert.ok(moved.every(Boolean),name);
    }
    assert.equal(motion.update('Swim',0,null,1,null,pads),false);
  });

  test(species.id+' crosses a slope at walk and bound with finite planted soles',async t=>{
    t.mock.method(globalThis,'fetch',async url=>new Response(await readFile(url)));
    const actor=await loadPlayerAnimal(new Proxy({},{get:()=>()=>{}}),{},species);
    let z=0;
    for(const speed of [actor.walkSpeed,actor.runSpeed]){
      const contacts=new Set();
      for(let i=0;i<160;i++){
        const dt=1/60;
        z-=speed*dt;
        actor.advance(dt,speed*dt,true,0,-1,false,false,0,0,0,0,-1,null,speed,{x:0,z,yaw:0});
        actor.fitTerrain(0,0,z,basis,x=>.09*x,dt);
        const pads=actor.sampleGroundShadow(0,0,z,basis).paws;
        assert.ok(pads.every(Number.isFinite));
        if(i>70)for(let j=0;j<16;j+=4){
          if(Math.abs(pads[j+2]-.09*pads[j])<.02)contacts.add(j);
        }
      }
      assert.equal(contacts.size,4);
      assert.equal(actor.gait,speed===actor.walkSpeed?'Walk':'Bound');
    }
    actor.dispose();
  });
}

for(const species of playableAnimals){
  test(species.id+' keeps the scaled surf stance close to the surface on both banks',async t=>{
    t.mock.method(globalThis,'fetch',async url=>new Response(await readFile(url)));
    const actor=await loadPlayerAnimal(new Proxy({},{get:()=>()=>{}}),{},species);
    t.after(()=>actor.dispose());
    assert.equal(actor.bodyScale,{Aven:.81,Bracken:1.5,Selka:1.05,Basko:1.1}[species.id]);
    const speed=actor.runSpeed*1.392;
    for(const lean of [.8,-.8]){
      const ride={active:true,lean,water:false,speed,dig:0};
      for(let i=0;i<120;i++){
        actor.advance(1/60,speed/60,true,lean*.24,-1,false,false,0,0,0,0,-1,ride,speed);
        const pads=actor.sampleGroundShadow(0,0,0,basis).paws;
        const heights=[2,6,10,14].map(j=>pads[j]);
        if(i>=60)assert.ok(Math.max(...heights)-Math.min(...heights)<.025);
      }
    }
  });
}
