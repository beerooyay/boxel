import assert from 'node:assert/strict';
import test from 'node:test';
import { tarnidSlide } from '../demo/tarnid-slide.js';

function fixture(fps=60,vz=-4.2){
  const controller=tarnidSlide(), player={vx:0,vz,grounded:true,swimming:false};
  return { controller,player,step:other=>controller.step(player,{
    dt:1/fps,held:true,enabled:true,forward:1,steer:0,slopeX:0,slopeZ:0,depth:0,...other
  }) };
}

test('a moving Tarnid can slide on the flat and downhill, and uphill or a walk cannot start it',()=>{
  for(const fps of [24,30,60,120]){
    const flat=fixture(fps);
    flat.step();
    assert(flat.controller.ride.active && flat.controller.ride.speed>4.5);
    const down=fixture(fps);
    down.step({slopeZ:.18});
    assert(down.controller.ride.speed>flat.controller.ride.speed);
    const up=fixture(fps);up.step({slopeZ:-.045});
    assert(!up.controller.ride.active);
    const walk=fixture(fps,-1.9);walk.step();
    assert(!walk.controller.ride.active);
  }
});

test('release settles into a stop, a forward bound, or a swim with momentum',()=>{
  for(const fps of [24,30,60,120]){
    const brake=fixture(fps), bound=fixture(fps), wet=fixture(fps);
    for(const state of [brake,bound,wet])state.step();
    const settle=(flow,options)=>{
      let exit;
      for(let i=0;i<fps*2&&!exit;i++)exit=flow.step({held:false,...options});
      return exit;
    };
    assert.equal(settle(brake,{forward:0}),'stop');
    assert.equal(settle(bound,{forward:1}),'bound');
    assert(brake.controller.ride.speed===0 && bound.controller.ride.speed>2);
    for(let i=0;i<fps;i++)wet.step({depth:.65,steer:.31});
    const speed=wet.controller.ride.speed;
    assert(wet.controller.ride.water && wet.player.vx>.1);
    assert.equal(wet.step({depth:.65,held:false}),'swim');
    assert(Math.abs(Math.hypot(wet.player.vx,wet.player.vz)-speed)<1e-9);
  }
});
