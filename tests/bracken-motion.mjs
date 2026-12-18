import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import test from 'node:test';
import {playableById} from '../demo/animal-catalog.js';
import {loadPlayerAnimal} from '../demo/fox.js';
import {loadAnimal} from '../demo/animal-rig.js';
import {loadFlex} from '../demo/tarnid-flex.js';
import {advanceFlight,requestJump,JUMP_HEIGHT} from '../demo/fox-motion.js';

const axes=[1,0,0,0,1,0,0,0,1];
const dt=1/60;
async function bracken(t) {
  t.mock.method(globalThis,'fetch',async url=>new Response(await readFile(url)));
  const animal=await loadPlayerAnimal(new Proxy({},{get:()=>()=>{}}),{},playableById('Bracken'));
  t.after(()=>animal.dispose());
  return animal;
}

function soleHeights(animal) {
  const {paws}=animal.sampleGroundShadow(0,0,0,axes);
  return [paws[2],paws[6],paws[10],paws[14]];
}

test('Bracken matches the longer walk and sprint to his speed and folds through braking',async t=>{
  const a=await bracken(t);
  for(const [speed,stride,gait] of [[a.walkSpeed,.82,'Walk'],[a.runSpeed,1.54,'Bound']]){
    const frames=120,step=stride*a.bodyScale/(frames*speed),dx=speed*step;
    for(let i=0;i<240;i++) a.advance(step,dx,gait==='Bound',0,-1,false,false,0);
    const stable=[0,0,0,0], longest=[0,0,0,0];
    let old;
    for(let i=0;i<240;i++){
      a.advance(step,dx,gait==='Bound',0,-1,false,false,0);
      assert.equal(a.gait,gait);
      const {paws}=a.sampleGroundShadow(0,0,0,axes);
      for(let limb=0;limb<4;limb++){
        const j=limb*4;
        const planted=old && Math.abs(paws[j+2])<.016 &&
          Math.hypot(paws[j]-old[j],paws[j+1]-old[j+1]+dx)<.10*step;
        stable[limb]=planted?stable[limb]+1:0;
        longest[limb]=Math.max(longest[limb],stable[limb]);
      }
      old=paws.slice();
    }
    assert.ok(longest.every(n=>n>=10),gait+' keeps each loading paw at the ground location '+longest);
  }

  let speed=a.runSpeed;
  for(let i=0;i<100;i++) {
    speed=a.walk.speed(dt,0,true,speed);
    a.advance(dt,speed*dt,false,0,-1,false,false,0);
    assert.ok(Math.max(...soleHeights(a))<.34*a.bodyScale,'a braking paw should stay near its normal swing arc');
  }
  assert.equal(a.clip,'Idle');
});

test('Bracken holds his crouch, launches on release and catches on his forepaws',async t=>{
  const a=await bracken(t);
  for(const mode of ['tap','charged','running']){
    const speed=mode==='running'?a.runSpeed:0;
    for(let i=0;i<90;i++)a.advance(dt,dt*speed,true,0,-1,false,false,0);
    const p={grounded:true,y:0,vy:0,flight:0};
    a.beginJump();
    let pushes=0, peak=0, landed=false, heldCrouch=false;
    for(let i=0;i<220;i++){
      const held=mode==='charged' && i<48;
      const lift=a.jump.step(dt,held);
      if(lift){
        assert.ok(!held);
        assert.ok(requestJump(p,lift));
        pushes++;
      }
      const caught=!p.grounded && advanceFlight(p,0,dt);
      peak=Math.max(peak,p.y);
      a.advance(dt,dt*speed,true,0,p.grounded?-1:.24+.70*p.flight/p.flightDuration,false,false,0);
      if(a.clip==='Jump_Hold')heldCrouch=true;
      if(held)assert.ok(p.grounded,'holding must stay grounded');
      if(caught) {
        assert.equal(a.clip,mode==='running'?'Running_Leap':'Jump_Launch');
        const [lh,lf,rh,rf]=soleHeights(a);
        assert.ok(Math.min(lf,rf)<.021 && Math.min(lh,rh)>.085,'forepaw contact leads hind contact');
        landed=true;
      }
    }
    assert.equal(pushes,1);
    assert.ok(landed);
    assert.equal(heldCrouch,mode==='charged');
    assert.ok(Math.abs(peak-JUMP_HEIGHT*(mode==='charged'?.50/.38:1))<.01);
    assert.equal(a.clip,mode==='running'?'Bound':'Idle');
  }
});

test('Bracken carries a quieter bound and bends his front leg around a fixed paw',async t=>{
  t.mock.method(globalThis,'fetch',async url=>new Response(await readFile(url)));
  const gl=new Proxy({},{get:()=>()=>{}}),species=playableById('Bracken');
  const rig=await loadAnimal(gl,{},species.url,['Bound','Walk','Jump_Launch'],false,null,species.form);
  t.after(()=>rig.dispose());
  const pose=rig.rest.map(joint=>joint.slice());
  const node=name=>rig.nodeIndex(name), bone=name=>rig.world[node(name)];
  for(const clip of Object.values(rig.clips)) {
    for(let step=0;step<=20;step++) {
      rig.sample(pose,clip,step/20*clip.duration);
      rig.apply(pose);
      for(const side of ['L','R']) {
        const hock=bone('Hock_'+side),paw=bone('HindPaw_'+side);
        const span=Math.hypot(hock[12]-paw[12],hock[13]-paw[13],hock[14]-paw[14]);
        assert.ok(span>.094 && span<.096,'the shortened hock-to-paw link keeps its length through motion');
      }
    }
  }
  const heights=[], pitches=[];
  for(let step=0;step<=90;step++){
    rig.sample(pose,rig.clips.Bound,step/90*rig.clips.Bound.duration);
    rig.apply(pose);
    const a=bone('Pelvis'), b=bone('Chest');
    pitches.push(Math.atan2(b[13]-a[13],b[14]-a[14])*180/Math.PI);
    heights.push(bone('Head')[13]);
    assert.ok(bone('LowerFore_L')[12]>.083 && bone('LowerFore_R')[12]<-.083,'outward elbow clearance');
  }
  const span=a=>Math.max(...a)-Math.min(...a);
  assert.ok(span(pitches)>7 && span(pitches)<15,'bounded chest pitch');
  assert.ok(span(heights)>.055 && span(heights)<.15,'quieter head travel');

  rig.sample(pose,rig.clips.Bound,.60*rig.clips.Bound.duration);
  rig.apply(pose);
  const paw=bone('ForePaw_R').slice(12,15);
  const angle=()=>{
    const pivot=bone('LowerFore_R'),a=bone('UpperFore_R'),b=bone('Carpus_R');
    const A=[12,13,14].map(i=>a[i]-pivot[i]),B=[12,13,14].map(i=>b[i]-pivot[i]);
    return Math.acos(A.reduce((v,x,i)=>v+x*B[i],0)/(Math.hypot(...A)*Math.hypot(...B)));
  };
  const before=angle(), flex=loadFlex(node);
  rig.apply(pose,null,0,world=>flex(world,.050,.025,0));
  assert.ok(before-angle()>.12,'loaded elbow visibly yields');
  assert.ok(Math.hypot(...bone('ForePaw_R').slice(12,15).map((x,i)=>x-paw[i]))<.002,'paw stays anchored');
});
