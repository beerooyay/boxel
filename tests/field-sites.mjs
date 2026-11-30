import test from 'node:test';
import assert from 'node:assert/strict';
import { amberStones, fieldActivities } from '../demo/field-sites.js';

test('an amber pulse reaches a grounded player and passes under a jumping player', () => {
  for (const [height,score] of [[0,0],[.7,1]]) {
    const area=fieldActivities(()=>0,0,()=>{});
    const [x,z]=amberStones[0];
    assert.ok(area.hit(x,1.33,z-1,0,0,1.5));
    const player={x:x+3,y:height,z};
    for(let i=0;i<90;i++) area.advance(1/30,player);
    assert.equal(area.hits,score);
    assert.equal(area.wave,null);
  }
});

test('gathering a lantern cap is local, height-aware and survives a reload', () => {
  const saves=[], field=fieldActivities(()=>2,'0',v=>saves.push(v));
  const cap=field.items.find(item=>item.cap);
  field.visit(cap.x,14,cap.z);
  assert.deepEqual(saves,[]);
  field.visit(cap.x,2,cap.z);
  field.visit(cap.x,2,cap.z);
  assert.deepEqual(saves,[1]);
  const restored=fieldActivities(()=>2,String(saves[0]),v=>saves.push(v));
  restored.visit(cap.x,2,cap.z);
  assert.deepEqual(saves,[1]);
  assert.equal(restored.picked,1);
});
