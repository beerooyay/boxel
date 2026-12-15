import assert from 'node:assert/strict';
import test from 'node:test';
import { tarnidSlide } from '../demo/tarnid-slide.js';

function fixture(fps=60,vz=-4.2){
  const controller=tarnidSlide(), player={vx:0,vz,grounded:true,swimming:false};
  return { controller,player,step:other=>controller.step(player,{
    dt:1/fps,held:true,enabled:true,forward:1,steer:0,slopeX:0,slopeZ:0,depth:0,...other
  }) };
}

test('surf starts from rest facing the animal and carries a carve across the shoreline',()=>{
  for(const fps of [24,30,60,120]){
    const surf=fixture(fps,0);
    surf.step({yaw:Math.PI/2,forward:0});
    assert(surf.controller.ride.active && surf.player.vx>0);
    for(let i=0;i<fps*3;i++)surf.step({forward:0,runSpeed:3.6});
    const cruise=surf.controller.ride.speed;
    assert(Math.abs(cruise-3.6*1.16*1.20)<.001);
    for(let i=0;i<fps;i++)surf.step({forward:0,depth:.5*i/fps,steer:.65,runSpeed:3.6});
    assert(surf.controller.ride.water && surf.player.vz>cruise*.7);
    assert(Math.abs(surf.controller.ride.speed-cruise)<.001);
    surf.step({depth:.04});
    assert(surf.controller.ride.active && !surf.controller.ride.water);
  }
});

test('release settles into a stop, forward travel, or a swim with momentum',()=>{
  for(const fps of [24,30,60,120]){
    const brake=fixture(fps), travel=fixture(fps), wet=fixture(fps);
    for(const state of [brake,travel,wet])state.step();
    const settle=(flow,options)=>{
      let exit;
      for(let i=0;i<fps*2&&!exit;i++)exit=flow.step({held:false,...options});
      return exit;
    };
    assert.equal(settle(brake,{forward:0}),'stop');
    assert.equal(settle(travel,{forward:1}),'travel');
    assert(brake.controller.ride.speed===0 && travel.controller.ride.speed>2);
    for(let i=0;i<fps;i++)wet.step({depth:.65,steer:.31});
    const speed=wet.controller.ride.speed;
    assert(wet.controller.ride.water && wet.player.vx>.1);
    assert.equal(wet.step({depth:.65,held:false}),'swim');
    assert(Math.abs(Math.hypot(wet.player.vx,wet.player.vz)-speed)<1e-9);
  }
});

test('swim to surf lifts from the current depth without a first-frame snap',()=>{
  for(const fps of [24,30,60,120]){
    const {player,controller,step}=fixture(fps,0);
    player.grounded=false; player.swimming=true;
    let depth=1.09;
    for(let i=0;i<fps;i++){
      step({depth:2,immersion:depth});
      const next=controller.immersion;
      assert(next<=depth && (depth-next)*fps<3.1);
      if(!i)assert(depth-next<.02);
      depth=next;
    }
    assert.equal(depth,0);
  }
});
