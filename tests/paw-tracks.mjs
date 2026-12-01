import test from 'node:test';
import assert from 'node:assert/strict';
import { createPawContacts, pawImpulse } from '../demo/paw-tracks.js';
import { createWaterSurface } from '../demo/water-surface.js';
import { animalById } from '../demo/animal-catalog.js';
import { pawToeCount } from '../demo/tarnid-limbs.js';

test('each sole makes one grounded ripple in the first inch and one impression per landing',()=>{
  const steps=[],ripples=[],pads=new Float64Array(16);
  const contact=createPawContacts(()=>0,(_x,_z,y)=>y,()=>.0254,
    (...a)=>steps.push(a),(...a)=>ripples.push(a));
  pads.set([2,3,.075,.08]); contact.update(pads,true,true);
  pads[2]=.03;contact.update(pads,true,true);
  assert.equal(ripples.length,0);
  pads[2]=.0254;contact.update(pads,true,true);
  assert.deepEqual(ripples,[[2,3,.0254,.08]]);
  for(let i=0;i<20;i++)contact.update(pads,true,false);
  assert.equal(steps.length,1); assert.equal(ripples.length,1);
  contact.update(pads,false,true);contact.update(pads,false,true);
  assert.equal(steps.length,1);assert.equal(ripples.length,1);
  pads[2]=.06;contact.update(pads,true,true);pads[2]=.01;contact.update(pads,true,true);
  assert.equal(steps.length,2); assert.equal(ripples.length,2);
});
test('water meets a swinging toe before it lands on the submerged bed',()=>{
  let prints=0, ripples=0;
  const contact=createPawContacts(()=>0,(_x,_z,ground)=>ground,()=>.040,
    ()=>prints++,()=>ripples++);
  const pads=new Float64Array(16);pads.set([2,3,.05,.08]);contact.update(pads,true,true);
  pads[2]=.039;contact.update(pads,true,true);
  assert.equal(ripples,1);assert.equal(prints,0);
  pads[2]=.009;contact.update(pads,true,true);
  assert.equal(ripples,1);assert.equal(prints,1);
});

test('a planted paw meets water before the body and rock support leaves no soil print',()=>{
  let level=-.1,ground=0,steps=0,ripples=0;
  const contact=createPawContacts(()=>0,()=>ground,()=>level,()=>steps++,()=>ripples++);
  const pads=new Float64Array(16);pads.set([0,0,.02,.08]);
  contact.update(pads,true,true);level=.0254;
  contact.update(pads,true,true);contact.update(pads,true,true);
  assert.equal(ripples,1);assert.equal(steps,0);
  ground=.4;level=.0254;pads[2]=.5;contact.update(pads,true,true);
  pads[2]=.402;contact.update(pads,true,true);
  assert.equal(steps,0);assert.equal(ripples,1);
});
test('an inch-deep toe over a dry grid centre excites the adjoining wet cell only at its water level',()=>{
  const grid={x0:0,z0:0,step:.24,width:8,height:8};
  const s=createWaterSurface(grid,(x,_z,b)=>{b.depth=(x-.42)*.85; b.level=0;b.vx=b.vz=0;});
  const x=.42+.0254/.85,z=.62;
  assert.equal(s.sample(x,z).wet,false);
  assert.equal(s.touchShore(x,z,1,.8,.2),false);
  assert.equal(s.touchShore(x,z,0,pawImpulse(.0254,.08),.2),true);
  s.advance(1/30,0,0);
  const water=s.sample(.60,z);assert.ok(Math.abs(water.height)>.0001 && Math.abs(water.height)<.0254);assert.ok(water.light>0);
  assert.equal(s.sample(.14,z).height,0);
});
test('print digits follow the modelled digits, including the five-toed family and hoof',()=>{
  assert.deepEqual(['Rivergale','Bracken','Pandan','Ajax','Pikelark','Horse_White'].map(id=>pawToeCount(animalById(id))),[4,4,5,4,3,0]);
});
