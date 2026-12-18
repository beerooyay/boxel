import assert from 'node:assert/strict';
import test from 'node:test';
import { advanceFlight, JUMP_HEIGHT, jumpDuration, requestJump, steerFox } from '../demo/fox-motion.js';

test('a fox clears 3.85 m at each frame rate and can jump again only after touchdown', () => {
  for (const fps of [24, 30, 60, 120]) {
    const player = { y: 7, grounded: true };
    assert(requestJump(player));
    let apex = 0, elapsed = 0;
    while (!player.grounded && elapsed < 2) {
      assert.equal(requestJump(player), false);
      advanceFlight(player, 7, 1/fps);
      elapsed += 1/fps;
      apex = Math.max(apex, player.y-7);
    }
    assert(Math.abs(apex-JUMP_HEIGHT) < 0.004);
    assert(Math.abs(elapsed-jumpDuration) <= 1/fps);
    assert.equal(player.y, 7);
    assert.equal(player.vy, 0);
    assert(requestJump(player));
  }
});

test('flight lands on the current support after crossing a ledge in either direction', () => {
  for (const landing of [2.55, 0.75]) {
    const player = { y: 2, grounded: true };
    requestJump(player);
    for (let i = 0; !player.grounded && i < 150; i++) {
      const landed = advanceFlight(player, i < 20 ? 2 : landing, 1/60);
      assert.equal(landed, player.grounded);
    }
    assert(player.grounded);
    assert.equal(player.y, landing);
  }
});

test('back input plants and turns into forward travel, with or without sprint',()=>{
  for(const fps of [24,30,60,120])for(const sprint of [false,true]){
    const dt=1/fps,pose={yaw:0};
    let speed=0;
    for(let i=0;i<fps*1.5;i++){
      const prior=pose.yaw;
      speed=steerFox(pose,0,-1,0,sprint,dt,false,true);
      assert.ok(speed>=0 && pose.yaw>=prior);
      if(pose.yaw<Math.PI/2)assert.equal(speed,0);
      if(!i)assert.ok(pose.bend>.1 && pose.turn<3.75*dt);
      assert.ok(pose.turn<=3.75*dt+1e-8);
    }
    assert.ok(Math.abs(pose.yaw-Math.PI)<.001);
    assert.ok(Math.abs(speed-(sprint?4.8:1.8))<.001);
    steerFox(pose,0,1,0,false,dt,true,true);
    assert.ok(Math.abs(pose.turn)<=1.7*dt+1e-8);
  }
});

test('an about-face ignores stick jitter, then tracks diagonals and a moving camera',()=>{
  for(const side of [-1,1]){
    const pose={yaw:0};
    for(let i=0;i<12;i++){
      steerFox(pose,side*(i%2?-.015:.015),-1,0,false,1/60,false,true);
      assert.ok(pose.turn*side>0);
    }
    for(let i=0;i<105;i++)steerFox(pose,side,-1,side*.35,i<40,1/60,false,true);
    assert.ok(Math.abs(pose.yaw-side*(Math.PI*.75+.35))<.001);
  }
});

test('releasing midway through a pivot settles without completing an unwanted turn',()=>{
  const pose={yaw:0};
  for(let i=0;i<10;i++)steerFox(pose,0,-1,0,false,1/60,false,true);
  const last=pose.yaw;
  for(let i=0;i<60;i++)assert.equal(steerFox(pose,0,0,0,false,1/60,false,true),0);
  assert.ok(pose.yaw-last<.11 && Math.abs(pose.turn)<.0001);
});
