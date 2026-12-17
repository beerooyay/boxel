import { trailDistance } from "../demo/valley-layout.js";
import test from 'node:test';
import assert from 'node:assert/strict';
import { amberStones, fieldActivities, drumcapColonies, drumcapBeds, fieldSpecimens } from '../demo/field-sites.js';

test('an amber pulse reaches a grounded player and passes under a jumping player', () => {
  for (const [height,score] of [[0,0],[.7,1]]) {
    const area=fieldActivities(()=>0,0,()=>{});
    const [x,z]=amberStones[0];
    area.advance(1/60,{x,y:0,z});
    assert.equal(area.hits,1);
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

test('one touch lights nearby drumcaps in sequence and settles while the player stays still',()=>{
  const field=fieldActivities(()=>0,0,()=>{}),root=field.items[0];
  const player={x:root.x,y:root.y,z:root.z},onsets=new Map();
  for(let tick=0;tick<360;tick++){
    field.advance(1/30,player);
    field.light.forEach((v,i)=>{if(v>.04 && !onsets.has(i))onsets.set(i,tick)});
  }
  assert.ok(onsets.size>6);
  assert.ok([...onsets.values()].some(t=>t>onsets.get(0)+5));
  assert.ok(field.light.every(v=>v===0));
  assert.ok([3,4,5].every(i=>!onsets.has(i)));
});

test('satellite drumcaps take their own ground elevation and share stable pulse IDs',()=>{
  const height=(x,z)=>x*.1-z*.2;
  const {items}=fieldActivities(height,0,()=>{});
  const shoots=drumcapColonies(items,height);
  assert.ok(shoots.length>drumcapBeds.length*2);
  assert.deepEqual(shoots,drumcapColonies(items,height));
  for(const s of shoots){
    assert.equal(s.y,height(s.x,s.z));
    assert.equal(items[s.index].bed,s.bed);
    assert.ok(amberStones.every(([x,z])=>Math.hypot(x-s.x,z-s.z)>=.95+.38*s.scale));
  }
  const mesh=fieldSpecimens(items,height);
  assert.equal(mesh.batches.reduce((n,b)=>n+b.count,0),mesh.indices.length);
  let offset=0;
  for(const bed of mesh.batches){
    assert.equal(bed.farFirst,offset);
    assert.ok(bed.farCount>0 && bed.farCount<bed.count*.5);
    const vertices=new Set(mesh.indices.subarray(bed.first,bed.first+bed.count));
    const ids=indices=>new Set(Array.from(indices,i=>mesh.material[i*2]));
    const distant=mesh.farIndices.subarray(offset,offset+bed.farCount);
    assert.ok(distant.every(i=>vertices.has(i)));
    assert.deepEqual(ids(distant),ids(vertices));
    offset+=bed.farCount;
  }
  assert.equal(offset,mesh.farIndices.length);
  assert.ok(mesh.indices.every(i=>i<mesh.pos.length/3));
  assert.ok(mesh.pos.every(Number.isFinite));
  assert.equal(mesh.roots.length,mesh.pos.length/3*4);
});

test('both drumcap beds spread past the inner crescents and leave trail clearance', () => {
  const centres = drumcapBeds.filter(cap => cap.scale > 5);
  assert.equal(centres.length, 2);
  for (const centre of centres) {
    const outskirts = drumcapBeds.filter(cap => cap.bed === centre.bed &&
      Math.hypot(cap.x - centre.x, cap.z - centre.z) > 12);
    assert.ok(outskirts.length >= 10);
    assert.ok(outskirts.some(cap => cap.scale > 2));
  }
  for (const {x,z,scale} of drumcapBeds) assert.ok(trailDistance(x,z) >= .75 + .48*scale);
});
