import assert from 'node:assert/strict';
import test from 'node:test';
import {readFile} from 'node:fs/promises';
import {load} from '../ffi/boxel.js';
import {explorerMotion} from '../demo/explorer.js';
import {bendControls,FREE_BEND,loadSlots,equip,bumperInput,powers,bindings,powerKeys} from '../demo/powers.js';
import {barricadeMove,createBend} from '../demo/water-bend.js';
import {currentPhysics} from '../demo/current-physics.js';
import {currentMesh} from '../demo/current-mesh.js';

test('the HUD puts the chord between bumpers without remapping saved slots',async()=>{
  const html=await readFile(new URL('../demo/index.html',import.meta.url),'utf8');
  const slots=Array.from(html.matchAll(/data-power="(\d+)"/g),m=>Number(m[1]));
  assert.deepEqual(slots.map(i=>bindings[i]),['LB','LB + RB','RB']);
  assert.deepEqual(slots.map(i=>powerKeys[i]),['KeyE','KeyZ','KeyF']);
  const saved=loadSlots([0,1,3]);
  equip(saved,slots[1],5);
  assert.deepEqual(saved,[0,1,5]);
});

test('saved slots are unique and assigning another equipped power swaps them',()=>{
  const s=loadSlots([0,0,6]);
  assert.deepEqual(s,[0,1,3]);
  equip(s,2,0);assert.deepEqual(s,[3,1,0]);
  equip(s,0,5);assert.deepEqual(loadSlots(JSON.parse(JSON.stringify(s))),[5,1,0]);
});
test('both bumper orders suppress single casts including staggered release',()=>{
  for(const hz of [30,60,120])for(const left of [true,false]){
    const b=bumperInput(),step=(l,r)=>b.poll(l,r,1/hz);
    for(let n=0;n<Math.ceil(hz*.06);n++)assert.equal(step(left,!left),0);
    assert.equal(step(true,true),3);
    assert.equal(step(!left,left),0);
    assert.equal(step(false,false),0);
    assert.equal(step(left,!left),0);
    assert.equal(step(false,false),left?1:2);
    for(let n=0;n<hz/5;n++)step(left,!left);
    assert.equal(step(left,!left),left?1:2);
    assert.equal(step(false,false),0);
  }
});
const boxel=await load(await readFile(new URL('../demo/boxel.wasm',import.meta.url)));
const mesh=currentMesh();
for(const [power,[name]] of powers.entries())test(name+' draws from water or hands and produces a finite surface',()=>{
  for(const dry of [false,true]){
    const bed=()=>dry?1:-1;
    const hits=[],hit=(...args)=>hits.push(args);
    const b=createBend(()=>0,bed,hit,()=>!dry,true);
    const f=currentPhysics(boxel,()=>dry?1:0,hit);
    const hands=[[.22,1.3,-.52],[-.22,1.2,-.52]];
    const p={x:0,z:0,y:1,yaw:0,pitch:0};
    for(let n=0;n<130;n++){
      b.update(1/60,p,true,power);
      f.advance(b.state,hands,1/60);
      if(n===0){
        assert.equal(b.state.generated,dry);
        assert.ok(Math.abs(f.parcels[0].z-(dry?-.52:-2))<.3);
      }
    }
    assert.ok(f.fields.every(a=>a.awake>0 && a.stats().violations===0));
    assert.ok(f.parcels.some(a=>Math.abs(a.px)+Math.abs(a.pz)>0));
    const {vertices,indices}=mesh(f.parcels,power);
    assert.ok(vertices.length>0&&vertices.every(Number.isFinite));
    assert.ok(indices.length>0&&indices.every(i=>i<vertices.length/6));
    if(power>=3)assert.ok(f.parcels.every(p=>p.ice>.99));
    for(let i=0;i<310;i++){
      b.update(1/60,p,false,power);f.advance(b.state,hands,1/60);
    }
    assert.ok(hits.length>0);
    assert.equal(b.state.source,null);
    assert.equal(f.fields.length,0);
  }
});


// Count connected vertices rather than droplets. A few detached spray
// droplets are fine if the main moving sheet holds most of the surface.
function largestShare({vertices,indices}){
  const parent=new Int32Array(vertices.length/6).fill(-1);
  function root(i){while(parent[i]>=0)i=parent[i];return i;}
  for(let i=0;i<indices.length;i+=3)for(let j=1;j<=2;j++){
    let a=root(indices[i]),b=root(indices[i+j]);
    if(a===b)continue;
    if(parent[a]>parent[b])[a,b]=[b,a];
    parent[a]+=parent[b];parent[b]=a;
  }
  return -Math.min(...parent)/parent.length;
}

for(let power=0;power<3;power++)test(powers[power][0]+' holds a connected body of water',()=>{
  const f=currentPhysics(boxel,()=>0,()=>{});
  const state={source:[1,0,-2],aim:[0,1.55,-2.6],power,yaw:0,fall:0};
  const hands=[[.32,1.1,-.44],[-.38,1.35,-.45]];
  let share=0,samples=0;
  try{
    for(let i=0;i<180;i++){
      f.advance(state,hands,1/60);
      if(i>=60 && i%3===2){
        share+=largestShare(mesh(f.parcels,power));samples++;
      }
    }
    assert.ok(share/samples>.80,'mean connected share '+share/samples);
  }finally{f.reset();}
});

test('each cast steps with one boot and keeps the supporting boot planted',()=>{
  const poses=new Set();
  for(let power=0;power<6;power++){
    const rig=explorerMotion(),bend=createBend(()=>0,()=>-1,()=>{},()=>true,true);
    const world={x:0,y:0,z:0,yaw:0,pitch:0,bend:bend.state};
    const planted=[11,5,11,5,11,5][power];
    let start,prev,lift=0;
    for(let i=0;i<238;i++){
      bend.update(1/60,world,i>=10&&i<170,power);
      rig.advance(1/60,0,false,0,-1,false,false,0,0,0,0,-1,null,0,world);
      assert.ok(rig.matrices.every(Number.isFinite));
      const xyz=j=>rig.m[j].slice(12,15);
      const motion=(a,b)=>Math.hypot(...a.map((v,k)=>v-b[k]));
      start??=xyz(planted);
      assert.ok(motion(start,xyz(planted))<.002);
      lift=Math.max(lift,xyz(16-planted)[1]-.091);
      const hands=[xyz(8),xyz(14)];
      if(prev)for(let k=0;k<2;k++)assert.ok(motion(hands[k],prev[k])<.16,'wrist snap at frame '+i);
      prev=hands;
      if(i===110)poses.add([...xyz(0),...xyz(8),...xyz(14)].map(x=>x.toFixed(2)).join());
    }
    assert.ok(lift>.04);
  }
  assert.equal(poses.size,6);
});

test('barricade blocks both faces, preserves sideways motion and opens on fracture',()=>{
  const wall={power:4,target:[0,0,0],yaw:0,fall:.1};
  const move=(x,z,dz,y=0)=>barricadeMove(wall,{x,y,z},.1,dz,()=>0);
  for(const sign of [-1,1]){
    const [x,z]=move(0,.5*sign,-.25*sign);
    assert.equal(x,.1);
    assert.ok(Math.abs(z+.04*sign)<1e-6);
  }
  assert.equal(move(2,.5,-.25)[1],-.25);
  assert.equal(move(0,.5,-.25,2)[1],-.25);
  wall.fall=.91;
  assert.equal(move(0,.5,-.25)[1],-.25);
});

for(const [power,[name]] of powers.entries())test(name+' completes a single tap with a distinct impact',()=>{
  const player={x:0,y:0,z:0,yaw:0,pitch:0};
  const hands=[[.32,1.1,-.44],[-.38,1.35,-.45]];
  const bend=createBend(()=>0,()=>-1,()=>{},()=>true,true);
  const events=[];
  let frame=0,send;
  const fluid=currentPhysics(boxel,()=>0,(x,y,z,e,kind)=>{if(kind)events.push({frame,kind});});
  try{
    for(;frame<150;frame++){
      bend.update(1/60,player,frame===0,power);
      fluid.advance(bend.state,hands,1/60);
      if(bend.state.fall && send===undefined)send=frame;
      if(frame===110 && (power===3||power===4)){
        assert.ok(largestShare(mesh(fluid.parcels,power))>.98);
        fluid.shatter();
        assert.equal(mesh(fluid.parcels,power).indices.length,0);
      }
    }
    assert.ok(send<=[27,27,27,95,95,66][power]);
    assert.ok(events.length>=8);
    const kinds=[...new Set(events.map(e=>e.kind))];
    assert.deepEqual(kinds,power<3?['splash']:power===5?['hail']:['freeze','shatter']);
    if(power===5)assert.ok(events.at(-1).frame-events[0].frame>=12);
    if(power<3)assert.ok(events[0].frame<=62);
  }finally{fluid.reset();}
});

test('quick taps survive between polls and free bend stays outside the three slots',()=>{
  const c=bendControls();
  for(const slot of [0,1,2,FREE_BEND]){
    c.press(slot);
    assert.equal(c.sample(-1),slot);
    assert.equal(c.sample(-1),-1);
  }
  c.resize(-50);c.move(30);
  assert.equal(c.scale,.45);assert.equal(c.reach,7);
  c.resize(50);c.move(-30);
  assert.equal(c.scale,2.4);assert.equal(c.reach,1.6);
});

for(const hz of [30,60,120])test('free bend steers, changes volume and lands at '+hz+' Hz',()=>{
  const player={x:0,y:0,z:0,yaw:0,pitch:0};
  const hands=[[.32,1.1,-.44],[-.38,1.35,-.45]];
  const bend=createBend(()=>0,()=>-1,()=>{},()=>true,true);
  const events=[];
  const fluid=currentPhysics(boxel,()=>0,(x,y,z,e,kind)=>{if(kind)events.push(kind);});
  const tick=(held,scale,reach)=>{
    bend.update(1/hz,player,held,0,scale,reach);
    fluid.advance(bend.state,hands,1/hz);
  };
  const width=()=>{
    const {vertices,indices}=mesh(fluid.parcels,0,bend.state.scale);
    assert.ok(indices.length && vertices.every(Number.isFinite));
    const xs=vertices.filter((_,i)=>i%6===0);
    return Math.max(...xs)-Math.min(...xs);
  };
  try{
    for(let i=0;i<hz;i++)tick(true,.45,2);
    const small=width();
    for(let i=0;i<hz;i++)tick(true,2.4,5);
    assert.ok(width()>2*small);
    player.yaw=.45;player.pitch=.35;
    for(let i=0;i<hz/2;i++)tick(true,2.4,5);
    assert.ok(bend.state.aim[0]>2 && bend.state.aim[1]>2);
    for(let i=0;i<hz*1.2;i++)tick(false,2.4,5);
    assert.ok(events.includes('splash'));
    assert.equal(fluid.fields.length,0);
  }finally{fluid.reset();}
});
